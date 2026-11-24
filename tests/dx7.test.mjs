import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {unpackVoice, parseCartridge, voiceParameters, renderAlgorithmSvg, buildCartridgeSysex, DX7_ALGORITHMS} from '../web/dx7.mjs';
import {packedVoice, singleSysex} from '../web/protocol.mjs';

test('unpackVoice and packedVoice are an exact lossless roundtrip', () => {
  const voice = Array(155).fill(0);
  for (let i = 0; i < 155; i++) {
    // Fill with bounded valid DX7 values
    if (i >= 145) voice[i] = 65 + (i % 26); // Name chars
    else if (i === 134) voice[i] = 4; // Alg 5
    else if (i === 135) voice[i] = 6; // Feedback
    else voice[i] = (i * 17 + 3) % 100;
  }
  const packed = packedVoice(voice);
  assert.equal(packed.length, 128);
  const unpacked = unpackVoice(packed);
  assert.equal(unpacked.length, 155);
  const repacked = packedVoice(unpacked);
  assert.deepEqual(repacked, packed);
});

test('parseCartridge parses real 128-voice legacy backup file', () => {
  const buf = fs.readFileSync('data/legacy-backups/fm1-backup-2026-11-02.syx');
  const voices = parseCartridge(buf);
  assert.equal(voices.length, 128);
  assert.equal(voices[0].name, 'PIANO 1');
  assert.equal(voices[0].algorithm, 5);
  assert.equal(voices[0].feedback, 6);
  assert.equal(voices[0].bankLabel, 'A');
  assert.equal(voices[32].bankLabel, 'B');
  assert.equal(voices[64].bankLabel, 'C');
  assert.equal(voices[96].bankLabel, 'D');
  assert.equal(voices[127].name, 'WHAT IF');
});

test('parseCartridge parses 32-voice single bank and single-voice SysEx', () => {
  const buf = fs.readFileSync('data/legacy-backups/fm1-backup-2026-11-02.syx');
  const bank1 = buf.subarray(0, 4104);
  const voices = parseCartridge(bank1);
  assert.equal(voices.length, 32);
  assert.equal(voices[0].name, 'PIANO 1');
  assert.equal(voices[31].name, 'SYN PAD 8');

  // Single voice SysEx
  const single = singleSysex(voices[0].voice);
  const parsedSingle = parseCartridge(single);
  assert.equal(parsedSingle.length, 1);
  assert.equal(parsedSingle[0].name, 'PIANO 1');
  assert.equal(parsedSingle[0].algorithm, 5);
});

test('parseCartridge rejects corrupted files and invalid headers', () => {
  assert.throws(() => parseCartridge(new Uint8Array(100)), /Unrecognized DX7 format/);
  const badBank = new Uint8Array(4104);
  assert.throws(() => parseCartridge(badBank), /Invalid Yamaha DX7 bank header/);
});

test('voiceParameters parses all 6 operators and envelopes', () => {
  const buf = fs.readFileSync('data/legacy-backups/fm1-backup-2026-11-02.syx');
  const voices = parseCartridge(buf);
  const params = voiceParameters(voices[0].voice);
  assert.equal(params.name, 'PIANO 1');
  assert.equal(params.algorithm, 5);
  assert.equal(params.feedback, 6);
  assert.equal(params.operators.length, 6);
  assert.equal(params.carriers.length, 3); // Alg 5 has carriers [1, 3, 5]
  assert.deepEqual(params.carriers, [1, 3, 5]);

  // Check operator 1 (carrier)
  const op1 = params.operators.find(o => o.number === 1);
  assert.equal(op1.isCarrier, true);
  assert.equal(op1.outputLevel, 99);

  // Check operator 6 (feedback modulator)
  const op6 = params.operators.find(o => o.number === 6);
  assert.equal(op6.isCarrier, false);
  assert.equal(params.feedbackOp, 6);
});

test('renderAlgorithmSvg outputs valid SVG with audio bus and operators', () => {
  const svg = renderAlgorithmSvg(5, 6);
  assert.match(svg, /<svg/);
  assert.match(svg, /<\/svg>/);
  assert.match(svg, /AUDIO OUT/);
  assert.match(svg, />1<\/text>/);
  assert.match(svg, />6<\/text>/);
});

test('buildCartridgeSysex builds valid 4104-byte Yamaha bank', () => {
  const buf = fs.readFileSync('data/legacy-backups/fm1-backup-2026-11-02.syx');
  const voices = parseCartridge(buf).slice(0, 32);
  const sysex = buildCartridgeSysex(voices);
  assert.equal(sysex.length, 4104);
  assert.equal(sysex[0], 240);
  assert.equal(sysex[1], 67);
  assert.equal(sysex[3], 9);
  assert.equal(sysex[4], 32);
  assert.equal(sysex[4103], 247);

  // Re-parse the built cartridge to verify full integrity
  const reloaded = parseCartridge(sysex);
  assert.equal(reloaded.length, 32);
  assert.equal(reloaded[0].name, 'PIANO 1');
  assert.equal(reloaded[31].name, 'SYN PAD 8');
});

test('all 32 DX7 algorithms have defined carriers and feedback ops', () => {
  assert.equal(DX7_ALGORITHMS.length, 32);
  for (const alg of DX7_ALGORITHMS) {
    assert.ok(alg.carriers.length >= 1 && alg.carriers.length <= 6);
    assert.ok(alg.feedback >= 1 && alg.feedback <= 6);
  }
});
