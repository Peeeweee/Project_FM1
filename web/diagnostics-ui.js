// Interactive Hardware QC Tester & Guided Rescue/Unbrick Wizard UI
import {FM1_KEYS, HardwareQcSession, RESCUE_SYMPTOMS, rescuePlan} from './diagnostics-core.mjs';
import {frame, identity} from './protocol.mjs';

export function initDiagnostics({ container, getInput, getOutput, isBusy, notice }) {
  if (!container) return null;

  const session = new HardwareQcSession();
  let boundInput = null;
  let activeTab = 'qc';

  container.innerHTML = `
    <article class="diag-card">
      <div class="section-title">
        <div>
          <p class="eyebrow">HARDWARE DIAGNOSTICS & SAFETY</p>
          <h2>Hardware QC Tester & Rescue Wizard</h2>
        </div>
      </div>
      <p class="subtle">Verify all 27 silicone keys, velocity response, rotary encoders, and USB MIDI latency—or follow guided recovery steps if a flash or USB connection goes wrong.</p>

      <div class="diag-tabs" role="tablist" aria-label="Diagnostics mode">
        <button id="diag-tab-qc" class="diag-tab active" role="tab" aria-selected="true">Hardware QC Tester</button>
        <button id="diag-tab-rescue" class="diag-tab" role="tab" aria-selected="false">Rescue & Unbrick Wizard</button>
      </div>

      <div id="diag-panel-qc" role="tabpanel" aria-labelledby="diag-tab-qc">
        <div class="diag-stats-bar">
          <button id="diag-ping" class="primary" type="button">Ping USB Identity & Latency</button>
          <button id="diag-reset" class="button" type="button">Reset QC</button>
          <button id="diag-export" class="button" type="button">Download QC Report (.json)</button>
          <span id="diag-key-pill" class="diag-pill">Keys: 0 / 27 verified</span>
          <span id="diag-latency-pill" class="diag-pill">Latency: untested</span>
        </div>

        <p id="diag-status" class="subtle">Connect your FM-1 and press each of the 27 keys (C3–D5) and turn knobs to verify hardware health.</p>

        <strong style="font-size:0.85rem;">27-Key Silicone Matrix (C3–D5):</strong>
        <div id="diag-keys" class="diag-keys-grid"></div>

        <strong style="font-size:0.85rem;">Rotary Encoders & MIDI CC Monitor:</strong>
        <div id="diag-ccs" class="diag-cc-list"><p class="subtle" style="margin:0;">Turn any knob or send CC messages to test sweep range (0–127).</p></div>
      </div>

      <div id="diag-panel-rescue" role="tabpanel" aria-labelledby="diag-tab-rescue" hidden>
        <div class="diag-rescue-controls">
          <label>What happened?
            <select id="diag-symptom"></select>
          </label>
          <label>Installed firmware (if known)
            <select id="diag-firmware">
              <option value="sloop">SLOOP (2.x)</option>
              <option value="orbit">ORBIT / Clipper (Felucca)</option>
              <option value="stock">M-VAVE Factory (V14–V16)</option>
              <option value="open">FM1 Open / Blacksmith</option>
              <option value="unknown">Unknown / Not sure</option>
            </select>
          </label>
        </div>
        <div id="diag-rescue-plan"></div>
      </div>
    </article>
  `;

  const $q = sel => container.querySelector(sel);
  const tabQc = $q('#diag-tab-qc');
  const tabRescue = $q('#diag-tab-rescue');
  const panelQc = $q('#diag-panel-qc');
  const panelRescue = $q('#diag-panel-rescue');
  const keysBox = $q('#diag-keys');
  const ccsBox = $q('#diag-ccs');
  const keyPill = $q('#diag-key-pill');
  const latencyPill = $q('#diag-latency-pill');
  const statusText = $q('#diag-status');
  const symptomSelect = $q('#diag-symptom');
  const firmwareSelect = $q('#diag-firmware');
  const rescueBox = $q('#diag-rescue-plan');

  for (const s of RESCUE_SYMPTOMS) {
    symptomSelect.add(new Option(s.label, s.id));
  }

  function switchTab(next) {
    activeTab = next;
    const isQc = next === 'qc';
    tabQc.classList.toggle('active', isQc);
    tabRescue.classList.toggle('active', !isQc);
    tabQc.setAttribute('aria-selected', String(isQc));
    tabRescue.setAttribute('aria-selected', String(!isQc));
    panelQc.hidden = !isQc;
    panelRescue.hidden = isQc;
  }

  tabQc.onclick = () => switchTab('qc');
  tabRescue.onclick = () => switchTab('rescue');

  function renderQc() {
    const sum = session.summary();
    keyPill.textContent = `Keys: ${sum.keysTested} / ${sum.totalKeys} verified`;
    keyPill.className = 'diag-pill' + (sum.keysTested === sum.totalKeys ? ' ok' : (sum.stuckNotes.length ? ' warn' : ''));

    if (sum.latencyMs !== null) {
      latencyPill.textContent = `Latency: ${sum.latencyMs} ms (${sum.latencyGrade})${sum.identity ? ' · ' + sum.identity.reported : ''}`;
      latencyPill.className = 'diag-pill ' + (sum.latencyGrade === 'slow' ? 'warn' : 'ok');
    } else {
      latencyPill.textContent = 'Latency: untested';
      latencyPill.className = 'diag-pill';
    }

    keysBox.replaceChildren();
    for (const k of FM1_KEYS) {
      const rec = session.keys.get(k.pitch);
      const cell = document.createElement('div');
      cell.className = 'diag-key' + (k.isBlack ? ' black' : '') + (rec ? ' tested' : '') + (rec?.held ? ' held' : '');
      const lbl = document.createElement('strong');
      lbl.textContent = k.label;
      const vel = document.createElement('span');
      vel.className = 'diag-key-vel';
      vel.textContent = rec ? `v${rec.maxVel} (${rec.hits}×)` : '—';
      cell.append(lbl, vel);
      keysBox.append(cell);
    }

    ccsBox.replaceChildren();
    if (!sum.ccStats.length) {
      const p = document.createElement('p');
      p.className = 'subtle';
      p.style.margin = '0';
      p.textContent = 'Turn any knob or send CC messages to test sweep range (0–127).';
      ccsBox.append(p);
    } else {
      for (const c of sum.ccStats) {
        const card = document.createElement('div');
        card.className = 'diag-cc-card';
        const pct = Math.round((c.lastVal / 127) * 100);
        const badge = c.noisy ? '⚠ Jump detected' : (c.fullSweep ? '✓ Full sweep' : `Range ${c.min}–${c.max}`);
        card.innerHTML = `
          <div style="display:flex;justify-content:space-between;">
            <strong>CC ${c.cc} (Ch ${c.lastChannel})</strong>
            <span>${c.lastVal}</span>
          </div>
          <div class="diag-cc-bar"><div class="diag-cc-fill" style="width:${pct}%"></div></div>
          <div style="display:flex;justify-content:space-between;color:var(--muted,#767676);font-size:0.72rem;">
            <span>${badge}</span>
            <span>${c.count} msgs</span>
          </div>
        `;
        ccsBox.append(card);
      }
    }
  }

  function renderRescue() {
    const plan = rescuePlan(symptomSelect.value, firmwareSelect.value);
    rescueBox.replaceChildren();

    const title = document.createElement('h3');
    title.style.margin = '0 0 0.65rem';
    title.textContent = plan.title;

    const warn = document.createElement('div');
    warn.className = 'diag-warning';
    warn.textContent = plan.warning;

    const list = document.createElement('ol');
    list.className = 'diag-steps-list';
    plan.steps.forEach((step, idx) => {
      const li = document.createElement('li');
      const cb = document.createElement('input');
      cb.type = 'checkbox';
      cb.id = `diag-step-${idx}`;
      const label = document.createElement('label');
      label.htmlFor = cb.id;
      label.style.margin = '0';
      label.style.cursor = 'pointer';
      label.textContent = `${idx + 1}. ${step}`;
      li.append(cb, label);
      list.append(li);
    });

    const links = document.createElement('div');
    links.className = 'diag-links';
    for (const lnk of plan.links) {
      const a = document.createElement('a');
      a.className = 'button';
      a.href = lnk.url;
      a.target = '_blank';
      a.rel = 'noopener noreferrer';
      a.textContent = lnk.label + ' ↗';
      links.append(a);
    }

    rescueBox.append(title, warn, list, links);
  }

  function onMidi(e) {
    const ev = session.ingestMidi(e.data, Date.now());
    if (ev) {
      statusText.textContent = `Last event: ${ev.kind} on Ch ${ev.channel} · ${session.totalMessages} MIDI messages received.`;
      renderQc();
    }
  }

  function bindMidi() {
    const inp = getInput?.();
    if (inp === boundInput) return;
    if (boundInput) boundInput.removeEventListener('midimessage', onMidi);
    boundInput = inp || null;
    if (boundInput) boundInput.addEventListener('midimessage', onMidi);
  }

  window.addEventListener('fm1-connection', bindMidi);
  bindMidi();

  $q('#diag-ping').onclick = async () => {
    if (isBusy?.()) {
      notice('Wait for the current device operation to finish first.', true);
      return;
    }
    const inp = getInput?.();
    const out = getOutput?.();
    if (!inp || !out) {
      notice('Connect your FM-1 first using Connect FM1 in the top bar.', true);
      return;
    }
    statusText.textContent = 'Pinging FM-1 USB MIDI identity handshake…';
    const start = performance.now();
    try {
      const idObj = await new Promise((resolve, reject) => {
        const done = (err, val) => {
          clearTimeout(timer);
          inp.removeEventListener('midimessage', listener);
          err ? reject(err) : resolve(val);
        };
        const listener = ev => {
          const parsed = identity(ev.data);
          if (parsed) done(null, parsed);
        };
        const timer = setTimeout(() => done(Error('No identity reply within 1.5s. Check USB cable or close other MIDI apps.')), 1500);
        inp.addEventListener('midimessage', listener);
        out.send(frame(17));
      });
      const elapsed = performance.now() - start;
      session.recordHandshake(elapsed, idObj);
      statusText.textContent = `Handshake OK: ${idObj.reported} responded in ${elapsed.toFixed(1)} ms.`;
      notice(`FM-1 responded in ${elapsed.toFixed(1)} ms (${idObj.reported}).`);
      renderQc();
    } catch (err) {
      statusText.textContent = 'Ping failed: ' + err.message;
      notice(err.message, true);
    }
  };

  $q('#diag-reset').onclick = () => {
    session.reset();
    statusText.textContent = 'QC session cleared. Press keys and turn knobs to re-test.';
    renderQc();
  };

  $q('#diag-export').onclick = () => {
    const report = JSON.stringify(session.summary(), null, 2);
    const url = URL.createObjectURL(new Blob([report], { type: 'application/json' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = 'fm1-hardware-qc-report.json';
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
    notice('Downloaded Hardware QC report JSON.');
  };

  symptomSelect.onchange = renderRescue;
  firmwareSelect.onchange = renderRescue;

  renderQc();
  renderRescue();

  return { session, bindMidi, switchTab };
}
