// DX7 Cartridge Explorer & Custom Bank Assembler UI Module
import {unpackVoice, parseCartridge, voiceParameters, renderAlgorithmSvg, buildCartridgeSysex, playDx7Audition} from './dx7.mjs';
import {singleSysex, bankSysex} from './protocol.mjs';

export function initDx7Librarian({ container, getOutput, isBusy, notice }) {
  if (!container) return;

  let loadedVoices = [];
  let selectedVoice = null;
  let customBank = Array(32).fill(null);
  let audioCtx = null;
  let currentAudition = null;
  let activeBankFilter = 'ALL';
  let searchTerm = '';

  function getAudioContext() {
    if (!audioCtx) {
      audioCtx = new (window.AudioContext || window.webkitAudioContext)();
    }
    if (audioCtx.state === 'suspended') {
      audioCtx.resume();
    }
    return audioCtx;
  }

  // Render Skeleton UI
  container.innerHTML = `
    <article class="dx7-explorer-card">
      <div class="section-title">
        <div>
          <p class="eyebrow">YAMAHA DX7 & FACTORY SOUNDS LIBRARIAN</p>
          <h2>DX7 Cartridge Explorer & Bank Assembler</h2>
        </div>
      </div>
      <p class="subtle">Explore classic DX7 .syx cartridges, audition sounds in the browser with WebAudio FM, visualize the 6 operators & algorithms, and assemble custom 32-voice cartridges to flash to your FM-1.</p>

      <div class="dx7-header-actions">
        <label class="file-button primary">
          <span>Load .syx cartridge</span>
          <input id="dx7-file-input" type="file" accept=".syx,.bin">
        </label>
        <button id="dx7-load-factory" class="button">Explore saved factory sounds (128)</button>
        <span id="dx7-status" class="dx7-status-pill">No cartridge loaded</span>
      </div>

      <div class="dx7-toolbar">
        <div class="dx7-search">
          <input id="dx7-search-input" type="search" placeholder="Search voices or alg:5…" aria-label="Search cartridge voices">
        </div>
        <div class="dx7-bank-tabs" role="tablist">
          <button class="dx7-bank-tab active" data-bank="ALL">All (<span id="count-all">0</span>)</button>
          <button class="dx7-bank-tab" data-bank="A">Bank A (<span id="count-a">0</span>)</button>
          <button class="dx7-bank-tab" data-bank="B">Bank B (<span id="count-b">0</span>)</button>
          <button class="dx7-bank-tab" data-bank="C">Bank C (<span id="count-c">0</span>)</button>
          <button class="dx7-bank-tab" data-bank="D">Bank D (<span id="count-d">0</span>)</button>
        </div>
      </div>

      <div class="dx7-workspace">
        <div class="dx7-voice-list" id="dx7-voice-list" tabindex="0" role="listbox" aria-label="Cartridge Voices">
          <p class="subtle" style="padding:1rem;text-align:center;">Load a .syx cartridge or click "Explore saved factory sounds" above.</p>
        </div>

        <div class="dx7-details-column">
          <!-- Voice Inspector -->
          <div class="dx7-inspector" id="dx7-inspector">
            <p class="subtle" style="margin:0;">Select a voice from the cartridge to view parameters and audition.</p>
          </div>

          <!-- Custom 32-Voice Assembler -->
          <div class="dx7-assembler">
            <div class="dx7-assembler-head">
              <div>
                <strong>Custom 32-Voice Cartridge</strong>
                <span id="dx7-slots-count" class="dx7-badge" style="margin-left:0.5rem;">0 / 32 filled</span>
              </div>
              <div style="display:flex;gap:0.4rem;">
                <button id="dx7-fill-visible" class="dx7-mini-btn" title="Fill slots from current filtered view">Quick fill</button>
                <button id="dx7-clear-slots" class="dx7-mini-btn" title="Clear all slots">Clear</button>
              </div>
            </div>

            <div class="dx7-slots-grid" id="dx7-slots-grid"></div>

            <div class="dx7-assembler-actions">
              <button id="dx7-download-cartridge" class="primary" disabled>Download .syx cartridge (4,104 bytes)</button>
              <div style="display:inline-flex;align-items:center;gap:0.4rem;">
                <label for="dx7-dest-bank" class="subtle">To FM-1:</label>
                <select id="dx7-dest-bank">
                  <option value="0">Bank A</option>
                  <option value="1">Bank B</option>
                  <option value="2">Bank C</option>
                  <option value="3">Bank D</option>
                </select>
                <button id="dx7-send-bank" class="button" disabled>Write Bank to FM1</button>
              </div>
            </div>
          </div>
        </div>
      </div>
    </article>
  `;

  const fileInput = container.querySelector('#dx7-file-input');
  const loadFactoryBtn = container.querySelector('#dx7-load-factory');
  const statusPill = container.querySelector('#dx7-status');
  const searchInput = container.querySelector('#dx7-search-input');
  const bankTabs = container.querySelectorAll('.dx7-bank-tab');
  const voiceList = container.querySelector('#dx7-voice-list');
  const inspector = container.querySelector('#dx7-inspector');
  const slotsGrid = container.querySelector('#dx7-slots-grid');
  const slotsCount = container.querySelector('#dx7-slots-count');
  const downloadBtn = container.querySelector('#dx7-download-cartridge');
  const sendBankBtn = container.querySelector('#dx7-send-bank');
  const destBankSelect = container.querySelector('#dx7-dest-bank');
  const fillVisibleBtn = container.querySelector('#dx7-fill-visible');
  const clearSlotsBtn = container.querySelector('#dx7-clear-slots');

  function updateStatus(text, isActive = false) {
    statusPill.textContent = text;
    statusPill.classList.toggle('active', isActive);
  }

  function getFilteredVoices() {
    return loadedVoices.filter(v => {
      if (activeBankFilter !== 'ALL' && v.bankLabel !== activeBankFilter) return false;
      if (!searchTerm) return true;
      const term = searchTerm.toLowerCase();
      if (term.startsWith('alg:')) {
        const targetAlg = parseInt(term.slice(4), 10);
        return v.algorithm === targetAlg;
      }
      return v.name.toLowerCase().includes(term) || `alg ${v.algorithm}`.includes(term);
    });
  }

  function renderVoiceList() {
    const filtered = getFilteredVoices();
    voiceList.innerHTML = '';
    if (!filtered.length) {
      voiceList.innerHTML = `<p class="subtle" style="padding:1rem;text-align:center;">No voices match "${searchTerm}" in Bank ${activeBankFilter}.</p>`;
      return;
    }

    filtered.forEach(v => {
      const row = document.createElement('div');
      row.className = 'dx7-voice-row' + (selectedVoice === v ? ' selected' : '');
      row.tabIndex = 0;
      row.role = 'option';
      row.setAttribute('aria-selected', selectedVoice === v ? 'true' : 'false');

      const meta = document.createElement('div');
      meta.className = 'dx7-voice-meta';

      const num = document.createElement('span');
      num.className = 'dx7-voice-num';
      num.textContent = `${v.bankLabel}${v.voiceInBank || (v.index % 32 + 1)}`;

      const name = document.createElement('strong');
      name.textContent = v.name;

      const algBadge = document.createElement('span');
      algBadge.className = 'dx7-badge';
      algBadge.textContent = `ALG ${v.algorithm}`;

      meta.append(num, name, algBadge);

      const actions = document.createElement('div');
      actions.className = 'dx7-row-actions';

      const playBtn = document.createElement('button');
      playBtn.className = 'dx7-mini-btn';
      playBtn.textContent = '▶';
      playBtn.title = 'Audition sound in browser';
      playBtn.onclick = (e) => {
        e.stopPropagation();
        auditionVoice(v);
      };

      const addBtn = document.createElement('button');
      addBtn.className = 'dx7-mini-btn';
      addBtn.textContent = '+ Add';
      addBtn.title = 'Add to custom bank';
      addBtn.onclick = (e) => {
        e.stopPropagation();
        addToCustomBank(v);
      };

      actions.append(playBtn, addBtn);
      row.append(meta, actions);

      row.onclick = () => selectVoice(v);
      row.onkeydown = (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          selectVoice(v);
        }
      };

      voiceList.append(row);
    });

    // Update counts
    container.querySelector('#count-all').textContent = loadedVoices.length;
    container.querySelector('#count-a').textContent = loadedVoices.filter(v => v.bankLabel === 'A').length;
    container.querySelector('#count-b').textContent = loadedVoices.filter(v => v.bankLabel === 'B').length;
    container.querySelector('#count-c').textContent = loadedVoices.filter(v => v.bankLabel === 'C').length;
    container.querySelector('#count-d').textContent = loadedVoices.filter(v => v.bankLabel === 'D').length;
  }

  function selectVoice(v) {
    selectedVoice = v;
    renderVoiceList();
    renderInspector(v);
  }

  function auditionVoice(v) {
    try {
      if (currentAudition) currentAudition.stop();
      const ctx = getAudioContext();
      currentAudition = playDx7Audition(ctx, v.voice, 60, 1.4);
    } catch (err) {
      notice('Audition error: ' + err.message);
    }
  }

  function renderInspector(v) {
    if (!v) {
      inspector.innerHTML = `<p class="subtle" style="margin:0;">Select a voice from the cartridge to view parameters and audition.</p>`;
      return;
    }

    const params = voiceParameters(v.voice);
    const svg = renderAlgorithmSvg(params.algorithm, params.feedback);

    let opsHtml = `
      <table class="dx7-ops-table">
        <thead>
          <tr>
            <th>OP</th>
            <th>Type</th>
            <th>Level</th>
            <th>Ratio/Hz</th>
            <th>Detune</th>
            <th>Attack/Decay</th>
          </tr>
        </thead>
        <tbody>
    `;

    params.operators.forEach(op => {
      const isCarrier = op.isCarrier;
      const typeLabel = isCarrier ? '<span class="dx7-carrier-badge">Carrier</span>' : 'Modulator';
      const rowClass = isCarrier ? 'carrier-row' : '';
      const ratioLabel = op.mode === 0 ? `${op.ratio}x` : `${op.ratio} Hz (Fixed)`;
      const detuneLabel = op.detune > 0 ? `+${op.detune}` : op.detune;
      const rates = `${op.egRates[0]} / ${op.egRates[1]}`;

      opsHtml += `
        <tr class="${rowClass}">
          <td><strong>OP ${op.number}</strong></td>
          <td>${typeLabel}</td>
          <td>${op.outputLevel}</td>
          <td>${ratioLabel}</td>
          <td>${detuneLabel}</td>
          <td>${rates}</td>
        </tr>
      `;
    });

    opsHtml += `</tbody></table>`;

    inspector.innerHTML = `
      <div class="dx7-inspector-header">
        <div>
          <span class="dx7-badge" style="margin-bottom:0.25rem;display:inline-block;">${v.bankLabel || 'A'}${v.voiceInBank || (v.index % 32 + 1)} · ALGORITHM ${params.algorithm}</span>
          <h3 class="dx7-voice-title">${v.name}</h3>
        </div>
        <div class="dx7-inspector-actions">
          <button id="inspect-play-btn" class="primary" style="padding:0.4rem 0.8rem;">▶ Audition</button>
          <button id="inspect-send-btn" class="button" style="padding:0.4rem 0.8rem;">Send to FM-1</button>
          <button id="inspect-add-btn" class="button" style="padding:0.4rem 0.8rem;">+ Add to Bank</button>
        </div>
      </div>

      <div class="dx7-alg-card">
        ${svg}
        <div class="dx7-alg-caption">
          <span>Algorithm ${params.algorithm} of 32</span>
          <span>Feedback: OP ${params.feedbackOp} (Level ${params.feedback})</span>
        </div>
      </div>

      <div>
        <strong style="font-size:0.85rem;">6 Operator Architecture:</strong>
        ${opsHtml}
      </div>
    `;

    inspector.querySelector('#inspect-play-btn').onclick = () => auditionVoice(v);
    inspector.querySelector('#inspect-add-btn').onclick = () => addToCustomBank(v);
    inspector.querySelector('#inspect-send-btn').onclick = () => {
      const out = getOutput();
      if (!out) {
        notice('FM-1 is not connected. Use Connect FM1 in the top bar.');
        return;
      }
      try {
        const sysex = singleSysex(v.voice);
        out.send(sysex);
        notice(`Sent "${v.name}" to FM-1 voice edit buffer.`);
      } catch (err) {
        notice('Send error: ' + err.message);
      }
    };
  }

  function addToCustomBank(v) {
    const emptyIndex = customBank.findIndex(slot => slot === null);
    if (emptyIndex === -1) {
      notice('Custom bank is full (32 / 32 slots). Remove a voice to add another.');
      return;
    }
    customBank[emptyIndex] = v;
    renderSlots();
    notice(`Added "${v.name}" to slot ${emptyIndex + 1}.`);
  }

  function renderSlots() {
    slotsGrid.innerHTML = '';
    const filledCount = customBank.filter(Boolean).length;
    slotsCount.textContent = `${filledCount} / 32 filled`;
    downloadBtn.disabled = filledCount !== 32;
    sendBankBtn.disabled = filledCount !== 32;

    for (let i = 0; i < 32; i++) {
      const slot = customBank[i];
      const card = document.createElement('div');
      card.className = 'dx7-slot-card' + (slot ? '' : ' empty');

      const top = document.createElement('div');
      top.className = 'dx7-slot-top';
      top.textContent = String(i + 1).padStart(2, '0');

      if (slot) {
        const removeBtn = document.createElement('button');
        removeBtn.className = 'dx7-slot-remove';
        removeBtn.innerHTML = '×';
        removeBtn.title = 'Remove voice';
        removeBtn.onclick = (e) => {
          e.stopPropagation();
          customBank[i] = null;
          renderSlots();
        };
        top.append(removeBtn);

        const name = document.createElement('span');
        name.className = 'dx7-slot-name';
        name.textContent = slot.name;

        const alg = document.createElement('span');
        alg.className = 'dx7-badge';
        alg.textContent = `A${slot.algorithm}`;

        card.append(top, name, alg);
        card.onclick = () => selectVoice(slot);
      } else {
        const name = document.createElement('span');
        name.className = 'dx7-slot-name';
        name.textContent = 'Empty';
        card.append(top, name);
      }

      slotsGrid.append(card);
    }
  }

  // Load cartridge bytes
  function loadCartridgeData(bytes, filename = 'cartridge.syx') {
    try {
      loadedVoices = parseCartridge(bytes);
      updateStatus(`Loaded ${loadedVoices.length} voices (${filename})`, true);
      notice(`Loaded ${loadedVoices.length} voices from ${filename}`);
      if (loadedVoices.length > 0) {
        selectVoice(loadedVoices[0]);
      } else {
        renderVoiceList();
      }
    } catch (err) {
      notice('Failed to parse cartridge: ' + err.message);
    }
  }

  // Event handlers
  fileInput.onchange = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      loadCartridgeData(new Uint8Array(reader.result), file.name);
    };
    reader.readAsArrayBuffer(file);
    e.target.value = '';
  };

  loadFactoryBtn.onclick = async () => {
    try {
      updateStatus('Loading factory backup…');
      const res = await fetch('/api/legacy/fm1-backup-2026-11-02.syx');
      if (!res.ok) throw Error('Factory backup file not found');
      const buf = await res.arrayBuffer();
      loadCartridgeData(new Uint8Array(buf), 'fm1-backup-2026-11-02.syx');
    } catch (err) {
      notice('Error loading factory sounds: ' + err.message);
    }
  };

  searchInput.oninput = (e) => {
    searchTerm = e.target.value.trim();
    renderVoiceList();
  };

  bankTabs.forEach(tab => {
    tab.onclick = () => {
      bankTabs.forEach(t => t.classList.remove('active'));
      tab.classList.add('active');
      activeBankFilter = tab.dataset.bank;
      renderVoiceList();
    };
  });

  fillVisibleBtn.onclick = () => {
    const filtered = getFilteredVoices();
    if (!filtered.length) {
      notice('No voices in current filter to fill.');
      return;
    }
    let filled = 0;
    for (let i = 0; i < 32; i++) {
      if (customBank[i] === null && filled < filtered.length) {
        customBank[i] = filtered[filled++];
      }
    }
    renderSlots();
    notice(`Filled ${filled} slots.`);
  };

  clearSlotsBtn.onclick = () => {
    customBank = Array(32).fill(null);
    renderSlots();
    notice('Cleared all 32 custom bank slots.');
  };

  downloadBtn.onclick = () => {
    try {
      const sysex = buildCartridgeSysex(customBank);
      const blob = new Blob([sysex], { type: 'application/octet-stream' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = 'fm1-custom-bank.syx';
      a.click();
      URL.revokeObjectURL(a.href);
      notice('Downloaded custom cartridge (4,104 bytes).');
    } catch (err) {
      notice('Download error: ' + err.message);
    }
  };

  sendBankBtn.onclick = () => {
    const out = getOutput();
    if (!out) {
      notice('FM-1 is not connected. Connect your FM1 first.');
      return;
    }
    const destIdx = parseInt(destBankSelect.value, 10);
    const destLetter = String.fromCharCode(65 + destIdx);
    const confirmed = window.confirm(`Write 32 voices to Bank ${destLetter} on the connected FM-1? This will overwrite the destination bank.`);
    if (!confirmed) return;

    try {
      const rawBank = bankSysex(customBank.map(s => s.voice));
      out.send(rawBank);
      notice(`Sent custom 32-voice cartridge to FM-1 Bank ${destLetter}. Select destination on physical screen.`);
    } catch (err) {
      notice('Bank transfer error: ' + err.message);
    }
  };

  renderSlots();

  // Auto-load saved 128 factory sounds silently if present so beginners see live patches immediately
  fetch('/api/legacy/fm1-backup-2026-11-02.syx').then(res => res.ok ? res.arrayBuffer() : null).then(buf => {
    if (buf && !loadedVoices.length) {
      loadedVoices = parseCartridge(new Uint8Array(buf));
      updateStatus(`Loaded ${loadedVoices.length} factory voices`, true);
      if (loadedVoices.length > 0) selectVoice(loadedVoices[0]);
    }
  }).catch(() => {});

  return {
    loadCartridge: loadCartridgeData,
    selectVoice
  };
}
