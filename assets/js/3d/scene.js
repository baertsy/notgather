// A 3D nézet: az egész irodát kirajzolja a térkép adataiból, felülről vagy belülről (first person).
// A bútorok szobánként, az ajtók külön csoportban vannak, így egy változás csak a saját részét építi újra.
// Csak akkor rajzol, ha valami változott; tétlenül nem terheli a gépet.

import * as THREE from '../../vendor/three/three.module.min.js';
import { mergeGeometries } from '../../vendor/three/BufferGeometryUtils.js';
import { RoomEnvironment } from '../../vendor/three/RoomEnvironment.js';
import { S, zoneAt } from '../store.js';
import { el, ICONS } from '../util.js';
import { CATALOG, itemBox, itemSVG, plantStatus } from '../furniture.js';
import * as media from '../media.js';
import * as map from '../map.js';
import { U, M, glow, grp, mesh, box, cyl, lathe, sph, limb, at, wood, floorMat, partsOf, reseed, once } from './kit.js';
import { B, SURF, setLeafStatus, setVariant } from './items.js';
import { person } from './people.js';

// Ezeknek van eleje: ha a térképen a falnak fordulnának (2D-ben ez nem látszik), 3D-ben megfordítjuk.
const FACING = ['kitchen_counter', 'microwave', 'toaster', 'kettle', 'coffee_machine', 'sink', 'fridge', 'vending_machine', 'water_cooler', 'fireplace', 'piano', 'arcade', 'aquarium', 'bookshelf',
  'cabinet', 'server_rack', 'printer', 'elevator', 'tv', 'whiteboard', 'corkboard', 'mirror', 'picture', 'clock', 'wall_calendar', 'projector_screen', 'neon_sign', 'desk_phone'];
const SEAT_Y = { bar_stool: 0.15, beanbag: -0.12, sofa: 0.0, bench: -0.03, hammock: -0.12, lounge_chair: -0.2 };
const WALL = ['wall', 'glass_wall', 'window', 'door', 'double_door', 'glass_door', 'arch', 'fence'];
const FP_H = 2.75, HI = 1.95, LO = 0.95;   // falmagasság: belső nézet, hátsó fal, elülső falak
const EYE = 1.5, EYE_SIT = 1.22;
const hash = (s) => { let h = 7; for (const c of String(s)) h = (h * 31 + c.charCodeAt(0)) % 9973; return h; };
const V = (x, y, z) => new THREE.Vector3(x, y, z);

export function createScene(root, cb) {
  const canvas = el('canvas', { class: 'v3-canvas' }), overlay = el('div', { class: 'v3-overlay' });
  const nearTag = el('div', { class: 'v3-near hidden' }, 'X');
  overlay.append(nearTag);
  root.prepend(canvas);
  canvas.after(overlay);

  const r = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'default' });
  r.shadowMap.enabled = true;
  r.shadowMap.type = THREE.PCFSoftShadowMap;
  r.shadowMap.autoUpdate = false;
  r.toneMapping = THREE.ACESFilmicToneMapping;
  const scene = new THREE.Scene();
  const pm = new THREE.PMREMGenerator(r);
  scene.environment = pm.fromScene(new RoomEnvironment(), 0.04).texture;
  pm.dispose();
  const sun = new THREE.DirectionalLight('#ffdfb4', 3), hemi = new THREE.HemisphereLight('#cfe0ff', '#c79a72', 0.6);
  sun.castShadow = true;
  sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.02; sun.shadow.radius = 3;
  scene.add(sun, sun.target, hemi);
  const lamps = [0, 1, 2].map(() => { const l = new THREE.PointLight('#ffd9a6', 0, 9, 1.6); scene.add(l); return l; });
  const cam = new THREE.PerspectiveCamera(24, 1, 0.05, 300);

  let area = null, zones = [], mode = 'iso', running = false, raf = 0, lastT = 0;
  let W = 1, H = 1, ratio = Math.min(devicePixelRatio || 1, 2);
  let yaw = 0.62, pitch = 0.72, zoom = Math.max(1, Math.min(7, Number(localStorage.getItem('ng.zoom')) || 1)), fpYaw = 0, fpPitch = -0.06;
  let dirty = new Set(['all']), lampAt = null;
  const chunks = new Map(); // kulcs -> { g, picks, blockers }
  let picks = [], blockers = [];
  const eye = V(0, 0, 0), people = new Map(), cache = new Map(), target = V(0, 0, 0);
  const X = (x) => x * U, Z = (y) => y * U;
  const low = () => !!media.prefs.lowRes;

  // ------------------------------------------------ szerkezet: padló, falak, ajtók

  // Az épület területe (a szobák befoglaló téglalapja) és a szobák közti folyosók.
  function measure() {
    zones = S.zones.filter((z) => z.w > 0 && z.h > 0);
    const b = zones.length ? zones : [{ x: 0, y: 0, w: S.world.w, h: S.world.h }];
    const x = Math.min(...b.map((z) => z.x)), y = Math.min(...b.map((z) => z.y));
    area = { x, y, w: Math.max(...b.map((z) => z.x + z.w)) - x, h: Math.max(...b.map((z) => z.y + z.h)) - y };
  }
  function gaps() {
    const xs = [...new Set(zones.flatMap((z) => [z.x, z.x + z.w]))].sort((p, q) => p - q), ys = [...new Set(zones.flatMap((z) => [z.y, z.y + z.h]))].sort((p, q) => p - q), out = [];
    for (let j = 0; j < ys.length - 1; j++) {
      let run = null;
      for (let i = 0; i < xs.length - 1; i++) {
        const c = { x: xs[i], y: ys[j], w: xs[i + 1] - xs[i], h: ys[j + 1] - ys[j] };
        if (zoneAt(c.x + c.w / 2, c.y + c.h / 2)) { run = null; continue; }
        if (run) run.w += c.w; else { run = c; out.push(run); }
      }
    }
    return out;
  }
  const outdoor = (z) => z?.floor === 'grass';
  // Az egymás alatti padlók ne vibráljanak: a kisebb (beágyazott) szoba egy hajszállal följebb van.
  const level = (z) => 0.001 * zones.filter((o) => o.w * o.h > z.w * z.h).length;

  function buildFloors(g) {
    const fp = mode === 'fp';
    const floor = (z, mat, y, pad) => {
      const geo = new THREE.PlaneGeometry(X(z.w + 2 * pad), Z(z.h + 2 * pad)).rotateX(-Math.PI / 2), p = geo.attributes.position, uv = geo.attributes.uv;
      for (let i = 0; i < p.count; i++) uv.setXY(i, p.getX(i), p.getZ(i));
      const m = mesh(geo, mat, X(z.x + z.w / 2), y, Z(z.y + z.h / 2));
      m.castShadow = false; g.add(m);
    };
    const ceil = (z, pad) => g.add(mesh(new THREE.PlaneGeometry(X(z.w + 2 * pad), Z(z.h + 2 * pad)).rotateX(Math.PI / 2), M('#fbf8f2', 0.95), X(z.x + z.w / 2), FP_H, Z(z.y + z.h / 2)));
    for (const c of gaps()) { floor(c, floorMat('hall'), -0.002, 7); if (fp) ceil(c, 7); }
    for (const z of zones) {
      floor(z, floorMat(z.floor || 'none', z.color), level(z), 7);
      if (!fp || outdoor(z)) continue;
      ceil(z, 7);
      const n = Math.max(1, Math.round(X(z.w) / 1.9));
      for (let i = 0; i < n; i++) g.add(box(0.16, 0.2, Z(z.h), wood('#a8764a'), X(z.x + z.w * (i + 0.5) / n), FP_H - 0.2, Z(z.y + z.h / 2), 0.01));
    }
    if (fp) floor({ x: -9000, y: -9000, w: 18000 + S.world.w, h: 18000 + S.world.h }, M('#8fb070', 1), -0.03, 0);
    else g.add(box(X(S.world.w), 0.3, Z(S.world.h), M('#cdbfa8', 0.9), X(S.world.w / 2), -0.303, Z(S.world.h / 2), 0.05));
  }

  function buildWalls(g, doors, pick, blockers) {
    const fp = mode === 'fp';
    const wallC = M('#f1ebe0', 0.92), accent = M('#8aa796', 0.92), capC = M('#d9cfbf', 0.9), base = M('#fbf8f2', 0.6), dark = M('#4a4f55', 0.5);
    const isV = (it) => it.rot === 90 || it.rot === 270;
    const wins = S.items.filter((i) => i.type === 'window').map((i) => ({ v: isV(i), b: itemBox(i) }));

    for (const it of S.items) {
      if (!WALL.includes(it.type) || !!CATALOG[it.type].door !== doors) continue;
      const b = itemBox(it), v = isV(it);
      const c = v ? b.x + b.w / 2 : b.y + b.h / 2;
      const a0 = v ? b.y : b.x, a1 = v ? b.y + b.h : b.x + b.w;
      const back = v ? Math.abs(c - (area.x - 7)) < 20 : Math.abs(c - (area.y - 7)) < 20;
      const h = fp ? FP_H : back ? HI : LO, cap = !fp;
      const seg = (s, e, th, y0, y1, mat, top) => {
        const L = X(e - s), m = (s + e) / 2;
        if (L < 0.005 || y1 - y0 < 0.01) return null;
        const q = v ? box(th, y1 - y0, L, mat, X(c), y0, Z(m), 0) : box(L, y1 - y0, th, mat, X(m), y0, Z(c), 0);
        g.add(q);
        if (top) g.add(v ? box(th + 0.012, 0.03, L, capC, X(c), y1, Z(m), 0) : box(L, 0.03, th + 0.012, capC, X(m), y1, Z(c), 0));
        return q;
      };
      // a közös iroda hátsó fala zöld
      const matAt = (s, e) => (!v && back && /közös/i.test(zoneAt((s + e) / 2, c + 24)?.name || '') ? accent : wallC);
      const see = (y0, y1) => blockers.push({ x0: X(b.x), x1: X(b.x + b.w), z0: Z(b.y), z1: Z(b.y + b.h), y0, y1 });

      if (it.type === 'wall') {
        const cuts = wins.filter((w) => w.v === v && Math.abs((v ? w.b.x + w.b.w / 2 : w.b.y + w.b.h / 2) - c) < 12)
          .map((w) => (v ? [w.b.y, w.b.y + w.b.h] : [w.b.x, w.b.x + w.b.w])).filter((w) => w[0] < a1 && w[1] > a0);
        if (!v && back) for (const p of new Set(zones.flatMap((z) => [z.x - 7, z.x + z.w + 7]))) if (p > a0 && p < a1 && !cuts.some((q) => p >= q[0] && p <= q[1])) cuts.push([p, p]);
        cuts.sort((p, q) => p[0] - q[0]);
        let s = a0;
        for (const [p, q] of [...cuts, [a1, a1]]) {
          seg(s, p, 0.17, 0, h, matAt(s, p), cap);
          seg(s, p, 0.195, 0, 0.09, base);
          s = Math.max(s, q);
        }
        see(0, h);
      } else if (it.type === 'window') {
        const sill = h > 1.8 ? 0.8 : 0.45, top = Math.min(2.15, h - (h > 1.8 ? 0.15 : 0)), mat = matAt(a0, a1);
        seg(a0, a1, 0.17, 0, sill, mat); seg(a0, a1, 0.195, 0, 0.09, base); seg(a0, a1, 0.17, top, h, mat, cap);
        seg(a0 - 3, a1 + 3, 0.26, sill, sill + 0.03, base); seg(a0, a1, 0.06, top - 0.04, top, dark); seg(a0, a1, 0.06, sill + 0.03, sill + 0.07, dark);
        const n = Math.max(2, Math.round((a1 - a0) / 55));
        for (let i = 0; i <= n; i++) { const p = a0 + (a1 - a0) * i / n; seg(p - 1.6, p + 1.6, 0.06, sill, top, dark); }
        const q = seg(a0, a1, 0.012, sill, top, M('#cfe6ee', 0.05, { transparent: true, opacity: 0.2 })); if (q) q.castShadow = false;
        pick(it, 0, h);
      } else if (it.type === 'glass_wall') {
        const h2 = Math.min(h, 2.3);
        seg(a0, a1, 0.06, 0, 0.06, dark); seg(a0, a1, 0.06, h2 - 0.05, h2, dark); if (h > h2) seg(a0, a1, 0.17, h2, h, wallC);
        for (let i = 0; i <= 3; i++) { const p = a0 + (a1 - a0) * i / 3; seg(p - 1.6, p + 1.6, 0.05, 0, h2, dark); }
        const q = seg(a0, a1, 0.014, 0, h2, M('#cfe6ee', 0.05, { transparent: true, opacity: 0.16 })); if (q) q.castShadow = false;
        see(0, h2);
      } else if (CATALOG[it.type].door) {
        const st = S.itemStates[it.uid] || {}, open = !!st.open && !st.locked, glass = it.type === 'glass_door', h2 = Math.min(h - 0.02, 2.05), fr = glass ? dark : wood('#8a5f3c');
        seg(a0, a0 + 4, 0.2, 0, h2, fr); seg(a1 - 4, a1, 0.2, 0, h2, fr);
        if (h > 2.2) { seg(a0, a1, 0.2, h2 - 0.05, h2 + 0.02, fr); seg(a0, a1, 0.17, h2 + 0.02, h, matAt(a0, a1)); }
        const two = it.type === 'double_door', L = (X(a1 - a0) - 0.1) / (two ? 2 : 1);
        const mat = glass ? M('#cfe6ee', 0.05, { transparent: true, opacity: 0.35 }) : wood('#b57f4e');
        // a szárnyak kifelé (lefelé / jobbra) nyílnak, mint a 2D rajzon
        for (const s of two ? [1, -1] : [1]) {
          const leaf = grp(at(grp(box(L, h2 - 0.06, 0.04, mat, 0, 0.01, 0, 0.006), glass ? null : box(L * 0.6, h2 * 0.3, 0.05, wood('#a8733f'), 0, 0.15, 0, 0.004),
            limb([s * L * 0.36, h2 * 0.48, 0.05], [s * L * 0.24, h2 * 0.48, 0.05], 0.011, M(st.locked ? '#d2553f' : '#c99a4b', 0.3, { metalness: 0.8 }))), s * L / 2, 0, 0));
          leaf.rotation.y = open ? -s * 1.35 : 0;
          const o = grp(leaf), e = s > 0 ? X(a0) + 0.05 : X(a1) - 0.05;
          if (v) { o.rotation.y = -Math.PI / 2; o.position.set(X(c), 0, e); } else o.position.set(e, 0, Z(c));
          g.add(o);
        }
        pick(it, 0, h2);
        if (!open && !glass) see(0, h2);
      } else if (it.type === 'arch') {
        const fr = wood('#8a5f3c'), h2 = Math.min(h, 2.15);
        seg(a0, a0 + 6, 0.2, 0, h2, fr); seg(a1 - 6, a1, 0.2, 0, h2, fr);
        if (h > 2.2) { seg(a0, a1, 0.2, h2 - 0.07, h2, fr); seg(a0, a1, 0.17, h2, h, wallC); }
      } else if (it.type === 'fence') {
        const w = wood('#c9a477'), n = Math.max(1, Math.round((a1 - a0) / 14));
        for (let i = 0; i <= n; i++) { const p = a0 + (a1 - a0) * i / n; seg(p - 3.2, p + 3.2, 0.03, 0.05, 0.85, w); }
        seg(a0, a1, 0.06, 0.25, 0.32, w); seg(a0, a1, 0.06, 0.65, 0.72, w);
      }
    }
  }

  const picker = (list) => (it, y0, y1) => {
    if (!(CATALOG[it.type]?.actions?.length || it.url)) return;
    const b = itemBox(it), p = 0.03;
    list.push({ it, x0: X(b.x) - p, x1: X(b.x + b.w) + p, z0: Z(b.y) - p, z1: Z(b.y + b.h) + p, y0, y1 });
  };

  // ------------------------------------------------ bútorok

  // Amihez még nincs 3D modell: egyszerű doboz, a tetején a 2D rajzzal.
  function fallback(it, def, st) {
    const w = X(it.w), h = Z(it.h), H0 = def.layer === 0 ? 0.012 : def.layer === 2 ? 0.08 : def.solid ? 0.6 : 0.35;
    const key = itemSVG(it, st);
    const mat = once('svg' + key, () => {
      const c = document.createElement('canvas'); c.width = Math.max(32, it.w * 4); c.height = Math.max(32, it.h * 4);
      const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
      const img = new Image();
      img.onload = () => { c.getContext('2d').drawImage(img, 0, 0, c.width, c.height); t.needsUpdate = true; invalidate(); };
      img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(key);
      return new THREE.MeshStandardMaterial({ map: t, transparent: true, roughness: 0.8 });
    });
    const top = mesh(new THREE.PlaneGeometry(w, h).rotateX(-Math.PI / 2), mat, 0, H0 + 0.004, 0);
    top.castShadow = false;
    return grp(def.layer === 0 ? null : box(w * 0.94, H0, h * 0.94, M(it.color || def.tint || '#cbbfa9', 0.8), 0, 0, 0, 0.02), top);
  }

  const topOf = (parts) => Math.max(...parts.map((p) => { if (!p.geo.boundingBox) p.geo.computeBoundingBox(); return p.geo.boundingBox.max.y; }), 0.05);

  function itemParts(it, wallH) {
    const def = CATALOG[it.type], st = S.itemStates[it.uid] || {}, n = hash(it.uid);
    const plant = def.actions?.includes('waterplant') ? plantStatus(st).status : '';
    const variant = it.type === 'tv' ? (/tárgyal|meeting/i.test(zoneAt(it.x + it.w / 2, it.y + it.h / 2)?.name || '') ? 1 : 0) : n % 3;
    const key = [it.type, it.w, it.h, it.color, variant, wallH, plant, JSON.stringify(B[it.type] ? { on: st.on, popped: st.popped, up: st.up } : st), B[it.type] && it.type !== 'neon_sign' ? '' : it.label].join('|');
    if (cache.has(key)) return cache.get(key);
    reseed(n + 1); setVariant(variant); setLeafStatus(plant);
    const o = { st, variant, wallH, shelfH: wallH > 2 ? 1.7 : wallH > 1.5 ? 1.6 : 0.95, noHang: wallH < 2.2, mount: (v) => (wallH > 2.2 ? v : wallH * 0.62) };
    let g;
    try { g = B[it.type] ? grp(B[it.type](X(it.w), Z(it.h), it, o)) : fallback(it, def, st); } catch (e) { console.error('3D', it.type, e); g = fallback(it, def, st); }
    const parts = partsOf(g);
    cache.set(key, parts);
    return parts;
  }

  // Merre van több hely a tárgy előtt/mögött? Ha az eleje egy falnak vagy bútornak néz, megfordítjuk.
  function flipped(it, solids) {
    if (!FACING.includes(it.type)) return false;
    const b = itemBox(it), cx = b.x + b.w / 2, cy = b.y + b.h / 2, r = (it.rot || 0) % 360;
    const free = (dx, dy) => {
      let best = 400;
      for (const o of solids) {
        if (o.it === it) continue;
        const q = o.b, side = dx ? cy > q.y && cy < q.y + q.h : cx > q.x && cx < q.x + q.w;
        if (!side) continue;
        const d = dx > 0 ? q.x - (b.x + b.w) : dx < 0 ? b.x - (q.x + q.w) : dy > 0 ? q.y - (b.y + b.h) : b.y - (q.y + q.h);
        if (d > -6) best = Math.min(best, Math.max(0, d));
      }
      return best;
    };
    const [dx, dy] = { 0: [0, 1], 90: [-1, 0], 180: [0, -1], 270: [1, 0] }[r] || [0, 1];
    const front = free(dx, dy);
    return front < 45 && free(-dx, -dy) > front;
  }

  const chunkOf = (it) => { const z = zoneAt(it.x + it.w / 2, it.y + it.h / 2); return z ? 'z' + z.id : 'rest'; };

  function rebuild() {
    const all = dirty.has('all');
    if (all) { measure(); setLights(); }
    const want = ['floors', 'walls', 'doors', ...zones.map((z) => 'z' + z.id), 'rest'];
    for (const [k, c] of chunks) if (!want.includes(k)) { drop(c); chunks.delete(k); }
    const furniture = S.items.filter((it) => CATALOG[it.type] && !WALL.includes(it.type));
    const surfaces = furniture.filter((i) => CATALOG[i.type].layer === 1).map((it) => ({ it, b: itemBox(it) }));
    const solids = S.items.filter((i) => CATALOG[i.type]?.solid).map((it) => ({ it, b: itemBox(it) }));
    for (const k of want) {
      if (!all && !dirty.has(k)) continue;
      const g = grp(), c = { picks: [], blockers: [] }, list = [], pick = picker(c.picks);
      let shadows = [];
      if (k === 'floors') buildFloors(g);
      else if (k === 'walls') buildWalls(g, false, pick, c.blockers);
      else if (k === 'doors') buildWalls(g, true, pick, c.blockers);
      else shadows = placeItems(furniture.filter((it) => chunkOf(it) === k), surfaces, solids, zones.find((z) => 'z' + z.id === k), g, list, pick);
      const old = chunks.get(k);
      c.g = join(g, list, shadows);
      chunks.set(k, c);
      scene.add(c.g);
      if (old) drop(old);
    }
    picks = [...chunks.values()].flatMap((c) => c.picks);
    blockers = [...chunks.values()].flatMap((c) => c.blockers);
    dirty.clear();
    r.shadowMap.needsUpdate = true;
  }
  function drop(c) { scene.remove(c.g); c.g.children.forEach((m) => m.geometry.dispose()); }

  function placeItems(items, surfaces, solids, zone, g, list, pick) {
    const q = new THREE.Quaternion(), up = V(0, 1, 0), one = V(1, 1, 1), shadows = [], desks = [];
    for (const it of items) {
      const def = CATALOG[it.type], cx = it.x + it.w / 2, cy = it.y + it.h / 2;
      const wallH = mode === 'fp' ? FP_H : itemBox(it).y < area.y + 30 && !it.rot ? HI : LO;
      const parts = itemParts(it, wallH);
      let y = zone ? level(zone) : 0, flip = flipped(it, solids);
      if (def.layer === 2) {
        const s = surfaces.find(({ b }) => cx > b.x && cx < b.x + b.w && cy > b.y && cy < b.y + b.h);
        if (s) { y = s.it.type === 'standing_desk' ? (S.itemStates[s.it.uid]?.up ? 1.085 : 0.755) : SURF[s.it.type] ?? topOf(itemParts(s.it, LO)); flip = flipped(s.it, solids); }
      }
      const m = new THREE.Matrix4().compose(V(X(cx), y, Z(cy)), q.setFromAxisAngle(up, -((it.rot || 0) + (flip ? 180 : 0)) * Math.PI / 180), one);
      for (const p of parts) list.push({ mat: p.mat, cast: p.cast, geo: p.geo, m });
      const h = topOf(parts), hung = h > 0.5 && parts.every((p) => p.geo.boundingBox.min.y > 0.25);
      pick(it, hung ? Math.min(...parts.map((p) => p.geo.boundingBox.min.y)) : y, y + h);
      if (def.layer === 1 && !hung) { const b = itemBox(it); shadows.push([X(cx), Z(cy), X(b.w) + 0.3, Z(b.h) + 0.3]); }
      if (/desk|table|counter|pingpong|foosball/.test(it.type) && def.layer === 1) desks.push([X(cx), Z(cy)]);
    }
    if (mode === 'fp' && zone && !outdoor(zone)) {
      const spots = desks.length ? desks.slice(0, 8) : [[X(zone.x + zone.w / 2), Z(zone.y + zone.h / 2)]];
      for (const [x, z] of spots) g.add(cyl(0.006, 0.006, FP_H - 2.2, M('#222'), x, 2.2, z), lathe([[0.03, 0.2], [0.06, 0.17], [0.2, 0]], M('#4f6f68', 0.5, { side: THREE.DoubleSide }), x, 2.02, z), sph(0.05, glow('#ffd9a0', 3), x, 2.06, z));
    }
    return shadows;
  }

  // Egy csoport minden geometriája anyagonként összevonva: kevés rajzolási hívás.
  function join(g, list, shadows) {
    const by = new Map(), out = new THREE.Group();
    const put = (p) => { const k = p.mat.uuid + p.cast; if (!by.has(k)) by.set(k, { mat: p.mat, cast: p.cast, l: [] }); by.get(k).l.push(p.m ? p.geo.clone().applyMatrix4(p.m) : p.geo); };
    if (g.children.length) partsOf(g).forEach(put);
    list.forEach(put);
    for (const { mat, cast, l } of by.values()) {
      const m = new THREE.Mesh(l.length > 1 ? mergeGeometries(l) : l[0].clone(), mat);
      m.castShadow = cast; m.receiveShadow = true; m.matrixAutoUpdate = false; out.add(m);
    }
    if (shadows.length) {
      const m = new THREE.Mesh(mergeGeometries(shadows.map(([x, z, w, d]) => new THREE.PlaneGeometry(w, d).rotateX(-Math.PI / 2).translate(x, 0.016, z))), blobMat());
      m.renderOrder = 1; out.add(m);
    }
    return out;
  }

  const blobMat = () => once('blob', () => {
    const c = document.createElement('canvas'); c.width = c.height = 64;
    const g = c.getContext('2d'); g.filter = 'blur(6px)'; g.fillStyle = '#000'; g.fillRect(11, 11, 42, 42);
    return new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(c), transparent: true, opacity: 0.3, depthWrite: false, color: '#2a1a10' });
  });

  function setLights() {
    const cx = X(area.x + area.w / 2), cz = Z(area.y + area.h / 2), fp = mode === 'fp', e = Math.hypot(X(area.w), Z(area.h)) / 2 + 1.5;
    sun.target.position.set(cx, 0, cz);
    if (fp) sun.position.set(cx - 18, 18, cz - 22); else sun.position.set(cx + 18, 26, cz + 12);
    sun.intensity = fp ? 5 : 3; sun.color.set(fp ? '#ffd7a0' : '#ffdfb4');
    Object.assign(sun.shadow.camera, { left: -e, right: e, top: e, bottom: -e, near: 0.5, far: 75 });
    sun.shadow.camera.updateProjectionMatrix();
    const size = low() ? 2048 : 4096;
    if (sun.shadow.mapSize.x !== size) { sun.shadow.mapSize.set(size, size); sun.shadow.map?.dispose(); sun.shadow.map = null; }
    hemi.intensity = fp ? 0.55 : 0.6;
    scene.environmentIntensity = 0.32;
    r.toneMappingExposure = fp ? 0.88 : 0.82;
    scene.background = fp ? once('sky', sky) : new THREE.Color('#5f8583');
    lamps.forEach((l) => { l.intensity = fp ? 3.4 : 0; l.visible = fp && !low(); });
    lampAt = null;
    Object.assign(cam, fp ? { fov: 66, near: 0.05 } : { fov: 24, near: 1 });
    cam.updateProjectionMatrix();
  }

  // Három lámpa világít belülről, mindig abban a helyiségben, ahol épp vagyok.
  function moveLamps() {
    if (mode !== 'fp' || low()) return;
    const z = zoneAt(S.local.x, S.local.y), k = z ? z.id : 'x' + Math.round(S.local.x / 160);
    if (k === lampAt) return;
    lampAt = k;
    const a = z || { x: S.local.x - 300, y: S.local.y - 30, w: 600, h: 60 }, wide = a.w >= a.h;
    lamps.forEach((l, i) => { const f = (i + 0.5) / 3; l.position.set(X(a.x + a.w * (wide ? f : 0.5)), 2.15, Z(a.y + a.h * (wide ? 0.5 : f))); l.intensity = outdoor(z) ? 0 : 3.4; });
  }

  // ------------------------------------------------ kollégák

  const DIR = { down: 0, right: Math.PI / 2, up: Math.PI, left: -Math.PI / 2 };

  function syncPeople() {
    const seen = new Set();
    const list = [{ ...S.me, ...S.local, isMe: true }, ...[...S.users.values()].filter((u) => u.online && u.id !== S.me.id)];
    for (const u of list) {
      seen.add(u.id);
      let p = people.get(u.id);
      if (!p) {
        const tag = el('div', { class: `v3-tag ${u.isMe ? 'me' : ''}` }, el('span', { class: 'v3-act' }), el('span', { class: 'v3-dot' }), el('span', { class: 'v3-name' }), el('span', { class: 'v3-ico' }));
        if (!u.isMe) tag.addEventListener('mousedown', (e) => { e.stopPropagation(); if (e.button === 0) map.openPopover(u.id); });
        overlay.append(tag);
        const blob = new THREE.Mesh(new THREE.PlaneGeometry(0.62, 0.62).rotateX(-Math.PI / 2), blobMat());
        blob.position.y = 0.018; blob.renderOrder = 2;
        p = { id: u.id, g: new THREE.Group(), tag, blob, x: X(u.x), z: Z(u.y), a: DIR[u.dir] || 0, walk: 0, phase: 0, key: '' };
        p.g.add(blob);
        scene.add(p.g);
        people.set(u.id, p);
      }
      const pose = u.pose === 'sit' ? (['type', 'print', 'phone'].includes(u.act) ? 'type' : 'sit') : u.hold && u.pose !== 'lie' ? 'hold' : 'stand';
      const key = JSON.stringify(u.avatar || null) + pose;
      if (p.key !== key) {
        p.key = key;
        if (p.fig) dispose(p.fig.root);
        p.fig = person(u.avatar, pose);
        p.g.add(p.fig.root);
      }
      p.u = u;
      p.seatType = u.pose ? S.items.find((i) => i.uid === u.seat)?.type : '';
      paintTag(p, u);
    }
    for (const [id, p] of people) if (!seen.has(id)) { dispose(p.g); p.tag.remove(); people.delete(id); }
  }

  function dispose(o) { o.removeFromParent(); o.traverse((m) => m.geometry?.dispose()); }

  function paintTag(p, u) {
    const name = u.name + (u.isMe ? ' (te)' : '');
    const ico = (u.call ? ICONS.phone : '') + (u.mic ? '' : ICONS.micOff) + (!u.isMe && S.conn.get(u.id) === 'failed' ? ICONS.warn : '');
    const act = (u.hold ? map.HOLD_EMOJI[u.hold] || '' : '') + (u.act ? map.ACT_ICON[u.act] || '' : '');
    const key = [name, ico.length, act, u.status].join('|');
    if (p.tagKey === key) return;
    p.tagKey = key;
    p.tag.dataset.status = u.status || 'available';
    p.tag.children[0].textContent = act;
    p.tag.children[2].textContent = name;
    p.tag.children[3].innerHTML = ico;
  }

  // Simított mozgás; igaz, ha még mozog valaki.
  function movePeople(dt) {
    let busy = false;
    for (const p of people.values()) {
      const u = p.u, me = u.isMe, live = me ? S.local : u;
      const tx = X(live.x), tz = Z(live.y - (live.pose ? 4 : 0)), dx = tx - p.x, dz = tz - p.z, d = Math.hypot(dx, dz);
      const k = me || d > 2.5 ? 1 : 1 - Math.exp(-dt * 11);
      p.x += dx * k; p.z += dz * k;
      const moving = !live.pose && (me ? !!live.moving : d > 0.02);
      let ta = me && live.heading != null && !live.pose ? live.heading : DIR[live.dir] || 0;
      if (!me && moving && d > 0.05) ta = Math.atan2(dx, dz);
      let da = ta - p.a; da = Math.atan2(Math.sin(da), Math.cos(da));
      p.a += da * (1 - Math.exp(-dt * 14));
      p.walk += ((moving ? 1 : 0) - p.walk) * (1 - Math.exp(-dt * 12));
      if (moving) p.phase += dt * 9.5;
      const lie = live.pose === 'lie', on = live.pose === 'on', dance = live.act === 'dance' && !low();
      const sw = Math.sin(p.phase) * p.walk, f = p.fig.parts;
      if (!live.pose || on) {
        f.legL.rotation.x = sw * 0.55; f.legR.rotation.x = -sw * 0.55; f.armL.rotation.x = -sw * 0.5;
        f.armR.rotation.x = live.hold ? 0 : sw * 0.5;
        if (dance) { p.phase += dt * 7; f.armL.rotation.z = -1.4 - Math.sin(p.phase) * 0.6; f.armR.rotation.z = 1.4 + Math.cos(p.phase) * 0.6; } else { f.armL.rotation.z = f.armR.rotation.z = 0; }
      }
      p.fig.root.position.y = lie ? 0.62 + (SEAT_Y[p.seatType] || 0) : (live.pose === 'sit' ? -0.05 + (SEAT_Y[p.seatType] || 0) : Math.abs(Math.sin(p.phase)) * 0.025 * p.walk) + (on ? (p.seatType === 'treadmill' ? 0.15 : 0.02) : 0) + (dance ? Math.abs(Math.sin(p.phase)) * 0.05 : 0);
      p.fig.root.rotation.x = lie ? -Math.PI / 2 : 0;
      p.fig.root.position.z = lie ? 0.8 : 0;
      p.g.position.set(p.x, 0, p.z);
      p.g.rotation.y = p.a;
      p.blob.visible = !live.pose;
      p.g.visible = !(me && mode === 'fp');
      if (moving || dance || d > 0.004 || Math.abs(da) > 0.01 || p.walk > 0.01) busy = true;
    }
    return busy;
  }

  // ------------------------------------------------ kamera

  function fitDistance() {
    const hw = X(area.w) / 2 + 0.4, hd = Z(area.h) / 2 + 0.4, dir = isoDir(), t = Math.tan(cam.fov * Math.PI / 360);
    const right = V(Math.cos(yaw), 0, -Math.sin(yaw)), up = V().crossVectors(dir, right);
    let need = 4;
    for (const [sx, sz, h] of [[-1, -1, HI], [1, -1, HI], [-1, 1, HI], [1, 1, LO], [-1, 1, 0], [1, 1, 0], [-1, -1, 0], [1, -1, 0]]) {
      const p = V(sx * hw, h - 0.5, sz * hd), f = p.dot(dir);
      need = Math.max(need, f + Math.abs(p.dot(right)) / (t * cam.aspect * 0.97), f + Math.abs(p.dot(up)) / (t * 0.9));
    }
    return need;
  }
  const isoDir = () => V(Math.cos(pitch) * Math.sin(yaw), Math.sin(pitch), Math.cos(pitch) * Math.cos(yaw));

  function placeCamera(dt) {
    const me = people.get(S.me.id);
    if (!me) return false;
    if (mode === 'fp') {
      const h = S.local.pose ? EYE_SIT : EYE + Math.abs(Math.sin(me.phase)) * 0.018 * me.walk;
      eye.set(me.x, eye.y + (h - eye.y) * (1 - Math.exp(-dt * 12)), me.z);
      cam.position.copy(eye);
      cam.rotation.set(fpPitch, fpYaw, 0, 'YXZ');
      return Math.abs(h - eye.y) > 0.003;
    }
    const f = Math.min(1, (zoom - 1) * 0.9), want = V(X(area.x + area.w / 2) * (1 - f) + me.x * f, 0.5, Z(area.y + area.h / 2) * (1 - f) + me.z * f);
    const left = want.distanceTo(target);
    target.lerp(want, !Number.isFinite(target.x) || left > 14 ? 1 : 1 - Math.exp(-dt * 8));
    cam.position.copy(target).addScaledVector(isoDir(), fitDistance() / zoom);
    cam.lookAt(target);
    return left > 0.01 && f > 0;
  }

  // ------------------------------------------------ feliratok és felugró dobozok

  const tmp = V(0, 0, 0);
  function project(x, y, z) {
    tmp.set(x, y, z).project(cam);
    return { x: (tmp.x + 1) / 2 * W, y: (1 - tmp.y) / 2 * H, ok: tmp.z < 1 && Math.abs(tmp.x) < 1.1 && Math.abs(tmp.y) < 1.1 };
  }
  function layoutTags() {
    for (const p of people.values()) {
      const s = project(p.x, (p.u.pose === 'lie' ? 0.9 : p.fig.headY + 0.1) + p.fig.root.position.y, p.z);
      const show = s.ok && !(p.u.isMe && mode === 'fp') && (mode === 'iso' || !blocked(cam.position, V(p.x, 1.4, p.z)));
      p.tag.style.display = show ? '' : 'none';
      if (show) p.tag.style.transform = `translate(${s.x.toFixed(1)}px, ${s.y.toFixed(1)}px) translate(-50%, -100%)`;
    }
    const n = S.local.pose ? null : map.nearest();
    const k = n && picks.find((p) => p.it.uid === n.uid);
    const s = k && project((k.x0 + k.x1) / 2, k.y1 + 0.12, (k.z0 + k.z1) / 2);
    nearTag.classList.toggle('hidden', !s?.ok);
    if (s?.ok) nearTag.style.transform = `translate(${s.x.toFixed(1)}px, ${s.y.toFixed(1)}px) translate(-50%, -100%)`;
  }

  // ------------------------------------------------ kijelölés egérrel

  const ray = new THREE.Raycaster();
  function hitBox(o, d, b) {
    let t0 = 0, t1 = 1e9;
    for (const [p, v, lo, hi] of [[o.x, d.x, b.x0, b.x1], [o.y, d.y, b.y0, b.y1], [o.z, d.z, b.z0, b.z1]]) {
      if (Math.abs(v) < 1e-6) { if (p < lo || p > hi) return null; continue; }
      let a = (lo - p) / v, c = (hi - p) / v;
      if (a > c) [a, c] = [c, a];
      t0 = Math.max(t0, a); t1 = Math.min(t1, c);
      if (t0 > t1) return null;
    }
    return t0;
  }
  function blocked(from, to) {
    const d = V().subVectors(to, from), L = d.length(); d.divideScalar(L);
    return blockers.some((b) => { const t = hitBox(from, d, b); return t != null && t < L - 0.1; });
  }
  /** Mi van az egér alatt: { user } | { item } | { floor } | null */
  function hit(e) {
    const q = canvas.getBoundingClientRect();
    ray.setFromCamera(new THREE.Vector2((e.clientX - q.left) / q.width * 2 - 1, 1 - (e.clientY - q.top) / q.height * 2), cam);
    const { origin: o, direction: d } = ray.ray;
    let best = null, bt = 1e9;
    const test = (b, res) => { const t = hitBox(o, d, b); if (t != null && t < bt) { bt = t; best = res; } };
    for (const p of people.values()) if (!p.u.isMe) test({ x0: p.x - 0.25, x1: p.x + 0.25, z0: p.z - 0.25, z1: p.z + 0.25, y0: 0, y1: 1.65 }, { user: p.id });
    for (const p of picks) test(p, { item: p.it });
    if (mode === 'fp') for (const b of blockers) test(b, { wall: true });
    if (!best && d.y < 0) { const t = -o.y / d.y; return { floor: { x: (o.x + d.x * t) / U, y: (o.z + d.z * t) / U } }; }
    return best?.wall ? null : best;
  }

  let drag = null;
  canvas.addEventListener('mousedown', (e) => {
    if (e.button !== 0) return;
    map.closePopover();
    drag = { x: e.clientX, y: e.clientY, moved: false, ev: e };
  });
  const onMove = (e) => {
    if (!drag) {
      if (running && e.target === canvas) { const h = hit(e); canvas.style.cursor = h?.user || h?.item ? 'pointer' : ''; }
      return;
    }
    const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
    if (!drag.moved && Math.hypot(dx, dy) < 5) return;
    drag.moved = true;
    drag.x = e.clientX; drag.y = e.clientY;
    if (mode === 'fp') look(dx * 0.0042, dy * 0.0036);
    else { yaw = Math.max(0.06, Math.min(1.25, yaw - dx * 0.005)); pitch = Math.max(0.45, Math.min(1.25, pitch + dy * 0.004)); invalidate(); }
  };
  const onUp = (e) => {
    const g = drag; drag = null;
    if (!g) return;
    if (g.moved) { if (mode === 'fp') cb.onLook(facing()); return; }
    const h = hit(g.ev);
    if (h?.user) map.openPopover(h.user);
    else if (h?.item) map.clickItem(h.item);
    else if (h?.floor) map.clickFloor(h.floor);
  };
  window.addEventListener('mousemove', onMove);
  window.addEventListener('mouseup', onUp);
  canvas.addEventListener('wheel', (e) => {
    e.preventDefault();
    if (mode === 'fp') return;
    zoom = Math.max(1, Math.min(7, zoom * Math.exp(-e.deltaY * 0.0022)));
    localStorage.setItem('ng.zoom', zoom.toFixed(2));
    invalidate();
  }, { passive: false });
  canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); cb.onLost(); });

  function look(dx, dy) {
    fpYaw += dx;
    fpPitch = Math.max(-1.1, Math.min(0.9, fpPitch + dy));
    invalidate();
  }
  const facing = () => { const a = Math.atan2(-Math.sin(fpYaw), Math.cos(fpYaw)); return Math.abs(a) < Math.PI / 4 ? 'up' : Math.abs(a) > Math.PI * 3 / 4 ? 'down' : a > 0 ? 'right' : 'left'; };

  // ------------------------------------------------ rajzolás

  let slow = 0, frames = 0;
  function frame(t) {
    raf = 0;
    if (!running) return;
    const gap = t - lastT, dt = Math.min(0.05, Math.max(0.001, gap / 1000));
    lastT = t;
    if (dirty.size) rebuild();
    moveLamps();
    const a = movePeople(dt), b = placeCamera(dt);
    r.render(scene, cam);
    layoutTags();
    // ha a gép nem bírja, kisebb felbontással rajzolunk tovább
    if (a && gap < 400) {
      frames++; if (gap > 26) slow++;
      if (frames >= 40) { if (slow > 24 && ratio > 0.75) { ratio = Math.max(0.75, ratio * 0.8); resize(); } frames = slow = 0; }
    }
    if (a || b) loop();
  }
  function loop() { if (running && !raf) raf = requestAnimationFrame(frame); }
  function invalidate() {
    if (!raf) lastT = performance.now() - 16;
    loop();
  }
  function resize() {
    const q = root.getBoundingClientRect();
    W = Math.max(1, q.width); H = Math.max(1, q.height);
    r.setPixelRatio(low() ? Math.min(1, ratio) : ratio);
    r.setSize(W, H, false);
    cam.aspect = W / H;
    cam.updateProjectionMatrix();
    invalidate();
  }
  const ro = new ResizeObserver(() => running && resize());
  ro.observe(root);
  // a növények lassan szomjaznak, a naptár átfordul: időnként frissítjük
  setInterval(() => { if (running && !document.hidden) { dirty.add('all'); invalidate(); } }, 600000);

  return {
    get mode() { return mode; },
    get running() { return running; },
    stats: () => ({ calls: r.info.render.calls, triangles: r.info.render.triangles, ratio, frame: r.info.render.frame, geometries: r.info.memory.geometries, textures: r.info.memory.textures }),
    renderOnce: () => frame(performance.now()),
    hit,
    screenOf: (x, y, h = 0) => project(X(x), h, Z(y)),
    start(m) {
      if (running && m === mode) return;
      const first = !running;
      if (first || m !== mode) dirty.add('all');
      mode = m; running = true;
      measure();
      if (m === 'fp') { fpYaw = Math.PI + (S.local.heading ?? DIR[S.local.dir] ?? 0); fpPitch = -0.06; eye.y = S.local.pose ? EYE_SIT : EYE; }
      canvas.classList.remove('hidden'); overlay.classList.remove('hidden');
      syncPeople(); setLights(); resize();
    },
    stop() {
      running = false;
      cancelAnimationFrame(raf); raf = 0; drag = null;
      canvas.classList.add('hidden'); overlay.classList.add('hidden');
    },
    itemsChanged(it) {
      const t = it && CATALOG[it.type];
      dirty.add(!t ? 'all' : t.door ? 'doors' : WALL.includes(it.type) ? 'walls' : chunkOf(it));
      invalidate();
    },
    peopleChanged() { syncPeople(); invalidate(); },
    settingsChanged() { if (running) { setLights(); r.shadowMap.needsUpdate = true; resize(); } },
    invalidate,
    /** A lenyomott irányok világ-iránya; az oldalra nyilak belső nézetben fordulnak. */
    move(held, dt) {
      if (mode === 'fp') {
        const turn = (held.includes('turnL') ? 1 : 0) - (held.includes('turnR') ? 1 : 0);
        if (turn) look(turn * dt * 2.1, 0);
      }
      const f = (held.includes('up') ? 1 : 0) - (held.includes('down') ? 1 : 0), s = (held.includes('right') ? 1 : 0) - (held.includes('left') ? 1 : 0);
      if (!f && !s) return null;
      const a = mode === 'fp' ? fpYaw : yaw, L = Math.hypot(f, s);
      return { x: (-Math.sin(a) * f + Math.cos(a) * s) / L, y: (-Math.cos(a) * f - Math.sin(a) * s) / L };
    },
    facing,
    openBox(node, x, y) {
      overlay.append(node);
      const p = project(X(x), 1, Z(y)), w = node.offsetWidth, h = node.offsetHeight;
      const px = p.ok ? p.x : W / 2 - w / 2, py = p.ok ? p.y - 20 : H / 2 - h / 2;
      node.style.transform = `translate(${Math.max(8, Math.min(W - w - 8, px))}px, ${Math.max(8, Math.min(H - h - 8, py))}px)`;
    },
    speaking(id, on) { people.get(id)?.tag.classList.toggle('speaking', on); },
    emote(id, emoji, ms) {
      const p = people.get(id);
      if (!p) return;
      const e = el('span', { class: 'av-emote' }, emoji);
      p.tag.append(e); setTimeout(() => e.remove(), ms);
    },
    shake(id) { const t = people.get(id)?.tag; if (!t) return; t.classList.remove('poked'); void t.offsetWidth; t.classList.add('poked'); setTimeout(() => t.classList.remove('poked'), 900); },
    fxAt(x, y, node, ms) {
      if (mode === 'fp' && blocked(cam.position, V(X(x), 0.9, Z(y)))) return;
      const p = project(X(x), 0.9, Z(y));
      if (!p.ok) return;
      node.style.left = p.x + 'px'; node.style.top = p.y + 'px';
      overlay.append(node); setTimeout(() => node.remove(), ms);
    },
  };

  function sky() {
    const c = document.createElement('canvas'); c.width = 2048; c.height = 1024;
    const g = c.getContext('2d'), b = g.createLinearGradient(0, 0, 0, 1024);
    [[0, '#7db4dc'], [0.42, '#cfe4ee'], [0.5, '#f7ead2'], [0.505, '#a7bf8c'], [1, '#8fb070']].forEach(([p, q]) => b.addColorStop(p, q));
    g.fillStyle = b; g.fillRect(0, 0, 2048, 1024);
    ['#a9c3b4', '#8fb094', '#74996f'].forEach((q, k) => { g.fillStyle = q; g.beginPath(); g.moveTo(0, 540); for (let x = 0; x <= 2048; x += 8) g.lineTo(x, 488 + k * 9 - 16 * Math.sin(x / (120 - k * 27) + k * 2) - 7 * Math.sin(x / 31 + k)); g.lineTo(2048, 540); g.fill(); });
    const t = new THREE.CanvasTexture(c); t.mapping = THREE.EquirectangularReflectionMapping; t.colorSpace = THREE.SRGBColorSpace;
    return t;
  }
}
