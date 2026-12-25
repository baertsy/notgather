// Nézetváltó: 2D térkép, 3D felülnézet, belső (first person) nézet.
// A 3D motor csak az első bekapcsoláskor töltődik le. Egyelőre a „Közös iroda” szobában
// működik: máshol (és szerkesztés közben) magától a 2D térkép látszik.

import { S } from './store.js';
import { el, toast } from './util.js';
import * as map from './map.js';

const ROOM = /közös iroda/i;
const MODES = [['2d', '2D', 'Térkép'], ['iso', '3D', '3D felülnézet: húzással forgatható, görgővel nagyítható'], ['fp', 'Belső nézet', 'Belső nézet: húzással nézel körül, W/S előre-hátra, A/D oldalra, ← → fordulás']];
let want = localStorage.getItem('ng.view') || '2d';
let root, box, note, engine = null, loading = null;

export function initView(container) {
  root = container;
  note = el('span', { class: 'view-note' });
  box = el('div', { class: 'view-switch' }, note, el('div', { class: 'view-btns' }, MODES.map(([k, label, title]) => el('button', { type: 'button', 'data-k': k, title: title + ' (V: váltás)', onclick: (e) => { e.currentTarget.blur(); set(k); } }, label))));
  root.append(box);
  if (!MODES.some(([k]) => k === want)) want = '2d';
  map.setView(api);
  update();
}

export function set(k) {
  want = k;
  localStorage.setItem('ng.view', k);
  map.closePopover();
  update();
}
export const cycle = () => set(MODES[(MODES.findIndex(([k]) => k === want) + 1) % MODES.length][0]);

// A 3D-s szoba, amiben épp vagyok. Az ajtóban állva még nem váltunk vissza.
function room() {
  const { x, y } = S.local, cur = engine?.running ? engine.zoneNow() : null;
  return S.zones.find((z) => {
    if (!ROOM.test(z.name)) return false;
    const m = cur?.id === z.id ? 24 : 0;
    return x >= z.x - m && x <= z.x + z.w + m && y >= z.y - m && y <= z.y + z.h + m;
  }) || null;
}

function update() {
  if (!box) return;
  const z = want !== '2d' && !map.isEditing() ? room() : null;
  for (const b of box.querySelectorAll('button')) b.classList.toggle('active', b.dataset.k === want);
  note.textContent = want === '2d' || z || map.isEditing() ? '' : 'A 3D egyelőre csak a Közös irodában működik';
  if (z && !engine) { load(); return; }
  const on = !!(z && engine);
  if (on) engine.start(z, want); else if (engine?.running) engine.stop();
  if (root.classList.contains('v3d') !== on) { map.closePopover(); root.classList.toggle('v3d', on); map.releaseKeys(); }
}

function load() {
  if (loading) return;
  note.textContent = '3D betöltése…';
  loading = import('./3d/scene.js').then(({ createScene }) => {
    engine = createScene(root, {
      onLook: (dir) => map.lookTo(dir),
      onLost: () => { fail(); },
    });
    update();
  }).catch((e) => { console.error(e); fail(); }).finally(() => { loading = null; });
}

function fail() {
  engine?.stop();
  set('2d');
  toast('A 3D nézet nem indult el ezen a gépen, ezért a 2D térkép maradt.', { type: 'error' });
}

const on = () => !!engine?.running;
// Amit a térkép (map.js) hív.
const api = {
  get active() { return on(); },
  get fp() { return on() && engine.mode === 'fp'; },
  get engine() { return engine; },
  cycle,
  zonesChanged: update,
  moved() { if (want !== '2d') update(); if (on()) engine.invalidate(); },
  itemsChanged() { if (on()) engine.itemsChanged(); },
  peopleChanged() { if (on()) engine.peopleChanged(); },
  settingsChanged() { if (on()) engine.settingsChanged(); },
  move: (held, dt) => engine.move(held, dt),
  facing: () => engine.facing(),
  openBox: (n, x, y) => engine.openBox(n, x, y),
  speaking(id, v) { if (on()) engine.speaking(id, v); },
  emote(id, e) { if (on()) engine.emote(id, e, 2600); },
  shake(id) { if (on()) engine.shake(id); },
  fxAt(x, y, n, ms) { if (on()) engine.fxAt(x, y, n, ms); },
};
export { api as view };
