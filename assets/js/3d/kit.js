// 3D építőkockák: anyagok, textúrák, alapformák. Minden kódból készül, nincs külső kép vagy modell.

import * as THREE from '../../vendor/three/three.module.min.js';
import { mergeGeometries } from '../../vendor/three/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from '../../vendor/three/RoundedBoxGeometry.js';
export const U = 1 / 80; // 80 px = 1 m
let seed = 7; export const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
export const reseed = (s) => { seed = s; };

const mats = new Map();
export function M(color, rough = 0.7, o = {}) {
  const k = color + '|' + rough + '|' + JSON.stringify(o);
  if (!mats.has(k)) mats.set(k, new THREE.MeshStandardMaterial({ color, roughness: rough, ...o }));
  return mats.get(k);
}
export const glow = (c, i = 1) => M('#000000', 1, { emissive: c, emissiveIntensity: i });
export function tex(w, h, draw, o = {}) {
  const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c); t.colorSpace = o.linear ? THREE.NoColorSpace : THREE.SRGBColorSpace; t.anisotropy = 16;
  if (o.repeat) { t.wrapS = t.wrapT = THREE.RepeatWrapping; }
  return t;
}
// doboz-vetítésű UV méterben
export function boxUV(g, s = 1) {
  const p = g.attributes.position, n = g.attributes.normal, uv = new Float32Array(p.count * 2);
  for (let i = 0; i < p.count; i++) {
    const nx = Math.abs(n.getX(i)), ny = Math.abs(n.getY(i)), nz = Math.abs(n.getZ(i));
    let u, v; if (ny >= nx && ny >= nz) { u = p.getX(i); v = p.getZ(i); } else if (nx > nz) { u = p.getZ(i); v = p.getY(i); } else { u = p.getX(i); v = p.getY(i); }
    uv[i * 2] = u * s; uv[i * 2 + 1] = v * s;
  }
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2)); return g;
}
export class Grp extends THREE.Group { add(...ch) { ch.flat(9).forEach((c) => c && super.add(c)); return this; } }
export const grp = (...ch) => new Grp().add(...ch);
export function mesh(g, mat, x = 0, y = 0, z = 0) { const m = new THREE.Mesh(g, mat); m.position.set(x, y, z); m.castShadow = m.receiveShadow = true; return m; }
export function box(w, h, d, mat, x = 0, yb = 0, z = 0, r = 0.012, seg = 2) {
  const rr = Math.min(r, w / 2.01, h / 2.01, d / 2.01);
  return mesh(boxUV(rr > 0.001 ? new RoundedBoxGeometry(w, h, d, seg, rr) : new THREE.BoxGeometry(w, h, d)), mat, x, yb + h / 2, z);
}
export const cyl = (rt, rb, h, mat, x = 0, yb = 0, z = 0, seg = 32) => mesh(new THREE.CylinderGeometry(rt, rb, h, seg), mat, x, yb + h / 2, z);
export function sph(r, mat, x = 0, y = 0, z = 0, sx = 1, sy = 1, sz = 1) { const m = mesh(new THREE.SphereGeometry(r, r > 0.12 ? 36 : r > 0.05 ? 20 : 10, r > 0.12 ? 26 : r > 0.05 ? 14 : 8), mat, x, y, z); m.scale.set(sx, sy, sz); return m; }
export function lathe(pts, mat, x = 0, y = 0, z = 0) { return mesh(new THREE.LatheGeometry(pts.map(([a, b]) => new THREE.Vector2(a, b)), 40), mat, x, y, z); }
export function tube(pts, r, mat, seg = 24) { return mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts.map((p) => new THREE.Vector3(...p))), seg, r, 10), mat); }
export function limb(a, b, r, mat) { // kapszula két pont között
  const A = new THREE.Vector3(...a), B = new THREE.Vector3(...b), d = B.clone().sub(A), m = mesh(new THREE.CapsuleGeometry(r, d.length(), 8, 16), mat);
  m.position.copy(A).add(B).multiplyScalar(0.5); m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize()); return m;
}
export function rot(o, x = 0, y = 0, z = 0) { o.rotation.set(x, y, z); return o; }
export function at(o, x, y, z) { o.position.set(x, y, z); return o; }
const memo = new Map();
export function once(key, make) { if (!memo.has(key)) memo.set(key, make()); return memo.get(key); }
export function screen(w, h, t, x, y, z, i = 1) {
  const m = mesh(new THREE.PlaneGeometry(w, h), once('scr' + t.uuid + i, () => new THREE.MeshStandardMaterial({ color: 0x000000, roughness: 0.3, emissive: 0xffffff, emissiveMap: t, emissiveIntensity: i })), x, y, z); m.castShadow = false; return m;
}
export function decal(w, h, t, x, y, z) { const m = mesh(new THREE.PlaneGeometry(w, h), once('dec' + t.uuid, () => new THREE.MeshStandardMaterial({ map: t, roughness: 0.7 })), x, y, z); m.castShadow = false; return m; }

// ------------------------------------------------ anyagok
const hsl = (h, s, l) => `hsl(${h},${s}%,${l}%)`;
function planks(base, W = 1024, H = 1024, rows = 8, spread = 7) {
  return (c) => { const [h, s, l] = base;
    for (let r = 0; r < rows; r++) { const ph = H / rows; let x = -rnd() * W * 0.5; const st = x;
      while (x < W) { const pw = W * (0.35 + rnd() * 0.3); const dl = (rnd() - 0.5) * spread, dh = (rnd() - 0.5) * 5;
        c.fillStyle = hsl(h + dh, s, l + dl); c.fillRect(x, r * ph, pw, ph);
        for (let i = 0; i < 26; i++) { c.strokeStyle = `rgba(60,30,10,${0.03 + rnd() * 0.07})`; c.lineWidth = 0.6 + rnd() * 1.8; const y = r * ph + rnd() * ph; c.beginPath(); c.moveTo(x, y); c.bezierCurveTo(x + pw * 0.3, y + (rnd() - 0.5) * 9, x + pw * 0.6, y + (rnd() - 0.5) * 9, x + pw, y + (rnd() - 0.5) * 4); c.stroke(); }
        c.fillStyle = 'rgba(40,20,8,.42)'; c.fillRect(x, r * ph, 2, ph); x += pw; }
      c.fillStyle = 'rgba(40,20,8,.38)'; c.fillRect(0, r * ph, W, 2); } }; }
function noise(col, n, a, sz = 2) { return (c, w, h) => { c.fillStyle = col; c.fillRect(0, 0, w, h); for (let i = 0; i < n; i++) { c.fillStyle = rnd() > 0.5 ? `rgba(255,255,255,${a * rnd()})` : `rgba(0,0,0,${a * rnd()})`; c.fillRect(rnd() * w, rnd() * h, sz, sz); } }; }
/** Padló a szoba beállítása szerint (wood, carpet, tile, concrete, grass, none); a szőnyeg a szoba színét kapja. */
export function floorMat(kind, color = '#60a5fa') {
  return once('floor' + kind + (kind === 'carpet' ? color : ''), () => {
    reseed(11);
    const mk = (d, size, rough) => { const t = tex(1024, 1024, d, { repeat: true }); t.repeat.set(1 / size, 1 / size); return new THREE.MeshStandardMaterial({ map: t, roughness: rough }); };
    switch (kind) {
      case 'wood': return mk(planks([33, 42, 62]), 1.9, 0.5);
      case 'carpet': return mk(noise('#' + new THREE.Color(color).lerp(new THREE.Color('#6b7280'), 0.62).getHexString(), 90000, 0.16), 1.6, 1);
      case 'grass': return mk((c, w, h) => { c.fillStyle = '#6f9a4a'; c.fillRect(0, 0, w, h); for (let i = 0; i < 26000; i++) { c.strokeStyle = hsl(80 + rnd() * 26, 32 + rnd() * 18, 30 + rnd() * 24); c.lineWidth = 1.5; const x = rnd() * w, y = rnd() * h; c.beginPath(); c.moveTo(x, y); c.lineTo(x + (rnd() - 0.5) * 9, y - 6 - rnd() * 9); c.stroke(); } }, 1.8, 1);
      case 'concrete': return mk(noise('#7b7f88', 60000, 0.09, 3), 3, 0.5);
      case 'tile': return mk((c, w, h) => { const n = 4, s = w / n; for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) { c.fillStyle = (i + j) % 2 ? hsl(38, 22, 87 + rnd() * 3) : hsl(150, 10, 60 + rnd() * 4); c.fillRect(i * s, j * s, s, s); c.strokeStyle = 'rgba(255,255,255,.6)'; c.lineWidth = 4; c.strokeRect(i * s, j * s, s, s); } }, 1.7, 0.35);
      case 'hall': return mk((c, w, h) => { c.fillStyle = '#ddd6ca'; c.fillRect(0, 0, w, h); const p = ['#b98d6f', '#8f9a92', '#f4efe6', '#6f6a66', '#c9b08a', '#a8b5ae']; c.globalAlpha = 0.75; for (let i = 0; i < 1500; i++) { c.fillStyle = p[(rnd() * 6) | 0]; const x = rnd() * w, y = rnd() * h, q = 2 + rnd() * 8; c.beginPath(); for (let k = 0; k < 5; k++) c.lineTo(x + Math.cos(k * 1.256) * q * (0.6 + rnd() * 0.6), y + Math.sin(k * 1.256) * q * (0.6 + rnd() * 0.6)); c.fill(); } c.globalAlpha = 1; }, 2.2, 0.4);
      default: return mk(noise('#cfc7b9', 60000, 0.07, 3), 2.4, 0.6);
    }
  });
}
let _w = {};
export function wood(c = '#b98a5c') {
  if (_w[c]) return _w[c]; reseed(31);
  const col = new THREE.Color(c), hs = col.getHSL({}, THREE.SRGBColorSpace);
  const t = tex(512, 512, (g, w, h) => { g.fillStyle = c; g.fillRect(0, 0, w, h); for (let i = 0; i < 190; i++) { g.strokeStyle = `hsla(${hs.h * 360 - 4},${hs.s * 100}%,${hs.l * (rnd() > 0.5 ? 72 : 112)}%,${0.1 + rnd() * 0.22})`; g.lineWidth = 0.8 + rnd() * 2.6; const y = rnd() * h, a = (rnd() - 0.5) * 22; g.beginPath(); g.moveTo(0, y); g.bezierCurveTo(w * 0.3, y + a, w * 0.6, y - a, w, y); g.stroke(); } }, { repeat: true });
  return (_w[c] = new THREE.MeshStandardMaterial({ map: t, roughness: 0.55 }));
}
export function fabric(c) {
  const k = 'f' + c; if (_w[k]) return _w[k]; reseed(51);
  const t = tex(256, 256, (g, w, h) => { g.fillStyle = c; g.fillRect(0, 0, w, h); for (let y = 0; y < h; y += 4) for (let x = 0; x < w; x += 4) { g.fillStyle = ((x + y) / 4) % 2 ? `rgba(255,255,255,${rnd() * 0.14})` : `rgba(0,0,0,${rnd() * 0.14})`; g.fillRect(x, y, 4, 4); } }, { repeat: true });
  t.repeat.set(3, 3); return (_w[k] = new THREE.MeshStandardMaterial({ map: t, roughness: 0.95 }));
}

// ------------------------------------------------ levelek
export function leafGeo(len, wid, bend = 0.5, seg = 8) {
  const g = new THREE.PlaneGeometry(1, 1, 4, seg), p = g.attributes.position;
  for (let i = 0; i < p.count; i++) { const v = p.getY(i) + 0.5, u = p.getX(i) * 2; const w = wid * Math.pow(Math.sin(Math.PI * Math.min(1, 0.06 + v * 0.94)), 0.75) * (1 - 0.25 * v); const a = v * bend;
    p.setXYZ(i, u * w / 2, Math.cos(a) * v * len + 0, Math.sin(a) * v * len - Math.abs(u) * -0.12 * w); }
  g.computeVertexNormals(); return g;
}
export function leaves(n, { len, wid, y0, y1, tilt = [0.3, 1.1], bend = 0.8, cols, r0 = 0.02, spiral = 2.4 }) {
  const out = []; for (let i = 0; i < n; i++) { const f = i / n; const L = len * (0.75 + rnd() * 0.4);
    const m = mesh(leafGeo(L, wid * (0.8 + rnd() * 0.35), bend * (0.7 + rnd() * 0.6)), M(cols[i % cols.length], 0.55, { side: THREE.DoubleSide }));
    const h = grp(m); h.rotation.set(0, i * spiral + rnd() * 0.4, 0); m.rotation.x = tilt[1] + (tilt[0] - tilt[1]) * f + (rnd() - 0.5) * 0.2; m.position.z = r0; h.position.y = y0 + (y1 - y0) * f; out.push(h); } return out;
}
export function blob(r, mat, x, y, z, amp = 0.18, det = 3) {
  const g = new THREE.IcosahedronGeometry(r, det + 1), p = g.attributes.position, v = new THREE.Vector3(), a = rnd() * 9;
  for (let i = 0; i < p.count; i++) { v.fromBufferAttribute(p, i); const n = v.clone().normalize(); const k = 1 + amp * (Math.sin(n.x * 5 + a) * Math.sin(n.y * 6 + a * 2) * Math.sin(n.z * 5 + a * 3)) + amp * 0.35 * Math.sin(n.x * 17 + a) * Math.sin(n.y * 19) * Math.sin(n.z * 18); v.multiplyScalar(k); p.setXYZ(i, v.x, v.y, v.z); }
  g.computeVertexNormals(); return mesh(g, mat, x, y, z);
}

/** Egy tárgy geometriája anyagonként összevonva, a saját koordináta-rendszerében: [{ mat, geo, cast }] */
export function partsOf(g, own = true) {
  g.updateMatrixWorld(true);
  const inv = g.matrixWorld.clone().invert(), by = new Map(), m4 = new THREE.Matrix4();
  if (own) inv.identity();
  g.traverse((m) => {
    if (!m.isMesh) return;
    let q = m.geometry.index ? m.geometry.toNonIndexed() : m.geometry.clone();
    for (const a of Object.keys(q.attributes)) if (!['position', 'normal', 'uv'].includes(a)) q.deleteAttribute(a);
    q.applyMatrix4(m4.multiplyMatrices(inv, m.matrixWorld));
    const k = m.material.uuid + m.castShadow;
    if (!by.has(k)) by.set(k, { mat: m.material, cast: m.castShadow, l: [] });
    by.get(k).l.push(q);
    m.geometry.dispose();
  });
  return [...by.values()].map(({ mat, cast, l }) => ({ mat, cast, geo: l.length > 1 ? mergeGeometries(l) : l[0] }));
}
export function bake(g, own = true) {
  return partsOf(g, own).map(({ mat, cast, geo }) => { const m = new THREE.Mesh(geo, mat); m.castShadow = cast; m.receiveShadow = true; return m; });
}
