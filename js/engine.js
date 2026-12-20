/* GateCraft Lite — engine.js
 * Logic evaluation with two buffers, the tick counter and the single timer.
 *
 * state.pinState is the committed picture of the board after the last tick.
 * stepSimulation() reads only from it, builds a separate nextPins map, then
 * swaps the two. No gate ever calls another gate, so a feedback loop costs one
 * pass over the gate list per tick and cannot overflow the stack.
 */
(function (root) {
  'use strict';
  const GC = (root.GC = root.GC || {});
  const { TYPES, pinId } = GC.model;

  const SPEED_MIN = 50, SPEED_MAX = 1000, TRACE_LENGTH = 48;

  function diffPins(before, after) {
    const rose = [], fell = [];
    const keys = new Set([...before.keys(), ...after.keys()]);
    for (const key of keys) {
      const a = before.get(key) || 0, b = after.get(key) || 0;
      if (a === b) continue;
      (b ? rose : fell).push(key);
    }
    return { rose, fell };
  }

  /* One tick = one gate delay. */
  function stepSimulation(state) {
    const circuit = state.circuit;
    const current = state.pinState;

    // 1 + 2. Every logic gate reads the previous tick's pins exactly once and
    //        writes its result into nextOut. Switches join as sources.
    const nextOut = new Map();
    for (const gate of circuit.gates.values()) {
      const def = TYPES[gate.type];
      if (gate.type === 'TOGGLE') {
        nextOut.set(gate.id, circuit.toggles.get(gate.id) ? 1 : 0);
      } else if (def.logic) {
        const inputs = def.ins.map((_, i) => current.get(pinId(gate.id, 'in' + i)) || 0);
        nextOut.set(gate.id, def.fn(...inputs) & 1);
      }
    }

    // 3. A fresh buffer: outputs first, then each source copied down its wires.
    const nextPins = new Map();
    for (const [gateId, value] of nextOut) nextPins.set(pinId(gateId, 'out'), value);
    for (const wire of circuit.wires.values()) nextPins.set(wire.to, nextPins.get(wire.from) || 0);

    // 4. Swap, count, report what changed so the renderer can animate it.
    const changes = diffPins(current, nextPins);
    state.pinState = nextPins;
    state.tick += 1;
    return changes;
  }

  /* A switch adds no delay: its output and every input it feeds change now. */
  function setToggle(state, id, value) {
    const circuit = state.circuit;
    if (!circuit.toggles.has(id)) return { rose: [], fell: [] };
    const bit = value ? 1 : 0;
    const before = new Map(state.pinState);
    circuit.toggles.set(id, bit);
    const out = pinId(id, 'out');
    state.pinState.set(out, bit);
    for (const wire of circuit.wires.values()) if (wire.from === out) state.pinState.set(wire.to, bit);
    return diffPins(before, state.pinState);
  }

  /* Rebuild every pin from committed logic outputs, switches and wires.
   * Used when a circuit is loaded, with or without a saved snapshot. */
  function rebuildPins(state, outputs) {
    const circuit = state.circuit;
    const pins = new Map();
    for (const gate of circuit.gates.values()) {
      const def = TYPES[gate.type];
      if (gate.type === 'TOGGLE') pins.set(pinId(gate.id, 'out'), circuit.toggles.get(gate.id) ? 1 : 0);
      else if (def.logic) pins.set(pinId(gate.id, 'out'), outputs && outputs[gate.id] ? 1 : 0);
    }
    for (const wire of circuit.wires.values()) pins.set(wire.to, pins.get(wire.from) || 0);
    state.pinState = pins;
  }

  function logicOutputs(state) {
    const outputs = {};
    for (const gate of state.circuit.gates.values()) {
      if (TYPES[gate.type].logic) outputs[gate.id] = state.pinState.get(pinId(gate.id, 'out')) || 0;
    }
    return outputs;
  }

  /* The value a part shows to the learner: a lamp shows its incoming pin. */
  function valueOf(state, gate) {
    if (gate.type === 'LED') return state.pinState.get(pinId(gate.id, 'in0')) || 0;
    return state.pinState.get(pinId(gate.id, 'out')) || 0;
  }

  /* ── clock ─────────────────────────────────────────────────────────────
   * Exactly one interval exists at a time. Step always pauses first, so a
   * single Step adds exactly one to the counter. */
  function createClock(state, onTick) {
    let timer = null;
    let speed = 400;
    const trace = []; // recent samples of switches and lamps for the analyser

    function sample() {
      const values = {};
      for (const gate of state.circuit.gates.values()) {
        if (gate.type === 'TOGGLE' || gate.type === 'LED') values[gate.id] = valueOf(state, gate);
      }
      trace.push({ tick: state.tick, values });
      if (trace.length > TRACE_LENGTH) trace.shift();
    }

    function tick() {
      const changes = stepSimulation(state);
      sample();
      onTick(changes);
    }

    const clock = {
      trace,
      get running() { return timer !== null; },
      get speed() { return speed; },
      play() {
        if (timer !== null) return;
        timer = setInterval(tick, speed);
      },
      pause() {
        if (timer === null) return;
        clearInterval(timer);
        timer = null;
      },
      step() {
        clock.pause();
        tick();
      },
      setSpeed(ms) {
        speed = Math.min(SPEED_MAX, Math.max(SPEED_MIN, Math.round(Number(ms) || speed)));
        if (timer !== null) {           // replace the old timer, never stack a second one
          clearInterval(timer);
          timer = setInterval(tick, speed);
        }
        return speed;
      },
      resetTrace() { trace.length = 0; sample(); },
      sample
    };
    return clock;
  }

  GC.engine = {
    SPEED_MIN, SPEED_MAX, TRACE_LENGTH,
    stepSimulation, setToggle, rebuildPins, logicOutputs, valueOf, createClock, diffPins
  };
})(typeof window !== 'undefined' ? window : globalThis);
