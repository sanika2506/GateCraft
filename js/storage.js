/* GateCraft Lite — storage.js
 * Version 1 JSON: serialise, validate, load, autosave.
 * Every way into the board (file, pasted text, autosave, preset) goes through
 * validate() first and only then replaces the live circuit.
 */
(function (root) {
  'use strict';
  const GC = (root.GC = root.GC || {});
  const { TYPES, GRID, createCircuit, parsePin, overlapping, inBounds } = GC.model;

  const VERSION = 1;
  const STORAGE_KEY = 'gatecraft.circuit';
  const isBit = (v) => v === 0 || v === 1;
  const suffix = (id) => Number(String(id).slice(1));

  function serialize(state, options) {
    const c = state.circuit;
    const data = {
      version: VERSION,
      name: c.name,
      nextId: c.nextId,
      gates: [...c.gates.values()].map((g) => {
        const row = { id: g.id, type: g.type, x: g.x, y: g.y };
        if (g.type === 'TOGGLE') row.value = c.toggles.get(g.id) ? 1 : 0;
        if (g.label) row.label = g.label;
        return row;
      }),
      wires: [...c.wires.values()].map((w) => ({ id: w.id, from: w.from, to: w.to }))
    };
    if (options && options.snapshot) {
      data.snapshot = { tick: state.tick, outputs: GC.engine.logicOutputs(state) };
    }
    return data;
  }

  /* Returns { ok: true, circuit, snapshot } or { ok: false, errors: [...] }.
   * Nothing outside this function is touched, so a bad file leaves the
   * active board exactly as it was. */
  function validate(data) {
    const errors = [];
    const fail = (msg) => { if (errors.length < 8) errors.push(msg); };

    if (!data || typeof data !== 'object' || Array.isArray(data)) return { ok: false, errors: ['The file is not a circuit object.'] };
    if (data.version !== VERSION) return { ok: false, errors: ['Unsupported version: expected ' + VERSION + ', found ' + JSON.stringify(data.version) + '.'] };
    if (!Array.isArray(data.gates)) fail('"gates" must be a list.');
    if (!Array.isArray(data.wires)) fail('"wires" must be a list.');
    if (errors.length) return { ok: false, errors };

    const circuit = createCircuit();
    if (typeof data.name === 'string' && data.name.trim()) circuit.name = data.name.trim().slice(0, 40);
    let largest = 0;

    for (const g of data.gates) {
      const where = 'Part ' + JSON.stringify(g && g.id);
      if (!g || typeof g !== 'object') { fail('A part entry is not an object.'); continue; }
      if (typeof g.id !== 'string' || !/^g\d+$/.test(g.id)) { fail(where + ': ids look like "g12".'); continue; }
      if (circuit.gates.has(g.id)) { fail(where + ': id used twice.'); continue; }
      if (!Object.prototype.hasOwnProperty.call(TYPES, g.type)) { fail(where + ': unsupported type ' + JSON.stringify(g.type) + '.'); continue; }
      if (!inBounds(g.type, g.x, g.y)) { fail(where + ': position (' + g.x + ', ' + g.y + ') is off the ' + GRID.cols + ' × ' + GRID.rows + ' board.'); continue; }
      const clash = overlapping(circuit, g.type, g.x, g.y);
      if (clash) { fail(where + ': overlaps ' + clash.id + '.'); continue; }
      if (g.type === 'TOGGLE') {
        if (!isBit(g.value)) { fail(where + ': a switch needs "value" of 0 or 1.'); continue; }
        circuit.toggles.set(g.id, g.value);
      }
      const gate = { id: g.id, type: g.type, x: g.x, y: g.y };
      if (typeof g.label === 'string' && g.label.trim()) gate.label = g.label.trim().slice(0, 12);
      circuit.gates.set(g.id, gate);
      largest = Math.max(largest, suffix(g.id));
    }

    const usedInputs = new Set();
    for (const w of data.wires) {
      const where = 'Wire ' + JSON.stringify(w && w.id);
      if (!w || typeof w !== 'object') { fail('A wire entry is not an object.'); continue; }
      if (typeof w.id !== 'string' || !/^w\d+$/.test(w.id)) { fail(where + ': ids look like "w12".'); continue; }
      if (circuit.wires.has(w.id)) { fail(where + ': id used twice.'); continue; }
      const from = parsePin(w.from), to = parsePin(w.to);
      const src = from && circuit.gates.get(from.gateId);
      const dst = to && circuit.gates.get(to.gateId);
      if (!src || from.dir !== 'out' || !TYPES[src.type].out) { fail(where + ': "from" must be an existing output pin, found ' + JSON.stringify(w.from) + '.'); continue; }
      if (!dst || to.dir !== 'in' || to.index >= TYPES[dst.type].ins.length) { fail(where + ': "to" must be an existing input pin, found ' + JSON.stringify(w.to) + '.'); continue; }
      if (usedInputs.has(w.to)) { fail(where + ': input ' + w.to + ' already has a wire.'); continue; }
      usedInputs.add(w.to);
      circuit.wires.set(w.id, { id: w.id, from: w.from, to: w.to });
      largest = Math.max(largest, suffix(w.id));
    }

    if (data.nextId !== undefined && !(Number.isInteger(data.nextId) && data.nextId >= 1)) fail('"nextId" must be a positive whole number.');

    let snapshot = null;
    if (data.snapshot !== undefined) {
      const s = data.snapshot;
      if (!s || typeof s !== 'object' || !Number.isInteger(s.tick) || s.tick < 0 || !s.outputs || typeof s.outputs !== 'object') {
        fail('"snapshot" needs a tick count and an outputs table.');
      } else {
        snapshot = { tick: s.tick, outputs: {} };
        for (const [id, value] of Object.entries(s.outputs)) {
          const gate = circuit.gates.get(id);
          if (!gate || !TYPES[gate.type].logic) { fail('Snapshot output ' + JSON.stringify(id) + ' is not a logic gate on this board.'); continue; }
          if (!isBit(value)) { fail('Snapshot output ' + id + ' must be 0 or 1.'); continue; }
          snapshot.outputs[id] = value;
        }
      }
    }

    if (errors.length) return { ok: false, errors };

    // ID safety: never trust a stale counter. The next id is above every
    // numeric suffix in the file, whether it belonged to a gate or a wire.
    circuit.nextId = Math.max(Number.isInteger(data.nextId) ? data.nextId : 1, largest + 1);
    return { ok: true, circuit, snapshot };
  }

  function parse(text) {
    let data;
    try { data = JSON.parse(text); }
    catch (err) { return { ok: false, errors: ['Not valid JSON: ' + err.message] }; }
    return validate(data);
  }

  /* Replace the live circuit with a validated one. Always restores paused. */
  function load(state, result) {
    state.circuit = result.circuit;
    state.tick = result.snapshot ? result.snapshot.tick : 0;
    GC.engine.rebuildPins(state, result.snapshot ? result.snapshot.outputs : null);
  }

  // ── local storage ───────────────────────────────────────────────────────
  function storageAvailable() {
    try {
      const probe = '__gatecraft_probe__';
      root.localStorage.setItem(probe, '1');
      root.localStorage.removeItem(probe);
      return true;
    } catch (err) { return false; }
  }

  function autosave(state, options) {
    try {
      root.localStorage.setItem(STORAGE_KEY, JSON.stringify(serialize(state, options)));
      return true;
    } catch (err) { return false; }
  }

  function readAutosave() {
    let text = null;
    try { text = root.localStorage.getItem(STORAGE_KEY); } catch (err) { return null; }
    if (!text) return null;
    const result = parse(text);
    return result.ok ? result : null;
  }

  function clearAutosave() {
    try { root.localStorage.removeItem(STORAGE_KEY); return true; } catch (err) { return false; }
  }

  /* Download through a Blob and release the temporary URL afterwards. */
  function download(filename, text) {
    const blob = new Blob([text], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  GC.storage = {
    VERSION, STORAGE_KEY,
    serialize, validate, parse, load,
    storageAvailable, autosave, readAutosave, clearAutosave, download
  };
})(typeof window !== 'undefined' ? window : globalThis);
