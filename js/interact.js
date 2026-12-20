/* GateCraft Lite — interact.js
 * Pointer, touch and keyboard control of the board.
 *
 * Anything that commits or destroys (place, connect, cut a wire) happens on
 * `click`, so a finger that starts a pan never edits the circuit. Dragging a
 * part is the one gesture that starts on pointerdown.
 */
(function (root) {
  'use strict';
  const GC = (root.GC = root.GC || {});
  const { GRID, TYPES, PALETTE, canPlace, checkWire, pinPosition } = GC.model;
  const CELL = GRID.cell;
  const DRAG_THRESHOLD = 5; // screen pixels before a press becomes a move

  let app, svg, render;
  let press = null;          // { id, pointerId, sx, sy, ox, oy, startX, startY, dragging }
  let swallowClick = false;  // the click that follows a press on a part
  let paletteDrag = null;    // mouse drag that began on a palette button

  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  const typing = (target) => !!(target && target.closest && target.closest('input, textarea, select, [contenteditable], dialog'));

  function ghostAt(type, x, y) {
    const def = TYPES[type];
    const gx = clamp(x, 0, GRID.cols - def.w), gy = clamp(y, 0, GRID.rows - def.h);
    const check = canPlace(app.state.circuit, type, gx, gy);
    return { x: gx, y: gy, ok: check.ok, reason: check.reason };
  }

  function ghostFromPoint(clientX, clientY) {
    const def = TYPES[app.ui.placeType];
    const p = render.toBoard(clientX, clientY);
    return ghostAt(app.ui.placeType, Math.round(p.x / CELL - def.w / 2), Math.round(p.y / CELL - def.h / 2));
  }

  // ── pointer ─────────────────────────────────────────────────────────────
  function onPointerDown(e) {
    swallowClick = false;
    if (e.button !== undefined && e.button !== 0) return;
    if (app.ui.mode !== 'idle') return;
    const gateEl = e.target.closest('.gate');
    if (!gateEl || e.target.closest('.pin, .gate-del')) return;
    const gate = app.state.circuit.gates.get(gateEl.getAttribute('data-id'));
    if (!gate) return;
    const p = render.toBoard(e.clientX, e.clientY);
    press = {
      id: gate.id, pointerId: e.pointerId, sx: e.clientX, sy: e.clientY,
      ox: p.x - gate.x * CELL, oy: p.y - gate.y * CELL, startX: gate.x, startY: gate.y, dragging: false
    };
    try { svg.setPointerCapture(e.pointerId); } catch (err) { /* older browsers */ }
    app.select({ kind: 'gate', id: gate.id });
    gateEl.focus({ preventScroll: true });
    e.preventDefault();
  }

  function onPointerMove(e) {
    const ui = app.ui;
    if (press && e.pointerId === press.pointerId) {
      if (!press.dragging) {
        if (Math.hypot(e.clientX - press.sx, e.clientY - press.sy) < DRAG_THRESHOLD) return;
        press.dragging = true;
        ui.mode = 'drag';
        render.renderOverlay();
      }
      const gate = app.state.circuit.gates.get(press.id);
      if (!gate) return;
      const p = render.toBoard(e.clientX, e.clientY);
      const def = TYPES[gate.type];
      const x = clamp(Math.round((p.x - press.ox) / CELL), 0, GRID.cols - def.w);
      const y = clamp(Math.round((p.y - press.oy) / CELL), 0, GRID.rows - def.h);
      if (x === gate.x && y === gate.y) return;
      const moved = GC.model.moveGate(app.state, gate.id, x, y);
      if (moved.ok) { render.renderMove(gate); app.say('Moving ' + gate.id + ' to ' + render.cellName(x, y)); }
      else app.say(moved.reason + '. The part stays at ' + render.cellName(gate.x, gate.y), 'warn');
      return;
    }
    if (ui.mode === 'place') {
      ui.ghost = ghostFromPoint(e.clientX, e.clientY);
      render.renderOverlay();
    } else if (ui.mode === 'wire') {
      const p = render.toBoard(e.clientX, e.clientY);
      ui.pointer = { x: Math.round(p.x), y: Math.round(p.y) };
      const pinEl = e.target.closest ? e.target.closest('.pin') : null;
      ui.reason = null;
      if (pinEl) {
        const id = pinEl.getAttribute('data-pin');
        const pos = pinPosition(app.state.circuit, id);
        if (pos) ui.pointer = { x: pos.x, y: pos.y };
        if (id !== ui.wireFrom) {
          const check = checkWire(app.state.circuit, ui.wireFrom, id);
          if (!check.ok && pos) ui.reason = { x: pos.x, y: pos.y, text: check.reason };
        }
      }
      render.renderOverlay();
    }
  }

  function onPointerUp(e) {
    if (!press || e.pointerId !== press.pointerId) return;
    const done = press;
    press = null;
    swallowClick = true;
    try { svg.releasePointerCapture(e.pointerId); } catch (err) { /* nothing held */ }
    const gate = app.state.circuit.gates.get(done.id);
    if (done.dragging) {
      app.ui.mode = 'idle';
      render.renderOverlay();
      if (gate && (gate.x !== done.startX || gate.y !== done.startY)) {
        app.commit();                    // one redraw and one autosave on release
        render.playLock(gate.id);
        app.say(gate.id + ' moved to ' + render.cellName(gate.x, gate.y));
      }
      return;
    }
    // No drag: a click. On a switch that means a value change.
    if (gate && gate.type === 'TOGGLE') app.flipToggle(gate.id);
  }

  function onPointerCancel(e) {
    if (!press || e.pointerId !== press.pointerId) return;
    const gate = app.state.circuit.gates.get(press.id);
    if (gate && press.dragging) { gate.x = press.startX; gate.y = press.startY; }
    press = null;
    app.ui.mode = 'idle';
    app.commit();
  }

  function onClick(e) {
    if (swallowClick) { swallowClick = false; return; }
    const ui = app.ui;
    if (ui.mode === 'place') {
      const ghost = ghostFromPoint(e.clientX, e.clientY);
      ui.ghost = ghost;
      app.placeGhost();
      return;
    }
    const del = e.target.closest('.gate-del');
    if (del) { app.removeGate(del.parentNode.getAttribute('data-id')); return; }
    const pinEl = e.target.closest('.pin');
    if (pinEl) { app.pinClick(pinEl.getAttribute('data-pin')); return; }
    if (ui.mode === 'wire') { app.cancelModes('Wire cancelled'); return; }
    const wireEl = e.target.closest('.wire');
    if (wireEl) { app.removeWire(wireEl.getAttribute('data-id')); return; }
    if (e.target.closest('.gate')) return;
    app.select(null);
  }

  function onPointerLeave() {
    if (app.ui.mode === 'place' && !app.ui.keyboardGhost) { app.ui.ghost = null; render.renderOverlay(); }
  }

  function onHover(e) {
    if (app.ui.mode !== 'idle' || press) return;
    const wireEl = e.target.closest('.wire');
    if (wireEl) app.hint('Click to remove this wire');
    else if (e.target.closest('.pin-out')) app.hint('Click to start a wire from this output');
    else if (e.target.closest('.pin-in')) app.hint('Click to start a wire, then pick an output to drive this input');
    else if (e.target.closest('.is-TOGGLE')) app.hint('Click to flip. Drag to move');
    else if (e.target.closest('.gate')) app.hint('Drag to move. Delete removes it');
    else app.hint('');
  }

  // ── keyboard ────────────────────────────────────────────────────────────
  const ARROWS = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };

  function onKeyDown(e) {
    if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey) return;
    if (typing(e.target)) return;
    const ui = app.ui;
    const key = e.key;
    const on = (sel) => (e.target.closest ? e.target.closest(sel) : null);

    if (key === 'Escape') {
      if (ui.mode === 'place' || ui.mode === 'wire') { app.cancelModes(ui.mode === 'wire' ? 'Wire cancelled' : 'Placement cancelled'); e.preventDefault(); }
      else if (ui.selected) { app.select(null); }
      return;
    }

    // keyboard placement: arrows steer the outline, Enter drops the part
    if (ui.mode === 'place') {
      if (ARROWS[key]) {
        const g = ui.ghost || GC.model.firstFreeCell(app.state.circuit, ui.placeType) || { x: 0, y: 0 };
        ui.keyboardGhost = true;
        ui.ghost = ghostAt(ui.placeType, g.x + ARROWS[key][0], g.y + ARROWS[key][1]);
        render.renderOverlay();
        app.say(TYPES[ui.placeType].name + ' outline at ' + render.cellName(ui.ghost.x, ui.ghost.y) + (ui.ghost.ok ? '' : ': ' + ui.ghost.reason));
        e.preventDefault();
        return;
      }
      if ((key === 'Enter' || key === ' ') && !on('button, a')) { app.placeGhost(); e.preventDefault(); return; }
    }

    const pinEl = on('.pin');
    if (pinEl && (key === 'Enter' || key === ' ')) { app.pinClick(pinEl.getAttribute('data-pin')); e.preventDefault(); return; }

    const wireEl = on('.wire');
    if (wireEl && (key === 'Enter' || key === ' ' || key === 'Delete' || key === 'Backspace')) {
      app.removeWire(wireEl.getAttribute('data-id')); e.preventDefault(); return;
    }

    const gateEl = on('.gate');
    if (gateEl && !pinEl) {
      const gate = app.state.circuit.gates.get(gateEl.getAttribute('data-id'));
      if (gate && (key === 'Enter' || key === ' ')) {
        if (gate.type === 'TOGGLE') app.flipToggle(gate.id); else app.select({ kind: 'gate', id: gate.id });
        e.preventDefault(); return;
      }
      if (gate && ARROWS[key]) {
        const moved = GC.model.moveGate(app.state, gate.id, gate.x + ARROWS[key][0], gate.y + ARROWS[key][1]);
        if (moved.ok) { app.commit(); app.say(gate.id + ' moved to ' + render.cellName(gate.x, gate.y)); }
        else app.say(moved.reason, 'warn');
        e.preventDefault(); return;
      }
    }

    if ((key === 'Delete' || key === 'Backspace') && ui.selected) { app.deleteSelection(); e.preventDefault(); return; }

    if (app.benchActive && !app.benchActive()) return;
    if (key >= '1' && key <= String(PALETTE.length)) { app.pickPart(PALETTE[Number(key) - 1], true); e.preventDefault(); return; }
    // Space belongs to whichever real control has focus; elsewhere it runs the clock
    if (key === ' ' && !on('button, a, summary, [role="button"]')) { app.toggleRun(); e.preventDefault(); return; }
    if (key === 's' || key === 'S' || key === '.') { app.step(); e.preventDefault(); }
  }

  function onFocusIn(e) {
    const gateEl = e.target.closest ? e.target.closest('.gate') : null;
    if (gateEl && !e.target.closest('.pin') && app.ui.mode === 'idle' && !press) {
      const id = gateEl.getAttribute('data-id');
      if (!app.ui.selected || app.ui.selected.id !== id) app.select({ kind: 'gate', id });
    }
    const wireEl = e.target.closest ? e.target.closest('.wire') : null;
    if (wireEl && app.ui.mode === 'idle') app.select({ kind: 'wire', id: wireEl.getAttribute('data-id') });
  }

  // ── palette ─────────────────────────────────────────────────────────────
  function bindPalette(container) {
    container.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-part]');
      if (!btn) return;
      app.pickPart(btn.getAttribute('data-part'), e.detail === 0);
    });
    // mouse only: press on a part and drag it straight onto the sheet
    container.addEventListener('pointerdown', (e) => {
      const btn = e.target.closest('[data-part]');
      if (!btn || e.pointerType !== 'mouse' || e.button !== 0) return;
      paletteDrag = { type: btn.getAttribute('data-part'), sx: e.clientX, sy: e.clientY, active: false };
    });
    document.addEventListener('pointermove', (e) => {
      if (!paletteDrag || paletteDrag.active) return;
      if (!(e.buttons & 1)) { paletteDrag = null; return; }
      if (Math.hypot(e.clientX - paletteDrag.sx, e.clientY - paletteDrag.sy) > 10) {
        paletteDrag.active = true;
        if (!(app.ui.mode === 'place' && app.ui.placeType === paletteDrag.type)) app.pickPart(paletteDrag.type, false);
      }
    });
    document.addEventListener('pointerup', (e) => {
      if (!paletteDrag) return;
      const drag = paletteDrag;
      paletteDrag = null;
      if (drag.active && e.target.closest && e.target.closest('#board') && app.ui.mode === 'place') {
        app.ui.ghost = ghostFromPoint(e.clientX, e.clientY);
        app.placeGhost();
      }
    });
  }

  function init(theApp) {
    app = theApp;
    render = GC.render;
    svg = document.getElementById('board');
    svg.addEventListener('pointerdown', onPointerDown);
    svg.addEventListener('pointermove', onPointerMove);
    svg.addEventListener('pointerup', onPointerUp);
    svg.addEventListener('pointercancel', onPointerCancel);
    svg.addEventListener('pointerleave', onPointerLeave);
    svg.addEventListener('pointerover', onHover);
    svg.addEventListener('click', onClick);
    svg.addEventListener('focusin', onFocusIn);
    document.addEventListener('keydown', onKeyDown);
    bindPalette(document.getElementById('parts'));
  }

  GC.interact = { init, ghostAt };
})(window);
