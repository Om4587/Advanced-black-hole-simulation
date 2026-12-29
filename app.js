/* Controls, camera, free fall, overlays and the main loop. */
{
  const $ = id => document.getElementById(id), B = BH, SI = B.SI, RAD = Math.PI / 180;
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  const stage = $('stage'), sky = $('sky'), over = $('over'), hud = $('hud');

  // ---------------------------------------------------------------- number formats
  const sig = (v, n = 3) => { if (!isFinite(v)) return '—'; if (v === 0) return '0'; const e = Math.floor(Math.log10(Math.abs(v))); return v.toLocaleString('en-US', { maximumFractionDigits: clamp(n - 1 - e, 0, 12), minimumFractionDigits: 0 }); };
  const big = v => v >= 1e12 ? sig(v / 1e12) + ' trillion' : v >= 1e9 ? sig(v / 1e9) + ' billion' : v >= 1e6 ? sig(v / 1e6) + ' million' : v >= 1e4 ? Number(v.toPrecision(3)).toLocaleString('en-US') : sig(v);
  const length = m => m < 1e3 ? sig(m) + ' m' : big(m / 1e3) + ' km';
  const time = s => { const a = Math.abs(s); return a < 1e-3 ? sig(s * 1e6) + ' µs' : a < 1 ? sig(s * 1e3) + ' ms' : a < 120 ? sig(s) + ' s' : a < 7200 ? sig(s / 60) + ' min' : a < 172800 ? sig(s / 3600) + ' hours' : a < 6.3e7 ? sig(s / 86400) + ' days' : big(s / SI.yr) + ' years'; };
  const kelvin = v => { if (v >= 1e4) return big(v) + ' K'; if (v >= .001) return sig(v) + ' K'; const e = Math.floor(Math.log10(v)); return (v / 10 ** e).toFixed(1) + ' × 10' + String(e).replace(/[-\d]/g, c => c === '-' ? '⁻' : '⁰¹²³⁴⁵⁶⁷⁸⁹'[c]) + ' K'; };
  const suns = v => (v >= 1e6 ? big(v) : v >= 1e3 ? Math.round(v).toLocaleString('en-US') : sig(v)) + ' suns';

  // ---------------------------------------------------------------- state
  const BASE = {
    view: 'observe', hole: 'giant', spin: .9, mass: 8, dist: 0,
    r: 34, inc: 80, az: 0, yaw: 0, pitch: 0, roll: -10, fov: 45, ride: 'hover',
    disk: 'thin', rout: 16, temp: 6200, turb: .8, thick: .05, tau: 1.6,
    shift: true, bend: true, filter: 'natural', ev: .4, bloom: .16, sky: 'milky',
    star: false, starR: 13, starSize: 1, starT: 9000,
    rings: false, edge: false, labels: false, quality: 'auto', speed: .9, labSpeed: 1.6, wide: false,
  };
  const LY = 9.4607e15;
  // Masses, distances and tilts from published measurements; spins marked in the note are poorly known.
  const HOLES = {
    giant: { name: 'Fast-spinning giant', note: 'An imagined hole of 100 million suns, turning at 90% of the limit.' },
    still: { name: 'Hole that does not spin', set: { spin: 0, mass: 1, rout: 20 }, note: 'The simplest case, first solved by Karl Schwarzschild in 1916. Ten suns.' },
    film: { name: 'Gargantua, film style', set: { spin: .6, mass: 8, r: 30, inc: 85.5, roll: -5, rout: 20, temp: 4600, shift: false, turb: .7, ev: -.3 }, note: 'Like the hole in Interstellar: the film left out the Doppler and gravity shifts, so both sides of the disk look equally bright.' },
    m87: { name: 'M87*, the first one pictured', set: { spin: .9, mass: Math.log10(6.5e9), dist: 16.8e6 * 3.26156, r: 40, inc: 163, roll: -108, fov: 48, filter: 'radio', rout: 14, disk: 'thick', thick: .12, turb: .5 }, note: 'Shown blurred the way the Event Horizon Telescope sees it, with south at the bottom. Switch the view to Natural to sharpen it. The spin of 0.9 is a guess; it is not well measured.' },
    sgr: { name: 'Sagittarius A*, our galaxy’s centre', set: { spin: .9, mass: Math.log10(4.297e6), dist: 8277 * 3.26156, r: 34, inc: 30, roll: 0, rout: 16 }, note: 'The real one is starved of gas and glows mostly in radio and infrared, so the disk here is brighter than life. Spin and tilt are uncertain.' },
    cyg: { name: 'Cygnus X-1', set: { spin: .998, mass: Math.log10(21.2), dist: 2220 * 3.26156, r: 36, inc: 62, fov: 58, temp: 11000, star: true, starR: 15, starSize: 1.6, starT: 20000, rout: 11, ev: -.4 }, note: 'Measured spin is above 0.998 of the limit. Its real companion star is a giant that orbits millions of kilometres away; the star here is small and close, to show the lensing, and the view is tilted further than from Earth (27.5°).' },
    gw: { name: 'GW150914, after the merger', set: { spin: .67, mass: Math.log10(62), dist: 410e6 * 3.26156, disk: 'none', r: 16, inc: 80, fov: 60 }, note: 'Left behind by the first black hole collision heard in gravitational waves. No gas, so only the bent starlight shows it.' },
  };
  const RANGE = {};
  let S = Object.assign({}, BASE);
  const adopt = o => { // accept only known keys with sensible values
    if (!o || typeof o !== 'object') return;
    for (const k in BASE) if (typeof o[k] === typeof BASE[k] && (typeof o[k] !== 'number' || isFinite(o[k]))) S[k] = RANGE[k] ? clamp(o[k], RANGE[k][0], RANGE[k][1]) : o[k];
  };
  const save = () => { try { localStorage.setItem('black-hole-sim-1', JSON.stringify(S)); } catch (e) { /* storage may be off */ } };
  let saveSoon = 0; const touch = () => { clearTimeout(saveSoon); saveSoon = setTimeout(save, 400); };

  const cam = { r: S.r, inc: S.inc, az: S.az, yaw: 0, pitch: 0, roll: S.roll, fov: S.fov };
  let simT = 400, paused = false, dive = null, W = 1, H = 1, dpr = 1, image = null, scene = null;

  // ---------------------------------------------------------------- building the controls
  const refreshers = [];
  const refresh = () => { refreshers.forEach(f => f()); figures(); touch(); };
  const el = (tag, props, ...kids) => { const n = Object.assign(document.createElement(tag), props || {}); n.append(...kids); return n; };
  const slider = (box, key, label, min, max, step, show, after) => {
    RANGE[key] = [min, max];
    const out = el('output'), inp = el('input', { type: 'range', id: 's-' + key, min, max, step }), row = el('div', { className: 'row' }, el('label', { htmlFor: inp.id, textContent: label }), out, inp);
    out.htmlFor = inp.id;
    inp.addEventListener('input', () => { S[key] = +inp.value; if (after) after(); refresh(); });
    refreshers.push(() => { inp.value = S[key]; out.textContent = show(S[key]); inp.setAttribute('aria-valuetext', out.textContent); inp.style.setProperty('--p', (S[key] - min) / (max - min) * 100 + '%'); });
    box.append(row); return row;
  };
  const choice = (box, key, label, opts, after) => {
    const seg = el('div', { className: 'seg', role: 'group' }), bs = opts.map(([v, t]) => el('button', { textContent: t, onclick: () => { S[key] = v; if (after) after(); refresh(); } }));
    seg.setAttribute('aria-label', label); seg.append(...bs);
    refreshers.push(() => bs.forEach((b, i) => b.setAttribute('aria-pressed', S[key] === opts[i][0])));
    const row = el('div', { className: 'row' }, el('label', { textContent: label }), seg); box.append(row); return row;
  };
  const toggle = (box, key, label, after) => {
    const inp = el('input', { type: 'checkbox', id: 'c-' + key }), row = el('label', { className: 'chk' }, inp, label);
    inp.addEventListener('change', () => { S[key] = inp.checked; if (after) after(); refresh(); });
    refreshers.push(() => { inp.checked = S[key]; }); box.append(row); return row;
  };
  const when = (node, test) => refreshers.push(() => { node.hidden = !test(); });
  const custom = () => { S.hole = 'custom'; S.dist = 0; };

  { // black hole
    const box = $('gHole'), pick = el('select', { id: 'hole' }), note = el('p', { className: 'note' });
    pick.setAttribute('aria-label', 'Choose a black hole');
    for (const k in HOLES) pick.append(el('option', { value: k, textContent: HOLES[k].name }));
    pick.append(el('option', { value: 'custom', textContent: 'Your own settings' }));
    pick.addEventListener('change', () => { if (pick.value !== 'custom') load(pick.value); });
    refreshers.push(() => { pick.value = S.hole; note.textContent = HOLES[S.hole] ? HOLES[S.hole].note : 'Everything below can be changed.'; });
    box.append(pick, note);
    slider(box, 'spin', 'Spin', -.998, .998, .002, v => Math.abs(v) < .001 ? 'none' : v.toFixed(3) + (v < 0 ? ', against the disk' : ''), custom);
    slider(box, 'mass', 'Mass', .5, 10.8, .01, v => suns(10 ** v), custom);
  }
  { // camera
    const box = $('gCam');
    slider(box, 'r', 'Distance from the centre', 1.3, 150, .1, v => sig(v) + ' M');
    slider(box, 'inc', 'Angle from the spin axis', .5, 179.5, .5, v => v.toFixed(1) + '°');
    slider(box, 'fov', 'Field of view', 10, 110, 1, v => v + '°');
    slider(box, 'roll', 'Roll', -180, 180, 1, v => v + '°');
    choice(box, 'ride', 'Camera motion', [['hover', 'Hovering'], ['orbit', 'In orbit']]);
    const n = el('p', { className: 'note' }); box.append(n);
    refreshers.push(() => { n.textContent = S.ride === 'orbit' ? 'Orbiting with the gas at orbital speed. The sky ahead turns bluer and brighter and crowds forward.' : 'Held still by rockets, except that near a spinning hole space itself carries you round.'; });
    box.append(el('button', { className: 'btn', textContent: 'Reset camera', onclick: () => resetCamera() }));
  }
  { // disk
    const box = $('gDisk');
    choice(box, 'disk', 'Shape', [['thin', 'Thin'], ['thick', 'Thick'], ['none', 'None']]);
    const inner = el('div', { className: 'body' }); inner.style.padding = 0; box.append(inner);
    slider(inner, 'temp', 'Hottest gas', 1500, 30000, 100, v => v.toLocaleString('en-US') + ' K');
    slider(inner, 'rout', 'Outer edge', 10, 45, .5, v => v + ' M');
    slider(inner, 'turb', 'Swirls in the gas', 0, 1, .01, v => Math.round(v * 100) + '%');
    slider(inner, 'tau', 'Opacity', .1, 6, .1, v => v.toFixed(1));
    when(slider(inner, 'thick', 'Thickness', .02, .25, .005, v => Math.round(v * 100) + '% of radius'), () => S.disk === 'thick');
    when(inner, () => S.disk !== 'none');
  }
  { // light and sky
    const box = $('gLight');
    choice(box, 'filter', 'See it in', [['natural', 'Natural'], ['map', 'Shift map'], ['radio', 'Telescope']]);
    const n = el('p', { className: 'note' }); box.append(n);
    refreshers.push(() => { n.textContent = { natural: 'Visible light, as an eye or camera would record it.', map: 'Blue where light arrives with more energy than it left with, red where it has lost energy.', radio: 'Brightness only, blurred to half the width of the shadow, close to what the Event Horizon Telescope resolves on M87*.' }[S.filter]; });
    toggle(box, 'shift', 'Doppler and gravity shifts'); toggle(box, 'bend', 'Gravity bends light');
    slider(box, 'ev', 'Exposure', -5, 5, .1, v => (v > 0 ? '+' : '') + v.toFixed(1) + ' stops');
    slider(box, 'bloom', 'Glow', 0, .6, .01, v => Math.round(v * 100) + '%');
    const sel = el('select', { id: 'skyPick' }); [['milky', 'Milky Way and stars'], ['stars', 'Stars only'], ['grid', 'Coloured grid, shows the bending'], ['image', 'Your own picture'], ['none', 'Empty']].forEach(([v, t]) => sel.append(el('option', { value: v, textContent: t })));
    sel.addEventListener('change', () => { S.sky = sel.value; refresh(); }); refreshers.push(() => { sel.value = S.sky; });
    const lab = el('label', { htmlFor: 'skyPick', textContent: 'Sky behind the hole' }); box.append(el('div', { className: 'row' }, lab, sel));
    const file = el('input', { type: 'file', id: 'skyFile', accept: 'image/*' }), name = el('span', { textContent: 'Choose a 360° picture' }), wrap = el('label', { className: 'file' }, file, name);
    file.addEventListener('change', async () => {
      const f = file.files[0]; if (!f) return;
      try {
        let bmp = await createImageBitmap(f); const m = Math.min(R.maxTexture, 8192);
        if (bmp.width > m || bmp.height > m) { const k = m / Math.max(bmp.width, bmp.height); bmp = await createImageBitmap(bmp, { resizeWidth: Math.round(bmp.width * k), resizeHeight: Math.round(bmp.height * k), resizeQuality: 'high' }); }
        R.setImage(bmp); image = f.name; name.textContent = f.name;
      } catch (e) { toast('That file could not be read as a picture. Try a JPEG, PNG or WebP.'); }
    });
    box.append(wrap); when(wrap, () => S.sky === 'image');
  }
  { // star
    const box = $('gStar'), inner = el('div', { className: 'body' }); inner.style.padding = 0;
    toggle(box, 'star', 'Show a star in orbit'); box.append(inner); when(inner, () => S.star);
    slider(inner, 'starR', 'Orbit radius', 9.5, 40, .1, v => sig(v) + ' M');
    slider(inner, 'starSize', 'Star radius', .3, 3, .05, v => v.toFixed(2) + ' M');
    slider(inner, 'starT', 'Surface temperature', 2500, 30000, 100, v => v.toLocaleString('en-US') + ' K');
    inner.append(el('p', { className: 'note', textContent: 'Watch it pass behind the hole: its light arrives by several routes at once and spreads into a ring.' }));
  }
  { // guides
    const box = $('gGuide');
    toggle(box, 'labels', 'Name the parts'); toggle(box, 'edge', 'Predicted shadow edge'); toggle(box, 'rings', 'Special orbits, drawn on the equator');
    box.append(el('p', { className: 'note', textContent: 'The dashed edge comes from an exact formula (Bardeen, 1973), not from the ray tracer, so a match means the picture is right. Special orbits: white is the innermost stable orbit, blue is light circling with the gas, red is light circling against it.' }));
  }
  { // quality
    const box = $('gQual');
    choice(box, 'quality', 'Rendering', [['auto', 'Auto'], ['low', 'Low'], ['medium', 'Mid'], ['high', 'High'], ['ultra', 'Ultra']]);
    const n = el('p', { className: 'note' }); box.append(n);
    setInterval(() => { const s = R.stats; if (s && s.w && S.view === 'observe') n.textContent = `${s.w} × ${s.h} rays per frame` + (s.gpuMs ? `, ${s.gpuMs.toFixed(1)} ms on the graphics card.` : '.') + ' Pause to let the picture sharpen.'; }, 700);
  }
  slider($('labSpin'), 'spin', 'Spin of the hole', -.998, .998, .002, v => Math.abs(v) < .001 ? 'none' : v.toFixed(3), custom);

  const load = k => {
    const keep = { view: S.view, wide: S.wide, quality: S.quality, speed: S.speed, labSpeed: S.labSpeed };
    S = Object.assign({}, BASE, HOLES[k].set || {}, keep, { hole: k }); if (dive) endDive(true); refresh();
  };
  const resetCamera = () => { const p = Object.assign({}, BASE, (HOLES[S.hole] || {}).set || {}); for (const k of ['r', 'inc', 'yaw', 'pitch', 'roll', 'fov', 'ride']) S[k] = p[k]; S.az = 0; cam.az = ((cam.az + Math.PI) % (2 * Math.PI) + 2 * Math.PI) % (2 * Math.PI) - Math.PI; refresh(); };

  // ---------------------------------------------------------------- numbers
  const units = () => { const m = 10 ** S.mass, rg = SI.G * SI.Msun * m / SI.c ** 2; return { m, rg, tg: rg / SI.c }; };
  const rows = (box, list) => { box.replaceChildren(...list.filter(Boolean).map(([k, v, s, cls]) => el('div', { className: cls || '' }, el('dt', { textContent: k }), el('dd', { textContent: v }), ...(s ? [el('small', { textContent: s })] : [])))); };
  const shadowWidth = a => { const e = B.shadowEdge(1e5, Math.PI / 2, a, 0, 90); return 1e5 * (Math.max(...e.map(p => p[0] / p[2])) - Math.min(...e.map(p => p[0] / p[2]))); };
  let figKey = '';
  const figures = () => {
    const a = S.spin, { m, rg, tg } = units(), isco = B.isco(a), w = shadowWidth(a) * rg, lap = 2 * Math.PI / B.omegaK(isco, a) * tg, D = S.dist * LY;
    const clock = scene ? 1 / scene.u[0] : 1, key = [S.spin, S.mass, S.dist, S.view, clock.toFixed(3)].join();
    if (key === figKey) return; figKey = key;
    const uas = D ? w / D / RAD * 3600e6 : 0; // micro-arcseconds
    $('fig').replaceChildren(...[
      ['Event horizon, across', length(2 * B.horizon(a) * rg)],
      uas > .01 ? ['Shadow seen from Earth', sig(uas) + ' millionths of an arcsecond'] : ['Shadow, across', length(w)],
      ['One lap of the innermost orbit', time(lap)],
      ['Your clock, against one far away', sig(clock * 100, 4) + '%'],
    ].map(([k, v]) => el('div', {}, el('span', { textContent: k }), el('b', { textContent: v }))));
    const x = isco, Sx = x * x + a * a, dl = x * x - 2 * x + a * a, A = Sx * Sx - dl * a * a, c = B.circ(x, a), al = x * Math.sqrt(dl / A), g = (c.E - 2 * a * x / A * c.L) / al;
    const TH = SI.hbar * SI.c / (2 * Math.PI * SI.kB * rg) * (B.horizon(a) - B.inner(a)) / (2 * (B.horizon(a) ** 2 + a * a));
    const tide = 2 * 1.8 * SI.c ** 2 / (rg * rg * B.horizon(a) ** 3) / 9.80665;
    rows($('nums'), [
      ['Mass', suns(m)],
      ['One M of distance', length(rg), 'Distances here are in M, the hole’s mass as a length (GM/c²). A hole without spin has its horizon at 2 M.'],
      ['Horizon radius', sig(B.horizon(a)) + ' M'],
      ['Innermost stable orbit', sig(isco) + ' M', length(isco * rg) + ' from the centre. Inside it, gas falls straight in.'],
      ['Gas speed there', sig(Math.sqrt(1 - 1 / (g * g)) * 100) + '% of light speed'],
      ['Light circles at', a ? sig(B.photon(a)) + ' M and ' + sig(B.photon(-a)) + ' M' : '3 M', a ? 'With the disk, and against it.' : ''],
      ['Mass turned into light', sig(B.efficiency(a) * 100) + '%', 'Of everything falling through the disk. Fusing hydrogen releases 0.7%.'],
      ['Real gas temperature', kelvin(B.diskKelvin(m, .1, a)), 'Hottest part of a thin disk shining at a tenth of the Eddington limit.'],
      ['Stretch at the horizon', tide < .001 ? 'too weak to feel' : big(tide) + ' g', 'About how strongly head and feet of a 1.8 m person are pulled apart.'],
      ['Hawking temperature', kelvin(TH), 'The hole’s own faint glow. Empty space is far warmer, at 2.7 K.'],
    ]);
  };

  // ---------------------------------------------------------------- renderer
  const R = createRenderer(sky);
  if (R.error) { $('msg').firstElementChild.textContent = R.error; }
  const PER = 46;
  const wrap = (v, m) => ((v % m) + m) % m;

  // everything the renderer needs for this instant
  const compose = () => {
    const a = S.spin, m = S.bend || dive ? 1 : 0, sg = dive ? 1 : -1, rh = B.horizon(a);
    let X, u, r, tCam, beta = 0;
    if (dive) {
      X = [dive.s[1], dive.s[2], dive.s[3]]; r = B.radius(...X, a); tCam = dive.t0 + dive.s[0];
      u = B.metric(X, a, 1).raise([dive.pt, dive.s[4], dive.s[5], dive.s[6]]);
    } else {
      r = Math.max(cam.r, rh + .12); X = B.place(r, cam.inc * RAD, cam.az, a, sg); tCam = simT + sg * B.tau(r, a);
      const h = B.uHover(X, a, m); u = h;
      if (S.ride === 'orbit' && m) { const o = B.uOrbit(X, a, sg, B.omegaK(r, a)); if (o) { u = o; beta = Math.sqrt(Math.max(1 - 1 / B.metric(X, a, sg).dot(o, h) ** 2, 0)); } }
    }
    const e = B.frame(X, u, a, sg, m), cy = Math.cos(cam.yaw), sy = Math.sin(cam.yaw), cp = Math.cos(cam.pitch), sp = Math.sin(cam.pitch), cr = Math.cos(cam.roll * RAD), sr = Math.sin(cam.roll * RAD);
    // rows of the camera basis in (right, up, forward) of the observer's frame
    const f = [sy * cp, sp, cy * cp], r1 = [cy, 0, -sy], u1 = [-sy * sp, cp, -cy * sp];
    const right = r1.map((v, i) => cr * v + sr * u1[i]), up = u1.map((v, i) => cr * v - sr * r1[i]);
    const vec = q => e.g.lower([0, 1, 2, 3].map(i => q[0] * e.right[i] + q[1] * e.up[i] - q[2] * e.out[i]));
    const aspect = W / H, tan = Math.tan(cam.fov * RAD / 2) * Math.max(1, 1.15 / aspect);
    const rs = Math.max(S.starR, B.isco(a) * 1.02), om = B.omegaK(rs, a), mode = { natural: 0, map: 1, radio: 2 }[S.filter], isco = B.isco(a);
    const uniforms = {
      uCam: X, uE0: e.g.lower(u), uE1: vec(right), uE2: vec(up), uE3: vec(f), uTan: tan,
      uA: a, uSig: sg, uM: m, uRp: rh, uRi: B.inner(a), uRmin: dive ? .02 : rh * 1.0006, uRcap: Math.max(B.photon(Math.abs(a)) * (S.rings ? .96 : .9999), rh * 1.002), uFar: Math.max(80, 2.5 * r),
      uT0: wrap(tCam, 16 * PER), uPer: PER, uDop: S.shift ? 1 : 0, uSky: { milky: 0, stars: 1, grid: 2, image: 3, none: 4 }[S.sky], uRings: S.rings ? 1 : 0,
      uRin: isco, uRout: Math.max(S.rout, isco * 1.5), uTpk: S.temp, uRef: B.blackbody(S.temp).lnY - .35, uTurb: S.turb, uTau: S.tau, uThick: S.thick,
      uStar: [Math.hypot(rs, a), wrap(om * (tCam - sg * B.tau(rs, a)) + sg * B.psi(rs, a) + Math.atan2(sg * a, rs) + 2.4, 2 * Math.PI), om, S.starSize],
      uStarT: [S.starT, B.circ(rs, a).ut], uRg: [isco, B.photon(a), B.photon(-a)],
    };
    return { X, u, r, beta, tan, aspect, mode, uniforms, basis: [right, up, f], moving: (S.disk !== 'none' && S.turb > 0) || S.star || (S.ride === 'orbit') || !!dive };
  };
  // direction in the observer's frame -> stage pixels, or null when behind the camera
  const project = (sc, n) => {
    const [q, v, w] = sc.basis.map(b => b[0] * n[0] + b[1] * n[1] + b[2] * n[2]); if (w < .02) return null;
    return [W / 2 * (1 + q / w / (sc.tan * sc.aspect)), H / 2 * (1 - v / w / sc.tan)];
  };
  let edgeKey = '', edge = [], adapt = 1;
  const outline = sc => { const k = [sc.r, cam.inc, S.spin, sc.beta, S.bend].join(); if (k !== edgeKey) { edgeKey = k; edge = S.bend ? B.shadowEdge(sc.r, cam.inc * RAD, S.spin, sc.beta) : []; } return edge; };
  const beamWidth = sc => { const p = outline(sc).map(n => [n[0] / n[2], n[1] / n[2]]); if (!p.length || dive) return .06; const x = p.map(q => q[0]), y = p.map(q => q[1]); return .5 * .4247 * .5 * (Math.max(...x) - Math.min(...x) + Math.max(...y) - Math.min(...y)) / (2 * sc.tan); };

  // ---------------------------------------------------------------- overlay
  const og = over.getContext('2d');
  let overKey = '';
  const drawOver = sc => {
    const on = S.view === 'observe' && !dive, key = on ? [S.labels, S.edge, S.filter, W, H, dpr, sc.r, S.spin, S.disk, S.bend, S.shift, S.ride, cam.inc, cam.yaw, cam.pitch, cam.roll, cam.fov].join() : 'off';
    if (key === overKey) return; overKey = key;
    og.setTransform(dpr, 0, 0, dpr, 0, 0); og.clearRect(0, 0, W, H); if (!on) return;
    og.font = '14px "Red Hat Text",system-ui,sans-serif'; og.textBaseline = 'middle'; og.lineJoin = 'round';
    const pts = outline(sc).map(n => project(sc, n));
    if (S.edge && pts.length) {
      og.beginPath(); let pen = false; for (const p of pts) { if (!p) { pen = false; continue; } if (pen) og.lineTo(p[0], p[1]); else og.moveTo(p[0], p[1]); pen = true; }
      og.setLineDash([7, 6]); og.lineWidth = 3.5; og.strokeStyle = '#000'; og.stroke(); og.lineWidth = 1.8; og.strokeStyle = '#f1eee9'; og.stroke(); og.setLineDash([]);
    }
    const text = (t, x, y, tx, ty) => { // label at x,y with a line to tx,ty
      const w = og.measureText(t).width; x = clamp(x, 12, W - w - 12); y = clamp(y, 120, H - 90);
      og.beginPath(); const ax = tx < x ? x - 6 : tx > x + w ? x + w + 6 : x + w / 2, ay = tx < x || tx > x + w ? y : y + (ty > y ? 12 : -12); og.moveTo(ax, ay); og.lineTo(tx, ty); og.lineWidth = 3; og.strokeStyle = '#000a'; og.stroke(); og.lineWidth = 1.2; og.strokeStyle = '#f1eee9'; og.stroke();
      og.beginPath(); og.arc(tx, ty, 3, 0, 7); og.fillStyle = '#f1eee9'; og.fill();
      og.lineWidth = 4; og.strokeStyle = '#000c'; og.strokeText(t, x, y); og.fillText(t, x, y);
    };
    if (S.labels && pts.length && pts.every(Boolean)) {
      const at = (n, k) => project(sc, [n[0] * k, n[1] * k, n[2]]), pick = f => outline(sc).reduce((b, p) => f(p) > f(b) ? p : b), top = pick(p => p[1] / p[2]), lt = pick(p => -p[0] / p[2]), rt = pick(p => p[0] / p[2]);
      const mid = [(pts[0][0] + pts[Math.floor(pts.length / 2)][0]) / 2, (pts[0][1] + pts[Math.floor(pts.length / 2)][1]) / 2], R0 = Math.max(...pts.map(p => Math.hypot(p[0] - mid[0], p[1] - mid[1])));
      text('Shadow: no light escapes', mid[0] + R0 * 1.5, mid[1] - R0 * 2.3, mid[0] + R0 * .25, mid[1] - R0 * .3);
      if (S.disk !== 'none' && sc.r > 8) {
        const T = at(top, 1.45), L = at(lt, 1.9), Q = at(rt, 1.9); const face = Math.abs(Math.cos(cam.inc * RAD)) < .5;
        if (T && face) text('Far side of the disk, bent into view', T[0] - R0 * 2.9 - 60, T[1] - R0 * 1.0, T[0], T[1]);
        if (L) text(S.shift ? 'Gas coming towards you: brighter' : 'Gas coming towards you', L[0] - R0 * 2.4, L[1] + R0 * 1.9, L[0], L[1]);
        if (Q) text(S.shift ? 'Gas moving away: dimmer' : 'Gas moving away', Q[0] + R0 * .2, Q[1] + R0 * 1.9, Q[0], Q[1]);
      }
    }
    if (S.filter === 'map') { // legend, same colours as the shader
      const w = Math.min(240, W - 40), x = W - w - 20, y = H - 118, g = og.createLinearGradient(x, 0, x + w, 0), enc = v => Math.round(255 * (v <= .0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - .055));
      for (let i = 0; i <= 20; i++) { const s = i / 10 - 1, n = [.62, .6, .58], q = s < 0 ? [.62, .03, .015] : [.02, .13, .8], k = Math.abs(s) ** .75; g.addColorStop(i / 20, `rgb(${n.map((v, j) => enc(v + (q[j] - v) * k))})`); }
      og.fillStyle = '#0009'; og.beginPath(); og.roundRect(x - 12, y - 30, w + 24, 62, 10); og.fill(); og.fillStyle = g; og.beginPath(); og.roundRect(x, y - 2, w, 8, 4); og.fill();
      og.fillStyle = '#f1eee9'; og.fillText('Energy of the light that arrives', x, y - 16); og.textAlign = 'center'; [['half', 0], ['same', .5], ['double', 1]].forEach(([t, k]) => { og.textAlign = k === 0 ? 'left' : k === 1 ? 'right' : 'center'; og.fillText(t, x + w * k, y + 18); }); og.textAlign = 'left';
    }
    og.fillStyle = '#f1eee9';
  };

  // ---------------------------------------------------------------- free fall
  const startDive = () => {
    const a = S.spin, r = Math.max(cam.r, B.horizon(a) + .3), X = B.place(r, cam.inc * RAD, cam.az, a, 1), w = B.metric(X, a, 1).lower(B.uHover(X, a));
    const s = Float64Array.of(0, X[0], X[1], X[2], w[1], w[2], w[3]), end = Math.max(B.inner(a) * 1.12, .16), rh = B.horizon(a);
    let total = 0, toHorizon = 0; const q = Float64Array.from(s); // rehearse the fall to know how long it takes
    for (let i = 0; i < 1e5; i++) { const R0 = B.radius(q[1], q[2], q[3], a); if (R0 <= end) break; const h = .01 * R0; B.rk4(q, w[0], a, 1, h); total += h; if (R0 > rh) toHorizon = total; }
    dive = { s, pt: w[0], t0: simT + B.tau(r, a), tau: 0, total, toHorizon, end, crossed: false, done: 0 };
    paused = false; hud.hidden = false; controls();
  };
  const endDive = quiet => { if (!dive) return; simT += dive.s[0]; dive = null; hud.hidden = true; $('fade').style.opacity = 0; cam.yaw = S.yaw; cam.pitch = S.pitch; R.restart && R.restart(); controls(); if (!quiet) toast('You are back where you let go.'); };
  const stepDive = dt => {
    const a = S.spin, D = dive;
    if (D.done) { D.done += dt; $('fade').style.opacity = clamp(D.done / 1.2, 0, 1); if (D.done > 4.5) endDive(); return; }
    let r = B.radius(D.s[1], D.s[2], D.s[3], a), left = dt * (r > 6 ? .55 * r : 3.3 * (r / 6) ** 1.25) * clamp(10 ** (S.speed - BASE.speed), .05, 6);
    while (left > 1e-9) { const h = Math.min(left, .01 * r); B.rk4(D.s, D.pt, a, 1, h); D.tau += h; left -= h; r = B.radius(D.s[1], D.s[2], D.s[3], a); if (r <= D.end) { D.done = 1e-6; break; } }
    if (r < B.horizon(a)) D.crossed = true;
  };
  const drawHud = sc => {
    if (!dive) return; const { rg, tg } = units(), a = S.spin, r = sc.r, D = dive, hov = D.crossed ? null : B.uHover(sc.X, a), v = hov ? Math.sqrt(Math.max(1 - 1 / B.metric(sc.X, a, 1).dot(sc.u, hov) ** 2, 0)) : 0;
    const tide = 2 * 1.8 * SI.c ** 2 / (rg * rg * r ** 3) / 9.80665, left = (D.crossed ? D.total : D.toHorizon) - D.tau;
    const items = [['Distance from the centre', length(r * rg)], [D.crossed ? 'Until the end, on your watch' : 'Until the horizon, on your watch', time(Math.max(left, 0) * tg)], D.crossed ? ['Speed', 'no one can hover here'] : ['Speed past a hovering ship', sig(v * 100) + '% of light'], ['Stretch, head to foot', tide < .001 ? 'too weak to feel' : big(tide) + ' g']];
    const note = D.done ? (Math.abs(a) > .05 ? 'The calculation stops here, just outside the inner horizon, where the smooth spinning solution can no longer be trusted.' : 'The singularity. Known physics ends here.')
      : D.crossed ? 'You have crossed the horizon. Nothing marked the spot, and you can still see the sky, but every path from here leads further in. Drag to look back.'
      : tide > 50 ? 'With a hole this light, the tides would already have pulled you apart. The view carries on.' : r < B.isco(a) ? 'No stable orbit exists this close to the hole.' : 'Falling freely, engines off. Drag to look around.';
    if (hud.childElementCount !== 5) hud.replaceChildren(...items.map(() => el('div', {}, el('span'), el('b'))), el('p'));
    items.forEach(([k, t], i) => { const n = hud.children[i]; n.children[0].textContent = k; n.children[1].textContent = t; }); hud.children[4].textContent = note;
  };

  // ---------------------------------------------------------------- orbit lab
  const labC = $('lab'), lab = createLab(labC);
  const isLab = () => S.view === 'lab';
  $('shots').append(...Object.keys(lab.shots).map(k => el('button', { className: 'btn', textContent: lab.shots[k].name, onclick: () => { paused = false; lab.shoot(k); controls(); } })));
  const kinds = () => { $('kMatter').setAttribute('aria-pressed', lab.kind() === 'matter'); $('kLight').setAttribute('aria-pressed', lab.kind() === 'light'); };
  $('kMatter').onclick = () => { lab.setKind('matter'); kinds(); }; $('kLight').onclick = () => { lab.setKind('light'); kinds(); };
  let factsAt = 0;
  const facts = () => {
    const f = lab.facts(), box = $('path');
    if (!f) { rows(box, [['Nothing in flight', '', 'Drag on the picture or choose a launch above.']]); $('potBox').hidden = true; return; }
    const p = f.p, state = { moving: f.inside ? 'inside the horizon' : 'in flight', fell: 'fell in', escaped: 'escaped' }[p.state], wide = p.hi - p.lo > .03 * p.lo;
    rows(box, [
      [f.light ? 'Light' : 'Matter', state], ['Distance', sig(f.r) + ' M'],
      !f.light && f.speed !== undefined ? ['Speed past a hovering ship', sig(f.speed * 100) + '% of light'] : null,
      !f.light && f.clock !== undefined ? ['Its clock, against one far away', sig(f.clock * 100) + '%'] : null,
      !f.light ? ['Energy', p.E.toFixed(4), p.E < 1 ? 'Below 1, so it can never get away.' : 'Above 1, so it could coast away for ever.'] : ['Aim, L ÷ E', sig(p.L / p.E) + ' M', 'How far off centre the light was aimed. Close aims are captured.'],
      !f.light ? ['Spin around the hole, L', p.L.toFixed(3) + ' M'] : null,
      wide && !f.light ? ['Nearest and farthest', sig(p.lo) + ' to ' + sig(p.hi) + ' M'] : null, ['Laps', f.laps.toFixed(2)],
      f.turn && wide ? ['Extra turn on each trip in and out', sig((Math.abs(f.turn) - 2 * Math.PI) / RAD) + '°', 'Newton’s gravity would give 0°. Mercury’s orbit turns by 0.0000288°.'] : null,
      ['Calculation error', f.drift < 1e-12 ? 'below 10⁻¹²' : kelvin(f.drift).replace(' K', ''), 'Largest drift in quantities that must stay constant.'],
    ]);
    $('potBox').hidden = false; plot(f);
  };
  const pot = $('pot'); let hover = null, potF = null;
  const plot = f => {
    potF = f; const p = f.p, a = S.spin, w = pot.clientWidth || 300, h = 210, L = 46, Rr = 10, T = 14, Bm = 34, rh = B.horizon(a), mu = p.light ? 0 : 1, norm = p.light ? Math.abs(p.E) : 1;
    const x1 = clamp(Math.max(p.hi * 1.15, 14), 14, 60), V = r => B.potential(r, p.L, a, mu) / norm, E = p.E / norm, N = 160, v = [];
    for (let i = 0; i <= N; i++) { const r = rh + (x1 - rh) * (i / N) ** 1.6; v.push([r, V(r)]); }
    const past = v.filter(q => q[0] > rh * 1.4).map(q => q[1]); let y0 = Math.min(E, ...past), y1 = Math.max(E, ...past); y1 = Math.min(y1, E + Math.max(3 * (E - y0), .6)); const pad = Math.max((y1 - y0) * .18, .02); y0 -= pad; y1 += pad;
    const X = r => L + (r - rh) / (x1 - rh) * (w - L - Rr), Y = e => T + (y1 - clamp(e, y0, y1)) / (y1 - y0) * (h - T - Bm), step = [2, 5, 10, 20].find(s => x1 / s <= 7) || 20, ticks = []; for (let r = step; r <= x1; r += step) if (r > rh + step * .2) ticks.push(r);
    const at = clamp(f.r, rh, x1), c = p.light ? 'var(--blue)' : 'var(--red)', d = v.map((q, i) => (i ? 'L' : 'M') + X(q[0]).toFixed(1) + ' ' + Y(q[1]).toFixed(1)).join('');
    const nearTop = Y(E) < T + 26; let hv = '';
    if (hover !== null) { const r = clamp(rh + (hover - L) / (w - L - Rr) * (x1 - rh), rh, x1), e = V(r), right = X(r) > w * .6; hv = `<path d="M${X(r)} ${T}V${h - Bm}" stroke="#ffffff50"/><circle cx="${X(r)}" cy="${Y(e)}" r="4" fill="var(--ink)"/><text x="${X(r) + (right ? -8 : 8)}" y="${h - Bm - 8}" text-anchor="${right ? 'end' : 'start'}" style="fill:var(--ink)">${r.toFixed(1)} M: ${e.toFixed(3)}</text>`; }
    pot.setAttribute('viewBox', `0 0 ${w} ${h}`);
    pot.innerHTML = [y0 + pad, (y0 + y1) / 2, y1 - pad].map(e => `<path d="M${L} ${Y(e)}H${w - Rr}" stroke="#ffffff14"/><text x="${L - 6}" y="${Y(e) + 4}" text-anchor="end">${e.toFixed(2)}</text>`).join('') + ticks.map(r => `<text x="${X(r)}" y="${h - Bm + 18}" text-anchor="middle">${r}</text>`).join('')
      + `<path d="${d}" fill="none" stroke="#b3adb6" stroke-width="2"/><path d="M${L} ${Y(E)}H${w - Rr}" stroke="${c}" stroke-width="2"/><text x="${w - Rr}" y="${Y(E) + (nearTop ? 18 : -8)}" text-anchor="end" style="fill:var(--ink)">energy it has</text>`
      + (f.r >= rh && f.r <= x1 ? `<circle cx="${X(at)}" cy="${Y(E)}" r="6" fill="${c}" stroke="var(--panel)" stroke-width="2"/>` : '') + hv + `<text x="${w - Rr}" y="${h - 2}" text-anchor="end">distance, M</text>`;
    $('potTitle').textContent = 'Grey is the energy barrier for this path. It can only go where the coloured line runs above the grey one, and it turns back where they meet.';
  };
  pot.addEventListener('pointermove', e => { hover = e.clientX - pot.getBoundingClientRect().left; if (potF) plot(potF); });
  pot.addEventListener('pointerleave', () => { hover = null; if (potF) plot(potF); });
  lab.onchange = () => { factsAt = 0; };
  refreshers.push(() => {
    lab.setSpin(S.spin); const a = S.spin;
    rows($('circles'), [['White ring', 'horizon, ' + sig(B.horizon(a)) + ' M'], ['White dashes', 'innermost stable orbit, ' + sig(B.isco(a)) + ' M'], [Math.abs(a) > .02 ? 'Blue dots' : 'Blue dots', 'light circling' + (Math.abs(a) > .02 ? ' anticlockwise, ' : ', ') + sig(B.photon(a)) + ' M'], Math.abs(a) > .02 ? ['Red dots', 'light circling clockwise, ' + sig(B.photon(-a)) + ' M'] : null, Math.abs(a) > .02 ? ['Pale disc', 'ergosphere, 2 M', 'Inside it nothing can stand still: space is dragged round with the hole.'] : null]);
  });

  // ---------------------------------------------------------------- buttons and views
  const toast = t => { const n = $('toast'); n.textContent = t; n.hidden = false; clearTimeout(toast.id); toast.id = setTimeout(() => { n.hidden = true; }, 4200); };
  const speedKey = () => isLab() ? 'labSpeed' : 'speed';
  const controls = () => {
    $('play').textContent = paused ? 'Play' : 'Pause'; $('dive').textContent = dive ? 'Stop falling' : 'Fall in'; $('dive').hidden = isLab(); $('clear').hidden = !isLab();
    $('fig').hidden = !!dive || isLab() || S.labels; $('hide').textContent = S.wide ? 'Show panel' : 'Hide panel'; $('hide').setAttribute('aria-expanded', !S.wide);
    $('speed').value = S[speedKey()]; $('speed').style.setProperty('--p', (S[speedKey()] + 1) / 3.3 * 100 + '%');
    $('speedOut').textContent = dive ? 'slows on the way' : '1 s is ' + time(10 ** S[speedKey()] * units().tg);
  };
  refreshers.push(controls);
  const setView = v => {
    if (v === 'lab' && dive) endDive(true); S.view = v; paused = false;
    $('vObserve').setAttribute('aria-pressed', v === 'observe'); $('vLab').setAttribute('aria-pressed', v === 'lab');
    $('pObserve').hidden = v === 'lab'; $('pLab').hidden = v !== 'lab'; labC.hidden = v !== 'lab'; sky.hidden = v === 'lab'; $('msg').hidden = ready && !R.error || v === 'lab';
    if (v === 'lab' && !lab.items().length) lab.shoot('whirl'); lab.redraw(); overKey = ''; refresh();
  };
  let ready = false;
  $('vObserve').onclick = () => { setView('observe'); try { history.replaceState(null, '', '#observe'); } catch (e) { /* not allowed here */ } };
  $('vLab').onclick = () => { setView('lab'); try { history.replaceState(null, '', '#orbit-lab'); } catch (e) { /* not allowed here */ } };
  addEventListener('hashchange', () => { if (location.hash === '#orbit-lab') setView('lab'); else if (location.hash === '#observe') setView('observe'); });
  $('play').onclick = () => { paused = !paused; controls(); };
  $('dive').onclick = () => { if (dive) endDive(); else startDive(); };
  $('clear').onclick = () => lab.clear();
  $('hide').onclick = () => { S.wide = !S.wide; document.body.classList.toggle('wide', S.wide); controls(); touch(); };
  RANGE.speed = RANGE.labSpeed = [-1, 2.3];
  $('speed').addEventListener('input', () => { S[speedKey()] = +$('speed').value; controls(); touch(); });
  $('full').onclick = () => { const p = document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen && document.documentElement.requestFullscreen(); if (p && p.catch) p.catch(() => toast('Full screen is not allowed here.')); };
  $('full').hidden = !document.fullscreenEnabled;

  let downloads = null;
  if (window.claude && window.claude.use) { $('save').hidden = true; window.claude.use('downloads').then(d => { downloads = d; $('save').hidden = !d; }).catch(() => {}); }
  $('save').onclick = () => {
    let src = labC; if (!isLab()) { draw(true); src = sky; }
    src.toBlob(async blob => {
      if (!blob) { toast('The picture could not be saved.'); return; }
      const filename = 'black-hole.png';
      if (downloads) { try { await downloads.save({ filename, data: blob }); } catch (e) { toast('The picture was not saved.'); } return; }
      const u = URL.createObjectURL(blob); el('a', { href: u, download: filename }).click(); setTimeout(() => URL.revokeObjectURL(u), 5000);
    }, 'image/png');
  };
  $('runChecks').onclick = () => { rows($('checks'), B.checks().map(c => [c.name, sig(c.got, 6) + (c.unit ? ' ' + c.unit : ''), 'Known value ' + sig(c.want, 6) + (c.err < 1e-10 ? ', exact match' : ', off by ' + sig(c.err * 100, 2) + '%'), c.ok ? '' : 'bad'])); };

  // ---------------------------------------------------------------- moving the camera
  const pointers = new Map(); let pinch = 0;
  sky.addEventListener('contextmenu', e => e.preventDefault());
  sky.addEventListener('pointerdown', e => { sky.setPointerCapture(e.pointerId); pointers.set(e.pointerId, { x: e.clientX, y: e.clientY, look: e.button === 2 || e.shiftKey }); pinch = 0; });
  const lift = e => { pointers.delete(e.pointerId); pinch = 0; };
  sky.addEventListener('pointerup', lift); sky.addEventListener('pointercancel', lift);
  sky.addEventListener('pointermove', e => {
    const p = pointers.get(e.pointerId); if (!p) return; let dx = e.clientX - p.x, dy = e.clientY - p.y; p.x = e.clientX; p.y = e.clientY;
    if (pointers.size === 2) { const [q, w] = [...pointers.values()], d = Math.hypot(q.x - w.x, q.y - w.y); if (pinch) S.r = clamp(S.r * pinch / d, ...RANGE.r); pinch = d; refresh(); return; }
    const c = Math.cos(cam.roll * RAD), s = Math.sin(cam.roll * RAD); [dx, dy] = [dx * c - dy * s, dx * s + dy * c]; // follow the tilted picture
    if (p.look || dive) { const k = 2 * Math.tan(cam.fov * RAD / 2) / H; S.yaw -= dx * k; S.pitch = clamp(S.pitch + dy * k, -1.5, 1.5); }
    else { S.az -= dx * .006; S.inc = clamp(S.inc - dy * .3, ...RANGE.inc); }
    refresh();
  });
  sky.addEventListener('wheel', e => { e.preventDefault(); if (dive) return; const rh = B.horizon(S.spin); S.r = clamp(rh + (S.r - rh) * Math.exp(clamp(e.deltaY, -200, 200) * .0011), ...RANGE.r); refresh(); }, { passive: false });
  sky.addEventListener('dblclick', () => { S.yaw = 0; S.pitch = 0; refresh(); });
  addEventListener('keydown', e => {
    if (e.ctrlKey || e.metaKey || e.altKey || /^(SELECT|TEXTAREA)$/.test(e.target.tagName) || (e.target.tagName === 'INPUT' && e.key.startsWith('Arrow'))) return;
    const k = e.key.toLowerCase(), onButton = /^(BUTTON|SUMMARY|INPUT)$/.test(e.target.tagName);
    if (k === ' ' && !onButton) { $('play').click(); e.preventDefault(); }
    else if (k === 'h') $('hide').click();
    else if (k === 'r' && !isLab()) resetCamera();
    else if (!isLab() && !dive && k.startsWith('arrow') && (e.target === sky || e.target === document.body)) { if (k === 'arrowleft') S.az -= .08; if (k === 'arrowright') S.az += .08; if (k === 'arrowup') S.inc = clamp(S.inc - 2, ...RANGE.inc); if (k === 'arrowdown') S.inc = clamp(S.inc + 2, ...RANGE.inc); refresh(); e.preventDefault(); }
    else if ((k === '+' || k === '=' || k === '-') && !dive) { const f = k === '-' ? 1.08 : 1 / 1.08; if (isLab()) lab.zoom(f); else { S.r = clamp(S.r * f, ...RANGE.r); refresh(); } }
  });

  // ---------------------------------------------------------------- main loop
  const layout = () => {
    const b = stage.getBoundingClientRect(); W = Math.max(b.width, 1); H = Math.max(b.height, 1); dpr = Math.min(devicePixelRatio || 1, 2);
    if (!R.error) R.resize(Math.round(W * dpr), Math.round(H * dpr)); over.width = Math.round(W * dpr); over.height = Math.round(H * dpr); overKey = ''; lab.resize(W, H, dpr);
  };
  const watch = new ResizeObserver(layout); watch.observe(stage);
  const ease = dt => {
    const k = 1 - Math.exp(-dt * 11);
    // in free fall the view widens near the hole, or the shadow would fill it
    const near = dive ? clamp((14 - B.radius(dive.s[1], dive.s[2], dive.s[3], S.spin)) / 11, 0, 1) : 0, wide = S.fov + Math.max(118 - S.fov, 0) * near * near * (3 - 2 * near);
    for (const q of ['r', 'inc', 'az', 'yaw', 'pitch', 'roll', 'fov']) { const to = q === 'fov' ? wide : S[q], d = to - cam[q]; cam[q] = Math.abs(d) < 1e-4 * Math.max(1, Math.abs(to)) ? to : cam[q] + d * k; }
  };
  const draw = force => {
    scene = compose();
    const look = [S.disk, S.star, S.spin, S.rout, S.temp, S.turb, S.tau, S.thick, S.shift, S.bend, S.filter, S.sky, image, S.starR, S.starSize, S.starT, S.rings, S.quality, dive ? dive.tau : '', cam.r, S.ride === 'orbit' && !paused ? '' : cam.az, cam.inc, cam.yaw, cam.pitch, cam.roll, cam.fov, S.ride, W, H].join();
    return R.frame({ uniforms: scene.uniforms, disk: { none: 0, thin: 1, thick: 2 }[S.disk], star: S.star, key: look, live: !paused && scene.moving, force, quality: S.quality, exposure: 2 ** S.ev * adapt * (scene.mode === 2 ? 1.6 : 1), bloom: scene.mode === 1 ? 0 : S.bloom, mode: scene.mode, beam: scene.mode === 2 ? beamWidth(scene) : 0 });
  };
  let last = performance.now();
  const tick = now => {
    requestAnimationFrame(tick);
    const dt = clamp((now - last) / 1000, 0, .05); last = now;
    if (isLab()) { if (!paused) lab.tick(dt * 10 ** S.labSpeed); lab.draw(); if (scene) drawOver(scene); if (now - factsAt > 150) { factsAt = now; facts(); } return; }
    if (R.error) { $('msg').hidden = false; $('msg').firstElementChild.textContent = R.error; return; }
    if (!paused) { if (dive) stepDive(dt); else { const d = dt * 10 ** S.speed; simT += d; if (S.ride === 'orbit' && S.bend) { const w = B.omegaK(Math.max(cam.r, B.horizon(S.spin) + .12), S.spin) * d; S.az += w; cam.az += w; } } }
    ease(dt);
    if (dive && scene && scene.mode === 0) { const m = R.meter(); if (m !== null) adapt *= (clamp(.42 / Math.max(m * 2 ** S.ev, 1e-4), .004, 1) / adapt) ** .12; } else adapt = 1;
    const ok = draw(false); drawOver(scene); drawHud(scene); figures();
    if (ok && !ready) { ready = true; $('msg').hidden = true; }
  };
  const start = old => {
    let kept = null; try { kept = JSON.parse(localStorage.getItem('black-hole-sim-1')); } catch (e) { /* first visit or storage off */ }
    adopt(old && old.S ? old.S : kept); if (S.sky === 'image') S.sky = 'milky'; if (S.hole !== 'custom' && !HOLES[S.hole]) S.hole = 'custom';
    if (location.hash === '#orbit-lab') S.view = 'lab'; else if (location.hash === '#observe') S.view = 'observe';
    S.az = 0; S.yaw = 0; S.pitch = 0; for (const q in cam) cam[q] = S[q];
    if (innerWidth <= 640 && !kept && !old) S.wide = false;
    document.body.classList.toggle('wide', S.wide); layout(); kinds(); setView(S.view === 'lab' ? 'lab' : 'observe'); requestAnimationFrame(tick);
  };
  const hot = window.claude && window.claude.hot;
  if (hot && hot.snapshot) hot.snapshot(() => ({ S }));
  if (hot && hot.ready) hot.ready(start); else start(hot && hot.data);
  window.sim = { get S() { return S; }, set(o) { Object.assign(S, o); refresh(); }, jump() { for (const q in cam) cam[q] = S[q]; }, get scene() { return scene; }, R, lab, load, compose, outline, pause(v) { paused = v; controls(); }, get dive() { return dive; }, startDive, stepDive, endDive, draw, get simT() { return simT; }, set simT(v) { simT = v; } };
}
