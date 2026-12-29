/* Orbit lab: matter and light moving in the equatorial plane of the hole, seen from above.
   Each path is integrated in ingoing Kerr-Schild coordinates and drawn at (r, azimuth). */
function createLab(canvas) {
  'use strict';
  const g = canvas.getContext('2d'), B = BH, HALF = Math.PI / 2;
  const MATTER = '#ff7d6b', LIGHT = '#86bcff', INK = '#f1eee9', DIM = '#b3adb6';
  let a = 0, items = [], pick = null, span = 26, drag = null, kind = 'matter', W = 1, H = 1, dpr = 1, time = 0, dirty = true;
  const d = new Float64Array(7), api = { onchange: () => {} };

  const polar = s => { const r = B.radius(s[1], s[2], s[3], a); return [r, Math.atan2(s[2], s[1]) - Math.atan2(a, r)]; };
  const toScreen = (r, q) => { const k = Math.min(W, H) / 2 / span; return [W / 2 + r * Math.cos(q) * k, H / 2 - r * Math.sin(q) * k]; };
  const fromScreen = (x, y) => { const k = Math.min(W, H) / 2 / span, X = (x - W / 2) / k, Y = (H / 2 - y) / k; return [Math.hypot(X, Y), Math.atan2(Y, X)]; };

  // spec: { r, q (drawn azimuth), out, side (local velocity, fractions of c), light }
  const make = spec => {
    const P = B.launch(spec.r, HALF, spec.q - B.psi(spec.r, a), [spec.out, 0, spec.side], spec.light, a);
    return { spec, light: spec.light, s: P.s, pt: P.pt, E: P.E, L: P.L, t0: time, tau: 0, state: 'moving', trail: [polar(P.s)], angle: 0, last: polar(P.s)[1], lo: spec.r, hi: spec.r, r0: spec.r, r1: spec.r, a0: 0, a1: 0, peri: [], drift: 0 };
  };
  // one integration step; returns false once the path has ended
  const step = (p, h) => {
    B.rk4(p.s, p.pt, a, 1, h);
    const [r, q] = polar(p.s);
    if (!(r > B.horizon(a) - .35 * (B.horizon(a) - B.inner(a)))) { p.state = 'fell'; return false; }
    if (r > 900) { p.state = 'escaped'; return false; }
    let dq = q - p.last; dq -= 2 * Math.PI * Math.round(dq / (2 * Math.PI));
    p.angle += dq; p.last = q; p.tau += h;
    if (r > B.horizon(a)) { p.lo = Math.min(p.lo, r); p.hi = Math.max(p.hi, r); }
    if (p.r1 < p.r0 && p.r1 < r && p.angle !== p.a1 && p.a1 !== p.a0) { // closest approach: parabola through three points
      const A = ((r - p.r1) / (p.angle - p.a1) - (p.r1 - p.r0) / (p.a1 - p.a0)) / (p.angle - p.a0), C = (p.r1 - p.r0) / (p.a1 - p.a0) - A * (p.a1 + p.a0);
      if (Math.abs(A) > 1e-12) p.peri.push(-C / (2 * A));
    }
    p.r0 = p.r1; p.a0 = p.a1; p.r1 = r; p.a1 = p.angle;
    const k = p.trail[p.trail.length - 1], moved = Math.hypot(r * Math.cos(q) - k[0] * Math.cos(k[1]), r * Math.sin(q) - k[0] * Math.sin(k[1]));
    if (moved > Math.min(.012 * r + .02, span / 60)) { p.trail.push([r, q]); if (p.trail.length > 9000) p.trail.splice(0, 1500); }
    return true;
  };
  const size = p => { const r = B.radius(p.s[1], p.s[2], p.s[3], a); B.deriv(p.s, p.pt, a, 1, d); return Math.min(.018 * r / Math.max(Math.hypot(d[1], d[2], d[3]), .12), .06 * Math.hypot(p.s[4], p.s[5], p.s[6]) / Math.max(Math.hypot(d[4], d[5], d[6]), 1e-12) + 1e-6); };
  // carry one path forward to coordinate time t
  const advance = (p, t) => {
    for (let i = 0; i < 4000 && p.state === 'moving' && p.s[0] < t; i++) {
      let h = size(p); const left = (t - p.s[0]) / d[0], stop = left <= h;
      if (stop) h = left;
      if (h < 1e-12 || !step(p, h) || stop) break;
    }
  };

  api.setSpin = v => { if (v === a) return; a = v; time = 0; const k = items.indexOf(pick); items = items.map(p => make(p.spec)); pick = items[k] || null; dirty = true; api.onchange(); };
  api.setKind = k => { kind = k; };
  api.kind = () => kind;
  api.clear = () => { items = []; pick = null; time = 0; dirty = true; api.onchange(); };
  api.add = spec => { const p = make(spec); p.s[0] = time; items.push(p); if (items.length > 80) items.shift(); pick = p; dirty = true; api.onchange(); return p; };
  api.tick = dt => { if (!dt || !items.some(p => p.state === 'moving')) return; time += dt; items.forEach(p => advance(p, time)); dirty = true; };
  api.items = () => items;
  api.selected = () => pick;

  // ---------------------------------------------------------------- ready-made launches
  const E2 = (r, o, light, sign) => { const v = B.localVelocity(r, o.E, o.L, a, light, sign); return { r, q: Math.PI, out: v[0], side: v[2], light }; };
  const whirlRadius = () => { // the closest approach that only just turns round again, for a path reaching r = 14
    const turns = rp => { const o = B.orbitBetween(rp, 14, a), e = 1e-5 * rp; return B.potential(rp + e, o.L, a) < B.potential(rp, o.L, a); };
    let lo = B.photon(a) * 1.005, hi = B.isco(a) * 1.4;
    for (let i = 0; i < 60; i++) { const m = .5 * (lo + hi); if (turns(m)) hi = m; else lo = m; }
    return hi + .01 * (hi - B.horizon(a)) + .002; // a little safer than the knife edge
  };
  api.shots = {
    circle: { name: 'Circular orbit', run() { const r = Math.max(10, B.isco(a) * 1.1); api.add(E2(r, B.circ(r, a), false, 1)); span = 16; } },
    ellipse: { name: 'Turning ellipse', run() { const lo = Math.max(9, B.isco(a) * 1.25); api.add(E2(30, B.orbitBetween(lo, 30, a), false, -1)); span = 34; } },
    whirl: { name: 'Zoom and whirl', run() { api.add(E2(14, B.orbitBetween(whirlRadius(), 14, a), false, -1)); span = 16; } },
    drop: { name: 'Drop from rest', run() { for (let i = 0; i < 6; i++) api.add({ r: 12, q: i / 6 * 2 * Math.PI, out: 0, side: 0, light: false }); span = 14; } },
    ring: { name: 'Light in a circle', run() { api.add({ r: B.photon(-a), q: 0, out: 0, side: -1, light: true }); api.add({ r: B.photon(a), q: Math.PI, out: 0, side: 1, light: true }); span = 9; } },
    beam: { name: 'Beam of light', run() { for (let i = 0; i < 41; i++) { const y = -10 + i * .5, r = Math.hypot(24, y), q = Math.atan2(y, -24); api.add({ r, q, out: Math.cos(q), side: -Math.sin(q), light: true }); } pick = items[items.length - 1]; span = 24; } },
  };
  api.shoot = k => { api.clear(); api.shots[k].run(); dirty = true; api.onchange(); };

  // ---------------------------------------------------------------- numbers for the panel
  api.facts = () => {
    const p = pick; if (!p) return null;
    const [r] = polar(p.s), rh = B.horizon(a), out = { p, r, light: p.light, inside: r <= rh };
    if (!out.inside) {
      const S = r * r + a * a, dl = r * r - 2 * r + a * a, A = S * S - dl * a * a, w = 2 * a * r / A, al = r * Math.sqrt(dl / A), e = (p.E - w * p.L) / al;
      out.speed = p.light ? 1 : Math.sqrt(Math.max(1 - 1 / (e * e), 0));
      out.clock = p.light ? 0 : 1 / ((p.E * A - 2 * a * p.L * r) / (dl * r * r));
    }
    const n = p.peri.length; if (n > 1) out.turn = p.peri[n - 1] - p.peri[n - 2];
    out.laps = Math.abs(p.angle) / (2 * Math.PI);
    out.drift = Math.max(Math.abs(B.Lz(p.s) - p.L) / Math.max(Math.abs(p.L), 1), Math.abs(B.norm2(p.s, p.pt, a, 1) + (p.light ? 0 : 1)));
    return out;
  };

  // ---------------------------------------------------------------- drawing
  const ring = (r, style, dash, width = 1.5) => { const k = Math.min(W, H) / 2 / span; g.beginPath(); g.arc(W / 2, H / 2, r * k, 0, 2 * Math.PI); g.setLineDash(dash || []); g.strokeStyle = style; g.lineWidth = width; g.stroke(); g.setLineDash([]); };
  const path = (pts, from, to) => { g.beginPath(); for (let i = from; i < to; i++) { const q = toScreen(pts[i][0], pts[i][1]); if (i === from) g.moveTo(q[0], q[1]); else g.lineTo(q[0], q[1]); } };
  api.draw = () => {
    if (!dirty) return; dirty = false;
    g.setTransform(dpr, 0, 0, dpr, 0, 0); g.fillStyle = '#0b090c'; g.fillRect(0, 0, W, H);
    const k = Math.min(W, H) / 2 / span, far = Math.hypot(W, H) / 2 / k, gap = [1, 2, 5, 10, 20, 50, 100, 200].find(v => v * k > 58) || 500;
    g.font = '13px "Red Hat Text",system-ui,sans-serif'; g.textAlign = 'left'; g.textBaseline = 'middle';
    for (let r = gap; r < far; r += gap) { ring(r, '#ffffff14', null, 1); g.fillStyle = '#8b8491'; const q = toScreen(r, -.62); if (q[0] < W - 40 && q[1] < H - 80) g.fillText(r + ' M', q[0] + 4, q[1] + 8); }
    const rh = B.horizon(a), c = [W / 2, H / 2];
    if (Math.abs(a) > .02) { g.beginPath(); g.arc(c[0], c[1], 2 * k, 0, 7); g.fillStyle = '#8a7a9238'; g.fill(); ring(2, '#a897b1', null, 1); }
    ring(B.isco(a), '#f1eee9b0', [7, 6]); ring(B.photon(a), LIGHT, [2, 4]); if (Math.abs(a) > .02) ring(B.photon(-a), MATTER, [2, 4]);
    for (const p of items) {
      const n = p.trail.length, chunk = 24, on = p === pick, col = p.light ? LIGHT : MATTER;
      g.strokeStyle = col; g.lineWidth = on ? 2.4 : 1.5; g.lineJoin = 'round';
      const per = Math.max(2, Math.ceil(n / chunk));
      for (let i = 0; i < n - 1; i += per) { g.globalAlpha = (on ? 1 : .75) * (.22 + .78 * Math.min(1, (i + per) / n)); path(p.trail, i, Math.min(i + per + 1, n)); g.stroke(); }
      g.globalAlpha = 1;
    }
    g.beginPath(); g.arc(c[0], c[1], rh * k, 0, 7); g.fillStyle = '#000'; g.fill(); ring(rh, INK, null, 2);
    if (Math.abs(a) > .02 && rh * k > 18) { // which way the hole turns
      const R = rh * k * .55, s = Math.sign(a); g.beginPath(); g.arc(c[0], c[1], R, -.4, -2.4, true); g.strokeStyle = DIM; g.lineWidth = 2; g.stroke();
      const e = s > 0 ? -2.4 : -.4, x = c[0] + R * Math.cos(e), y = c[1] + R * Math.sin(e), t = e - s * HALF; g.beginPath(); g.moveTo(x + 7 * Math.cos(t), y + 7 * Math.sin(t)); g.lineTo(x + 5 * Math.cos(t + 2.2), y + 5 * Math.sin(t + 2.2)); g.lineTo(x + 5 * Math.cos(t - 2.2), y + 5 * Math.sin(t - 2.2)); g.fillStyle = DIM; g.fill();
    }
    for (const p of items) if (p.state === 'moving') { const q = toScreen(...polar(p.s)); g.beginPath(); g.arc(q[0], q[1], p === pick ? 6 : 3.5, 0, 7); g.fillStyle = p.light ? LIGHT : MATTER; g.fill(); if (p === pick) { g.lineWidth = 2; g.strokeStyle = INK; g.stroke(); } }
    if (drag && drag.spec) {
      const q = toScreen(drag.spec.r, drag.spec.q);
      if (drag.ghost) { path(drag.ghost, 0, drag.ghost.length); g.setLineDash([5, 5]); g.strokeStyle = INK; g.lineWidth = 1.4; g.stroke(); g.setLineDash([]); }
      g.beginPath(); g.moveTo(q[0], q[1]); g.lineTo(drag.x, drag.y); g.strokeStyle = INK; g.lineWidth = 2; g.stroke();
      g.beginPath(); g.arc(q[0], q[1], 6, 0, 7); g.fillStyle = kind === 'light' ? LIGHT : MATTER; g.fill();
      if (kind !== 'light') { g.fillStyle = INK; g.fillText(Math.round(100 * Math.hypot(drag.spec.out, drag.spec.side)) + '% of light speed', Math.min(drag.x + 12, W - 150), drag.y - 14); }
    }
  };
  api.resize = (w, h, r) => { W = w; H = h; dpr = r; canvas.width = Math.round(w * r); canvas.height = Math.round(h * r); dirty = true; };
  api.redraw = () => { dirty = true; };

  // ---------------------------------------------------------------- pointer
  const pos = e => { const b = canvas.getBoundingClientRect(); return [e.clientX - b.left, e.clientY - b.top]; };
  const aim = (x, y) => {
    const dx = x - drag.x0, dy = -(y - drag.y0), len = Math.hypot(dx, dy); drag.x = x; drag.y = y;
    const [r, q] = drag.at; if (len < 6 && kind === 'light') { drag.spec = null; return; }
    const v = kind === 'light' ? 1 : .995 * (1 - Math.exp(-len / 150)), n = Math.max(len, 1e-9), ux = dx / n, uy = dy / n;
    drag.spec = { r, q, out: v * (ux * Math.cos(q) + uy * Math.sin(q)), side: v * (uy * Math.cos(q) - ux * Math.sin(q)), light: kind === 'light' };
    const p = make(drag.spec); for (let i = 0; i < 2600 && p.state === 'moving' && p.last !== undefined; i++) { if (!step(p, size(p)) || polar(p.s)[0] > span * 3) break; }
    drag.ghost = p.trail;
  };
  canvas.addEventListener('pointerdown', e => {
    if (e.button) return; const [x, y] = pos(e), at = fromScreen(x, y);
    if (at[0] < B.horizon(a) * 1.03) return;
    canvas.setPointerCapture(e.pointerId); drag = { id: e.pointerId, x0: x, y0: y, x, y, at }; aim(x, y); dirty = true;
  });
  canvas.addEventListener('pointermove', e => { if (drag && e.pointerId === drag.id) { aim(...pos(e)); dirty = true; } });
  canvas.addEventListener('pointerup', e => {
    if (!drag || e.pointerId !== drag.id) return; const o = drag, [x, y] = pos(e); drag = null; dirty = true;
    if (Math.hypot(x - o.x0, y - o.y0) < 6) { // a click picks the nearest moving point, or else drops something from rest
      let best = null, bd = 16; for (const p of items) { const q = toScreen(...polar(p.s)), m = Math.hypot(q[0] - x, q[1] - y); if (m < bd) { bd = m; best = p; } }
      if (best) { pick = best; api.onchange(); return; }
      if (kind === 'light') return;
      api.add({ r: o.at[0], q: o.at[1], out: 0, side: 0, light: false }); return;
    }
    if (o.spec) api.add(o.spec);
  });
  canvas.addEventListener('pointercancel', () => { drag = null; dirty = true; });
  canvas.addEventListener('wheel', e => { e.preventDefault(); span = Math.min(200, Math.max(3, span * Math.exp(e.deltaY * .0012))); dirty = true; }, { passive: false });
  api.zoom = f => { span = Math.min(200, Math.max(3, span * f)); dirty = true; };
  return api;
}
