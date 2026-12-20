/* GateCraft Lite — model.js
 * Gate definitions, IDs, pins and every edit operation on the circuit.
 * No DOM in here: the same file runs under Node for the tests.
 */
(function (root) {
  'use strict';
  const GC = (root.GC = root.GC || {});

  const GRID = Object.freeze({ cols: 30, rows: 18, cell: 40 });

  /* Each type lists its footprint in cells, its pins in pixels relative to
   * the top-left corner, and (for logic gates) the function that turns input
   * bits into one output bit. */
  const TYPES = Object.freeze({
    AND:    { w: 3, h: 2, logic: true,  name: 'AND',    ins: [[0, 20], [0, 60]], out: [120, 40], fn: (a, b) => a & b },
    OR:     { w: 3, h: 2, logic: true,  name: 'OR',     ins: [[0, 20], [0, 60]], out: [120, 40], fn: (a, b) => a | b },
    XOR:    { w: 3, h: 2, logic: true,  name: 'XOR',    ins: [[0, 20], [0, 60]], out: [120, 40], fn: (a, b) => a ^ b },
    NOR:    { w: 3, h: 2, logic: true,  name: 'NOR',    ins: [[0, 20], [0, 60]], out: [120, 40], fn: (a, b) => (a | b) ^ 1 },
    NOT:    { w: 3, h: 2, logic: true,  name: 'NOT',    ins: [[0, 40]],          out: [120, 40], fn: (a) => a ^ 1 },
    TOGGLE: { w: 2, h: 2, logic: false, name: 'Switch', ins: [],                 out: [80, 40] },
    LED:    { w: 2, h: 2, logic: false, name: 'Lamp',   ins: [[0, 40]],          out: null }
  });

  const PALETTE = ['AND', 'OR', 'NOT', 'XOR', 'NOR', 'TOGGLE', 'LED'];

  function createCircuit() {
    return {
      name: 'Untitled',
      nextId: 1,
      gates: new Map(),   // id → { id, type, x, y, label? }   (x, y in grid cells)
      wires: new Map(),   // id → { id, from: 'g1:out', to: 'g3:in0' }
      toggles: new Map()  // toggle gate id → 0 | 1
    };
  }

  /* One state object holds the circuit plus the live simulation buffers. */
  function createState() {
    return {
      circuit: createCircuit(),
      pinState: new Map(), // pin id → 0 | 1, the committed values of the last tick
      tick: 0
    };
  }

  // ── pins ────────────────────────────────────────────────────────────────
  const pinId = (gateId, name) => gateId + ':' + name;

  function parsePin(id) {
    const m = /^(g\d+):(out|in(\d+))$/.exec(String(id));
    if (!m) return null;
    return { gateId: m[1], name: m[2], dir: m[2] === 'out' ? 'out' : 'in', index: m[3] ? Number(m[3]) : 0 };
  }

  /* Pins are derived from the gate type and ID, never stored. */
  function pinsOf(gate) {
    const def = TYPES[gate.type];
    const ox = gate.x * GRID.cell, oy = gate.y * GRID.cell;
    const pins = def.ins.map((p, i) => ({
      id: pinId(gate.id, 'in' + i), gateId: gate.id, dir: 'in', index: i,
      dx: p[0], dy: p[1], x: ox + p[0], y: oy + p[1]
    }));
    if (def.out) {
      pins.push({ id: pinId(gate.id, 'out'), gateId: gate.id, dir: 'out', index: 0,
        dx: def.out[0], dy: def.out[1], x: ox + def.out[0], y: oy + def.out[1] });
    }
    return pins;
  }

  function pinPosition(circuit, id) {
    const p = parsePin(id);
    const gate = p && circuit.gates.get(p.gateId);
    if (!gate) return null;
    return pinsOf(gate).find((pin) => pin.id === id) || null;
  }

  function wireInto(circuit, inputPinId) {
    for (const wire of circuit.wires.values()) if (wire.to === inputPinId) return wire;
    return null;
  }

  function wiresOfGate(circuit, gateId) {
    const prefix = gateId + ':';
    const out = [];
    for (const wire of circuit.wires.values()) {
      if (wire.from.startsWith(prefix) || wire.to.startsWith(prefix)) out.push(wire);
    }
    return out;
  }

  // ── placement ───────────────────────────────────────────────────────────
  function inBounds(type, x, y) {
    const def = TYPES[type];
    return Number.isInteger(x) && Number.isInteger(y) &&
      x >= 0 && y >= 0 && x + def.w <= GRID.cols && y + def.h <= GRID.rows;
  }

  function overlapping(circuit, type, x, y, ignoreId) {
    const a = TYPES[type];
    for (const g of circuit.gates.values()) {
      if (g.id === ignoreId) continue;
      const b = TYPES[g.type];
      if (x < g.x + b.w && x + a.w > g.x && y < g.y + b.h && y + a.h > g.y) return g;
    }
    return null;
  }

  function canPlace(circuit, type, x, y, ignoreId) {
    if (!TYPES[type]) return { ok: false, reason: 'Unknown part' };
    if (!inBounds(type, x, y)) return { ok: false, reason: 'Off the board' };
    const hit = overlapping(circuit, type, x, y, ignoreId);
    if (hit) return { ok: false, reason: 'Overlaps ' + hit.id };
    return { ok: true };
  }

  /* First free cell, scanning rows then columns. Used for keyboard placement. */
  function firstFreeCell(circuit, type) {
    for (let y = 1; y + TYPES[type].h <= GRID.rows; y++) {
      for (let x = 1; x + TYPES[type].w <= GRID.cols; x++) {
        if (canPlace(circuit, type, x, y).ok) return { x, y };
      }
    }
    return null;
  }

  // ── edit operations ─────────────────────────────────────────────────────
  function addGate(state, type, x, y) {
    const c = state.circuit;
    const check = canPlace(c, type, x, y);
    if (!check.ok) return check;
    const gate = { id: 'g' + c.nextId++, type, x, y };
    c.gates.set(gate.id, gate);
    if (type === 'TOGGLE') {
      c.toggles.set(gate.id, 0);
      state.pinState.set(pinId(gate.id, 'out'), 0);
    }
    return { ok: true, gate };
  }

  function moveGate(state, id, x, y) {
    const gate = state.circuit.gates.get(id);
    if (!gate) return { ok: false, reason: 'No such part' };
    const check = canPlace(state.circuit, gate.type, x, y, id);
    if (!check.ok) return check;
    gate.x = x; gate.y = y;
    return { ok: true, gate };
  }

  /* A wire always runs output → input. One output may feed many inputs,
   * including an input on its own gate; one input accepts a single wire. */
  function checkWire(circuit, a, b) {
    const pa = parsePin(a), pb = parsePin(b);
    if (!pa || !pb || !circuit.gates.has(pa.gateId) || !circuit.gates.has(pb.gateId)) {
      return { ok: false, reason: 'That pin no longer exists' };
    }
    if (pa.dir === 'in' && pb.dir === 'in') return { ok: false, reason: 'Two inputs: a wire needs one output to drive it' };
    if (pa.dir === 'out' && pb.dir === 'out') return { ok: false, reason: 'Two outputs would fight: end on an input' };
    const from = pa.dir === 'out' ? a : b;
    const to = pa.dir === 'out' ? b : a;
    const taken = wireInto(circuit, to);
    if (taken) {
      return { ok: false, reason: 'Input already wired from ' + taken.from.replace(':out', '') + '. Click that wire to remove it first', wire: taken };
    }
    return { ok: true, from, to };
  }

  function addWire(state, a, b) {
    const c = state.circuit;
    const check = checkWire(c, a, b);
    if (!check.ok) return check;
    const wire = { id: 'w' + c.nextId++, from: check.from, to: check.to };
    c.wires.set(wire.id, wire);
    // A wire has no delay of its own: the input sees its source at once.
    state.pinState.set(wire.to, state.pinState.get(wire.from) || 0);
    return { ok: true, wire };
  }

  function removeWire(state, id) {
    const wire = state.circuit.wires.get(id);
    if (!wire) return { ok: false, reason: 'No such wire' };
    state.circuit.wires.delete(id);
    state.pinState.set(wire.to, 0); // a floating input reads 0
    return { ok: true, wire };
  }

  /* Removing a gate removes every wire attached to it, its toggle value and
   * its pins, and resets inputs elsewhere that lost their source. */
  function removeGate(state, id) {
    const c = state.circuit;
    const gate = c.gates.get(id);
    if (!gate) return { ok: false, reason: 'No such part' };
    const removedWires = wiresOfGate(c, id);
    for (const wire of removedWires) {
      c.wires.delete(wire.id);
      if (!wire.to.startsWith(id + ':')) state.pinState.set(wire.to, 0);
    }
    for (const pin of pinsOf(gate)) state.pinState.delete(pin.id);
    c.toggles.delete(id);
    c.gates.delete(id);
    return { ok: true, gate, removedWires };
  }

  function setLabel(state, id, label) {
    const gate = state.circuit.gates.get(id);
    if (!gate) return { ok: false, reason: 'No such part' };
    const text = String(label || '').trim().slice(0, 12);
    if (text) gate.label = text; else delete gate.label;
    return { ok: true, gate };
  }

  GC.model = {
    GRID, TYPES, PALETTE,
    createCircuit, createState,
    pinId, parsePin, pinsOf, pinPosition, wireInto, wiresOfGate,
    inBounds, overlapping, canPlace, firstFreeCell,
    addGate, moveGate, checkWire, addWire, removeWire, removeGate, setLabel
  };
})(typeof window !== 'undefined' ? window : globalThis);
