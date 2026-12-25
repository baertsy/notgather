// A kollégák 3D figurái a meglévő avatar-beállításokból (avatar.js).
// A figura testrészekre van bontva (fej, karok, lábak), hogy a járás animálható legyen.

import * as THREE from '../../vendor/three/three.module.min.js';
import { rnd, reseed, M, glow, grp, mesh, box, cyl, sph, lathe, tube, limb, rot, at, fabric, bake } from './kit.js';
import { defaultAvatar } from '../avatar.js';

/** pose: 'stand' | 'sit' | 'type' | 'hold' ; a hátul ülő testrészek forgáspontja a csípő és a váll. */
export function person(cfg, pose = 'stand') {
  const a = { ...defaultAvatar(), ...(cfg || {}) };
  if (a.hair === 'bald') a.hair = '';
  const sk = M(a.skin, 0.62), sh = fabric(a.shirt), shd = M(a.shirt, 0.9), pa = M(a.pants, 0.9), ha = M(a.hair ? a.hairColor : a.skin, 0.75), shoe = M('#efe9df', 0.6);
  const sit = pose === 'sit' || pose === 'type', hy = sit ? 0.53 : 0.62, sy = hy + 0.42;
  const P = { body: grp() };
  for (const s of [-1, 1]) {
    // láb: forgáspont a csípőben
    const x = s * 0.085, L = grp();
    if (sit) L.add(limb([0, 0, 0], [x * 0.15, 0, 0.33], 0.078, pa), limb([x * 0.15, 0, 0.33], [x * 0.15, 0.12 - hy, 0.36], 0.062, pa), box(0.1, 0.07, 0.2, shoe, x * 0.15, -hy, 0.4, 0.034, 3));
    else L.add(limb([0, 0, 0], [0, 0.12 - hy, 0], 0.072, pa), box(0.1, 0.075, 0.2, shoe, 0, -hy, 0.03, 0.036, 3));
    L.position.set(x, hy, 0);
    P[s < 0 ? 'legL' : 'legR'] = L;
    // kar: forgáspont a vállban
    let e, h;
    if (pose === 'type') { e = [s * 0.075, -0.2, 0.08]; h = [-s * 0.025, -0.17, 0.34]; }
    else if (pose === 'hold' && s === 1) { e = [0.065, -0.23, 0.05]; h = [-0.015, -0.13, 0.24]; }
    else if (sit) { e = [s * 0.065, -0.2, 0.05]; h = [-s * 0.025, -0.31, 0.26]; }
    else { e = [s * 0.065, -0.2, 0]; h = [s * 0.07, -0.4, 0.04]; }
    const A = grp(limb([0, 0, 0], e, 0.05, sh), limb(e, h.map((v, i) => e[i] + (v - e[i]) * 0.82), 0.044, sh), sph(0.048, sk, ...h));
    if (pose === 'hold' && s === 1) A.add(lathe([[0, 0], [0.034, 0], [0.038, 0.09], [0.033, 0.09], [0.033, 0.07], [0, 0.07]], M('#c9573f', 0.35), h[0], h[1] - 0.01, h[2] + 0.055));
    A.position.set(s * 0.145, sy - 0.02, 0);
    P[s < 0 ? 'armL' : 'armR'] = A;
  }
  const t = lathe([[0, -0.02], [0.13, -0.01], [0.155, 0.04], [0.16, 0.18], [0.165, 0.32], [0.15, 0.42], [0.1, 0.48], [0.055, 0.5], [0, 0.5]], sh, 0, hy, 0);
  t.scale.z = 0.78;
  P.body.add(t, cyl(0.055, 0.06, 0.1, sk, 0, hy + 0.47, 0), mesh(new THREE.TorusGeometry(0.066, 0.018, 10, 28).rotateX(Math.PI / 2), shd, 0, hy + 0.495, 0));
  // fej
  const H = grp(); H.position.set(0, hy + 0.75, 0.01); H.scale.setScalar(1.08); P.head = H; const R = 0.19;
  H.add(sph(R, sk, 0, 0, 0, 1, 1.05, 0.96));
  [-1, 1].forEach((s) => { H.add(sph(0.036, sk, s * 0.187, -0.02, 0, 0.6, 1.1, 0.9)); H.add(sph(0.023, M('#2a1f1a', 0.15), s * 0.068, -0.008, 0.171, 0.9, 1.3, 0.5), sph(0.0065, glow('#ffffff', 1), s * 0.068 + 0.008, 0.008, 0.184)); const br = limb([s * 0.045, 0.054, 0.176], [s * 0.095, 0.052, 0.162], 0.0062, ha.color.getHSL({}).l > 0.6 ? M('#a8885a') : ha); H.add(br); H.add(sph(0.026, M('#e8836f', 0.9, { transparent: true, opacity: 0.35 }), s * 0.105, -0.062, 0.148, 1, 0.7, 0.35)); });
  H.add(sph(0.018, sk, 0, -0.035, 0.19, 0.95, 0.85, 0.9));
  const sm = mesh(new THREE.TorusGeometry(0.036, 0.0055, 8, 20, Math.PI * 0.8), M('#8a3f34', 0.7), 0, -0.062, 0.178); sm.rotation.z = Math.PI + Math.PI * 0.1; sm.rotation.x = 0.12; H.add(sm);
  const cap = (r = 1.09, th = 1.62, tilt = -0.42, ex = {}) => { const m = mesh(new THREE.SphereGeometry(R * r, 40, 24, 0, Math.PI * 2, 0, th), Object.assign(ha.clone(), { side: THREE.DoubleSide }), 0, 0.012, -0.012); m.rotation.x = tilt; m.scale.set(1.02, 1.04, 1); return m; };
  const fr = (n, y, z, w) => Array.from({ length: n }, (_, i) => { const u = n > 1 ? i / (n - 1) * 2 - 1 : 0; return rot(sph(0.055, ha, u * w, y - Math.abs(u) * 0.02, z - u * u * 0.055, 1, 0.75, 0.62), -0.4, u * 0.7, -u * 0.55); });
  switch (a.hair) {
    case 'short': H.add(cap(1.1, 1.72, -0.5), fr(4, 0.15, 0.125, 0.09), sph(0.1, ha, -0.03, 0.17, 0.02, 1.3, 0.55, 1.2)); break;
    case 'spiky': H.add(cap(1.09, 1.7, -0.5)); for (let i = 0; i < 16; i++) { const A = i * 2.4, r = 0.02 + i * 0.0085; const c = mesh(new THREE.ConeGeometry(0.045, 0.1, 10), ha, Math.sin(A) * r, 0.215 - r * r * 3.5, Math.cos(A) * r); c.rotation.set(Math.cos(A) * r * 5, 0, -Math.sin(A) * r * 5); H.add(c); } break;
    case 'curly': reseed(77); H.add(cap(1.1, 1.8, -0.55)); for (let i = 0; i < 70; i++) { const A = i * 2.399, f = i / 70, y = 1 - f * 1.35, rr = Math.sqrt(Math.max(0, 1 - y * y)); const p = [Math.sin(A) * rr * 0.215, y * 0.205 + 0.03, Math.cos(A) * rr * 0.205 - 0.02]; if (p[2] > 0.1 && p[1] < 0.115) continue; H.add(sph(0.043 + rnd() * 0.012, ha, ...p)); } break;
    case 'bob': case 'long': { H.add(cap(1.12, 1.7, -0.48)); const L = a.hair === 'long' ? -0.32 : -0.15; const m = mesh(new THREE.LatheGeometry([[0.213, 0.06], [0.224, -0.04], [0.225, L * 0.6], [0.21, L], [0.185, L - 0.012], [0.17, L + 0.02]].map((q) => new THREE.Vector2(...q)), 40, Math.PI * 0.33, Math.PI * 1.34), Object.assign(ha.clone(), { side: THREE.DoubleSide }), 0, 0, -0.008); m.scale.z = 0.97; H.add(m, fr(5, 0.125, 0.145, 0.12)); break; }
    case 'ponytail': H.add(cap(1.1, 1.72, -0.55), fr(4, 0.14, 0.13, 0.1), sph(0.035, M(a.accColor || '#c9573f'), 0, 0.09, -0.205), tube([[0, 0.09, -0.2], [0, 0.07, -0.3], [0, -0.06, -0.31], [0, -0.19, -0.27]], 0.045, ha), sph(0.045, ha, 0, -0.19, -0.27, 0.8, 1.3, 0.8)); break;
    case 'bun': H.add(cap(1.1, 1.72, -0.5), fr(4, 0.145, 0.13, 0.1), sph(0.085, ha, 0, 0.235, -0.07)); break;
  }
  const dk = M('#23262a', 0.35);
  if (a.acc === 'glasses') H.add([-1, 1].map((s) => [mesh(new THREE.TorusGeometry(0.044, 0.0055, 10, 32), dk, s * 0.07, -0.008, 0.196), limb([s * 0.113, 0, 0.19], [s * 0.185, 0.005, 0.02], 0.005, dk)]).flat(), limb([-0.026, 0, 0.2], [0.026, 0, 0.2], 0.005, dk));
  if (a.acc === 'headphones') { const ac = M(a.accColor, 0.4), b = mesh(new THREE.TorusGeometry(0.222, 0.014, 10, 40, Math.PI), dk, 0, 0.0, -0.01); H.add(b, [-1, 1].map((s) => rot(at(cyl(0.06, 0.06, 0.045, ac), s * 0.215, -0.015, -0.005), 0, 0, Math.PI / 2))[0], rot(at(cyl(0.06, 0.06, 0.045, ac), 0.215, -0.015, -0.005), 0, 0, Math.PI / 2)); }
  if (a.acc === 'cap') { const c = fabric(a.accColor); H.add(mesh(new THREE.SphereGeometry(R * 1.14, 36, 18, 0, 6.3, 0, 1.4), c, 0, 0.03, -0.01), rot(at(box(0.2, 0.014, 0.17, c, 0, -0.007, 0, 0.006), 0, 0.075, 0.24), 0.18)); }

  const root = new THREE.Group(), parts = {};
  for (const [k, g] of Object.entries(P)) {
    const { position, scale } = g, q = grp(...bake(g, false));
    q.position.copy(position); q.scale.copy(scale);
    parts[k] = q; root.add(q);
  }
  return { root, parts, headY: hy + 1.03 };
}
