// Pure-JS Sample Slicer, Zero-Crossing Snapper, Normalizer & Uncompressed ZIP Kit Builder
// Designed for M-VAVE FM-1 SLOOP 16-pad user sample slots (USR1-USR4 ~7.4s, USR3+4 ~15.0s).

import {wavFile} from './studio-core.mjs';

export const SLOOP_SLOT_SECONDS = 7.4;
export const SLOOP_DOUBLE_SLOT_SECONDS = 15.0;

export const PAD_LABELS = [
  'Kick', 'Rim', 'Snare', 'Clap',
  'Low Tom', 'Mid Tom', 'High Tom', 'Closed Hat',
  'Pedal Hat', 'Open Hat', 'Crash', 'Ride',
  'Perc 1', 'Perc 2', 'Shaker', 'Cowbell'
];

export function findZeroCrossing(samples, targetIndex, maxWindow = 256) {
  if (!samples || !samples.length) return Math.max(0, targetIndex);
  const clamped = Math.max(0, Math.min(samples.length - 1, Math.round(targetIndex)));
  const limit = Math.min(maxWindow, samples.length - 1);
  for (let offset = 0; offset <= limit; offset++) {
    const right = clamped + offset;
    if (right > 0 && right < samples.length) {
      if ((samples[right - 1] <= 0 && samples[right] >= 0) || (samples[right - 1] >= 0 && samples[right] <= 0)) {
        return right;
      }
    }
    const left = clamped - offset;
    if (left > 0 && left < samples.length) {
      if ((samples[left - 1] <= 0 && samples[left] >= 0) || (samples[left - 1] >= 0 && samples[left] <= 0)) {
        return left;
      }
    }
  }
  return clamped;
}

export function detectTransients(samples, sampleRate, { maxSlices = 16, sensitivity = 0.5, minGapMs = 80 } = {}) {
  if (!(samples instanceof Float32Array) || !samples.length) return [];
  const rate = Math.max(8000, Math.round(sampleRate || 44100));
  const duration = samples.length / rate;
  const clampedMax = Math.max(1, Math.min(16, Math.round(maxSlices)));
  const sens = Math.max(0.05, Math.min(0.98, Number(sensitivity) || 0.5));
  const minGapSamples = Math.max(1, Math.floor((Math.max(20, minGapMs) / 1000) * rate));

  // Compute short-window RMS envelope (5ms hops)
  const hop = Math.max(64, Math.floor(rate * 0.005));
  const win = hop * 2;
  const frames = Math.max(1, Math.floor((samples.length - win) / hop));
  const energies = new Float32Array(frames);
  let maxEnergy = 0;

  for (let f = 0; f < frames; f++) {
    let sum = 0;
    const base = f * hop;
    for (let i = 0; i < win; i++) {
      const x = samples[base + i];
      sum += x * x;
    }
    const rms = Math.sqrt(sum / win);
    energies[f] = rms;
    if (rms > maxEnergy) maxEnergy = rms;
  }

  if (maxEnergy < 1e-5) {
    return [{ index: 0, label: PAD_LABELS[0], start: 0, end: duration }];
  }

  // Lower sensitivity -> higher threshold; higher sensitivity -> lower threshold
  const absThreshold = maxEnergy * (0.04 + (1 - sens) * 0.35);
  const ratioThreshold = 1.25 + (1 - sens) * 2.2;
  const candidates = [];

  for (let f = 1; f < frames; f++) {
    const prev = energies[f - 1];
    const curr = energies[f];
    const flux = curr - prev;
    if (curr >= absThreshold && flux > absThreshold * 0.35 && (prev < 1e-6 || curr / prev >= ratioThreshold)) {
      const samplePos = findZeroCrossing(samples, f * hop, Math.min(256, hop));
      if (!candidates.length || samplePos - candidates[candidates.length - 1].pos >= minGapSamples) {
        candidates.push({ pos: samplePos, strength: curr });
      }
    }
  }

  if (!candidates.length) {
    return [{ index: 0, label: PAD_LABELS[0], start: 0, end: duration }];
  }

  // Keep the strongest onsets if more than maxSlices, then sort chronologically
  const chosen = candidates.length > clampedMax
    ? [...candidates].sort((a, b) => b.strength - a.strength).slice(0, clampedMax).sort((a, b) => a.pos - b.pos)
    : candidates;

  return chosen.map((c, i) => {
    const start = c.pos / rate;
    const end = i + 1 < chosen.length ? chosen[i + 1].pos / rate : duration;
    return {
      index: i,
      label: PAD_LABELS[i] || `Pad ${i + 1}`,
      start: +start.toFixed(4),
      end: +Math.max(start + 0.01, end).toFixed(4)
    };
  });
}

export function sliceEqual(duration, count = 16, samples = null, sampleRate = 44100) {
  const dur = Number(duration);
  if (!Number.isFinite(dur) || dur <= 0) return [];
  const n = Math.max(1, Math.min(16, Math.round(count)));
  const step = dur / n;
  const slices = [];
  for (let i = 0; i < n; i++) {
    let start = i * step;
    let end = (i + 1) * step;
    if (samples instanceof Float32Array && samples.length > 0 && sampleRate > 0) {
      if (i > 0) start = findZeroCrossing(samples, start * sampleRate, 256) / sampleRate;
      if (i + 1 < n) end = findZeroCrossing(samples, end * sampleRate, 256) / sampleRate;
    }
    slices.push({
      index: i,
      label: PAD_LABELS[i] || `Pad ${i + 1}`,
      start: +start.toFixed(4),
      end: +Math.max(start + 0.005, Math.min(dur, end)).toFixed(4)
    });
  }
  return slices;
}

export function normalizeSlice(channels, sampleRate, startSec, endSec, { normalize = true, targetPeak = 0.95 } = {}) {
  if (!Array.isArray(channels) || !channels.length) throw Error('Audio channels required');
  const rate = Math.round(sampleRate);
  const frames = Math.min(...channels.map(c => c.length));
  const from = Math.max(0, Math.min(frames, Math.floor(startSec * rate)));
  const to = Math.max(from, Math.min(frames, Math.floor(endSec * rate)));
  const len = to - from;
  if (len <= 0) throw Error('Slice has zero length');

  let peak = 0;
  const out = channels.map(ch => {
    const sub = ch.slice(from, to);
    for (let i = 0; i < sub.length; i++) {
      const a = Math.abs(sub[i]);
      if (a > peak) peak = a;
    }
    return sub;
  });

  if (normalize && peak > 1e-5) {
    const gain = Math.min(8, targetPeak / peak);
    for (const ch of out) {
      for (let i = 0; i < ch.length; i++) ch[i] = Math.max(-1, Math.min(1, ch[i] * gain));
    }
  }
  return out;
}

export function sliceToWav(channels, sampleRate, slice, options = {}) {
  const processed = normalizeSlice(channels, sampleRate, slice.start, slice.end, options);
  return wavFile(processed, sampleRate, 0, processed[0].length / sampleRate);
}

export function slotBudget(slices, doubleSlot = false) {
  const limit = doubleSlot ? SLOOP_DOUBLE_SLOT_SECONDS : SLOOP_SLOT_SECONDS;
  const totalSeconds = (slices || []).reduce((acc, s) => acc + Math.max(0, (s.end || 0) - (s.start || 0)), 0);
  const percent = Math.min(999, Math.round((totalSeconds / limit) * 100));
  return {
    totalSeconds: +totalSeconds.toFixed(2),
    limitSeconds: limit,
    percent,
    fits: totalSeconds <= limit + 0.005,
    slotName: doubleSlot ? 'USR3+4 (15.0s)' : 'USR1–4 (7.4s)'
  };
}

// Pure-JS CRC-32 + Uncompressed ZIP Archive Builder (zero dependencies)
const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
    t[i] = c >>> 0;
  }
  return t;
})();

export function crc32(bytes) {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

export function buildZip(files) {
  const enc = new TextEncoder();
  const localParts = [];
  const centralParts = [];
  let offset = 0;

  for (const file of files) {
    const nameBytes = enc.encode(file.name);
    const data = file.data instanceof Uint8Array ? file.data : new Uint8Array(file.data);
    const crc = crc32(data);
    const size = data.length;

    // Local file header (30 bytes + filename)
    const lh = new ArrayBuffer(30 + nameBytes.length);
    const lv = new DataView(lh);
    lv.setUint32(0, 0x04034b50, true);
    lv.setUint16(4, 20, true); // version needed
    lv.setUint16(6, 0, true);  // flags
    lv.setUint16(8, 0, true);  // compression: 0 (store)
    lv.setUint16(10, 0, true); // mod time
    lv.setUint16(12, 0, true); // mod date
    lv.setUint32(14, crc, true);
    lv.setUint32(18, size, true);
    lv.setUint32(22, size, true);
    lv.setUint16(26, nameBytes.length, true);
    lv.setUint16(28, 0, true);
    new Uint8Array(lh, 30).set(nameBytes);

    localParts.push(new Uint8Array(lh), data);

    // Central directory header (46 bytes + filename)
    const ch = new ArrayBuffer(46 + nameBytes.length);
    const cv = new DataView(ch);
    cv.setUint32(0, 0x02014b50, true);
    cv.setUint16(4, 20, true); // version made by
    cv.setUint16(6, 20, true); // version needed
    cv.setUint16(8, 0, true);
    cv.setUint16(10, 0, true);
    cv.setUint16(12, 0, true);
    cv.setUint16(14, 0, true);
    cv.setUint32(16, crc, true);
    cv.setUint32(20, size, true);
    cv.setUint32(24, size, true);
    cv.setUint16(28, nameBytes.length, true);
    cv.setUint16(30, 0, true);
    cv.setUint16(32, 0, true);
    cv.setUint16(34, 0, true);
    cv.setUint16(36, 0, true);
    cv.setUint32(38, 0, true);
    cv.setUint32(42, offset, true);
    new Uint8Array(ch, 46).set(nameBytes);

    centralParts.push(new Uint8Array(ch));
    offset += 30 + nameBytes.length + size;
  }

  const centralSize = centralParts.reduce((a, b) => a + b.length, 0);
  const eocd = new ArrayBuffer(22);
  const ev = new DataView(eocd);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(4, 0, true);
  ev.setUint16(6, 0, true);
  ev.setUint16(8, files.length, true);
  ev.setUint16(10, files.length, true);
  ev.setUint32(12, centralSize, true);
  ev.setUint32(16, offset, true);
  ev.setUint16(20, 0, true);

  const totalLen = offset + centralSize + 22;
  const out = new Uint8Array(totalLen);
  let pos = 0;
  for (const part of [...localParts, ...centralParts, new Uint8Array(eocd)]) {
    out.set(part, pos);
    pos += part.length;
  }
  return out;
}

export function buildSloopKitZip(channels, sampleRate, slices, { kitName = 'fm1-kit', normalize = true, doubleSlot = false } = {}) {
  if (!Array.isArray(slices) || !slices.length) throw Error('No slices to export');
  const safeKit = String(kitName || 'fm1-kit').replace(/[^a-zA-Z0-9_-]+/g, '-').slice(0, 48) || 'fm1-kit';
  const files = [];
  const manifestSlices = [];

  for (let i = 0; i < Math.min(16, slices.length); i++) {
    const s = slices[i];
    const num = String(i + 1).padStart(2, '0');
    const slug = (s.label || `pad-${num}`).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || `pad-${num}`;
    const filename = `${num}-${slug}.wav`;
    const wav = sliceToWav(channels, sampleRate, s, { normalize });
    files.push({ name: filename, data: wav });
    manifestSlices.push({
      pad: i + 1,
      label: s.label || `Pad ${i + 1}`,
      file: filename,
      start: s.start,
      end: s.end,
      duration: +(s.end - s.start).toFixed(4)
    });
  }

  const budget = slotBudget(slices, doubleSlot);
  const manifest = {
    schema: 'fm1-dock/sloop-kit/1',
    kitName: safeKit,
    sampleRate: Math.round(sampleRate),
    normalized: Boolean(normalize),
    budget,
    slices: manifestSlices
  };
  files.push({ name: 'kit.json', data: new TextEncoder().encode(JSON.stringify(manifest, null, 2)) });
  return buildZip(files);
}
