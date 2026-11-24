// DX7 Cartridge Parser, Algorithm Visualizer, Bank Assembler, and WebAudio Auditioning
// Formats supported: Yamaha DX7 32-voice Bank SysEx (4104 bytes or multiples such as 16416 bytes),
// 4096-byte raw packed bank, 163-byte single voice SysEx, and 155-byte raw VCED voice.

import {singleSysex, packedVoice, bankSysex} from './protocol.mjs';

export function unpackVoice(p) {
  if (p.length !== 128) throw Error('Packed voice must be 128 bytes');
  const v = [];
  for (let op = 0; op < 6; op++) {
    const a = p.slice(op * 17, op * 17 + 17);
    v.push(
      ...a.slice(0, 11),
      a[11] & 3,
      (a[11] >> 2) & 3,
      a[12] & 7,
      a[13] & 3,
      (a[13] >> 2) & 7,
      a[14],
      a[15] & 1,
      (a[15] >> 1) & 31,
      a[16],
      (a[12] >> 3) & 15
    );
  }
  v.push(
    ...p.slice(102, 110),
    p[110] & 31,
    p[111] & 7,
    (p[111] >> 3) & 1,
    ...p.slice(112, 116),
    p[116] & 1,
    (p[116] >> 1) & 7,
    (p[116] >> 4) & 7,
    p[117],
    ...p.slice(118, 128)
  );
  return v;
}

export const DX7_ALGORITHMS = [
  { id: 1, carriers: [1, 3], mods: { 1: [2], 3: [4], 4: [5], 5: [6] }, feedback: 6 },
  { id: 2, carriers: [1, 3], mods: { 1: [2], 3: [4], 4: [5], 5: [6] }, feedback: 2 },
  { id: 3, carriers: [1, 4], mods: { 1: [2], 2: [3], 4: [5], 5: [6] }, feedback: 6 },
  { id: 4, carriers: [1, 4], mods: { 1: [2], 2: [3], 4: [5, 6] }, feedback: 6 },
  { id: 5, carriers: [1, 3, 5], mods: { 1: [2], 3: [4], 5: [6] }, feedback: 6 },
  { id: 6, carriers: [1, 3, 5], mods: { 1: [2], 3: [4], 5: [6] }, feedback: 5 },
  { id: 7, carriers: [1, 3], mods: { 1: [2], 3: [4, 5], 5: [6] }, feedback: 6 },
  { id: 8, carriers: [1, 3], mods: { 1: [2], 3: [4], 4: [5], 5: [6] }, feedback: 4 },
  { id: 9, carriers: [1, 3], mods: { 1: [2], 3: [4, 5], 4: [6] }, feedback: 2 },
  { id: 10, carriers: [1, 3], mods: { 1: [2], 2: [3], 3: [4, 5, 6] }, feedback: 3 },
  { id: 11, carriers: [1, 3], mods: { 1: [2], 3: [4, 5, 6] }, feedback: 6 },
  { id: 12, carriers: [1, 3], mods: { 1: [2], 3: [4, 5, 6] }, feedback: 2 },
  { id: 13, carriers: [1, 3], mods: { 1: [2], 2: [6], 3: [4, 5] }, feedback: 6 },
  { id: 14, carriers: [1, 3], mods: { 1: [2], 2: [6], 3: [4], 4: [5] }, feedback: 6 },
  { id: 15, carriers: [1, 3], mods: { 1: [2], 2: [6], 3: [4], 4: [5] }, feedback: 2 },
  { id: 16, carriers: [1], mods: { 1: [2], 2: [3], 3: [4], 4: [5], 5: [6] }, feedback: 6 },
  { id: 17, carriers: [1], mods: { 1: [2], 2: [3], 3: [4], 4: [5], 5: [6] }, feedback: 2 },
  { id: 18, carriers: [1], mods: { 1: [2], 2: [3], 3: [4], 4: [5], 5: [6] }, feedback: 3 },
  { id: 19, carriers: [1, 4, 5], mods: { 1: [2], 2: [3], 4: [6], 5: [6] }, feedback: 6 },
  { id: 20, carriers: [1, 2, 4], mods: { 1: [3], 2: [3], 4: [5], 5: [6] }, feedback: 3 },
  { id: 21, carriers: [1, 2, 4], mods: { 1: [3], 2: [3], 4: [5], 5: [6] }, feedback: 6 },
  { id: 22, carriers: [1, 2, 4, 5], mods: { 1: [3], 2: [3], 4: [6], 5: [6] }, feedback: 6 },
  { id: 23, carriers: [1, 2, 4], mods: { 1: [3], 4: [5], 5: [6] }, feedback: 6 },
  { id: 24, carriers: [1, 2, 4], mods: { 1: [3], 4: [5], 5: [6] }, feedback: 6 },
  { id: 25, carriers: [1, 2, 4], mods: { 1: [3], 4: [5], 5: [6] }, feedback: 6 },
  { id: 26, carriers: [1, 2, 4], mods: { 1: [3], 2: [5], 4: [6] }, feedback: 6 },
  { id: 27, carriers: [1, 2, 4], mods: { 1: [3], 2: [5], 4: [6] }, feedback: 3 },
  { id: 28, carriers: [1, 3, 4, 5], mods: { 1: [2], 5: [6] }, feedback: 6 },
  { id: 29, carriers: [1, 2, 3, 4, 5], mods: { 5: [6] }, feedback: 6 },
  { id: 30, carriers: [1, 2, 3, 4, 5], mods: { 5: [6] }, feedback: 5 },
  { id: 31, carriers: [1, 2, 3, 4, 5], mods: { 4: [6], 5: [6] }, feedback: 6 },
  { id: 32, carriers: [1, 2, 3, 4, 5, 6], mods: {}, feedback: 6 }
];

export function parseCartridge(raw) {
  const bytes = raw instanceof Uint8Array ? raw : new Uint8Array(raw);
  const voices = [];

  // Case 1: 4104-byte banks (or multi-bank dumps such as 16416 bytes)
  if (bytes.length >= 4104 && bytes.length % 4104 === 0) {
    const bankCount = bytes.length / 4104;
    for (let b = 0; b < bankCount; b++) {
      const bankBytes = bytes.slice(b * 4104, (b + 1) * 4104);
      if (bankBytes[0] !== 240 || bankBytes[1] !== 67 || bankBytes[3] !== 9 || bankBytes[4] !== 32 || bankBytes[5] !== 0 || bankBytes[4103] !== 247) {
        throw Error(`Invalid Yamaha DX7 bank header at bank ${b + 1}`);
      }
      const data = bankBytes.slice(6, 6 + 4096);
      for (let i = 0; i < 32; i++) {
        const packed = Array.from(data.slice(i * 128, (i + 1) * 128));
        const voice = unpackVoice(packed);
        const name = String.fromCharCode(...voice.slice(145, 155)).replace(/[^\x20-\x7e]/g, ' ').trim() || `Voice ${b * 32 + i + 1}`;
        voices.push({
          index: b * 32 + i,
          bankIndex: b,
          bankLabel: String.fromCharCode(65 + b),
          voiceInBank: i + 1,
          name,
          algorithm: voice[134] + 1,
          feedback: voice[135],
          voice,
          packed
        });
      }
    }
  } else if (bytes.length === 163 && bytes[0] === 240 && bytes[1] === 67 && bytes[162] === 247) {
    // Single-voice SysEx dump
    const voice = Array.from(bytes.slice(6, 6 + 155));
    const name = String.fromCharCode(...voice.slice(145, 155)).replace(/[^\x20-\x7e]/g, ' ').trim() || 'Single Voice';
    voices.push({ index: 0, bankIndex: 0, bankLabel: 'A', voiceInBank: 1, name, algorithm: voice[134] + 1, feedback: voice[135], voice, packed: packedVoice(voice) });
  } else if (bytes.length === 4096) {
    // Raw 32 packed voices without header/footer
    for (let i = 0; i < 32; i++) {
      const packed = Array.from(bytes.slice(i * 128, (i + 1) * 128));
      const voice = unpackVoice(packed);
      const name = String.fromCharCode(...voice.slice(145, 155)).replace(/[^\x20-\x7e]/g, ' ').trim() || `Voice ${i + 1}`;
      voices.push({ index: i, bankIndex: 0, bankLabel: 'A', voiceInBank: i + 1, name, algorithm: voice[134] + 1, feedback: voice[135], voice, packed });
    }
  } else if (bytes.length === 155) {
    // Raw single unpacked voice
    const voice = Array.from(bytes);
    const name = String.fromCharCode(...voice.slice(145, 155)).replace(/[^\x20-\x7e]/g, ' ').trim() || 'Raw Voice';
    voices.push({ index: 0, bankIndex: 0, bankLabel: 'A', voiceInBank: 1, name, algorithm: voice[134] + 1, feedback: voice[135], voice, packed: packedVoice(voice) });
  } else {
    throw Error(`Unrecognized DX7 format: file size is ${bytes.length} bytes (expected 4,104, 16,416, 4,096, 163, or 155 bytes)`);
  }
  return voices;
}

export function voiceParameters(voice) {
  if (!Array.isArray(voice) || voice.length !== 155) throw Error('Expected 155-byte DX7 voice');
  const algNum = voice[134] + 1;
  const algDef = DX7_ALGORITHMS.find(a => a.id === algNum) || DX7_ALGORITHMS[0];
  const carriers = new Set(algDef.carriers);

  // DX7 stored operators in reverse order: OP6 (0..20), OP5 (21..41), OP4 (42..62), OP3 (63..83), OP2 (84..104), OP1 (105..125)
  const operators = [];
  for (let opIdx = 0; opIdx < 6; opIdx++) {
    const opNumber = 6 - opIdx; // 6 down to 1
    const a = voice.slice(opIdx * 21, opIdx * 21 + 21);
    const coarse = a[18];
    const fine = a[19];
    const mode = a[17] & 1; // 0 = ratio, 1 = fixed Hz
    const detune = a[14] - 7; // -7 to +7
    const outputLevel = a[16]; // 0..99

    let ratio = 1;
    if (mode === 0) {
      const baseCoarse = coarse === 0 ? 0.5 : coarse;
      ratio = +(baseCoarse * (1 + fine / 100)).toFixed(3);
    } else {
      // Fixed frequency mode
      ratio = coarse * 100 + fine; // Hz approximation
    }

    operators.push({
      number: opNumber,
      isCarrier: carriers.has(opNumber),
      outputLevel,
      mode,
      coarse,
      fine,
      ratio,
      detune,
      egRates: a.slice(0, 4),
      egLevels: a.slice(4, 8),
      breakpoint: a[8],
      leftDepth: a[9],
      rightDepth: a[10],
      leftCurve: a[11],
      rightCurve: a[12],
      rateScaling: a[13],
      velocitySens: a[20] & 7,
      ampModSens: (a[20] >> 3) & 3
    });
  }

  // Sort operators 1 to 6 for standard display
  operators.sort((a, b) => a.number - b.number);

  return {
    name: String.fromCharCode(...voice.slice(145, 155)).replace(/[^\x20-\x7e]/g, ' ').trim(),
    algorithm: algNum,
    feedback: voice[135],
    oscSync: voice[136],
    lfo: {
      speed: voice[137],
      delay: voice[138],
      pitchModDepth: voice[139],
      ampModDepth: voice[140],
      sync: voice[141],
      wave: voice[142],
      pitchModSens: voice[143]
    },
    pitchEg: {
      rates: voice.slice(126, 130),
      levels: voice.slice(130, 134)
    },
    transpose: voice[144],
    operators,
    carriers: algDef.carriers,
    feedbackOp: algDef.feedback
  };
}

export function renderAlgorithmSvg(algNumber, feedback = 0) {
  const algDef = DX7_ALGORITHMS.find(a => a.id === algNumber) || DX7_ALGORITHMS[0];
  const carriers = new Set(algDef.carriers);
  const fbOp = algDef.feedback;

  // Render a clean SVG grid showing all 6 operators
  // Operators 1..6 arranged with carriers at bottom and modulators on top
  const w = 240, h = 140;
  let svg = `<svg viewBox="0 0 ${w} ${h}" width="100%" height="${h}" xmlns="http://www.w3.org/2000/svg" class="dx7-alg-svg">`;
  svg += `<rect width="${w}" height="${h}" fill="transparent"/>`;

  // Draw an audio bus line at the bottom
  svg += `<line x1="20" y1="125" x2="220" y2="125" stroke="var(--accent, #e5a93c)" stroke-width="2" stroke-dasharray="3 3"/>`;
  svg += `<text x="120" y="137" fill="var(--subtle, #888)" font-size="9" text-anchor="middle" font-family="monospace">AUDIO OUT</text>`;

  // Pre-determined vertical layers for operators:
  // Layer 0: Carriers (y = 85)
  // Layer 1: Modulators tier 1 (y = 45)
  // Layer 2: Modulators tier 2 (y = 12)
  const pos = {};
  const carrierCount = algDef.carriers.length;
  algDef.carriers.forEach((op, idx) => {
    const spacing = 180 / (carrierCount + 1);
    pos[op] = { x: 30 + (idx + 1) * spacing, y: 88, layer: 0 };
  });

  // Position remaining operators based on mod routing
  for (let layer = 1; layer <= 3; layer++) {
    for (let op = 1; op <= 6; op++) {
      if (pos[op]) continue;
      // Find what this op modulates
      for (const [targetOp, srcList] of Object.entries(algDef.mods)) {
        if (srcList.includes(op) && pos[targetOp]) {
          const target = pos[targetOp];
          pos[op] = {
            x: target.x + (srcList.length > 1 ? (srcList.indexOf(op) - (srcList.length - 1) / 2) * 26 : 0),
            y: Math.max(12, target.y - 36),
            layer
          };
          break;
        }
      }
    }
  }

  // Fallback positioning for any unplaced ops (e.g. parallel sources)
  for (let op = 1; op <= 6; op++) {
    if (!pos[op]) {
      pos[op] = { x: 30 + op * 28, y: 20, layer: 2 };
    }
  }

  // Draw connections (arrows from modulators down to targets)
  for (const [targetOp, srcList] of Object.entries(algDef.mods)) {
    const t = pos[targetOp];
    if (!t) continue;
    for (const src of srcList) {
      const s = pos[src];
      if (!s) continue;
      svg += `<line x1="${s.x}" y1="${s.y + 12}" x2="${t.x}" y2="${t.y - 12}" stroke="var(--border, #666)" stroke-width="1.5" marker-end="url(#arrow)"/>`;
    }
  }

  // Draw carrier lines down to audio bus
  for (const c of algDef.carriers) {
    const p = pos[c];
    svg += `<line x1="${p.x}" y1="${p.y + 12}" x2="${p.x}" y2="125" stroke="var(--accent, #e5a93c)" stroke-width="1.5"/>`;
  }

  // Draw operator boxes
  for (let op = 1; op <= 6; op++) {
    const p = pos[op];
    const isCarrier = carriers.has(op);
    const isFb = op === fbOp;
    const boxFill = isCarrier ? 'var(--accent-glow, #3b2c14)' : 'var(--panel-bg, #222)';
    const stroke = isCarrier ? 'var(--accent, #e5a93c)' : 'var(--border, #555)';
    const textColor = isCarrier ? 'var(--accent, #e5a93c)' : 'var(--fg, #eee)';

    svg += `<rect x="${p.x - 11}" y="${p.y - 11}" width="22" height="22" rx="3" fill="${boxFill}" stroke="${stroke}" stroke-width="1.5"/>`;
    svg += `<text x="${p.x}" y="${p.y + 4}" fill="${textColor}" font-size="10" font-weight="bold" text-anchor="middle" font-family="monospace">${op}</text>`;

    if (isFb) {
      // Small feedback loop indicator
      svg += `<path d="M ${p.x + 11} ${p.y - 4} C ${p.x + 20} ${p.y - 14}, ${p.x + 4} ${p.y - 20}, ${p.x - 2} ${p.y - 12}" fill="none" stroke="var(--info, #4a9eff)" stroke-width="1.5"/>`;
      svg += `<circle cx="${p.x - 2}" cy="${p.y - 12}" r="1.5" fill="var(--info, #4a9eff)"/>`;
    }
  }

  svg += `</svg>`;
  return svg;
}

export function buildCartridgeSysex(voices) {
  if (!Array.isArray(voices) || voices.length !== 32) {
    throw Error('A cartridge bank requires exactly 32 voices');
  }
  const cleanVoices = voices.map(v => Array.isArray(v) ? v : v.voice);
  const data = cleanVoices.flatMap(packedVoice);
  const checksum = (-data.reduce((a, b) => a + b, 0)) & 127;
  return new Uint8Array([240, 67, 0, 9, 32, 0, ...data, checksum, 247]);
}

// WebAudio FM Audition Synthesizer
export function playDx7Audition(audioCtx, voice, midiNote = 60, duration = 1.2) {
  if (!audioCtx) return null;
  const params = voiceParameters(voice);
  const baseFreq = 440 * Math.pow(2, (midiNote - 69) / 12);
  const now = audioCtx.currentTime;

  const master = audioCtx.createGain();
  master.gain.setValueAtTime(0.001, now);
  master.gain.linearRampToValueAtTime(0.25, now + 0.02);
  master.gain.exponentialRampToValueAtTime(0.0001, now + duration);
  master.connect(audioCtx.destination);

  const ops = {};
  const opGains = {};

  // Create oscillators and gain nodes for all 6 operators
  for (const op of params.operators) {
    const osc = audioCtx.createOscillator();
    const gain = audioCtx.createGain();
    osc.type = 'sine';

    let freq = baseFreq * op.ratio;
    if (op.detune !== 0) freq += op.detune * 0.4;
    osc.frequency.setValueAtTime(Math.max(10, freq), now);

    // Envelope scaling from 0..99 levels to gain
    const levelGain = (op.outputLevel / 99) * (op.isCarrier ? 1.0 : 400.0);
    const r1Time = Math.max(0.005, (99 - op.egRates[0]) / 99 * 0.4);
    const l1Gain = (op.egLevels[0] / 99) * levelGain;

    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(Math.max(0.001, l1Gain), now + r1Time);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);

    osc.connect(gain);
    ops[op.number] = osc;
    opGains[op.number] = gain;
  }

  // Connect modulation according to algorithm
  const algDef = DX7_ALGORITHMS.find(a => a.id === params.algorithm) || DX7_ALGORITHMS[0];
  for (const [targetOp, srcList] of Object.entries(algDef.mods)) {
    const targetOsc = ops[targetOp];
    if (!targetOsc) continue;
    for (const src of srcList) {
      const srcGain = opGains[src];
      if (srcGain) srcGain.connect(targetOsc.frequency);
    }
  }

  // Connect carriers to master
  for (const c of algDef.carriers) {
    const cGain = opGains[c];
    if (cGain) cGain.connect(master);
  }

  // Start & stop oscillators
  for (let i = 1; i <= 6; i++) {
    ops[i].start(now);
    ops[i].stop(now + duration + 0.05);
  }

  return {
    stop: () => {
      try {
        master.gain.setValueAtTime(0.0001, audioCtx.currentTime);
      } catch {}
    }
  };
}
