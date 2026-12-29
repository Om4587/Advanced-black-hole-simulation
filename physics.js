/* Kerr black hole physics. Geometric units: G = c = M = 1 unless a name says SI.

   Coordinates: Cartesian Kerr-Schild, metric g = eta + f k k with k_mu = (sg, l).
     sg = +1  ingoing form, regular for things falling in across the horizon
     sg = -1  outgoing form, regular for light traced BACKWARDS into the hole
   Both share the same r and theta as Boyer-Lindquist (BL). Time and azimuth differ
   from BL by functions of r only: see psi() and tau().

   Spin a is signed. The disk always turns towards +phi, so a < 0 means that the
   disk runs against the hole's rotation. */
var BH = (() => {
  'use strict';

  // ---------------------------------------------------------------- constants (SI)
  const SI = {
    G: 6.6743e-11, c: 299792458, h: 6.62607015e-34, kB: 1.380649e-23,
    sigma: 5.670374419e-8, Msun: 1.98841e30, pc: 3.0856775814913673e16,
    au: 1.495978707e11, yr: 3.15576e7, lEddSun: 1.2571e31, // watts, ionised hydrogen
  };
  SI.hbar = SI.h / (2 * Math.PI);

  // ---------------------------------------------------------------- special radii
  const horizon = a => 1 + Math.sqrt(1 - a * a);
  const inner = a => 1 - Math.sqrt(1 - a * a);
  const isco = a => {
    const z1 = 1 + Math.cbrt(1 - a * a) * (Math.cbrt(1 + a) + Math.cbrt(1 - a));
    const z2 = Math.sqrt(3 * a * a + z1 * z1);
    return 3 + z2 - Math.sign(a) * Math.sqrt((3 - z1) * (3 + z1 + 2 * z2));
  };
  const photon = a => 2 * (1 + Math.cos(2 / 3 * Math.acos(-a))); // circular light orbit towards +phi
  const bound = a => 2 - a + 2 * Math.sqrt(1 - a);               // marginally bound orbit
  const ergo = (a, th) => 1 + Math.sqrt(1 - a * a * Math.cos(th) ** 2);
  const omegaK = (r, a) => 1 / (r * Math.sqrt(r) + a);
  const circ = (r, a) => {                                       // circular equatorial geodesic
    const s = Math.sqrt(r), q = Math.sqrt(1 - 3 / r + 2 * a / (r * s));
    return { E: (1 - 2 / r + a / (r * s)) / q, L: s * (1 - 2 * a / (r * s) + a * a / (r * r)) / q, ut: (1 + a / (r * s)) / q };
  };
  const efficiency = a => 1 - circ(isco(a), a).E;

  // BL -> Kerr-Schild offsets: phi_sg = phi_BL + sg*psi(r), t_sg = t_BL + sg*tau(r)
  const psi = (r, a) => {
    const p = horizon(a), m = inner(a);
    return a / (p - m) * Math.log(Math.abs((r - p) / (r - m)));
  };
  const tau = (r, a) => {
    const p = horizon(a), m = inner(a);
    return 2 / (p - m) * (p * Math.log(Math.abs(r - p)) - (m > 1e-9 ? m * Math.log(Math.abs(r - m)) : 0));
  };
  const place = (r, th, ph, a, sg) => {
    const q = ph + sg * psi(r, a), s = Math.sin(th), c = Math.cos(q), d = Math.sin(q);
    return [s * (r * c - sg * a * d), s * (r * d + sg * a * c), r * Math.cos(th)];
  };
  const radius = (x, y, z, a) => {
    const b = x * x + y * y + z * z - a * a;
    return Math.sqrt(.5 * (b + Math.sqrt(b * b + 4 * a * a * z * z)));
  };
  // BL azimuth of a Kerr-Schild point
  const azimuth = (x, y, r, a, sg) => Math.atan2(y, x) - Math.atan2(sg * a, r) - sg * psi(r, a);

  // ---------------------------------------------------------------- metric helpers
  // m = 1 normal gravity, m = 0 flat space (used by the "bend light" switch)
  const metric = (X, a, sg, m = 1) => {
    const [x, y, z] = X, r = radius(x, y, z, a), S = r * r + a * a, D = r * r + a * a * z * z / (r * r);
    const f = m * 2 * r / D, l = [(r * x + sg * a * y) / S, (r * y - sg * a * x) / S, z / r];
    const lower = v => {
      const k = f * (sg * v[0] + l[0] * v[1] + l[1] * v[2] + l[2] * v[3]);
      return [-v[0] + sg * k, v[1] + l[0] * k, v[2] + l[1] * k, v[3] + l[2] * k];
    };
    const raise = w => {
      const k = f * (-sg * w[0] + l[0] * w[1] + l[1] * w[2] + l[2] * w[3]);
      return [-w[0] + sg * k, w[1] - l[0] * k, w[2] - l[1] * k, w[3] - l[2] * k];
    };
    const dot = (u, v) => { const w = lower(u); return w[0] * v[0] + w[1] * v[1] + w[2] * v[2] + w[3] * v[3]; };
    return { r, D, S, f, l, lower, raise, dot };
  };

  // zero-angular-momentum observer: the closest thing to "hovering" around a spinning hole
  const uHover = (X, a, m = 1) => {
    if (!m) return [1, 0, 0, 0];
    const [x, y, z] = X, r = radius(x, y, z, a), c2 = z * z / (r * r), S = r * r + a * a;
    const dl = r * r - 2 * r + a * a, A = S * S - a * a * dl * (1 - c2);
    const w = 2 * a * r / A, al = Math.sqrt((r * r + a * a * c2) * dl / A);
    return [1 / al, -w * y / al, w * x / al, 0];
  };
  // rigid circular motion at angular speed om; null when that would be faster than light
  const uOrbit = (X, a, sg, om) => {
    const v = [1, -om * X[1], om * X[0], 0], n = metric(X, a, sg).dot(v, v);
    if (n > -1e-6) return null;
    const q = 1 / Math.sqrt(-n);
    return v.map(k => k * q);
  };

  // orthonormal frame carried by an observer with 4-velocity u:
  // out = away from the hole, up = towards the spin axis, right = towards +phi
  const frame = (X, u, a, sg, m = 1) => {
    const g = metric(X, a, sg, m), [x, y, z] = X, r = g.r;
    const dr = [0, r * x / g.D, r * y / g.D, (r * r + a * a) * z / (r * g.D)];
    const dc = [0, -z * dr[1] / (r * r), -z * dr[2] / (r * r), 1 / r - z * dr[3] / (r * r)];
    const basis = [u];
    const ortho = v => {
      let w = v.slice();
      for (let pass = 0; pass < 2; pass++) basis.forEach((e, i) => {
        const k = g.dot(w, e) * (i ? -1 : 1);
        w = w.map((c, j) => c + k * e[j]);
      });
      const n = Math.sqrt(g.dot(w, w));
      w = w.map(c => c / n);
      basis.push(w);
      return w;
    };
    const out = ortho(g.raise(dr)), up = ortho(g.raise(dc)), right = ortho([0, -y, x, 0]);
    return { u, out, up, right, g };
  };

  // ---------------------------------------------------------------- geodesics
  // state s = [t, x, y, z, px, py, pz], pt is conserved. Same equations as the GPU shader.
  const deriv = (s, pt, a, sg, o) => {
    const x = s[1], y = s[2], z = s[3], px = s[4], py = s[5], pz = s[6], a2 = a * a;
    const b = x * x + y * y + z * z - a2, D = Math.sqrt(b * b + 4 * a2 * z * z);
    const r2 = .5 * (b + D), r = Math.sqrt(r2), S = r2 + a2, f = 2 * r / D, sa = sg * a;
    const xp = x * px + y * py, num = r * xp + sa * (y * px - x * py);
    const lp = num / S + z * pz / r, k = lp - sg * pt;
    const lx = (r * x + sa * y) / S, ly = (r * y - sa * x) / S, lz = z / r;
    const rx = r * x / D, ry = r * y / D, rz = S * z / (r * D);
    const c = xp / S - 2 * r * num / (S * S) - z * pz / r2;
    const fk = f * k, h = .5 * k * k;
    o[0] = -pt + sg * fk;
    o[1] = px - fk * lx; o[2] = py - fk * ly; o[3] = pz - fk * lz;
    o[4] = h * (2 * rx - f * 2 * b * x / D) / D + fk * (rx * c + (r * px - sa * py) / S);
    o[5] = h * (2 * ry - f * 2 * b * y / D) / D + fk * (ry * c + (r * py + sa * px) / S);
    o[6] = h * (2 * rz - f * (2 * b * z + 4 * a2 * z) / D) / D + fk * (rz * c + pz / r);
    return o;
  };
  const k1 = new Float64Array(7), k2 = new Float64Array(7), k3 = new Float64Array(7), k4 = new Float64Array(7), q = new Float64Array(7);
  const rk4 = (s, pt, a, sg, h) => {
    deriv(s, pt, a, sg, k1);
    for (let i = 0; i < 7; i++) q[i] = s[i] + .5 * h * k1[i];
    deriv(q, pt, a, sg, k2);
    for (let i = 0; i < 7; i++) q[i] = s[i] + .5 * h * k2[i];
    deriv(q, pt, a, sg, k3);
    for (let i = 0; i < 7; i++) q[i] = s[i] + h * k3[i];
    deriv(q, pt, a, sg, k4);
    for (let i = 0; i < 7; i++) s[i] += h / 6 * (k1[i] + 2 * k2[i] + 2 * k3[i] + k4[i]);
  };
  // 2H = g^{mu nu} p_mu p_nu : 0 for light, -1 for unit mass
  const norm2 = (s, pt, a, sg) => {
    const w = [pt, s[4], s[5], s[6]], v = metric([s[1], s[2], s[3]], a, sg).raise(w);
    return w[0] * v[0] + w[1] * v[1] + w[2] * v[2] + w[3] * v[3];
  };
  const Lz = s => s[1] * s[5] - s[2] * s[4];

  // Launch from (r, th, phi_BL) with local velocity v = [out, up, right] seen by a hovering observer.
  const launch = (r, th, ph, v, light, a, sg = 1) => {
    const X = place(r, th, ph, a, sg), e = frame(X, uHover(X, a), a, sg);
    let n = v, g = 1;
    const v2 = v[0] ** 2 + v[1] ** 2 + v[2] ** 2;
    if (light) { const q = 1 / Math.sqrt(v2); n = v.map(c => c * q); } else g = 1 / Math.sqrt(1 - v2);
    const P = [0, 1, 2, 3].map(i => g * (e.u[i] + n[0] * e.out[i] + n[1] * e.up[i] + n[2] * e.right[i]));
    const w = e.g.lower(P);
    return { s: Float64Array.of(0, X[0], X[1], X[2], w[1], w[2], w[3]), pt: w[0], E: -w[0], L: X[0] * w[2] - X[1] * w[1] };
  };

  // Energy at which radial motion stops, for equatorial motion with angular momentum L.
  const potential = (r, L, a, mu2 = 1) => {
    const S = r * r + a * a, dl = r * r - 2 * r + a * a, A = S * S - dl * a * a;
    const C = a * a * L * L - dl * (L * L + mu2 * r * r), B = 2 * a * L * r;
    return (B + Math.sqrt(Math.max(B * B - A * C, 0))) / A;
  };
  // Bound equatorial orbit between rp and ra; dir = +1 towards +phi, -1 against it.
  const orbitBetween = (rp, ra, a, dir = 1) => {
    let lo = 0, hi = 60;
    for (let i = 0; i < 90; i++) {
      const m = .5 * (lo + hi);
      if (potential(rp, dir * m, a) < potential(ra, dir * m, a)) lo = m; else hi = m;
    }
    const L = dir * .5 * (lo + hi);
    return { L, E: potential(ra, L, a) };
  };
  // local velocity [out, up, right] at r for given E, L
  const localVelocity = (r, E, L, a, light, sign = 1) => {
    const S = r * r + a * a, dl = r * r - 2 * r + a * a, A = S * S - dl * a * a;
    const w = 2 * a * r / A, al = r * Math.sqrt(dl / A), pT = (E - w * L) / al, pF = L * r / Math.sqrt(A);
    const pR2 = pT * pT - pF * pF - (light ? 0 : 1);
    return [sign * Math.sqrt(Math.max(pR2, 0)) / pT, 0, pF / pT];
  };

  // ---------------------------------------------------------------- accretion disk
  // Page & Thorne (1974) flux: F = Mdot c^6 / (4 pi G^2 M^2) * diskFlux(r)
  const diskFlux = (r, a0) => {
    const a = Math.abs(a0) < 1e-6 ? 1e-6 : a0, x0 = Math.sqrt(isco(a)), x = Math.sqrt(r);
    if (x <= x0) return 0;
    const t = Math.acos(a), R = [2 * Math.cos((t - Math.PI) / 3), 2 * Math.cos((t + Math.PI) / 3), -2 * Math.cos(t / 3)];
    let sum = x - x0 - 1.5 * a * Math.log(x / x0);
    for (let i = 0; i < 3; i++) {
      const p = R[i], u = R[(i + 1) % 3], v = R[(i + 2) % 3];
      sum -= 3 * (p - a) ** 2 / (p * (p - u) * (p - v)) * Math.log((x - p) / (x0 - p));
    }
    return 1.5 / (x * x * (x * x * x - 3 * x + 2 * a)) * sum / r;
  };
  const diskPeak = a => {
    const r0 = isco(a);
    let best = 0, at = r0;
    for (let i = 1; i < 800; i++) { const r = r0 * (1 + 3 * (i / 800) ** 2), f = diskFlux(r, a); if (f > best) { best = f; at = r; } }
    return { r: at, flux: best };
  };
  // Hottest point of a real thin disk, in kelvin, for a mass in suns and an Eddington fraction.
  const diskKelvin = (msun, edd, a) => {
    const mdot = edd * SI.lEddSun * msun / (efficiency(a) * SI.c ** 2), rg = SI.G * SI.Msun * msun / SI.c ** 2;
    return (mdot * SI.c ** 2 / (4 * Math.PI * rg * rg) * diskPeak(a).flux / SI.sigma) ** .25;
  };

  // ---------------------------------------------------------------- blackbody colour
  // CIE 1931 observer, multi-lobe fits by Wyman, Sloan & Shirley (2013)
  const lobe = (l, m, s1, s2) => Math.exp(-.5 * ((l - m) / (l < m ? s1 : s2)) ** 2);
  const cie = l => [
    1.056 * lobe(l, 599.8, 37.9, 31) + .362 * lobe(l, 442, 16, 26.7) - .065 * lobe(l, 501.1, 20.4, 26.2),
    .821 * lobe(l, 568.8, 46.9, 40.5) + .286 * lobe(l, 530.9, 16.3, 31.1),
    1.217 * lobe(l, 437, 11.8, 36) + .681 * lobe(l, 459, 26, 13.8)];
  const CMF = [];
  for (let l = 380; l <= 780; l += 4) CMF.push([l, ...cie(l)]);
  // -> linear sRGB scaled to luminance 1, and the natural log of absolute luminance
  const blackbody = T => {
    let X = 0, Y = 0, Z = 0;
    const c2 = SI.h * SI.c / SI.kB, off = c2 / (560e-9 * T); // factor out the bulk of the exponent
    for (const [l, cx, cy, cz] of CMF) {
      const u = c2 / (l * 1e-9 * T), B = (560 / l) ** 5 * Math.exp(off - u) / (1 - Math.exp(-u));
      X += B * cx; Y += B * cy; Z += B * cz;
    }
    const n = 1 / Y; X *= n; Z *= n;
    let rgb = [3.2404542 * X - 1.5371385 - .4985314 * Z, -.969266 * X + 1.8760108 + .041556 * Z, .0556434 * X - .2040259 + 1.0572252 * Z];
    rgb = rgb.map(v => Math.max(v, 0));
    const L = .2126 * rgb[0] + .7152 * rgb[1] + .0722 * rgb[2];
    return { rgb: rgb.map(v => v / L), lnY: Math.log(Y) - off };
  };

  // ---------------------------------------------------------------- shadow outline
  // Directions (right, up, forward) in which a hovering observer sees the edge of the shadow,
  // from the unstable spherical light orbits (Bardeen 1973), exact at any distance.
  // beta: extra speed of the observer towards +phi.
  const shadowEdge = (r, th, a, beta = 0, n = 240) => {
    const pts = [];
    const boost = p => {
      const g = 1 / Math.sqrt(1 - beta * beta), t = g * (p[0] - beta * p[3]), f = g * (p[3] - beta * p[0]);
      return [-f / t, p[2] / t, p[1] / t]; // look opposite to the light's motion
    };
    if (Math.abs(a) < 1e-3) {
      const s = Math.sqrt(27 * (1 - 2 / r)) / r, c = (r >= 3 ? 1 : -1) * Math.sqrt(Math.max(1 - s * s, 0));
      for (let i = 0; i <= n; i++) { const q = i / n * 2 * Math.PI; pts.push(boost([1, c, s * Math.sin(q), s * Math.cos(q)])); }
      return pts;
    }
    const ct = Math.cos(th), st = Math.sin(th), a2 = a * a, S = r * r + a2, dl = r * r - 2 * r + a2;
    const Sg = r * r + a2 * ct * ct, A = S * S - a2 * dl * st * st, w = 2 * a * r / A, al = Math.sqrt(Sg * dl / A);
    const xi = q => (q * q * (3 - q) - a2 * (q + 1)) / (a * (q - 1));
    const eta = q => q ** 3 * (4 * a2 - q * (q - 3) ** 2) / (a2 * (q - 1) ** 2);
    const Th = q => eta(q) + a2 * ct * ct - (xi(q) * ct / st) ** 2;
    const lo = Math.min(photon(a), photon(-a)), hi = Math.max(photon(a), photon(-a)), N = 3000;
    let first = null, last = null;
    for (let i = 0; i <= N; i++) { const q = lo + (hi - lo) * i / N; if (Th(q) >= 0) { if (first === null) first = q; last = q; } }
    if (first === null) return pts;
    const root = (good, bad) => { for (let i = 0; i < 50; i++) { const m = .5 * (good + bad); if (Th(m) >= 0) good = m; else bad = m; } return good; };
    const d = (hi - lo) / N;
    first = root(first, Math.max(first - d, lo)); last = root(last, Math.min(last + d, hi));
    const half = [];
    for (let i = 0; i <= n / 2; i++) {
      const q = .5 * (first + last) - .5 * (last - first) * Math.cos(Math.PI * i / (n / 2));
      const x = xi(q), e = eta(q), R = (S - a * x) ** 2 - dl * (e + (x - a) ** 2);
      half.push([(1 - w * x) / al, (r >= q ? 1 : -1) * Math.sqrt(Math.max(R, 0) / (dl * Sg)), Math.sqrt(Math.max(Th(q), 0) / Sg), x * Math.sqrt(Sg) / (Math.sqrt(A) * st)]);
    }
    for (const p of half) pts.push(boost(p));
    for (const p of half.reverse()) pts.push(boost([p[0], p[1], -p[2], p[3]]));
    return pts;
  };

  // ---------------------------------------------------------------- self-checks
  // Each compares this file's integrator or formulas with an independent known result.
  const checks = () => {
    const out = [], add = (name, got, want, tol, unit = '') => out.push({ name, got, want, unit, err: Math.abs(got / want - 1), ok: Math.abs(got / want - 1) <= tol });
    const fly = (b, a, r0 = 1e5, eps = .02) => { // light from far away with impact parameter b, returns bending or null
      const x0 = -Math.sqrt(r0 * r0 - b * b), s = Float64Array.of(0, x0, b, 0, 0, 0, 0), sg = 1;
      // incoming light: solve for |p| on the light cone with pt = -1
      const g = metric([x0, b, 0], a, sg), dir = [1, 0, 0];
      let P = 1;
      for (let i = 0; i < 40; i++) { const k = 1 + P * g.l[0]; P = Math.sqrt(1 + g.f * k * k); }
      s[4] = P * dir[0];
      for (let i = 0; i < 60000; i++) {
        const r = radius(s[1], s[2], s[3], a);
        if (r < horizon(a)) return null;
        const v = deriv(s, -1, a, sg, k1);
        if (r > r0 && s[1] * v[1] + s[2] * v[2] > 0) { const v1 = deriv(s, -1, a, sg, k1); return Math.atan2(v1[2], v1[1]); }
        rk4(s, -1, a, sg, eps * r / Math.hypot(v[1], v[2], v[3]));
      }
      return null;
    };
    add('Innermost stable orbit, no spin', isco(0), 6, 1e-12, 'M');
    add('Innermost stable orbit, spin 0.998', isco(.998), 1.23697, 1e-5, 'M');
    add('Disk efficiency, no spin', efficiency(0), 1 - Math.sqrt(8 / 9), 1e-12);
    { // bisect the capture threshold with the integrator
      let lo = 4.5, hi = 6; for (let i = 0; i < 40; i++) { const m = .5 * (lo + hi); if (fly(m, 0) === null) lo = m; else hi = m; }
      add('Shadow radius, no spin (√27)', hi, Math.sqrt(27), 1e-4, 'M');
    }
    { const b = 1000, M = 1, exact = 4 * M / b + 15 * Math.PI / 4 / (b * b) + 128 / 3 / b ** 3;
      add('Light bending at b = 1000 M', -fly(b, 0, 1e7), exact, 2e-3, 'rad'); }
    { // slow precession of a wide orbit
      const p = 2000, e = .2, rp = p / (1 + e), ra = p / (1 - e), o = orbitBetween(rp, ra, 0);
      const v = localVelocity(ra, o.E, o.L, 0, false), P = launch(ra, Math.PI / 2, 0, [0, 0, v[2]], false, 0);
      const ang = periapses(P, 0, 2, .01); // two successive closest approaches
      add('Orbit precession, p = 2000 M', ang[1] - ang[0] - 2 * Math.PI, 6 * Math.PI / p * (1 + (18 + e * e) / (4 * p)), 1e-3, 'rad');
    }
    { // conservation of the mass shell on a strong-field spinning orbit
      const a = .9, o = orbitBetween(2.6, 12, a), v = localVelocity(12, o.E, o.L, a, false), P = launch(12, Math.PI / 2, 0, [0, 0, v[2]], false, a);
      for (let i = 0; i < 20000; i++) { const r = radius(P.s[1], P.s[2], P.s[3], a); rk4(P.s, P.pt, a, 1, .02 * r); }
      add('Rest mass after 20,000 steps, spin 0.9', -norm2(P.s, P.pt, a, 1), 1, 1e-6);
    }
    return out;
  };
  // azimuths of successive closest approaches
  const periapses = (P, a, count, eps) => {
    const s = P.s, res = []; let last = Math.atan2(s[2], s[1]), acc = 0, r0 = 0, r1 = 0, a0 = 0, a1 = 0;
    for (let i = 0; i < 2e6 && res.length < count; i++) {
      const r = radius(s[1], s[2], s[3], a), v = deriv(s, P.pt, a, 1, k1);
      let q = Math.atan2(s[2], s[1]), d = q - last; if (d > Math.PI) d -= 2 * Math.PI; if (d < -Math.PI) d += 2 * Math.PI; acc += d; last = q;
      if (i > 2 && r1 < r0 && r1 < r) { // refine with a parabola through three samples in azimuth
        const u = a0, w = a1, z = acc, A = ((r - r1) / (z - w) - (r1 - r0) / (w - u)) / (z - u), B = (r1 - r0) / (w - u) - A * (w + u);
        res.push(-B / (2 * A));
      }
      r0 = r1; a0 = a1; r1 = r; a1 = acc;
      rk4(s, P.pt, a, 1, eps * r / Math.hypot(v[1], v[2], v[3]));
    }
    return res;
  };

  return {
    SI, horizon, inner, isco, photon, bound, ergo, omegaK, circ, efficiency, psi, tau, place, radius, azimuth, metric,
    uHover, uOrbit, frame, deriv, rk4, norm2, Lz, launch, potential, orbitBetween, localVelocity,
    diskFlux, diskPeak, diskKelvin, blackbody, shadowEdge, checks, periapses,
  };
})();
