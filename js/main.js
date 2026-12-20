/* GateCraft Lite — main.js
 * Initialisation and control bindings. Owns the `app` object the other
 * modules talk to, so every edit ends in the same place: commit().
 */
(function (root) {
  'use strict';
  const GC = root.GC;
  const { model, engine, storage, presets, render, interact } = GC;
  const { TYPES, PALETTE } = model;
  const $ = (id) => document.getElementById(id);

  const state = model.createState();
  const app = {
    state,
    clock: null,
    ui: { mode: 'idle', placeType: null, wireFrom: null, selected: null, ghost: null, pointer: null, reason: null, keyboardGhost: false },
    storageOK: true
  };
  GC.app = app;

  // ── status line ─────────────────────────────────────────────────────────
  let lastSay = 0;
  const READY = 'Ready. Pick a part, or click a pin to start a wire.';
  app.say = function (text, tone) {
    const node = $('status');
    node.textContent = text;
    node.classList.toggle('is-warn', tone === 'warn');
    lastSay = Date.now();
  };
  app.hint = function (text) {
    if (app.ui.mode !== 'idle' || Date.now() - lastSay < 2200) return;
    const node = $('status');
    node.textContent = text || READY;
    node.classList.remove('is-warn');
  };

  // ── saving ──────────────────────────────────────────────────────────────
  app.save = function () {
    const ok = storage.autosave(state, { snapshot: !app.clock.running });
    app.storageOK = ok;
    $('storage-warning').hidden = ok;
    const t = new Date();
    $('save-state').textContent = ok ? String(t.getHours()).padStart(2, '0') + ':' + String(t.getMinutes()).padStart(2, '0') + ':' + String(t.getSeconds()).padStart(2, '0') : 'unavailable';
    return ok;
  };

  /* Every completed edit: redraw once, autosave once. */
  app.commit = function () {
    render.renderAll();
    render.renderOverlay();
    app.save();
  };

  // ── selection and modes ─────────────────────────────────────────────────
  app.select = function (sel) {
    app.ui.selected = sel;
    render.renderSelection();
    render.renderSelectionPanel();
  };

  function syncPalette() {
    for (const btn of document.querySelectorAll('[data-part]')) {
      btn.setAttribute('aria-pressed', app.ui.mode === 'place' && app.ui.placeType === btn.getAttribute('data-part') ? 'true' : 'false');
    }
  }

  app.cancelModes = function (message) {
    const ui = app.ui;
    ui.mode = 'idle'; ui.placeType = null; ui.wireFrom = null; ui.ghost = null; ui.pointer = null; ui.reason = null; ui.keyboardGhost = false;
    render.renderOverlay();
    syncPalette();
    if (message) app.say(message);
  };

  app.pickPart = function (type, viaKeyboard) {
    const ui = app.ui;
    if (ui.mode === 'place' && ui.placeType === type) { app.cancelModes('Placement cancelled'); return; }
    app.cancelModes();
    ui.mode = 'place';
    ui.placeType = type;
    ui.keyboardGhost = !!viaKeyboard;
    if (viaKeyboard) {
      const free = model.firstFreeCell(state.circuit, type);
      ui.ghost = free ? interact.ghostAt(type, free.x, free.y) : null;
      $('board').focus({ preventScroll: true });
      app.say(TYPES[type].name + ': arrow keys move the outline, Enter places it, Esc cancels.');
    } else {
      app.say(TYPES[type].name + ': click an empty cell to place it. Esc cancels.');
    }
    setPartsOpen(false);
    render.renderOverlay();
    syncPalette();
  };

  app.placeGhost = function () {
    const ui = app.ui;
    if (ui.mode !== 'place' || !ui.ghost) return;
    if (!ui.ghost.ok) { app.say(ui.ghost.reason + '. Choose an empty cell.', 'warn'); render.renderOverlay(); return; }
    const type = ui.placeType;
    const result = model.addGate(state, type, ui.ghost.x, ui.ghost.y);
    if (!result.ok) { app.say(result.reason, 'warn'); return; }
    app.cancelModes();
    app.ui.selected = { kind: 'gate', id: result.gate.id };
    app.commit();
    render.playLock(result.gate.id);
    const node = render.gateEls.get(result.gate.id);
    if (node) node.g.focus({ preventScroll: true });
    app.say(TYPES[type].name + ' ' + result.gate.id + ' placed at ' + render.cellName(result.gate.x, result.gate.y) + '.');
  };

  app.pinClick = function (pin) {
    const ui = app.ui;
    if (ui.mode === 'place') return;
    const pos = model.pinPosition(state.circuit, pin);
    if (!pos) return;
    if (ui.mode !== 'wire') {
      ui.mode = 'wire'; ui.wireFrom = pin; ui.pointer = null; ui.reason = null;
      render.renderOverlay();
      app.say(pos.dir === 'out' ? 'Wire from ' + pos.gateId + ': now pick an input pin. Esc cancels.' : 'Wire into ' + pos.gateId + ': now pick an output pin to drive it. Esc cancels.');
      return;
    }
    if (pin === ui.wireFrom) { app.cancelModes('Wire cancelled'); return; }
    const result = model.addWire(state, ui.wireFrom, pin);
    if (!result.ok) {
      ui.reason = { x: pos.x, y: pos.y, text: result.reason };
      render.renderOverlay();
      app.say(result.reason + '.', 'warn');
      return;
    }
    app.cancelModes();
    app.commit();
    app.say('Connected ' + result.wire.from + ' to ' + result.wire.to + '.');
  };

  // ── deletion ────────────────────────────────────────────────────────────
  app.removeGate = function (id) {
    const ui = app.ui;
    const result = model.removeGate(state, id);         // gate, toggle value, pins, attached wires
    if (!result.ok) return;
    const touchesWire = ui.wireFrom && ui.wireFrom.startsWith(id + ':');
    if (touchesWire || ui.mode === 'drag') app.cancelModes();   // pending wire or drag from this gate
    if (ui.selected && (ui.selected.id === id || result.removedWires.some((w) => w.id === ui.selected.id))) ui.selected = null;
    app.commit();                                        // cancels animations, redraws, autosaves once
    const n = result.removedWires.length;
    app.say(TYPES[result.gate.type].name + ' ' + id + ' removed' + (n ? ' with ' + n + ' wire' + (n > 1 ? 's' : '') : '') + '.');
    $('board').focus({ preventScroll: true });
  };

  app.removeWire = function (id) {
    const result = model.removeWire(state, id);
    if (!result.ok) return;
    if (app.ui.selected && app.ui.selected.id === id) app.ui.selected = null;
    app.commit();
    app.say('Wire ' + result.wire.from + ' to ' + result.wire.to + ' removed. That input now reads 0.');
  };

  app.deleteSelection = function () {
    const sel = app.ui.selected;
    if (!sel) return;
    if (sel.kind === 'gate') app.removeGate(sel.id); else app.removeWire(sel.id);
  };

  // ── simulation controls ─────────────────────────────────────────────────
  app.flipToggle = function (id) {
    const changes = engine.setToggle(state, id, state.circuit.toggles.get(id) ? 0 : 1);
    render.renderTickResult(changes, false);
    app.save();
    const gate = state.circuit.gates.get(id);
    app.say((gate.label || id) + ' is now ' + state.circuit.toggles.get(id) + '. Gates answer on the next tick.');
  };

  function onTick(changes) {
    render.renderTickResult(changes, app.clock.speed >= 160 || !app.clock.running);
    beatFigure();
  }

  function syncRun() {
    const on = app.clock.running;
    $('btn-run').setAttribute('aria-pressed', on ? 'true' : 'false');
    $('run-label').textContent = on ? 'Pause' : 'Run';
    document.documentElement.classList.toggle('is-running', on);
  }

  app.toggleRun = function () {
    if (app.clock.running) {
      app.clock.pause();
      app.save();                       // snapshot on Pause
      app.say('Paused at tick ' + state.tick + '. Every pin keeps its value.');
    } else {
      app.clock.play();
      app.say('Running. One tick every ' + app.clock.speed + ' ms.');
    }
    syncRun();
  };

  app.step = function () {
    app.clock.step();                   // pauses, then advances exactly once
    syncRun();
    app.save();                         // snapshot on Step
    app.say('Stepped to tick ' + state.tick + '.');
  };

  // ── loading ─────────────────────────────────────────────────────────────
  app.loadResult = function (result, options) {
    app.clock.pause();
    syncRun();
    app.cancelModes();
    app.ui.selected = null;
    storage.load(state, result);        // restores paused
    app.clock.resetTrace();
    $('tick').setAttribute('data-value', '');
    render.renderAll();
    render.renderOverlay();
    if (options && options.plot) render.playPlot();
    if (!options || options.save !== false) app.save();
    centerBoard();
  };

  /* On a narrow screen the board pans. Start with the circuit in view. */
  function centerBoard() {
    const box = $('board-scroll'), svg = $('board');
    if (box.scrollWidth <= box.clientWidth + 2 || !state.circuit.gates.size) return;
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    for (const g of state.circuit.gates.values()) {
      const def = TYPES[g.type];
      x0 = Math.min(x0, g.x); x1 = Math.max(x1, g.x + def.w); y0 = Math.min(y0, g.y); y1 = Math.max(y1, g.y + def.h);
    }
    const view = svg.viewBox.baseVal, scale = svg.clientWidth / view.width, cell = model.GRID.cell;
    const cx = ((x0 + x1) / 2 * cell - view.x) * scale, cy = ((y0 + y1) / 2 * cell - view.y) * scale;
    const fits = (x1 - x0) * cell * scale <= box.clientWidth;
    box.scrollLeft = fits ? cx - box.clientWidth / 2 : (x0 * cell - view.x) * scale - 24;
    box.scrollTop = cy - box.clientHeight / 2;
  }

  app.loadPreset = function (key) {
    const preset = presets[key];
    if (!preset) return;
    const result = storage.validate(JSON.parse(JSON.stringify(preset.data)));
    if (!result.ok) { app.say('Preset failed its own checks: ' + result.errors[0], 'warn'); return; }
    app.loadResult(result, { plot: true });
    app.say(preset.title + ' loaded, paused at tick 0. Flip a switch, then press Step.');
  };

  app.clearBoard = function () {
    app.clock.pause();
    syncRun();
    app.cancelModes();
    app.ui.selected = null;
    state.circuit = model.createCircuit();
    state.pinState = new Map();
    state.tick = 0;
    app.clock.resetTrace();
    storage.clearAutosave();
    $('save-state').textContent = 'cleared';
    $('tick').setAttribute('data-value', '');
    render.renderAll();
    render.renderOverlay();
    app.say('Sheet cleared and autosave removed.');
  };

  // ── dialogs ─────────────────────────────────────────────────────────────
  function openDialog(dlg) {
    if (dlg.showModal) dlg.showModal(); else dlg.setAttribute('open', '');
  }
  function closeDialog(dlg) {
    if (dlg.close) dlg.close(); else dlg.removeAttribute('open');
  }

  function bindDialogs() {
    for (const dlg of document.querySelectorAll('dialog')) {
      dlg.querySelector('form').addEventListener('submit', (e) => { e.preventDefault(); closeDialog(dlg); });
      dlg.addEventListener('click', (e) => { if (e.target === dlg) closeDialog(dlg); }); // click on the backdrop
    }

    // export
    $('export-download').addEventListener('click', () => {
      const name = (state.circuit.name || 'circuit').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'circuit';
      try {
        storage.download('gatecraft-' + name + '.json', $('export-text').value);
        $('export-msg').textContent = 'Download started. If nothing arrives, this viewer blocks downloads: use Copy JSON.';
      } catch (err) { $('export-msg').textContent = 'This browser blocked the download. Use Copy JSON instead.'; }
    });
    $('export-copy').addEventListener('click', () => {
      const area = $('export-text');
      const done = () => { $('export-msg').textContent = 'Copied ' + area.value.length + ' characters.'; };
      const manual = () => { area.focus(); area.select(); $('export-msg').textContent = 'Selected. Press Ctrl or Cmd + C to copy.'; };
      if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(area.value).then(done, manual); else manual();
    });

    // import
    $('import-file').addEventListener('change', (e) => {
      const file = e.target.files && e.target.files[0];
      if (!file) return;
      $('import-filename').textContent = file.name;
      const reader = new FileReader();
      reader.onload = () => { $('import-text').value = String(reader.result); showImportErrors([]); };
      reader.onerror = () => showImportErrors(['Could not read that file.']);
      reader.readAsText(file);
    });
    $('import-load').addEventListener('click', () => {
      const text = $('import-text').value.trim();
      if (!text) { showImportErrors(['Choose a file or paste the JSON first.']); return; }
      const result = storage.parse(text);                 // builds a temporary circuit
      if (!result.ok) { showImportErrors(result.errors); app.say('Import rejected. The board was not changed.', 'warn'); return; }
      app.loadResult(result, { plot: true });
      closeDialog($('dlg-import'));
      app.say('Imported ' + state.circuit.gates.size + ' parts and ' + state.circuit.wires.size + ' wires. Next id is ' + state.circuit.nextId + '.');
    });

    $('clear-confirm').addEventListener('click', () => { closeDialog($('dlg-clear')); app.clearBoard(); });
  }

  function showImportErrors(errors) {
    const list = $('import-errors');
    list.textContent = '';
    for (const msg of errors) { const li = document.createElement('li'); li.textContent = msg; list.appendChild(li); }
  }

  function openExport() {
    app.save(); // snapshot on export
    $('export-text').value = JSON.stringify(storage.serialize(state, { snapshot: true }), null, 2);
    $('export-msg').textContent = '';
    openDialog($('dlg-export'));
    $('export-text').scrollTop = 0;
    $('export-download').focus();
  }
  function openImport() {
    $('import-text').value = '';
    $('import-file').value = '';
    $('import-filename').textContent = 'none chosen';
    showImportErrors([]);
    openDialog($('dlg-import'));
  }

  // ── theme ───────────────────────────────────────────────────────────────
  function syncTheme() {
    $('theme-name').textContent = document.documentElement.getAttribute('data-theme') === 'day' ? 'Day' : 'Night';
  }
  function toggleTheme() {
    const next = document.documentElement.getAttribute('data-theme') === 'day' ? 'night' : 'day';
    document.documentElement.classList.add('theme-fade');
    document.documentElement.setAttribute('data-theme', next);
    try { localStorage.setItem('gatecraft.theme', next); } catch (err) { /* storage blocked */ }
    syncTheme();
    setTimeout(() => document.documentElement.classList.remove('theme-fade'), 380);
  }

  // ── small pieces of page furniture ──────────────────────────────────────
  function setPartsOpen(open) {
    $('bench').classList.toggle('parts-open', open);
    $('parts-toggle').setAttribute('aria-expanded', open ? 'true' : 'false');
  }

  const RULES = {
    AND: 'both inputs are 1', OR: 'at least one input is 1', NOT: 'its input is 0', XOR: 'the inputs differ',
    NOR: 'both inputs are 0', TOGGLE: 'you switch it on', LED: 'it has no output: it shows its input'
  };

  function buildPalette() {
    const box = $('parts');
    PALETTE.forEach((type, i) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'part';
      btn.setAttribute('data-part', type);
      btn.setAttribute('aria-pressed', 'false');
      btn.setAttribute('aria-label', 'Place ' + TYPES[type].name + (TYPES[type].logic ? ' gate' : '') + ', key ' + (i + 1));
      btn.appendChild(render.symbolSVG(type));
      const name = document.createElement('span'); name.className = 'part-name'; name.textContent = TYPES[type].name;
      const key = document.createElement('kbd'); key.textContent = String(i + 1);
      btn.appendChild(name); btn.appendChild(key);
      box.appendChild(btn);
    });
  }

  function buildPartsTable() {
    const body = document.querySelector('#parts-table tbody');
    PALETTE.forEach((type, i) => {
      const def = TYPES[type];
      const tr = document.createElement('tr');
      const cell = (content, cls) => { const td = document.createElement('td'); if (cls) td.className = cls; if (typeof content === 'string') td.textContent = content; else td.appendChild(content); tr.appendChild(td); return td; };
      const key = document.createElement('kbd'); key.textContent = String(i + 1);
      cell(key);
      cell(render.symbolSVG(type), 'sym-cell');
      cell(def.name + (def.logic ? '' : type === 'TOGGLE' ? ' (input)' : ' (output)'), 'name');
      cell(RULES[type], 'rule');
      if (def.logic && def.ins.length === 2) {
        for (const row of render.truthRows(type)) cell(String(row.out), 'tt' + (row.out ? ' b1' : ''));
      } else if (type === 'NOT') {
        const td = cell('0 \u2192 1   1 \u2192 0', 'tt tt-wide'); td.colSpan = 4;
      } else {
        const td = cell('no delay', 'tt tt-wide quiet'); td.colSpan = 4;
      }
      body.appendChild(tr);
    });
  }

  /* Fig. 1 follows the real clock: the marker crosses Read, Evaluate, Commit
   * once per tick while the figure is on screen. */
  let figVisible = false, figFlip = false;
  function beatFigure() {
    if (!figVisible) return;
    const fig = $('fig-tick');
    figFlip = !figFlip;
    fig.style.setProperty('--beat', Math.min(700, Math.max(120, app.clock.running ? app.clock.speed : 700)) + 'ms');
    fig.classList.toggle('beat-a', figFlip);
    fig.classList.toggle('beat-b', !figFlip);
  }

  function bindReveals() {
    const items = document.querySelectorAll('[data-reveal]');
    if (!('IntersectionObserver' in root)) { items.forEach((n) => n.classList.add('is-in')); figVisible = true; return; }
    const io = new IntersectionObserver((entries) => {
      for (const entry of entries) {
        if (entry.target.id === 'fig-tick') figVisible = entry.isIntersecting;
        if (entry.isIntersecting) { entry.target.classList.add('is-in'); if (entry.target.id !== 'fig-tick') io.unobserve(entry.target); }
      }
    }, { rootMargin: '0px 0px -8% 0px', threshold: 0.08 });
    items.forEach((n) => io.observe(n));
  }

  // ── bindings ────────────────────────────────────────────────────────────
  function bindControls() {
    $('btn-run').addEventListener('click', app.toggleRun);
    $('btn-step').addEventListener('click', app.step);
    const slider = $('speed');
    const showSpeed = () => { $('speed-out').textContent = app.clock.speed + ' ms'; slider.setAttribute('aria-valuetext', 'one tick every ' + app.clock.speed + ' milliseconds'); };
    slider.addEventListener('input', () => { app.clock.setSpeed(slider.value); showSpeed(); }); // replaces the timer if running, stays paused if not
    showSpeed();

    document.addEventListener('click', (e) => {
      const presetBtn = e.target.closest('[data-preset]');
      if (presetBtn) {
        app.loadPreset(presetBtn.getAttribute('data-preset'));
        if (presetBtn.getAttribute('data-scroll')) $('bench').scrollIntoView({ behavior: root.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
        return;
      }
      const actionBtn = e.target.closest('[data-action]');
      if (!actionBtn) return;
      const action = actionBtn.getAttribute('data-action');
      if (action === 'export') openExport();
      else if (action === 'import') openImport();
      else if (action === 'clear') openDialog($('dlg-clear'));
      else if (action === 'theme') toggleTheme();
      else if (action === 'delete-selection') app.deleteSelection();
    });

    $('selection').addEventListener('input', (e) => {
      if (e.target.id !== 'label-input' || !app.ui.selected) return;
      model.setLabel(state, app.ui.selected.id, e.target.value);
      const entry = render.gateEls.get(app.ui.selected.id);
      const text = entry && entry.g.querySelector('.label');
      if (text) text.textContent = state.circuit.gates.get(app.ui.selected.id).label || '';
      render.renderPanels();
      app.save();
    });

    $('parts-toggle').addEventListener('click', () => setPartsOpen(!$('bench').classList.contains('parts-open')));
  }

  function init() {
    app.clock = engine.createClock(state, onTick);
    render.init(app);
    buildPalette();
    buildPartsTable();
    interact.init(app);
    bindControls();
    bindDialogs();
    bindReveals();
    syncTheme();

    // Global shortcuts (1-7, Space, S) only act while the simulator is on screen,
    // so Space still scrolls the rest of the page.
    let benchSeen = true;
    if ('IntersectionObserver' in root) {
      new IntersectionObserver((entries) => { benchSeen = entries[0].isIntersecting; }, { threshold: 0.3 }).observe($('stage'));
    }
    app.benchActive = () => benchSeen || !!(document.activeElement && document.activeElement.closest && document.activeElement.closest('#bench'));

    app.storageOK = storage.storageAvailable();
    $('storage-warning').hidden = app.storageOK;
    if (!app.storageOK) $('save-state').textContent = 'unavailable';

    // A valid autosave opens first. Only a first visit gets the opening scene.
    const saved = app.storageOK ? storage.readAutosave() : null;
    if (saved) {
      app.loadResult(saved, { plot: false, save: false });
      $('save-state').textContent = 'restored';
      app.say('Autosave restored, paused at tick ' + state.tick + '.');
    } else {
      app.loadPreset('half-adder');
      app.say('A is 1 and B is 0, so Sum is lit. Flip B, then press Step.');
    }
    syncRun();
    document.documentElement.classList.add('is-ready');
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})(window);
