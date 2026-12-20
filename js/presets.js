/* GateCraft Lite — presets.js
 * Example circuits in the same version 1 JSON a learner would export.
 * They are loaded through GC.storage.validate() like any other file.
 */
(function (root) {
  'use strict';
  const GC = (root.GC = root.GC || {});

  const HALF_ADDER = {
    version: 1,
    name: 'Half adder',
    nextId: 13,
    gates: [
      { id: 'g1', type: 'TOGGLE', x: 5, y: 4, value: 1, label: 'A' },
      { id: 'g2', type: 'TOGGLE', x: 5, y: 11, value: 0, label: 'B' },
      { id: 'g3', type: 'XOR', x: 14, y: 4 },
      { id: 'g4', type: 'AND', x: 14, y: 11 },
      { id: 'g5', type: 'LED', x: 23, y: 4, label: 'SUM' },
      { id: 'g6', type: 'LED', x: 23, y: 11, label: 'CARRY' }
    ],
    wires: [
      { id: 'w7', from: 'g1:out', to: 'g3:in0' },
      { id: 'w8', from: 'g1:out', to: 'g4:in0' },
      { id: 'w9', from: 'g2:out', to: 'g3:in1' },
      { id: 'w10', from: 'g2:out', to: 'g4:in1' },
      { id: 'w11', from: 'g3:out', to: 'g5:in0' },
      { id: 'w12', from: 'g4:out', to: 'g6:in0' }
    ],
    // A = 1, B = 0 has already settled: Sum is lit, Carry is dark.
    snapshot: { tick: 0, outputs: { g3: 1, g4: 0 } }
  };

  const SR_LATCH = {
    version: 1,
    name: 'SR latch',
    nextId: 13,
    gates: [
      { id: 'g1', type: 'TOGGLE', x: 5, y: 4, value: 0, label: 'RESET' },
      { id: 'g2', type: 'TOGGLE', x: 5, y: 11, value: 0, label: 'SET' },
      { id: 'g3', type: 'NOR', x: 14, y: 4 },
      { id: 'g4', type: 'NOR', x: 14, y: 10 },
      { id: 'g5', type: 'LED', x: 23, y: 4, label: 'Q' },
      { id: 'g6', type: 'LED', x: 23, y: 10, label: 'Q\u0305' }
    ],
    wires: [
      { id: 'w7', from: 'g1:out', to: 'g3:in0' },
      { id: 'w8', from: 'g2:out', to: 'g4:in1' },
      { id: 'w9', from: 'g3:out', to: 'g4:in0' },
      { id: 'w10', from: 'g4:out', to: 'g3:in1' },
      { id: 'w11', from: 'g3:out', to: 'g5:in0' },
      { id: 'w12', from: 'g4:out', to: 'g6:in0' }
    ],
    // Seeded to a known reset state: Q = 0, Q-bar = 1.
    snapshot: { tick: 0, outputs: { g3: 0, g4: 1 } }
  };

  const OSCILLATOR = {
    version: 1,
    name: 'Oscillator',
    nextId: 5,
    gates: [
      { id: 'g1', type: 'NOT', x: 11, y: 7 },
      { id: 'g2', type: 'LED', x: 20, y: 7, label: 'CLK' }
    ],
    wires: [
      { id: 'w3', from: 'g1:out', to: 'g1:in0' },
      { id: 'w4', from: 'g1:out', to: 'g2:in0' }
    ],
    snapshot: { tick: 0, outputs: { g1: 0 } }
  };

  GC.presets = {
    'half-adder': { title: 'Half adder', data: HALF_ADDER },
    'sr-latch': { title: 'SR latch', data: SR_LATCH },
    'oscillator': { title: 'Oscillator', data: OSCILLATOR }
  };
})(typeof window !== 'undefined' ? window : globalThis);
