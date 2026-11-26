import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

test('index.html exposes 6 sculptural Home cards, Hardware Quick-Start Dock, and Command Dialog', () => {
  const html = fs.readFileSync('web/index.html', 'utf8');
  const jumps = [...html.matchAll(/data-jump="([^"]+)"/g)].map(m => m[1]);
  assert.deepEqual(jumps, ['studio-midi', 'studio-audio', 'backup-dx7', 'vault', 'forge', 'backup-qc']);
  assert.match(html, /class="hardware-dock"/);
  assert.match(html, /<em class="dock-badge">01<\/em>/);
  assert.match(html, /<em class="dock-badge">02<\/em>/);
  assert.match(html, /<em class="dock-badge">03<\/em>/);
  assert.match(html, /id="command-dialog"/);
  assert.match(html, /id="quick-jump-open"/);
});

test('Sounds & Care (#backup) uses 4 segmented sub-tabs and preserves all backup DOM IDs', () => {
  const html = fs.readFileSync('web/index.html', 'utf8');
  const tabs = [...html.matchAll(/data-backup-tab="([^"]+)"/g)].map(m => m[1]);
  assert.deepEqual(tabs, ['dx7', 'backups', 'qc', 'swap']);
  for (const requiredId of [
    'dx7-librarian-root', 'diagnostics-root', 'recovery-build', 'recovery-save',
    'recovery-download', 'device-detail', 'channel', 'current', 'all',
    'switch-ok', 'progress', 'legacy-backups', 'backups', 'target', 'preflight', 'handoff'
  ]) {
    assert.ok(html.includes(`id="${requiredId}"`), `Missing required element #${requiredId}`);
  }
});

test('CSS rules prevent specificity collisions on dock badges, checkboxes, and dark-mode tabs', () => {
  const styleCss = fs.readFileSync('web/style.css', 'utf8');
  const studioCss = fs.readFileSync('web/studio.css', 'utf8');
  assert.ok(!styleCss.includes('.onboard-step span'), 'Unscoped .onboard-step span must not exist');
  assert.match(styleCss, /\.dock-badge\{[^}]*display:inline-flex/);
  assert.match(styleCss, /\.segmented-tabs button/);
  assert.match(studioCss, /\.studio-groove-bar label:not\(\.check\)/);
  assert.match(studioCss, /\.studio-groove-bar input\[type=checkbox\]/);
});

test('Studio exposes collapsible Live Keys drawer, DAW export bar, and Audio sub-tabs', () => {
  const studioJs = fs.readFileSync('web/studio.js', 'utf8');
  assert.match(studioJs, /class="studio-keys-drawer"/);
  assert.match(studioJs, /class="studio-daw-bar"/);
  assert.match(studioJs, /id="studio-sub-slicer"/);
  assert.match(studioJs, /id="studio-sub-trim"/);
});
