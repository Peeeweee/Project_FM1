// Pure-JS Hardware QC Session Tracker & Guided Rescue/Unbrick Decision Engine
// Read-only diagnostics for M-VAVE FM-1 (27 keys C3-D5, CC encoders, MIDI latency, rescue steps).

import {noteName} from './studio-core.mjs';

export const FM1_KEY_START = 48; // C3
export const FM1_KEY_COUNT = 27; // C3..D5 (16 white + 11 black silicone keys)

export const FM1_KEYS = Array.from({ length: FM1_KEY_COUNT }, (_, i) => {
  const pitch = FM1_KEY_START + i;
  const isBlack = [1, 3, 6, 8, 10].includes(pitch % 12);
  return { index: i, pitch, label: noteName(pitch), isBlack };
});

export class HardwareQcSession {
  constructor() {
    this.reset();
  }

  reset() {
    this.keys = new Map();       // pitch -> { hits, minVel, maxVel, sumVel, held, lastOnAt }
    this.ccs = new Map();        // cc -> { count, min, max, lastVal, maxJump, lastChannel }
    this.pitchBend = { count: 0, min: 0, max: 0, last: 0 };
    this.programChanges = 0;
    this.totalMessages = 0;
    this.latencyMs = null;
    this.identity = null;
    this.startedAt = new Date().toISOString();
  }

  ingestMidi(bytes, nowMs = Date.now()) {
    if (!bytes || bytes.length < 2 || bytes[0] < 128 || bytes[0] >= 240) return null;
    const type = bytes[0] & 0xf0;
    const channel = (bytes[0] & 0x0f) + 1;
    this.totalMessages++;

    if (type === 0x90 && bytes.length >= 3 && bytes[2] > 0) {
      const pitch = bytes[1] & 0x7f;
      const vel = bytes[2] & 0x7f;
      let rec = this.keys.get(pitch);
      if (!rec) {
        rec = { pitch, hits: 0, minVel: vel, maxVel: vel, sumVel: 0, held: false, lastOnAt: nowMs };
        this.keys.set(pitch, rec);
      }
      rec.hits++;
      rec.minVel = Math.min(rec.minVel, vel);
      rec.maxVel = Math.max(rec.maxVel, vel);
      rec.sumVel += vel;
      rec.held = true;
      rec.lastOnAt = nowMs;
      return { kind: 'noteOn', pitch, velocity: vel, channel };
    }

    if (type === 0x80 || (type === 0x90 && bytes.length >= 3 && bytes[2] === 0)) {
      const pitch = bytes[1] & 0x7f;
      const rec = this.keys.get(pitch);
      if (rec) rec.held = false;
      return { kind: 'noteOff', pitch, channel };
    }

    if (type === 0xb0 && bytes.length >= 3) {
      const cc = bytes[1] & 0x7f;
      const val = bytes[2] & 0x7f;
      let rec = this.ccs.get(cc);
      if (!rec) {
        rec = { cc, count: 0, min: val, max: val, lastVal: val, maxJump: 0, lastChannel: channel };
        this.ccs.set(cc, rec);
      } else {
        const jump = Math.abs(val - rec.lastVal);
        if (jump > rec.maxJump) rec.maxJump = jump;
        rec.min = Math.min(rec.min, val);
        rec.max = Math.max(rec.max, val);
        rec.lastVal = val;
        rec.lastChannel = channel;
      }
      rec.count++;
      return { kind: 'cc', cc, value: val, channel };
    }

    if (type === 0xc0) {
      this.programChanges++;
      return { kind: 'program', program: (bytes[1] & 0x7f) + 1, channel };
    }

    if (type === 0xe0 && bytes.length >= 3) {
      const raw = ((bytes[2] & 0x7f) << 7) | (bytes[1] & 0x7f);
      const val = raw - 8192;
      if (this.pitchBend.count === 0) {
        this.pitchBend.min = val;
        this.pitchBend.max = val;
      } else {
        this.pitchBend.min = Math.min(this.pitchBend.min, val);
        this.pitchBend.max = Math.max(this.pitchBend.max, val);
      }
      this.pitchBend.last = val;
      this.pitchBend.count++;
      return { kind: 'pitchBend', value: val, channel };
    }

    return null;
  }

  recordHandshake(latencyMs, identityObj = null) {
    if (Number.isFinite(latencyMs) && latencyMs >= 0) {
      this.latencyMs = +latencyMs.toFixed(1);
    }
    if (identityObj) {
      this.identity = identityObj;
    }
  }

  latencyGrade() {
    if (this.latencyMs === null) return 'untested';
    if (this.latencyMs < 40) return 'excellent';
    if (this.latencyMs <= 150) return 'normal';
    return 'slow';
  }

  stuckNotes(nowMs = Date.now(), thresholdMs = 10000) {
    const stuck = [];
    for (const rec of this.keys.values()) {
      if (rec.held && nowMs - rec.lastOnAt >= thresholdMs) {
        stuck.push(rec.pitch);
      }
    }
    return stuck;
  }

  summary(nowMs = Date.now()) {
    const baseTested = FM1_KEYS.filter(k => this.keys.has(k.pitch)).length;
    const extraTested = [...this.keys.keys()].filter(p => p < FM1_KEY_START || p >= FM1_KEY_START + FM1_KEY_COUNT).length;
    const stuck = this.stuckNotes(nowMs);
    const ccList = [...this.ccs.values()].sort((a, b) => a.cc - b.cc).map(c => ({
      ...c,
      fullSweep: c.min <= 5 && c.max >= 122,
      noisy: c.count >= 5 && c.maxJump >= 45
    }));
    const grade = this.latencyGrade();
    let healthStatus = 'ready';
    if (stuck.length > 0) healthStatus = 'warning-stuck-keys';
    else if (grade === 'slow') healthStatus = 'warning-slow-usb';
    else if (baseTested === FM1_KEY_COUNT) healthStatus = 'all-keys-verified';

    return {
      schema: 'fm1-dock/qc-report/1',
      startedAt: this.startedAt,
      generatedAt: new Date(nowMs).toISOString(),
      identity: this.identity,
      latencyMs: this.latencyMs,
      latencyGrade: grade,
      keysTested: baseTested,
      totalKeys: FM1_KEY_COUNT,
      extraOctaveKeysTested: extraTested,
      stuckNotes: stuck,
      totalMessages: this.totalMessages,
      ccStats: ccList,
      pitchBend: { ...this.pitchBend },
      programChanges: this.programChanges,
      healthStatus
    };
  }
}

export const RESCUE_SYMPTOMS = [
  { id: 'black-screen', label: 'Black / blank screen after flashing or crash' },
  { id: 'stuck-loader', label: 'Stuck in update loader (ota-FM-1) or boot loop' },
  { id: 'no-usb', label: 'Computer does not detect FM-1 MIDI or Audio ports' },
  { id: 'return-stock', label: 'Return cleanly to official M-VAVE factory firmware' },
  { id: 'audio-crackle', label: 'Audio crackling, wrong sample rate, or 2nd-core crash' }
];

export function rescuePlan(symptomId, currentFirmware = 'sloop') {
  const fw = String(currentFirmware || 'sloop').toLowerCase();
  switch (symptomId) {
    case 'black-screen':
      return {
        title: 'Recover from a black or unresponsive screen',
        severity: 'high',
        warning: 'Do not unplug power mid-flash. SLOOP’s OCT− USB rescue mode only exists if SLOOP (or a Felucca loader) is installed; stock firmware does not guarantee OCT− rescue.',
        steps: [
          'Unplug the USB cable and switch the FM-1 completely OFF for 10 seconds.',
          fw === 'sloop' || fw === 'orbit' || fw === 'clipper'
            ? 'Hold the OCT− button while switching power ON and plugging directly into a computer USB port (avoid unpowered hubs). This opens SLOOP/Felucca USB Rescue mode.'
            : 'Plug directly into a computer USB port and power ON. Check if Windows/macOS detects an "ota-FM-1" or generic USB MIDI port.',
          'Open Connect FM1 → Find MIDI ports. If an update loader appears, flash a verified recovery .fwsc package from your Saved Vault.',
          'If no USB MIDI port appears at all, the chip bootloader requires the hardware download-mode tool (see M-UPGRADE or fm1-backup below).'
        ],
        links: [
          { label: 'SLOOP Rescue & Going Back Guide', url: 'https://github.com/isod89/sloop-fm1/blob/main/SLOOP.md#rescue-going-back-credits' },
          { label: 'M-VAVE Official M-UPGRADE & Factory Downloads', url: 'https://www.m-vave.com/appdownload' },
          { label: 'FM1 Flash-Backup / Chip Download Mode Info', url: 'https://github.com/jvitkauskas/fm1-backup' }
        ]
      };

    case 'stuck-loader':
      return {
        title: 'Resume or exit a stuck update loader (ota-FM-1)',
        severity: 'medium',
        warning: 'Never flash an unverified or SMK-37 firmware file into an active FM-1 loader.',
        steps: [
          'Keep the FM-1 connected directly to the computer with a data-capable USB-C cable.',
          'Close all other DAWs, browsers, and MIDI utilities (Ableton, Chrome tabs, M-UPGRADE) that may lock the MIDI port.',
          'In FM1-Dock, go to Firmware → Saved, pick your verified matching .fwsc (e.g. SLOOP 2.8.5, ORBIT 1.0.0, or Clipper 1.3.1), and click Review install.',
          'FM1-Dock will detect the active 9xx loader handshake and complete the transfer cleanly. Verify the physical screen and audio after reboot.'
        ],
        links: [
          { label: 'SLOOP Browser Installer & Recovery', url: 'https://isod89.github.io/sloop-fm1/webapp/installer/' },
          { label: 'M-VAVE Official App Download', url: 'https://www.m-vave.com/appdownload' }
        ]
      };

    case 'no-usb':
      return {
        title: 'Fix missing USB MIDI or USB Audio ports',
        severity: 'low',
        warning: 'Many phone charging cables are power-only and lack USB data lines.',
        steps: [
          'Swap to a known-good USB-C data cable and connect directly to a motherboard/laptop port (bypass USB hubs or docks).',
          'Use desktop Chrome or Edge (Firefox and Safari do not support Web MIDI out of the box).',
          'On Windows, check Device Manager → Sound, video and game controllers: the FM-1 may appear as "FM-1", "Felucca", or a generic "USB Audio Device".',
          'If another app (DAW, SLOOP Web Editor, M-UPGRADE) is open, close it completely—Windows MIDI drivers only allow one app per port at a time.',
          'Power-cycle the FM-1 and click Connect FM1 → Find MIDI ports again.'
        ],
        links: [
          { label: 'SLOOP MIDI & USB Audio Guide', url: 'https://github.com/isod89/sloop-fm1/blob/main/GUIDE.md#21-midi' }
        ]
      };

    case 'return-stock':
      return {
        title: 'Return cleanly to official M-VAVE factory firmware',
        severity: 'medium',
        warning: 'Switching firmware erases projects, samples, and settings outside your backups. Save SLOOP projects in SLOOP’s editor first.',
        steps: [
          'Back up your current projects and samples using the tool for your currently installed firmware (e.g. SLOOP Web Editor).',
          'Confirm you have your saved stock sound backup (.syx) in FM1-Dock → Backups.',
          'Download M-VAVE’s official M-UPGRADE utility and the matching official FM-1 V16 factory package from m-vave.com.',
          'Close FM1-Dock (so the MIDI port is free), run M-UPGRADE, and flash the official factory package.',
          'Once stock firmware boots, reconnect in FM1-Dock → Backups and restore your saved DX7 Banks A–D.'
        ],
        links: [
          { label: 'M-VAVE Official M-UPGRADE & Factory V16', url: 'https://www.m-vave.com/appdownload' },
          { label: 'SLOOP Web Editor (Backup Projects First)', url: 'https://isod89.github.io/sloop-fm1/webapp/editor/' },
          { label: 'FM1 Open Workbench', url: 'https://open.m-vave.com/fm1-workbench' }
        ]
      };

    case 'audio-crackle':
      return {
        title: 'Resolve USB audio crackling, sample-rate mismatch, or 2nd-core crashes',
        severity: 'low',
        warning: 'Phones and many Windows audio apps require 48 kHz; mismatched rates cause clicks or silence.',
        steps: [
          'On SLOOP 2.7+, open HOME menu → SYSTEM → USB RATE and switch between 44.1 kHz and 48 kHz to match your computer/phone.',
          'Set HOME menu → USB AUDIO to Fixed Full Level when recording into a DAW or FM1-Dock Studio so the MASTER knob does not clip or starve the stream.',
          'If you saw a red FELUCCA CRASH screen on heavy polyphony, update to SLOOP 2.8.4+ or temporarily toggle HOME menu → SYSTEM → 2ND CORE.',
          'In Windows Sound Settings, disable audio enhancements and exclusive mode for the Felucca / FM-1 input.'
        ],
        links: [
          { label: 'SLOOP Manual & Troubleshooting', url: 'https://github.com/isod89/sloop-fm1/blob/main/SLOOP.md' }
        ]
      };

    default:
      throw Error('Unknown rescue symptom: ' + symptomId);
  }
}
