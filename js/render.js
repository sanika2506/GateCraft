/* GateCraft Lite — render.js
 * SVG layers (grid, wires, gates, overlay), signal styles and animation
 * cleanup, plus the read-only panels beside the board.
 *
 * The simulation owns the values. Everything here follows a committed change
 * and can be cancelled at any moment without affecting the next tick.
 */
(function (root) {
  'use strict';
  const GC = (root.GC = root.GC || {});
  const { GRID, TYPES, pinsOf, pinPosition, wireInto } = GC.model;
  const CELL = GRID.cell, W = GRID.cols * CELL, H = GRID.rows * CELL;
  const NS = 'http://www.w3.org/2000/svg';

  let app, svg, layers;
  const gateEls = new Map();   // gate id → { g, body, pins: Map(pin id → { g, val }) }
  const wireEls = new Map();   // wire id → { g, high, spark, length, from }
  let junctionEls = [];        // [{ el, src }]
  const running = new Set();   // live Animation objects, cancellable as a group
  const reduceMotion = root.matchMedia ? root.matchMedia('(prefers-reduced-motion: reduce)') : { matches: false };

  function el(name, attrs, kids) {
    const node = document.createElementNS(NS, name);
    if (attrs) for (const k in attrs) if (attrs[k] !== undefined && attrs[k] !== null) node.setAttribute(k, attrs[k]);
    if (kids) for (const kid of [].concat(kids)) if (kid) node.appendChild(typeof kid === 'string' ? document.createTextNode(kid) : kid);
    return node;
  }
  const clear = (node) => { while (node.firstChild) node.removeChild(node.firstChild); };
  const motionOK = () => !reduceMotion.matches;

  // ── animation bookkeeping ───────────────────────────────────────────────
  function play(node, frames, options) {
    if (!motionOK() || !node.animate) return null;
    const anim = node.animate(frames, options);
    running.add(anim);
    const done = () => running.delete(anim);
    anim.onfinish = done; anim.oncancel = done;
    return anim;
  }
  function cancelAnimations() {
    for (const anim of [...running]) anim.cancel();
    running.clear();
  }

  // ── symbols ─────────────────────────────────────────────────────────────
  const SHAPES = {
    AND:  { body: 'M26 12H62A28 28 0 0 1 62 68H26Z', stubs: 'M0 20H26M0 60H26M90 40H120', tx: 56 },
    OR:   { body: 'M22 12C44 12 72 16 92 40C72 64 44 68 22 68C33 52 33 28 22 12Z', stubs: 'M0 20H26M0 60H26M92 40H120', tx: 56 },
    XOR:  { body: 'M30 12C50 12 76 16 94 40C76 64 50 68 30 68C41 52 41 28 30 12Z', extra: 'M21 12C32 28 32 52 21 68', stubs: 'M0 20H25M0 60H25M94 40H120', tx: 62 },
    NOR:  { body: 'M22 12C42 12 68 16 86 40C68 64 42 68 22 68C33 52 33 28 22 12Z', bubble: [91.5, 40], stubs: 'M0 20H26M0 60H26M97 40H120', tx: 53 },
    NOT:  { body: 'M30 14L82 40L30 66Z', bubble: [87.5, 40], stubs: 'M0 40H30M93 40H120', tx: 48 }
  };

  function symbol(type) {
    const parts = [];
    if (type === 'TOGGLE') {
      parts.push(el('path', { class: 'stub', d: 'M60 40H80' }));
      parts.push(el('rect', { class: 'body', x: 8, y: 16, width: 52, height: 48 }));
      parts.push(el('text', { class: 'sw-mark sw-0', x: 25, y: 28 }, '0'));
      parts.push(el('text', { class: 'sw-mark sw-1', x: 43, y: 28 }, '1'));
      parts.push(el('rect', { class: 'sw-track', x: 16, y: 33, width: 36, height: 18, rx: 9 }));
      parts.push(el('circle', { class: 'sw-knob', cx: 25, cy: 42, r: 6.5 }));
    } else if (type === 'LED') {
      parts.push(el('path', { class: 'stub', d: 'M0 40H24' }));
      parts.push(el('circle', { class: 'led-ring', cx: 46, cy: 40, r: 22 }));
      parts.push(el('circle', { class: 'body', cx: 46, cy: 40, r: 22 }));
      parts.push(el('circle', { class: 'led-core', cx: 46, cy: 40, r: 15 }));
      parts.push(el('path', { class: 'led-rays', d: 'M72 40h5M65 21l3.5-3.5M65 59l3.5 3.5M27 21l-3.5-3.5M27 59l-3.5 3.5' }));
      parts.push(el('text', { class: 'led-val', x: 46, y: 44.5 }, '0'));
    } else {
      const s = SHAPES[type];
      parts.push(el('path', { class: 'stub', d: s.stubs }));
      if (s.extra) parts.push(el('path', { class: 'body-extra', d: s.extra }));
      parts.push(el('path', { class: 'body', d: s.body }));
      if (s.bubble) parts.push(el('circle', { class: 'body bubble', cx: s.bubble[0], cy: s.bubble[1], r: 5 }));
      parts.push(el('text', { class: 'type', x: s.tx, y: 43.5 }, type));
    }
    return parts;
  }

  /* Small standalone symbol for the palette and the parts table. */
  function symbolSVG(type) {
    const def = TYPES[type];
    const node = el('svg', { viewBox: '0 0 ' + def.w * CELL + ' ' + def.h * CELL, class: 'sym sym-' + type, 'aria-hidden': 'true', focusable: 'false' });
    for (const part of symbol(type)) node.appendChild(part);
    return node;
  }

  // ── wire routing ────────────────────────────────────────────────────────
  function simplify(pts) {
    const out = [];
    for (const p of pts) {
      const n = out.length;
      if (n && out[n - 1][0] === p[0] && out[n - 1][1] === p[1]) continue;
      if (n > 1 && ((out[n - 2][0] === out[n - 1][0] && out[n - 1][0] === p[0]) || (out[n - 2][1] === out[n - 1][1] && out[n - 1][1] === p[1]))) out.pop();
      out.push(p);
    }
    return out;
  }

  /* Orthogonal route on a 20 px lattice. Forward wires turn in a lane just
   * before the target pin; feedback wires leave to the right, detour between
   * or below the parts, and come back in from the left. */
  function routeWire(circuit, wire) {
    const S = pinPosition(circuit, wire.from), T = pinPosition(circuit, wire.to);
    if (!S || !T) return null;
    const sg = circuit.gates.get(S.gateId), tg = circuit.gates.get(T.gateId);
    const lane = TYPES[tg.type].ins.length > 1 && T.index === 0 ? 40 : 20;
    const turnX = T.x - lane;
    if (T.x >= S.x) {
      const tx = Math.max(turnX, Math.min(S.x + 20, T.x));
      return simplify([[S.x, S.y], [tx, S.y], [tx, T.y], [T.x, T.y]]);
    }
    const outX = S.x + (T.y >= S.y ? 20 : 40);
    let detourY;
    if (Math.abs(T.y - S.y) >= 120) {
      detourY = T.y + (S.y < T.y ? -80 : 80);
    } else {
      const below = Math.max(sg.y + TYPES[sg.type].h, tg.y + TYPES[tg.type].h) * CELL + 20;
      detourY = below <= H ? below : Math.min(sg.y, tg.y) * CELL - 20;
    }
    return simplify([[S.x, S.y], [outX, S.y], [outX, detourY], [turnX, detourY], [turnX, T.y], [T.x, T.y]]);
  }

  /* Walk every route in 20 px steps to find junctions (three or more branches
   * of one source meeting) and bridges (a horizontal run crossing the
   * vertical run of a different source). */
  function layoutWires(circuit) {
    const routes = [];
    for (const wire of circuit.wires.values()) {
      const pts = routeWire(circuit, wire);
      if (pts) routes.push({ id: wire.id, src: wire.from, pts });
    }
    const key = (x, y) => x + ',' + y;
    const adj = new Map();
    const link = (m, a, b) => { if (!m.has(a)) m.set(a, new Set()); m.get(a).add(b); };
    for (const r of routes) {
      if (!adj.has(r.src)) adj.set(r.src, new Map());
      const m = adj.get(r.src);
      for (let i = 1; i < r.pts.length; i++) {
        const [ax, ay] = r.pts[i - 1], [bx, by] = r.pts[i];
        const sx = Math.sign(bx - ax) * 20, sy = Math.sign(by - ay) * 20;
        let x = ax, y = ay, guard = 0;
        while ((x !== bx || y !== by) && guard++ < 400) {
          const nx = x + sx, ny = y + sy;
          link(m, key(x, y), key(nx, ny)); link(m, key(nx, ny), key(x, y));
          x = nx; y = ny;
        }
      }
    }
    const junctions = [];
    for (const [src, m] of adj) {
      for (const [node, set] of m) {
        if (set.size >= 3) { const [x, y] = node.split(',').map(Number); junctions.push({ x, y, src }); }
      }
    }
    for (const r of routes) {
      r.hops = new Map();
      for (let i = 1; i < r.pts.length; i++) {
        const [ax, ay] = r.pts[i - 1], [bx, by] = r.pts[i];
        if (ay !== by) continue;
        const dir = Math.sign(bx - ax), xs = [];
        for (let x = ax + dir * 20; x !== bx; x += dir * 20) {
          for (const [src, m] of adj) {
            if (src === r.src) continue;
            const set = m.get(key(x, ay));
            if (set && set.has(key(x, ay - 20)) && set.has(key(x, ay + 20))) { xs.push(x); break; }
          }
        }
        if (xs.length) r.hops.set(i, xs);
      }
      r.d = pathData(r.pts, r.hops);
    }
    return { routes, junctions };
  }

  function pathData(pts, hops) {
    let d = 'M' + pts[0][0] + ' ' + pts[0][1];
    for (let i = 1; i < pts.length; i++) {
      const [ax, ay] = pts[i - 1], [bx, by] = pts[i];
      const xs = hops && hops.get(i);
      if (xs) {
        const dir = Math.sign(bx - ax);
        for (const x of xs) d += 'H' + (x - dir * 5) + 'A5 5 0 0 ' + (dir > 0 ? 1 : 0) + ' ' + (x + dir * 5) + ' ' + ay;
        d += 'H' + bx;
      } else d += 'L' + bx + ' ' + by;
    }
    return d;
  }

  // ── static layers ───────────────────────────────────────────────────────
  function buildGrid() {
    const g = layers.grid;
    clear(g);
    g.appendChild(el('rect', { class: 'sheet', x: 0, y: 0, width: W, height: H }));
    g.appendChild(el('rect', { class: 'sheet-dots', x: 0, y: 0, width: W, height: H, fill: 'url(#gc-dots)' }));
    g.appendChild(el('rect', { class: 'sheet-marks', x: 0, y: 0, width: W, height: H, fill: 'url(#gc-marks)' }));
    g.appendChild(el('rect', { class: 'sheet-frame', x: 0, y: 0, width: W, height: H }));
    const zones = el('g', { class: 'zones', 'aria-hidden': 'true' });
    for (let c = 0; c < GRID.cols; c++) {
      zones.appendChild(el('text', { x: c * CELL + CELL / 2, y: -9 }, String(c + 1).padStart(2, '0')));
      zones.appendChild(el('path', { d: 'M' + c * CELL + ' -6V0' }));
    }
    for (let r = 0; r < GRID.rows; r++) {
      zones.appendChild(el('text', { x: -14, y: r * CELL + CELL / 2 + 3 }, String.fromCharCode(65 + r)));
      zones.appendChild(el('path', { d: 'M-6 ' + r * CELL + 'H0' }));
    }
    g.appendChild(zones);
  }

  const cellName = (x, y) => String.fromCharCode(65 + y) + String(x + 1).padStart(2, '0');

  function pinLabel(circuit, pin, value) {
    const gate = circuit.gates.get(pin.gateId);
    const what = pin.dir === 'out' ? 'output' : 'input ' + (pin.index + 1);
    const wired = pin.dir === 'in' ? (wireInto(circuit, pin.id) ? ', wired' : ', free') : '';
    return TYPES[gate.type].name + ' ' + gate.id + ' ' + what + ', value ' + value + wired;
  }

  function buildGate(gate) {
    const def = TYPES[gate.type];
    const w = def.w * CELL, h = def.h * CELL;
    const g = el('g', {
      class: 'gate is-' + gate.type, 'data-id': gate.id, tabindex: 0, role: 'button',
      transform: 'translate(' + gate.x * CELL + ' ' + gate.y * CELL + ')'
    });
    const body = el('g', { class: 'gate-body' });
    body.appendChild(el('rect', { class: 'gate-hit', x: 2, y: 2, width: w - 4, height: h - 4 }));
    for (const part of symbol(gate.type)) body.appendChild(part);
    const io = gate.type === 'TOGGLE' || gate.type === 'LED';
    if (io) {
      body.appendChild(el('text', { class: 'label', x: gate.type === 'LED' ? 46 : 34, y: 9 }, gate.label || ''));
      body.appendChild(el('text', { class: 'ref', x: gate.type === 'LED' ? 46 : 34, y: 77, 'text-anchor': 'middle' }, gate.id));
    } else {
      body.appendChild(el('text', { class: 'ref', x: 26, y: 7 }, gate.id));
    }
    // selection: drafting corner marks and a visible removal control
    body.appendChild(el('path', { class: 'sel-marks', d:
      'M-4 8V-4H8M' + (w - 8) + ' -4H' + (w + 4) + 'V8M' + (w + 4) + ' ' + (h - 8) + 'V' + (h + 4) + 'H' + (w - 8) + 'M8 ' + (h + 4) + 'H-4V' + (h - 8) }));
    g.appendChild(body);

    const pins = new Map();
    for (const pin of pinsOf(gate)) {
      const pg = el('g', {
        class: 'pin pin-' + pin.dir, 'data-pin': pin.id, tabindex: 0, role: 'button',
        transform: 'translate(' + pin.dx + ' ' + pin.dy + ')'
      });
      pg.appendChild(el('circle', { class: 'pin-hit', r: 12 }));
      pg.appendChild(el('circle', { class: 'pin-halo', r: 8.5 }));
      pg.appendChild(el('circle', { class: 'pin-dot', r: 4 }));
      const val = el('text', { class: 'pin-val', x: pin.dir === 'out' ? -8 : 8, y: -6, 'text-anchor': pin.dir === 'out' ? 'end' : 'start' }, '0');
      pg.appendChild(val);
      g.appendChild(pg);
      pins.set(pin.id, { g: pg, val, pin });
    }
    const del = el('g', { class: 'gate-del', role: 'button', tabindex: -1, 'aria-label': 'Delete ' + TYPES[gate.type].name + ' ' + gate.id, transform: 'translate(' + (w + 4) + ' -4)' });
    del.appendChild(el('rect', { x: -9, y: -9, width: 18, height: 18 }));
    del.appendChild(el('path', { d: 'M-4 -4L4 4M4 -4L-4 4' }));
    g.appendChild(del);
    gateEls.set(gate.id, { g, body, pins, del });
    return g;
  }

  function buildWires() {
    const circuit = app.state.circuit;
    const layout = layoutWires(circuit);
    clear(layers.wires);
    wireEls.clear();
    junctionEls = [];
    for (const r of layout.routes) {
      const g = el('g', { class: 'wire', 'data-id': r.id, tabindex: 0, role: 'button' });
      g.appendChild(el('path', { class: 'wire-hit', d: r.d }));
      g.appendChild(el('path', { class: 'wire-low', d: r.d }));
      const high = el('path', { class: 'wire-high', d: r.d });
      const spark = el('path', { class: 'wire-spark', d: r.d });
      g.appendChild(high); g.appendChild(spark);
      layers.wires.appendChild(g);
      wireEls.set(r.id, { g, high, spark, from: r.src, minX: Math.min(...r.pts.map((p) => p[0])), length: 0 });
    }
    for (const j of layout.junctions) {
      const dot = el('circle', { class: 'junction', cx: j.x, cy: j.y, r: 3.5 });
      layers.wires.appendChild(dot);
      junctionEls.push({ el: dot, src: j.src });
    }
  }

  /* Full rebuild after an edit. Cheap at this scale and leaves no stale node. */
  function renderAll() {
    cancelAnimations();
    const circuit = app.state.circuit;
    const focused = document.activeElement && document.activeElement.closest ? document.activeElement.closest('.gate, .wire, .pin') : null;
    const focusKey = focused ? (focused.getAttribute('data-pin') || focused.getAttribute('data-id')) : null;

    buildWires();
    clear(layers.gates);
    gateEls.clear();
    for (const gate of circuit.gates.values()) layers.gates.appendChild(buildGate(gate));
    updateSignals(null);
    renderSelection();
    renderPanels();

    if (focusKey) {
      const again = svg.querySelector('[data-pin="' + focusKey + '"], [data-id="' + focusKey + '"]');
      if (again) again.focus({ preventScroll: true });
    }
    document.getElementById('stage').classList.toggle('is-empty', circuit.gates.size === 0);
  }

  /* While a part is dragged only its transform and the wires change. */
  function renderMove(gate) {
    const entry = gateEls.get(gate.id);
    if (entry) entry.g.setAttribute('transform', 'translate(' + gate.x * CELL + ' ' + gate.y * CELL + ')');
    cancelAnimations();
    buildWires();
    updateSignals(null);
    renderSelection();
  }

  // ── signals ─────────────────────────────────────────────────────────────
  function pulseDuration() {
    return app.clock.running ? Math.min(340, Math.max(80, app.clock.speed * 0.7)) : 340;
  }

  /* Paint committed values. `changes` (from the engine) drives edge effects;
   * pass null to paint without motion. Outdated pulses are cancelled first. */
  function updateSignals(changes) {
    cancelAnimations();
    const { circuit, pinState } = app.state;
    const rose = new Set(changes ? changes.rose : []);
    const ms = pulseDuration();

    for (const gate of circuit.gates.values()) {
      const entry = gateEls.get(gate.id);
      if (!entry) continue;
      const value = GC.engine.valueOf(app.state, gate);
      entry.g.classList.toggle('is-high', value === 1);
      for (const [id, p] of entry.pins) {
        const bit = pinState.get(id) || 0;
        p.g.classList.toggle('is-high', bit === 1);
        p.g.classList.toggle('is-wired', p.pin.dir === 'in' && !!wireInto(circuit, id));
        if (p.val.textContent !== String(bit)) p.val.textContent = String(bit);
        p.g.setAttribute('aria-label', pinLabel(circuit, p.pin, bit));
      }
      const name = (gate.label ? gate.label + ', ' : '') + TYPES[gate.type].name + ' ' + gate.id + ' at ' + cellName(gate.x, gate.y);
      if (gate.type === 'TOGGLE') {
        entry.g.setAttribute('aria-label', name + ', ' + (value ? 'on, 1' : 'off, 0') + '. Enter flips it');
        entry.g.setAttribute('aria-pressed', value ? 'true' : 'false');
      } else if (gate.type === 'LED') {
        entry.g.setAttribute('aria-label', name + ', ' + (value ? 'lit, 1' : 'dark, 0'));
        entry.g.querySelector('.led-val').textContent = String(value);
        if (rose.has(gate.id + ':in0')) {
          play(entry.g.querySelector('.led-ring'), [
            { transform: 'scale(1)', opacity: 0.9 }, { transform: 'scale(1.65)', opacity: 0 }
          ], { duration: Math.max(ms, 260), easing: 'cubic-bezier(.2,.7,.2,1)' });
        }
      } else {
        entry.g.setAttribute('aria-label', name + ', output ' + value);
      }
    }

    for (const [id, w] of wireEls) {
      const wire = circuit.wires.get(id);
      if (!wire) continue;
      const bit = pinState.get(wire.from) || 0;
      w.g.classList.toggle('is-high', bit === 1);
      w.g.setAttribute('aria-label', 'Wire ' + wire.from.replace(':out', '') + ' to ' + wire.to.replace(':in', ' input ').replace(/(\d+)$/, (n) => String(Number(n) + 1)) + ', ' + (bit ? 'HIGH' : 'LOW') + '. Enter removes it');
      if (bit && rose.has(wire.from) && motionOK()) {
        const len = w.length || (w.length = w.high.getTotalLength());
        // the HIGH stroke draws itself from the source, led by a short bright dash
        play(w.high, [{ strokeDasharray: len, strokeDashoffset: len }, { strokeDasharray: len, strokeDashoffset: 0 }],
          { duration: ms, easing: 'cubic-bezier(.3,.6,.3,1)' });
        play(w.spark, [
          { strokeDasharray: '14 ' + (len + 14), strokeDashoffset: 14, opacity: 1 },
          { strokeDasharray: '14 ' + (len + 14), strokeDashoffset: -len, opacity: 1, offset: 0.9 },
          { strokeDasharray: '14 ' + (len + 14), strokeDashoffset: -len, opacity: 0 }
        ], { duration: ms * 1.1, easing: 'cubic-bezier(.3,.6,.3,1)' });
      }
    }
    for (const j of junctionEls) j.el.classList.toggle('is-high', (pinState.get(j.src) || 0) === 1);
  }

  // ── selection, ghost, pending wire ──────────────────────────────────────
  function renderSelection() {
    const sel = app.ui.selected;
    for (const [id, entry] of gateEls) entry.g.classList.toggle('is-selected', !!sel && sel.kind === 'gate' && sel.id === id);
    for (const [id, w] of wireEls) w.g.classList.toggle('is-selected', !!sel && sel.kind === 'wire' && sel.id === id);
  }

  function renderOverlay() {
    const g = layers.overlay;
    clear(g);
    const ui = app.ui;
    svg.classList.toggle('is-placing', ui.mode === 'place');
    svg.classList.toggle('is-wiring', ui.mode === 'wire');
    svg.classList.toggle('is-dragging', ui.mode === 'drag');
    svg.classList.remove('from-out', 'from-in');

    if (ui.mode === 'place' && ui.ghost) {
      const def = TYPES[ui.placeType];
      const ghost = el('g', { class: 'ghost' + (ui.ghost.ok ? '' : ' is-invalid'), transform: 'translate(' + ui.ghost.x * CELL + ' ' + ui.ghost.y * CELL + ')' });
      ghost.appendChild(el('rect', { class: 'ghost-box', x: 0, y: 0, width: def.w * CELL, height: def.h * CELL }));
      for (const part of symbol(ui.placeType)) ghost.appendChild(part);
      g.appendChild(ghost);
      if (!ui.ghost.ok) g.appendChild(note(ui.ghost.x * CELL + def.w * CELL / 2, ui.ghost.y * CELL + def.h * CELL + 16, ui.ghost.reason, 'middle'));
    }

    if (ui.mode === 'wire' && ui.wireFrom) {
      const from = pinPosition(app.state.circuit, ui.wireFrom);
      if (from) {
        svg.classList.add(from.dir === 'out' ? 'from-out' : 'from-in');
        const p = ui.pointer || { x: from.x + (from.dir === 'out' ? 40 : -40), y: from.y };
        const mid = Math.round((from.x + p.x) / 40) * 20;
        g.appendChild(el('path', { class: 'pending', d: 'M' + from.x + ' ' + from.y + 'H' + mid + 'V' + p.y + 'H' + p.x }));
        g.appendChild(el('circle', { class: 'pending-end', cx: p.x, cy: p.y, r: 3 }));
      }
    }
    if (ui.reason) g.appendChild(note(ui.reason.x + 14, ui.reason.y - 12, ui.reason.text, 'start'));
  }

  /* A short reason shown beside an invalid target. */
  function note(x, y, text, anchor) {
    const width = text.length * 6.05 + 16;
    let left = anchor === 'middle' ? x - width / 2 : x;
    left = Math.max(4, Math.min(W - width - 4, left));
    const top = Math.max(4, Math.min(H - 24, y - 10));
    const g = el('g', { class: 'note', transform: 'translate(' + left + ' ' + top + ')' });
    g.appendChild(el('rect', { width, height: 20 }));
    g.appendChild(el('text', { x: 8, y: 13.5 }, text));
    return g;
  }

  // ── motion set pieces ───────────────────────────────────────────────────
  /* Opening and preset load: a plotter line sweeps the sheet and the parts
   * and traces appear as it passes. Controls stay live throughout. */
  function playPlot() {
    if (!motionOK()) return;
    const sweep = 720;
    const line = el('path', { class: 'plot-line', d: 'M0 0V' + H });
    layers.overlay.appendChild(line);
    const a = play(line, [{ transform: 'translateX(0px)', opacity: 0.9 }, { transform: 'translateX(' + W + 'px)', opacity: 0.9, offset: 0.94 }, { transform: 'translateX(' + W + 'px)', opacity: 0 }],
      { duration: sweep, easing: 'linear' });
    if (a) a.finished.then(() => line.remove(), () => line.remove());
    for (const gate of app.state.circuit.gates.values()) {
      const entry = gateEls.get(gate.id);
      play(entry.body, [{ opacity: 0, transform: 'translateY(5px)' }, { opacity: 1, transform: 'translateY(0)' }],
        { duration: 220, delay: (gate.x * CELL / W) * sweep, easing: 'cubic-bezier(.2,.7,.2,1)', fill: 'backwards' });
      for (const p of entry.pins.values()) play(p.g, [{ opacity: 0 }, { opacity: 1 }], { duration: 160, delay: (gate.x * CELL / W) * sweep + 80, fill: 'backwards' });
    }
    for (const w of wireEls.values()) {
      const len = w.length || (w.length = w.high.getTotalLength());
      const delay = (w.minX / W) * sweep;
      play(w.g, [{ opacity: 0 }, { opacity: 1 }], { duration: 200, delay, fill: 'backwards' });
      play(w.spark, [
        { strokeDasharray: '18 ' + (len + 18), strokeDashoffset: 18, opacity: 1 },
        { strokeDasharray: '18 ' + (len + 18), strokeDashoffset: -len, opacity: 0 }
      ], { duration: 420, delay, easing: 'cubic-bezier(.3,.6,.3,1)' });
    }
    for (const j of junctionEls) play(j.el, [{ opacity: 0 }, { opacity: 1 }], { duration: 160, delay: (Number(j.el.getAttribute('cx')) / W) * sweep + 120, fill: 'backwards' });
  }

  /* A placed or dropped part settles onto the grid in 120 ms. */
  function playLock(id) {
    const entry = gateEls.get(id);
    if (entry) play(entry.body, [{ transform: 'scale(1.05)', opacity: 0.6 }, { transform: 'scale(1)', opacity: 1 }], { duration: 120, easing: 'cubic-bezier(.2,.8,.2,1)' });
  }

  // ── panels beside the board ─────────────────────────────────────────────
  const $ = (id) => document.getElementById(id);
  const h = (tag, attrs, kids) => {
    const node = document.createElement(tag);
    if (attrs) for (const k in attrs) { if (k === 'text') node.textContent = attrs[k]; else if (attrs[k] !== undefined) node.setAttribute(k, attrs[k]); }
    if (kids) for (const kid of [].concat(kids)) if (kid) node.appendChild(typeof kid === 'string' ? document.createTextNode(kid) : kid);
    return node;
  };

  function renderTick(animate) {
    const box = $('tick');
    const text = String(app.state.tick).padStart(4, '0');
    const old = box.getAttribute('data-value') || '';
    if (old === text) return;
    box.setAttribute('data-value', text);
    box.setAttribute('aria-label', 'Tick ' + app.state.tick);
    while (box.children.length < text.length) box.appendChild(h('span', { 'aria-hidden': 'true' }));
    while (box.children.length > text.length) box.removeChild(box.firstChild);
    [...text].forEach((ch, i) => {
      const span = box.children[i];
      if (span.textContent === ch) return;
      span.textContent = ch;
      if (animate && motionOK() && span.animate) span.animate([{ transform: 'translateY(-35%)', opacity: 0.2 }, { transform: 'translateY(0)', opacity: 1 }], { duration: 140, easing: 'cubic-bezier(.2,.8,.2,1)' });
    });
  }

  function renderReadout() {
    const { circuit } = app.state;
    const list = $('io-list');
    clear(list);
    const byLabel = {};
    const rows = [...circuit.gates.values()].filter((g) => g.type === 'TOGGLE' || g.type === 'LED')
      .sort((a, b) => (a.type === b.type ? a.y - b.y || a.x - b.x : a.type === 'TOGGLE' ? -1 : 1));
    for (const gate of rows) {
      const bit = GC.engine.valueOf(app.state, gate);
      if (gate.label) byLabel[gate.type + ':' + gate.label.toUpperCase()] = bit;
      list.appendChild(h('li', { class: bit ? 'is-high' : '' }, [
        h('span', { class: 'io-kind', text: gate.type === 'TOGGLE' ? 'IN' : 'OUT' }),
        h('span', { class: 'io-name', text: gate.label || gate.id }),
        h('span', { class: 'io-state', text: gate.type === 'TOGGLE' ? (bit ? 'on' : 'off') : (bit ? 'lit' : 'dark') }),
        h('b', { class: 'bit', text: String(bit) })
      ]));
    }
    if (!rows.length) list.appendChild(h('li', { class: 'is-empty', text: 'Add a switch or a lamp to see it here.' }));

    // The half adder reads as a sum: Carry then Sum is the binary result.
    const eq = $('equation');
    const a = byLabel['TOGGLE:A'], b = byLabel['TOGGLE:B'], s = byLabel['LED:SUM'], c = byLabel['LED:CARRY'];
    if ([a, b, s, c].every((v) => v !== undefined)) {
      eq.hidden = false;
      eq.textContent = a + ' + ' + b + ' = ' + c + s + '\u2082';
      eq.setAttribute('aria-label', a + ' plus ' + b + ' equals binary ' + c + s);
    } else eq.hidden = true;
  }

  function truthRows(type) {
    const def = TYPES[type];
    const n = def.ins.length, rows = [];
    for (let i = 0; i < 1 << n; i++) {
      const ins = []; for (let b = n - 1; b >= 0; b--) ins.push((i >> b) & 1);
      rows.push({ ins, out: def.fn(...ins) & 1 });
    }
    return rows;
  }

  function renderSelectionPanel() {
    const box = $('selection');
    const sel = app.ui.selected;
    const { circuit, pinState } = app.state;
    const keep = document.activeElement && document.activeElement.id === 'label-input' ? document.activeElement.selectionStart : null;
    clear(box);
    if (!sel) {
      box.appendChild(h('p', { class: 'quiet', text: 'Select a part to see its truth table, or a wire to see what it carries.' }));
      return;
    }
    if (sel.kind === 'wire') {
      const wire = circuit.wires.get(sel.id);
      if (!wire) return;
      const bit = pinState.get(wire.from) || 0;
      box.appendChild(h('div', { class: 'sel-head' }, [h('strong', { text: 'Wire' }), h('code', { text: wire.id })]));
      box.appendChild(h('p', { class: 'sel-line' }, [h('code', { text: wire.from }), ' \u2192 ', h('code', { text: wire.to })]));
      box.appendChild(h('p', { class: 'sel-line', text: 'Carrying ' + bit + (bit ? ' (HIGH, solid line)' : ' (LOW, dashed line)') }));
      box.appendChild(h('button', { class: 'btn btn-line', type: 'button', 'data-action': 'delete-selection', text: 'Remove wire' }));
      return;
    }
    const gate = circuit.gates.get(sel.id);
    if (!gate) return;
    const def = TYPES[gate.type];
    box.appendChild(h('div', { class: 'sel-head' }, [h('strong', { text: def.name }), h('code', { text: gate.id + ' \u00b7 ' + cellName(gate.x, gate.y) })]));
    if (def.logic) {
      const now = def.ins.map((_, i) => pinState.get(gate.id + ':in' + i) || 0);
      const shown = pinState.get(gate.id + ':out') || 0;
      const table = h('table', { class: 'truth' });
      table.appendChild(h('thead', null, h('tr', null, [...def.ins.map((_, i) => h('th', { text: 'in ' + (i + 1) })), h('th', { text: 'out' })])));
      const body = h('tbody');
      for (const row of truthRows(gate.type)) {
        const active = row.ins.every((v, i) => v === now[i]);
        body.appendChild(h('tr', { class: active ? 'is-now' : '' }, [...row.ins.map((v) => h('td', { text: String(v) })), h('td', { class: 'out', text: String(row.out) })]));
      }
      table.appendChild(body);
      box.appendChild(table);
      const next = def.fn(...now) & 1;
      box.appendChild(h('p', { class: 'sel-line', text: next === shown
        ? 'Output is ' + shown + ' and matches its inputs.'
        : 'Output still shows ' + shown + '. The next tick makes it ' + next + '.' }));
    } else {
      const bit = GC.engine.valueOf(app.state, gate);
      box.appendChild(h('p', { class: 'sel-line', text: gate.type === 'TOGGLE'
        ? 'Reads ' + bit + '. Click it or press Enter to flip. A switch acts at once, with no tick of delay.'
        : 'Shows ' + bit + ', the value on its pin. A lamp adds no delay.' }));
      const field = h('label', { class: 'field' }, [h('span', { text: 'Label' }), h('input', { id: 'label-input', type: 'text', maxlength: '12', autocomplete: 'off', spellcheck: 'false', value: gate.label || '', placeholder: gate.type === 'TOGGLE' ? 'A' : 'OUT' })]);
      box.appendChild(field);
    }
    box.appendChild(h('button', { class: 'btn btn-line', type: 'button', 'data-action': 'delete-selection', text: 'Remove part' }));
    if (keep !== null) { const input = $('label-input'); if (input) { input.focus(); input.setSelectionRange(keep, keep); } }
  }

  /* Recent switch and lamp values as square waves, newest at the right. */
  function renderTrace() {
    const node = $('trace');
    const { circuit } = app.state;
    const signals = [...circuit.gates.values()].filter((g) => g.type === 'TOGGLE' || g.type === 'LED')
      .sort((a, b) => (a.type === b.type ? a.y - b.y || a.x - b.x : a.type === 'TOGGLE' ? -1 : 1)).slice(0, 6);
    const samples = app.clock.trace;
    const N = GC.engine.TRACE_LENGTH, left = 58, width = 264, step = (width - left) / N, rowH = 24;
    clear(node);
    node.setAttribute('viewBox', '0 0 ' + width + ' ' + Math.max(1, signals.length) * rowH);
    node.style.aspectRatio = width + ' / ' + Math.max(1, signals.length) * rowH;
    $('trace-empty').hidden = signals.length > 0;
    node.hidden = signals.length === 0;
    signals.forEach((gate, row) => {
      const top = row * rowH, hi = top + 6, lo = top + 18;
      node.appendChild(el('text', { class: 'trace-name', x: 0, y: top + 16 }, (gate.label || gate.id).slice(0, 7)));
      node.appendChild(el('path', { class: 'trace-base', d: 'M' + left + ' ' + lo + 'H' + width }));
      let d = '', fill = '';
      const start = N - samples.length;
      samples.forEach((s, i) => {
        const v = s.values[gate.id] || 0, x0 = left + (start + i) * step, x1 = x0 + step, y = v ? hi : lo;
        d += (i === 0 ? 'M' + x0 + ' ' + y : 'V' + y) + 'H' + x1;
        if (v) fill += 'M' + x0 + ' ' + hi + 'H' + x1 + 'V' + lo + 'H' + x0 + 'Z';
      });
      if (fill) node.appendChild(el('path', { class: 'trace-fill', d: fill }));
      if (d) node.appendChild(el('path', { class: 'trace-line', d }));
    });
  }

  function renderPanels() {
    const c = app.state.circuit;
    $('sheet-name').textContent = c.name;
    $('stat-parts').textContent = String(c.gates.size).padStart(2, '0');
    $('stat-wires').textContent = String(c.wires.size).padStart(2, '0');
    renderTick(false);
    renderReadout();
    renderSelectionPanel();
    renderTrace();
  }

  /* After a tick or a switch flip: values only, no rebuild. */
  function renderTickResult(changes, animateTick) {
    updateSignals(changes);
    renderTick(animateTick);
    renderReadout();
    renderSelectionPanel();
    renderTrace();
  }

  function toBoard(clientX, clientY) {
    const pt = svg.createSVGPoint();
    pt.x = clientX; pt.y = clientY;
    const m = svg.getScreenCTM();
    return m ? pt.matrixTransform(m.inverse()) : { x: 0, y: 0 };
  }

  function init(theApp) {
    app = theApp;
    svg = document.getElementById('board');
    layers = {
      grid: document.getElementById('layer-grid'),
      wires: document.getElementById('layer-wires'),
      gates: document.getElementById('layer-gates'),
      overlay: document.getElementById('layer-overlay')
    };
    buildGrid();
  }

  GC.render = {
    init, renderAll, renderMove, updateSignals, renderSelection, renderOverlay, renderPanels, renderTickResult,
    renderSelectionPanel, renderTrace, renderTick, cancelAnimations, playPlot, playLock, toBoard, symbolSVG,
    routeWire, layoutWires, cellName, truthRows,
    get gateEls() { return gateEls; }, get wireEls() { return wireEls; }
  };
})(window);
