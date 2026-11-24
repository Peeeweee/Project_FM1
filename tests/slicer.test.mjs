import {test} from 'node:test';
import assert from 'node:assert/strict';
import {
  findZeroCrossing,
  detectTransients,
  sliceEqual,
  normalizeSlice,
  sliceToWav,
  slotBudget,
  crc32,
  buildZip,
  buildSloopKitZip,
  SLOOP_SLOT_SECONDS,
  SLOOP_DOUBLE_SLOT_SECONDS
} from '../web/slicer-core.mjs';

test('findZeroCrossing snaps to nearest sign change to prevent clicks', () => {
  const buf = new Float32Array([-0.5, -0.3, -0.1, 0.2, 0.5, 0.8, 0.4, -0.2]);
  // Nearest zero crossing to index 1 is index 3 (-0.1 -> 0.2)
  assert.equal(findZeroCrossing(buf, 1, 10), 3);
  // Nearest zero crossing to index 6 is index 7 (0.4 -> -0.2)
  assert.equal(findZeroCrossing(buf, 6, 10), 7);
});

test('detectTransients locates distinct drum hits in synthetic audio', () => {
  const rate = 16000;
  const totalSec = 2.0;
  const samples = new Float32Array(rate * totalSec);
  // Synthesize 4 crisp hits at 0.2s, 0.7s, 1.2s, 1.7s
  const hitTimes = [0.2, 0.7, 1.2, 1.7];
  for (const t0 of hitTimes) {
    const startIdx = Math.floor(t0 * rate);
    for (let i = 0; i < 1600; i++) {
      const env = Math.exp(-i / 300);
      samples[startIdx + i] = Math.sin(2 * Math.PI * 120 * (i / rate)) * env * 0.9;
    }
  }
  const slices = detectTransients(samples, rate, { maxSlices: 16, sensitivity: 0.6, minGapMs: 100 });
  assert.equal(slices.length, 4);
  for (let i = 0; i < 4; i++) {
    assert.ok(Math.abs(slices[i].start - hitTimes[i]) < 0.03, `Expected hit ${i} near ${hitTimes[i]}s, got ${slices[i].start}s`);
  }
  assert.equal(slices[0].label, 'Kick');
  assert.equal(slices[2].label, 'Snare');
});

test('sliceEqual creates exact pad counts with zero-crossing snapping', () => {
  const rate = 8000;
  const samples = new Float32Array(rate * 4);
  for (let i = 0; i < samples.length; i++) samples[i] = Math.sin(2 * Math.PI * 100 * (i / rate));
  const slices = sliceEqual(4.0, 16, samples, rate);
  assert.equal(slices.length, 16);
  assert.equal(slices[0].start, 0);
  assert.equal(slices[15].end, 4.0);
  assert.equal(slices[15].label, 'Cowbell');
});

test('normalizeSlice scales quiet audio to target peak without mutating source', () => {
  const rate = 8000;
  const src = new Float32Array(rate);
  src.fill(0.1);
  const out = normalizeSlice([src], rate, 0, 0.5, { normalize: true, targetPeak: 0.9 });
  assert.equal(out[0].length, 4000);
  assert.ok(Math.abs(out[0][0] - 0.8) < 1e-5); // clamped by max gain 8x: 0.1 * 8 = 0.8
  assert.ok(Math.abs(src[0] - 0.1) < 1e-6); // original untouched
});

test('slotBudget accurately checks single (7.4s) and double (15.0s) SLOOP slots', () => {
  const slices = [{ start: 0, end: 4.0 }, { start: 4.0, end: 8.5 }];
  const single = slotBudget(slices, false);
  assert.equal(single.totalSeconds, 8.5);
  assert.equal(single.limitSeconds, SLOOP_SLOT_SECONDS);
  assert.equal(single.fits, false);

  const dbl = slotBudget(slices, true);
  assert.equal(dbl.limitSeconds, SLOOP_DOUBLE_SLOT_SECONDS);
  assert.equal(dbl.fits, true);
});

test('crc32 matches standard IEEE 802.3 checksum for "123456789"', () => {
  const bytes = new TextEncoder().encode('123456789');
  assert.equal(crc32(bytes), 0xcbf43926);
});

test('buildSloopKitZip creates valid ZIP archive with WAV slices and kit.json manifest', () => {
  const rate = 8000;
  const ch = new Float32Array(rate);
  for (let i = 0; i < ch.length; i++) ch[i] = Math.sin(i * 0.1) * 0.5;
  const slices = sliceEqual(1.0, 4, ch, rate);
  const zip = buildSloopKitZip([ch], rate, slices, { kitName: 'Test Kit', normalize: true, doubleSlot: false });

  // Verify ZIP local file header signature (PK\x03\x04) and EOCD signature (PK\x05\x06)
  const v = new DataView(zip.buffer, zip.byteOffset, zip.byteLength);
  assert.equal(v.getUint32(0, true), 0x04034b50);
  assert.equal(v.getUint32(zip.length - 22, true), 0x06054b50);
  // Total entries = 4 WAV pads + 1 kit.json = 5
  assert.equal(v.getUint16(zip.length - 12, true), 5);
  const ascii = new TextDecoder('latin1').decode(zip);
  assert.match(ascii, /01-kick\.wav/);
  assert.match(ascii, /04-clap\.wav/);
  assert.match(ascii, /kit\.json/);
  assert.match(ascii, /fm1-dock\/sloop-kit\/1/);
});

test('sliceToWav produces valid RIFF/WAVE header for individual pad', () => {
  const rate = 8000;
  const ch = new Float32Array(rate).fill(0.25);
  const wav = sliceToWav([ch], rate, { start: 0, end: 0.25 }, { normalize: true });
  assert.equal(new TextDecoder().decode(wav.slice(0, 4)), 'RIFF');
  assert.equal(new TextDecoder().decode(wav.slice(8, 12)), 'WAVE');
  assert.equal(wav.length, 44 + 2000 * 2);
});
