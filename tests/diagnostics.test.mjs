import {test} from 'node:test';
import assert from 'node:assert/strict';
import {FM1_KEYS, FM1_KEY_START, FM1_KEY_COUNT, HardwareQcSession, RESCUE_SYMPTOMS, rescuePlan} from '../web/diagnostics-core.mjs';

test('FM1_KEYS defines exact 27-key silicone matrix from C3 (48) to D5 (74)', () => {
  assert.equal(FM1_KEYS.length, 27);
  assert.equal(FM1_KEYS[0].pitch, 48);
  assert.equal(FM1_KEYS[0].label, 'C3');
  assert.equal(FM1_KEYS[26].pitch, 74);
  assert.equal(FM1_KEYS[26].label, 'D5');
  assert.equal(FM1_KEYS.filter(k => !k.isBlack).length, 16);
  assert.equal(FM1_KEYS.filter(k => k.isBlack).length, 11);
});

test('HardwareQcSession tracks 27-key coverage, velocities, and stuck keys', () => {
  const qc = new HardwareQcSession();
  // Press and release all 27 keys
  for (let p = FM1_KEY_START; p < FM1_KEY_START + FM1_KEY_COUNT; p++) {
    qc.ingestMidi([0x90, p, 95], 1000);
    qc.ingestMidi([0x80, p, 0], 1100);
  }
  const s = qc.summary(1200);
  assert.equal(s.keysTested, 27);
  assert.equal(s.stuckNotes.length, 0);
  assert.equal(s.healthStatus, 'all-keys-verified');

  // Simulate a stuck key (held > 10s without Note Off)
  qc.ingestMidi([0x90, 60, 120], 2000);
  const stuckSummary = qc.summary(15000);
  assert.deepEqual(stuckSummary.stuckNotes, [60]);
  assert.equal(stuckSummary.healthStatus, 'warning-stuck-keys');
});

test('HardwareQcSession tracks CC sweep ranges and detects encoder jumps', () => {
  const qc = new HardwareQcSession();
  for (const val of [0, 32, 64, 96, 127]) {
    qc.ingestMidi([0xb0, 74, val], 1000);
  }
  // Noisy encoder jumping wildly
  for (const val of [10, 80, 15, 90, 20]) {
    qc.ingestMidi([0xb0, 71, val], 1000);
  }
  const s = qc.summary(1500);
  const cc74 = s.ccStats.find(c => c.cc === 74);
  const cc71 = s.ccStats.find(c => c.cc === 71);
  assert.equal(cc74.fullSweep, true);
  assert.equal(cc74.noisy, false);
  assert.equal(cc71.noisy, true);
});

test('HardwareQcSession grades USB MIDI handshake latency accurately', () => {
  const qc = new HardwareQcSession();
  assert.equal(qc.latencyGrade(), 'untested');
  qc.recordHandshake(14.2, { model: 'FM-1', version: 900, reported: 'FM-1_900' });
  assert.equal(qc.latencyGrade(), 'excellent');
  qc.recordHandshake(85.0);
  assert.equal(qc.latencyGrade(), 'normal');
  qc.recordHandshake(220.5);
  assert.equal(qc.latencyGrade(), 'slow');
  assert.equal(qc.summary().healthStatus, 'warning-slow-usb');
});

test('rescuePlan provides structured steps, warnings, and links for all 5 symptoms', () => {
  assert.equal(RESCUE_SYMPTOMS.length, 5);
  for (const sym of RESCUE_SYMPTOMS) {
    const plan = rescuePlan(sym.id, 'sloop');
    assert.ok(plan.title.length > 5);
    assert.ok(plan.warning.length > 10);
    assert.ok(plan.steps.length >= 3);
    assert.ok(plan.links.length >= 1);
  }
  // Black screen on SLOOP explicitly mentions OCT- rescue
  const sloopBlack = rescuePlan('black-screen', 'sloop');
  assert.match(sloopBlack.steps.join(' '), /OCT−/);
  assert.throws(() => rescuePlan('nonexistent'), /Unknown rescue symptom/);
});
