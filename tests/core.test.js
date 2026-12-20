/* Run with:  node tests/core.test.js
 * Exercises the model, engine, storage and presets without a browser. */
'use strict';
const assert = require('assert');
const path = require('path');
for (const f of ['model', 'engine', 'storage', 'presets']) require(path.join('..', 'js', f + '.js'));
const { model, engine, storage, presets } = globalThis.GC;

let passed = 0;
function test(name, fn) { fn(); passed++; console.log('  ok  ' + name); }
function loadPreset(key) {
  const state = model.createState();
  const result = storage.validate(JSON.parse(JSON.stringify(presets[key].data)));
  assert.ok(result.ok, (result.errors || []).join(' '));
  storage.load(state, result);
  return state;
}
const out = (state, id) => state.pinState.get(id + ':out') || 0;

test('AND truth table lights the lamp only for 11', () => {
  const state = model.createState();
  const a = model.addGate(state, 'TOGGLE', 1, 1).gate, b = model.addGate(state, 'TOGGLE', 1, 5).gate;
  const and = model.addGate(state, 'AND', 6, 3).gate, led = model.addGate(state, 'LED', 12, 3).gate;
  assert.ok(model.addWire(state, a.id + ':out', and.id + ':in0').ok);
  assert.ok(model.addWire(state, and.id + ':in1', b.id + ':out').ok, 'wire may be started from the input end');
  assert.ok(model.addWire(state, and.id + ':out', led.id + ':in0').ok);
  for (const [x, y] of [[0, 0], [0, 1], [1, 0], [1, 1]]) {
    engine.setToggle(state, a.id, x); engine.setToggle(state, b.id, y);
    engine.stepSimulation(state);
    assert.strictEqual(engine.valueOf(state, led), x & y, 'inputs ' + x + y);
  }
});

test('wiring rules: in-in, out-out and occupied inputs are refused', () => {
  const state = loadPreset('half-adder');
  assert.ok(!model.addWire(state, 'g3:in0', 'g4:in0').ok);
  assert.ok(!model.addWire(state, 'g3:out', 'g4:out').ok);
  const before = state.circuit.wires.size;
  const r = model.addWire(state, 'g2:out', 'g3:in0');
  assert.ok(!r.ok && /already wired/.test(r.reason));
  assert.strictEqual(state.circuit.wires.size, before);
  assert.strictEqual(model.wireInto(state.circuit, 'g3:in0').from, 'g1:out', 'original wire kept');
});

test('deleting a gate removes its three wires and resets orphaned inputs', () => {
  const state = loadPreset('half-adder');
  engine.setToggle(state, 'g2', 1);
  engine.stepSimulation(state);
  assert.strictEqual(state.pinState.get('g6:in0'), 1);
  const r = model.removeGate(state, 'g4');
  assert.strictEqual(r.removedWires.length, 3);
  assert.ok(!state.circuit.gates.has('g4'));
  for (const w of state.circuit.wires.values()) assert.ok(!/^g4:/.test(w.from) && !/^g4:/.test(w.to));
  for (const key of state.pinState.keys()) assert.ok(!key.startsWith('g4:'), 'pin ' + key + ' left behind');
  assert.strictEqual(state.pinState.get('g6:in0'), 0, 'lamp input reset');
  engine.stepSimulation(state); // steps again without an error
});

test('half adder: flip B, one tick later the result reads 10', () => {
  const state = loadPreset('half-adder');
  assert.deepStrictEqual([engine.valueOf(state, state.circuit.gates.get('g6')), engine.valueOf(state, state.circuit.gates.get('g5'))], [0, 1]);
  engine.setToggle(state, 'g2', 1);
  assert.deepStrictEqual([state.pinState.get('g3:in1'), state.pinState.get('g4:in1')], [1, 1], 'switch reaches inputs at once');
  assert.deepStrictEqual([out(state, 'g4'), out(state, 'g3')], [0, 1], 'outputs hold until the tick');
  engine.stepSimulation(state);
  assert.deepStrictEqual([out(state, 'g4'), out(state, 'g3')], [1, 0]);
});

function latchTrace(reverse) {
  const state = loadPreset('sr-latch');
  if (reverse) state.circuit.gates = new Map([...state.circuit.gates].reverse());
  const rows = [];
  const snap = () => rows.push([state.circuit.toggles.get('g2'), state.circuit.toggles.get('g1'), out(state, 'g3'), out(state, 'g4')]);
  engine.setToggle(state, 'g2', 1); snap();          // tick 0: raise Set
  engine.stepSimulation(state); snap();              // tick 1
  engine.stepSimulation(state); snap();              // tick 2
  engine.setToggle(state, 'g2', 0); engine.stepSimulation(state); snap(); // tick 3: release Set
  engine.stepSimulation(state); snap();              // still holding
  return rows;
}

test('SR latch follows the documented trace', () => {
  assert.deepStrictEqual(latchTrace(false), [
    [1, 0, 0, 1],
    [1, 0, 0, 0],
    [1, 0, 1, 0],
    [0, 0, 1, 0],
    [0, 0, 1, 0]
  ]);
});

test('reversing gate evaluation order preserves the trace', () => {
  assert.deepStrictEqual(latchTrace(true), latchTrace(false));
});

test('latch resets after Reset is held for two ticks', () => {
  const state = loadPreset('sr-latch');
  engine.setToggle(state, 'g2', 1); engine.stepSimulation(state); engine.stepSimulation(state); engine.setToggle(state, 'g2', 0); engine.stepSimulation(state);
  assert.deepStrictEqual([out(state, 'g3'), out(state, 'g4')], [1, 0]);
  engine.setToggle(state, 'g1', 1); engine.stepSimulation(state); engine.stepSimulation(state); engine.setToggle(state, 'g1', 0); engine.stepSimulation(state);
  assert.deepStrictEqual([out(state, 'g3'), out(state, 'g4')], [0, 1]);
});

test('a NOT gate fed back into itself inverts on every tick', () => {
  const state = loadPreset('oscillator');
  const seen = [];
  for (let i = 0; i < 6; i++) { engine.stepSimulation(state); seen.push(engine.valueOf(state, state.circuit.gates.get('g2'))); }
  assert.deepStrictEqual(seen, [1, 0, 1, 0, 1, 0]);
  assert.strictEqual(state.tick, 6);
});

test('a 200-gate inverter ring runs 5,000 ticks without recursion trouble', () => {
  const state = model.createState();
  const c = state.circuit;
  for (let i = 0; i < 200; i++) { const id = 'g' + c.nextId++; c.gates.set(id, { id, type: 'NOT', x: 0, y: 0 }); }
  const ids = [...c.gates.keys()];
  ids.forEach((id, i) => { const w = 'w' + c.nextId++; c.wires.set(w, { id: w, from: id + ':out', to: ids[(i + 1) % ids.length] + ':in0' }); });
  for (let i = 0; i < 5000; i++) engine.stepSimulation(state);
  assert.strictEqual(state.tick, 5000);
});

test('clock: one timer, Step adds exactly one', () => {
  const state = loadPreset('oscillator');
  let ticks = 0;
  const realSet = globalThis.setInterval, realClear = globalThis.clearInterval;
  const live = new Set(); let n = 0;
  globalThis.setInterval = () => { live.add(++n); return n; };
  globalThis.clearInterval = (id) => live.delete(id);
  try {
    const clock = engine.createClock(state, () => ticks++);
    clock.play(); clock.play(); clock.setSpeed(50); clock.setSpeed(1000); clock.play();
    assert.strictEqual(live.size, 1, 'never more than one interval');
    clock.step();
    assert.strictEqual(live.size, 0, 'step pauses playback');
    assert.strictEqual(state.tick, 1);
    clock.setSpeed(120);
    assert.strictEqual(live.size, 0, 'changing speed while paused stays paused');
    clock.step(); clock.step();
    assert.strictEqual(state.tick, 3);
    assert.strictEqual(clock.setSpeed(5), 50); assert.strictEqual(clock.setSpeed(99999), 1000);
  } finally { globalThis.setInterval = realSet; globalThis.clearInterval = realClear; }
});

test('export then import restores the remembered latch bit', () => {
  const state = loadPreset('sr-latch');
  engine.setToggle(state, 'g2', 1); engine.stepSimulation(state); engine.stepSimulation(state);
  engine.setToggle(state, 'g2', 0); engine.stepSimulation(state);
  const text = JSON.stringify(storage.serialize(state, { snapshot: true }));
  const again = model.createState();
  const result = storage.parse(text);
  assert.ok(result.ok);
  storage.load(again, result);
  assert.strictEqual(again.tick, 3);
  assert.deepStrictEqual([out(again, 'g3'), out(again, 'g4')], [1, 0]);
  engine.stepSimulation(again);
  assert.deepStrictEqual([out(again, 'g3'), out(again, 'g4')], [1, 0], 'bit survives the next tick');
  const plain = storage.parse(JSON.stringify(storage.serialize(state)));
  const fresh = model.createState(); storage.load(fresh, plain);
  assert.strictEqual(fresh.tick, 0); assert.strictEqual(out(fresh, 'g3'), 0);
});

test('bad files are rejected with a message', () => {
  const base = () => JSON.parse(JSON.stringify(presets['half-adder'].data));
  assert.ok(!storage.parse('{ not json').ok);
  assert.ok(!storage.validate({ version: 2, gates: [], wires: [] }).ok);
  let d = base(); d.wires[0].to = 'g3:in7'; assert.ok(/input pin/.test(storage.validate(d).errors[0]), 'missing pin');
  d = base(); d.wires[1].to = 'g3:in0'; assert.ok(/already has a wire/.test(storage.validate(d).errors[0]), 'two wires into one input');
  d = base(); d.wires[0].from = 'g5:out'; assert.ok(!storage.validate(d).ok, 'lamp has no output');
  d = base(); d.gates[1].id = 'g1'; assert.ok(!storage.validate(d).ok, 'duplicate id');
  d = base(); d.gates[2].type = 'NAND3'; assert.ok(!storage.validate(d).ok, 'unsupported type');
  d = base(); d.gates[0].value = 2; assert.ok(!storage.validate(d).ok, 'bit values');
  d = base(); d.gates[0].x = 29; assert.ok(!storage.validate(d).ok, 'bounds');
  d = base(); d.gates[3].x = 14; d.gates[3].y = 5; assert.ok(!storage.validate(d).ok, 'overlap');
});

test('a stale counter cannot cause an id collision', () => {
  const data = { version: 1, nextId: 6,
    gates: [{ id: 'g1', type: 'TOGGLE', x: 2, y: 3, value: 0 }, { id: 'g2', type: 'NOT', x: 6, y: 3 }, { id: 'g3', type: 'LED', x: 10, y: 3 }],
    wires: [{ id: 'w4', from: 'g1:out', to: 'g2:in0' }, { id: 'w92', from: 'g2:out', to: 'g3:in0' }] };
  const state = model.createState();
  const result = storage.validate(data);
  assert.ok(result.ok);
  storage.load(state, result);
  assert.strictEqual(state.circuit.nextId, 93);
  assert.strictEqual(model.addGate(state, 'AND', 14, 3).gate.id, 'g93');
});

test('the documented example file loads', () => {
  const r = storage.validate({ version: 1, nextId: 6,
    gates: [{ id: 'g1', type: 'TOGGLE', x: 2, y: 3, value: 0 }, { id: 'g2', type: 'NOT', x: 6, y: 3 }, { id: 'g3', type: 'LED', x: 10, y: 3 }],
    wires: [{ id: 'w4', from: 'g1:out', to: 'g2:in0' }, { id: 'w5', from: 'g2:out', to: 'g3:in0' }] });
  assert.ok(r.ok);
});

console.log('\n' + passed + ' checks passed');
