/* GateCraft Lite — site.js
 * Landing page behaviour only. The simulator does not depend on this file:
 * remove the script tag and the bench still works.
 *
 * Loader · split letters and line reveals · binary text scramble · counters ·
 * cursor ring · magnetic buttons · card spotlight · nav and menu · scroll
 * progress, marquee skew, parallax · hero particle gate · bento loops · FAQ.
 */
(function (root) {
  'use strict';
  const doc = document, html = doc.documentElement;
  const $ = (id) => doc.getElementById(id);
  const $$ = (sel, el) => [...(el || doc).querySelectorAll(sel)];
  const reduce = root.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const fine = root.matchMedia('(hover: hover) and (pointer: fine)').matches;
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const lerp = (a, b, t) => a + (b - a) * t;

  // ── text preparation ────────────────────────────────────────────────────
  function splitLetters() {
    for (const el of $$('[data-split]')) {
      const text = el.textContent;
      el.textContent = '';
      [...text].forEach((ch, i) => {
        const wrap = doc.createElement('span'); wrap.className = 'ch-wrap';
        const inner = doc.createElement('span'); inner.className = 'ch';
        inner.style.setProperty('--i', i);
        inner.textContent = ch === ' ' ? '\u00a0' : ch;
        wrap.appendChild(inner); el.appendChild(wrap);
      });
    }
    for (const line of $$('[data-lines] > span')) {
      const inner = doc.createElement('span'); inner.className = 'ln';
      while (line.firstChild) inner.appendChild(line.firstChild);
      line.appendChild(inner);
    }
  }

  /* Labels resolve out of a run of 0s and 1s. */
  function scramble(el) {
    if (reduce || el.dataset.done) return;
    el.dataset.done = '1';
    const final = el.textContent, start = performance.now(), dur = 900;
    (function frame(now) {
      const p = clamp((now - start) / dur, 0, 1), shown = Math.floor(final.length * p);
      let out = final.slice(0, shown);
      for (let i = shown; i < final.length; i++) out += final[i] === ' ' ? ' ' : (Math.random() < 0.5 ? '0' : '1');
      el.textContent = out;
      if (p < 1) requestAnimationFrame(frame); else el.textContent = final;
    })(start);
  }

  function countUp(el) {
    const target = Number(el.dataset.count);
    if (reduce || !target || el.dataset.done) return;
    el.dataset.done = '1';
    const start = performance.now(), dur = 1400;
    (function frame(now) {
      const p = clamp((now - start) / dur, 0, 1), eased = 1 - Math.pow(1 - p, 4);
      el.textContent = String(Math.round(target * eased));
      if (p < 1) requestAnimationFrame(frame);
    })(start);
  }

  function observe() {
    const seen = (el) => {
      el.classList.add('is-in');
      if (el.hasAttribute('data-scramble')) scramble(el);
      for (const n of $$('[data-count]', el)) countUp(n);
    };
    const targets = $$('[data-lines], [data-scramble], .lp-stat, .lp-wordmark');
    if (!('IntersectionObserver' in root)) { targets.forEach(seen); return; }
    const io = new IntersectionObserver((entries) => {
      for (const e of entries) if (e.isIntersecting) { seen(e.target); io.unobserve(e.target); }
    }, { rootMargin: '0px 0px -10% 0px', threshold: 0.1 });
    targets.forEach((t) => io.observe(t));
  }

  // ── loader ──────────────────────────────────────────────────────────────
  function loader(done) {
    const box = $('lp-loader');
    if (reduce || !html.classList.contains('is-loading')) { html.classList.add('is-loaded'); done(); return; }
    const count = $('lp-loader-count'), bar = $('lp-loader-bar');
    const start = performance.now(), dur = 1100;
    (function frame(now) {
      const p = clamp((now - start) / dur, 0, 1), eased = 1 - Math.pow(1 - p, 3);
      count.textContent = String(Math.round(eased * 100)).padStart(3, '0');
      bar.style.transform = 'scaleX(' + eased + ')';
      if (p < 1) { requestAnimationFrame(frame); return; }
      box.classList.add('is-out');
      html.classList.add('is-loaded');
      done();
      setTimeout(() => { html.classList.remove('is-loading'); box.classList.remove('is-out'); }, 950);
    })(start);
  }

  // ── pointer: cursor ring, magnetic buttons, card spotlight ──────────────
  function pointerEffects() {
    for (const card of $$('[data-spot]')) {
      card.addEventListener('pointermove', (e) => {
        const r = card.getBoundingClientRect();
        card.style.setProperty('--mx', (e.clientX - r.left) + 'px');
        card.style.setProperty('--my', (e.clientY - r.top) + 'px');
      });
    }
    if (!fine || reduce) return;
    const ring = $('lp-cursor');
    let x = innerWidth / 2, y = innerHeight / 2, tx = x, ty = y, live = false;
    doc.addEventListener('pointermove', (e) => {
      if (e.pointerType && e.pointerType !== 'mouse') return;
      if (!html.classList.contains('has-cursor')) { x = e.clientX; y = e.clientY; html.classList.add('has-cursor'); }
      tx = e.clientX; ty = e.clientY;
      const t = e.target.closest ? e.target : null;
      ring.classList.toggle('is-hot', !!(t && t.closest('a, button, [data-spot], .lp-q')) && !(t && t.closest('#bench')));
      ring.classList.toggle('is-gone', !!(t && t.closest('#bench, dialog')));
      if (!live) { live = true; x = tx; y = ty; requestAnimationFrame(follow); }
    });
    doc.addEventListener('pointerleave', () => ring.classList.add('is-gone'));
    function follow() {
      x = lerp(x, tx, 0.2); y = lerp(y, ty, 0.2);
      ring.style.transform = 'translate3d(' + x + 'px,' + y + 'px,0)';
      if (Math.abs(x - tx) + Math.abs(y - ty) > 0.2) requestAnimationFrame(follow); else live = false;
    }
    for (const el of $$('[data-magnetic]')) {
      el.addEventListener('pointermove', (e) => {
        const r = el.getBoundingClientRect();
        el.style.transform = 'translate(' + (e.clientX - r.left - r.width / 2) * 0.22 + 'px,' + (e.clientY - r.top - r.height / 2) * 0.3 + 'px)';
        el.style.transition = 'transform .12s linear, color .3s, background-color .2s';
      });
      el.addEventListener('pointerleave', () => {
        el.style.transition = 'transform .6s cubic-bezier(.16,1,.3,1), color .3s, background-color .2s';
        el.style.transform = '';
      });
    }
  }

  // ── nav, menu, scroll-linked pieces ─────────────────────────────────────
  function scrolling() {
    const nav = $('lp-nav'), bar = $('lp-progress'), bench = $('bench'), track = doc.querySelector('.lp-marquee-track');
    const fill = $('lp-steps-fill'), steps = $('lp-steps'), frame = $('lp-frame');
    const parallax = $$('[data-parallax]'), links = $$('.lp-links a');
    const sections = links.map((a) => doc.querySelector(a.getAttribute('href')));
    let lastY = scrollY, skew = 0, ticking = false;

    function update() {
      ticking = false;
      const y = scrollY, vh = innerHeight, max = html.scrollHeight - vh;
      bar.style.transform = 'scaleX(' + (max > 0 ? y / max : 0) + ')';

      // hide the site nav while scrolling down and whenever the bench fills the view
      const br = bench.getBoundingClientRect();
      const immersed = br.top < 80 && br.bottom > vh * 0.45;
      nav.classList.toggle('is-hidden', immersed || (y > lastY && y > 160));

      let current = -1;
      sections.forEach((s, i) => { if (s && s.getBoundingClientRect().top < vh * 0.5) current = i; });
      links.forEach((a, i) => a.classList.toggle('is-current', i === current));

      if (!reduce) {
        skew = clamp((y - lastY) * 0.12, -9, 9);
        if (track) track.style.setProperty('--skew', skew.toFixed(2) + 'deg');
        for (const el of parallax) {
          const r = el.parentNode.getBoundingClientRect();
          if (r.bottom > 0 && r.top < vh) el.style.translate = '0 ' + (-(r.top) * Number(el.dataset.parallax)).toFixed(1) + 'px';
        }
        if (steps && fill) {
          const r = steps.getBoundingClientRect();
          fill.style.transform = 'scaleX(' + clamp((vh * 0.85 - r.top) / (r.height * 0.9), 0, 1) + ')';
        }
        // the simulator frame opens up as it arrives (desktop only: it must not clip the mobile parts sheet)
        if (frame && innerWidth > 960) {
          const r = frame.getBoundingClientRect(), p = clamp((vh - r.top) / (vh * 0.6), 0, 1), k = 1 - p;
          frame.style.clipPath = p >= 1 ? '' : 'inset(' + (k * 7).toFixed(2) + '% ' + (k * 9).toFixed(2) + '% ' + (k * 4).toFixed(2) + '% round ' + (22 + k * 30).toFixed(0) + 'px)';
        }
      }
      lastY = y;
    }
    addEventListener('scroll', () => { if (!ticking) { ticking = true; requestAnimationFrame(update); } }, { passive: true });
    addEventListener('resize', update);
    if (track && !reduce) setInterval(() => { if (Math.abs(skew) > 0.05) { skew *= 0.6; track.style.setProperty('--skew', skew.toFixed(2) + 'deg'); } }, 120);
    update();

    const btn = $('lp-menu-btn'), menu = $('lp-menu');
    const setMenu = (open) => {
      btn.setAttribute('aria-expanded', open ? 'true' : 'false');
      if (open) { menu.hidden = false; requestAnimationFrame(() => menu.classList.add('is-open')); }
      else { menu.classList.remove('is-open'); setTimeout(() => { if (!menu.classList.contains('is-open')) menu.hidden = true; }, 520); }
    };
    btn.addEventListener('click', () => setMenu(btn.getAttribute('aria-expanded') !== 'true'));
    menu.addEventListener('click', (e) => { if (e.target.closest('a')) setMenu(false); });
    doc.addEventListener('keydown', (e) => { if (e.key === 'Escape' && btn.getAttribute('aria-expanded') === 'true') setMenu(false); });
  }

  // ── hero: a logic gate as a cloud of points ─────────────────────────────
  const GATES = [
    { name: 'AND', rule: '1 · 1 → 1', body: 'M26 12H62A28 28 0 0 1 62 68H26Z', lines: [[0, 20, 26, 20], [0, 60, 26, 60], [90, 40, 120, 40]] },
    { name: 'OR', rule: '0 · 1 → 1', body: 'M22 12C44 12 72 16 92 40C72 64 44 68 22 68C33 52 33 28 22 12Z', lines: [[0, 20, 26, 20], [0, 60, 26, 60], [92, 40, 120, 40]] },
    { name: 'XOR', rule: '1 · 1 → 0', body: 'M30 12C50 12 76 16 94 40C76 64 50 68 30 68C41 52 41 28 30 12Z', extra: 'M21 12C32 28 32 52 21 68', lines: [[0, 20, 25, 20], [0, 60, 25, 60], [94, 40, 120, 40]] },
    { name: 'NOR', rule: '0 · 0 → 1', body: 'M22 12C42 12 68 16 86 40C68 64 42 68 22 68C33 52 33 28 22 12Z', bubble: [91.5, 40], lines: [[0, 20, 26, 20], [0, 60, 26, 60], [97, 40, 120, 40]] },
    { name: 'NOT', rule: '0 → 1', body: 'M30 14L82 40L30 66Z', bubble: [87.5, 40], lines: [[0, 40, 30, 40], [93, 40, 120, 40]] }
  ];
  const COUNT = 2800;

  function heroGate() {
    const canvas = $('lp-gate');
    if (!canvas || !canvas.getContext || !root.Path2D) return;
    const ctx = canvas.getContext('2d');
    const rnd = (a, b) => a + Math.random() * (b - a);

    function sample(g) {
      const pts = [], body = new Path2D(g.body), extra = g.extra ? new Path2D(g.extra) : null;
      ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.lineWidth = 3.2;
      let guard = 0;
      while (pts.length < COUNT * 0.56 && guard++ < 90000) {          // the outline, dense
        const x = rnd(14, 100), y = rnd(6, 74);
        if (ctx.isPointInStroke(body, x, y) || (extra && ctx.isPointInStroke(extra, x, y))) pts.push([x, y, 1]);
      }
      guard = 0;
      while (pts.length < COUNT * 0.8 && guard++ < 60000) {           // the fill, sparse
        const x = rnd(14, 100), y = rnd(6, 74);
        if (ctx.isPointInPath(body, x, y)) pts.push([x, y, 0.45]);
      }
      ctx.restore();
      const perLine = Math.floor((COUNT - pts.length) / (g.lines.length + (g.bubble ? 1 : 0)));
      for (const [x0, y0, x1, y1] of g.lines) for (let i = 0; i < perLine; i++) { const t = Math.random(); pts.push([lerp(x0, x1, t), lerp(y0, y1, t) + rnd(-0.7, 0.7), 0.9]); }
      if (g.bubble) for (let i = 0; i < perLine; i++) { const a = rnd(0, 6.283); pts.push([g.bubble[0] + Math.cos(a) * 5, g.bubble[1] + Math.sin(a) * 5, 1]); }
      while (pts.length < COUNT) pts.push(pts[Math.floor(Math.random() * pts.length)].slice());
      return pts.slice(0, COUNT);
    }

    const shapes = GATES.map(sample);
    const P = [];
    for (let i = 0; i < COUNT; i++) {
      const s = shapes[0][i];
      P.push({ x: rnd(-40, 160), y: rnd(-40, 120), z: rnd(-1, 1), tx: s[0], ty: s[1], w: s[2], d: Math.random(), seed: Math.random() });
    }
    let shape = 0, since = 0, last = performance.now(), t = 0, visible = true, mx = 0, my = 0, rx = 0, ry = 0, W = 0, H = 0, DPR = 1, colors = null, running = false;

    function readColors() {
      const cs = getComputedStyle(html), rgb = (name) => cs.getPropertyValue(name).trim();
      const ink = rgb('--ink');
      const n = parseInt(ink.slice(1), 16);
      colors = { ink: [(n >> 16) & 255, (n >> 8) & 255, n & 255], hot: rgb('--hot-rgb').split(',').map(Number), sig: rgb('--signal-rgb').split(',').map(Number) };
      // The canvas is blended with `difference`, so it reads on the page and on the headline alike.
      // On the light theme the colours are pre-inverted against the paper so they come out right.
      if (html.getAttribute('data-theme') === 'day') {
        const inv = (c) => c.map((v) => Math.max(0, 238 - v));
        colors = { ink: inv(colors.ink), hot: inv(colors.hot), sig: inv(colors.sig) };
      }
    }
    function resize() {
      const r = canvas.getBoundingClientRect(), dpr = Math.min(root.devicePixelRatio || 1, 2);
      DPR = dpr; W = canvas.width = Math.max(2, Math.round(r.width * dpr)); H = canvas.height = Math.max(2, Math.round(r.height * dpr));
    }
    function next() {
      shape = (shape + 1) % GATES.length; since = 0;
      const s = shapes[shape];
      for (let i = 0; i < COUNT; i++) { P[i].tx = s[i][0]; P[i].ty = s[i][1]; P[i].w = s[i][2]; P[i].d = Math.random(); }
      $('lp-gate-name').textContent = GATES[shape].name;
      $('lp-gate-rule').textContent = GATES[shape].rule;
    }

    function draw(now) {
      const dt = Math.min(48, now - last); last = now; t += dt; since += dt;
      if (since > 4200 && !reduce) next();
      rx = lerp(rx, mx, 0.05); ry = lerp(ry, my, 0.05);
      const ay = Math.sin(t * 0.00045) * 0.5 + rx * 0.55, ax = Math.sin(t * 0.0003) * 0.12 + ry * 0.3;
      const cy = Math.cos(ay), sy = Math.sin(ay), cx = Math.cos(ax), sx = Math.sin(ax);
      const scale = Math.min(W / 132, H / 90), ox = W / 2, oy = H / 2;
      const sweep = ((t * 0.00042) % 1.5 - 0.25) * 120;                // the signal crossing the gate, left to right
      const ease = clamp(since / 1500, 0, 1);
      ctx.clearRect(0, 0, W, H);
      ctx.globalCompositeOperation = 'lighter';
      for (let i = 0; i < COUNT; i++) {
        const p = P[i];
        const k = reduce ? 1 : 0.03 + 0.1 * clamp(ease * 1.6 - p.d * 0.6, 0, 1);
        p.x += (p.tx - p.x) * k; p.y += (p.ty - p.y) * k;
        const wob = Math.sin(t * 0.0012 + p.seed * 40) * 0.5;
        const X = p.x - 60, Y = p.y - 40 + wob * 0.6, Z = p.z * 9 + wob;
        const x1 = X * cy + Z * sy, z1 = -X * sy + Z * cy;
        const y2 = Y * cx - z1 * sx, z2 = Y * sx + z1 * cx;
        const persp = 170 / (170 + z2);
        const px = ox + x1 * scale * persp, py = oy + y2 * scale * persp;
        const dist = p.x - sweep;
        let c = colors.ink, a = (0.25 + 0.6 * p.w) * (0.55 + 0.45 * persp), size = (0.9 + p.w * 0.9) * persp;
        if (dist > -5 && dist < 5) { c = colors.hot; a = 1; size *= 1.8; }
        else if (dist <= -5 && dist > -34) { c = colors.sig; a = Math.max(a, 0.9 * (1 + dist / 34)); }
        const s = Math.max(1, size * DPR * 1.25);
        ctx.fillStyle = 'rgba(' + c[0] + ',' + c[1] + ',' + c[2] + ',' + a.toFixed(3) + ')';
        ctx.fillRect(px - s / 2, py - s / 2, s, s);
      }
      if (visible && !reduce && !doc.hidden) requestAnimationFrame(draw); else running = false;
    }
    const start = () => { if (!running) { running = true; last = performance.now(); requestAnimationFrame(draw); } };

    readColors(); resize();
    new MutationObserver(readColors).observe(html, { attributes: true, attributeFilter: ['data-theme'] });
    addEventListener('resize', () => { resize(); if (reduce) start(); });
    doc.addEventListener('visibilitychange', () => { if (!doc.hidden && visible) start(); });
    if (fine) doc.addEventListener('pointermove', (e) => { mx = e.clientX / innerWidth - 0.5; my = e.clientY / innerHeight - 0.5; });
    if ('IntersectionObserver' in root) new IntersectionObserver((es) => { visible = es[0].isIntersecting; if (visible) start(); }).observe(canvas);
    if (reduce) { for (const p of P) { p.x = p.tx; p.y = p.ty; } }
    start();
  }

  // ── bento loops ─────────────────────────────────────────────────────────
  function bento() {
    const box = $('lp-buffers');
    if (box) {
      const rowA = box.querySelector('[data-row="a"]'), rowB = box.querySelector('[data-row="b"]');
      let bits = [1, 0, 1, 1, 0, 0, 1, 0], on = false;
      const make = (row) => bits.map(() => row.appendChild(doc.createElement('b')));
      const A = make(rowA), B = make(rowB);
      const paint = (cells, values) => cells.forEach((c, i) => { c.textContent = values[i]; c.classList.toggle('on', values[i] === 1); });
      paint(A, bits); paint(B, bits.map(() => 0));
      const step = () => {
        if (!on) return;
        // each cell reads its neighbours from the top row only, then the rows swap
        const nextBits = bits.map((_, i) => bits[(i + 7) % 8] ^ bits[(i + 1) % 8] ^ (i === 0 ? 1 : 0));
        B.forEach((c, i) => setTimeout(() => { c.classList.add('pop'); c.textContent = nextBits[i]; c.classList.toggle('on', nextBits[i] === 1); setTimeout(() => c.classList.remove('pop'), 160); }, i * 55));
        setTimeout(() => { bits = nextBits; A.forEach((c, i) => { c.classList.add('pop'); setTimeout(() => c.classList.remove('pop'), 160); }); paint(A, bits); }, 900);
      };
      if (!reduce) {
        setInterval(step, 1700);
        if ('IntersectionObserver' in root) new IntersectionObserver((es) => { on = es[0].isIntersecting; }).observe(box); else on = true;
      }
    }

    const pre = $('lp-json');
    if (pre) {
      const text = '{\n  "version": 1,\n  "gates": [\n    { "id": "g1", "type": "TOGGLE", "x": 2, "y": 3, "value": 1 },\n    { "id": "g2", "type": "NOT", "x": 6, "y": 3 }\n  ],\n  "wires": [\n    { "id": "w3", "from": "g1:out", "to": "g2:in0" }\n  ]\n}';
      const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');
      const paintJson = (n) => { pre.innerHTML = esc(text.slice(0, n)).replace(/"(\w+)":/g, '<b>"$1"</b>:') + '<i></i>'; };
      if (reduce) { paintJson(text.length); return; }
      let n = 0, wait = 0, seen = false;
      setInterval(() => {
        if (!seen) return;
        if (wait > 0) { if (--wait === 0) n = 0; return; }
        n = Math.min(text.length, n + 3); paintJson(n);
        if (n >= text.length) wait = 70;
      }, 34);
      if ('IntersectionObserver' in root) new IntersectionObserver((es) => { seen = es[0].isIntersecting; }).observe(pre); else seen = true;
      paintJson(0);
    }
  }

  function faq() {
    const box = $('lp-faq');
    if (!box) return;
    $$('.lp-q', box).forEach((q, i) => {
      const btn = q.querySelector('button'), panel = q.querySelector('.lp-a');
      panel.id = 'lp-a-' + i; btn.setAttribute('aria-controls', panel.id);
      btn.addEventListener('click', () => {
        const open = btn.getAttribute('aria-expanded') === 'true';
        for (const other of $$('.lp-q > button', box)) other.setAttribute('aria-expanded', 'false');
        btn.setAttribute('aria-expanded', open ? 'false' : 'true');
      });
    });
  }

  /* The nav shows the live tick, so the page knows the bench is running. */
  function liveTick() {
    const out = $('lp-live-text'), tick = $('tick');
    if (!out || !tick || !('MutationObserver' in root)) return;
    const show = () => { out.textContent = 'tick ' + (tick.getAttribute('data-value') || '0000'); };
    new MutationObserver(show).observe(tick, { attributes: true, attributeFilter: ['data-value'] });
    show();
  }

  function init() {
    splitLetters();
    pointerEffects();
    scrolling();
    faq();
    bento();
    liveTick();
    loader(() => { observe(); heroGate(); });
  }
  if (doc.readyState === 'loading') doc.addEventListener('DOMContentLoaded', init); else init();
})(window);
