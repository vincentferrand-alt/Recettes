// Planning de la semaine, partagé comme la liste de courses : data/planning.json dans le dépôt
// (si jeton), sinon sur l'appareil. Les actions sont des opérations rejouées sur la dernière version.

import { getConfig, ghGetFile, ghPutFile, b64FromUtf8 } from './store.js';
import { parseLine, norm } from './nutrition.js';
import { scaleLine } from './importers.js';

const PATH = 'data/planning.json';
const LS_LIST = 'recettes.planning';
const LS_OPS = 'recettes.planning.ops';

export const MEALS = ['Petit-déj', 'Midi', 'Soir', 'Snack'];

let list = load(LS_LIST, []);
let ops = load(LS_OPS, []);
const listeners = new Set();
export const planState = { syncing: false, error: null };

function load(k, d) { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } }
function persist(fromRemote = false) {
  localStorage.setItem(LS_LIST, JSON.stringify(list));
  localStorage.setItem(LS_OPS, JSON.stringify(ops));
  listeners.forEach((fn) => fn(fromRemote));
}
export const onPlanChange = (fn) => (listeners.add(fn), () => listeners.delete(fn));
export const entries = () => list;

function apply(arr, op) {
  let a = arr.map((x) => ({ ...x }));
  if (op.t === 'add') { for (const it of op.items) if (!a.some((x) => x.id === it.id)) a.push(it); }
  if (op.t === 'update') { const it = a.find((x) => x.id === op.id); if (it) Object.assign(it, op.set); }
  if (op.t === 'remove') a = a.filter((x) => !op.ids.includes(x.id));
  if (op.t === 'prune') a = a.filter((x) => x.date >= op.before);
  return a;
}
function act(op) {
  list = apply(list, op);
  ops.push(op);
  persist();
  scheduleFlush();
}

const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
export function plan({ date, meal, recipeId, title, servings, by }) {
  const it = { id: uid(), date, meal, recipeId, title, servings: servings || null, by: by || undefined, at: new Date().toISOString() };
  act({ t: 'add', items: [it] });
  return it;
}
export const update = (id, set) => act({ t: 'update', id, set });
export const remove = (ids) => ids.length && act({ t: 'remove', ids });

// ---------- Dates ----------
export const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
export function fromIso(s) { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); }
export function monday(offsetWeeks = 0, from = new Date()) {
  const d = new Date(from.getFullYear(), from.getMonth(), from.getDate());
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7) + offsetWeeks * 7);
  return d;
}
export function weekDays(offsetWeeks = 0) {
  const m = monday(offsetWeeks);
  return Array.from({ length: 7 }, (_, i) => { const d = new Date(m); d.setDate(m.getDate() + i); return d; });
}
export function inRange(from, to) {
  return list.filter((e) => e.date >= from && e.date <= to)
    .sort((a, b) => a.date.localeCompare(b.date) || MEALS.indexOf(a.meal) - MEALS.indexOf(b.meal));
}

// ---------- Courses de la semaine : quantités additionnées ----------
const UNIT_LABEL = { soupe: 'c. à soupe', cafe: 'c. à café', pincee: 'pincée', verre: 'verre', tasse: 'tasse', bol: 'bol', sachet: 'sachet', tranche: 'tranche', gousse: 'gousse', poignee: 'poignée', boite: 'boîte', brin: 'brin', botte: 'botte', tete: 'tête' };
const nice = (v) => {
  const r = Math.round(v * 100) / 100;
  return String(Number.isInteger(r) ? r : r.toFixed(r < 10 ? 2 : 1).replace(/\.?0+$/, '')).replace('.', ',');
};
const singular = (s) => s.split(' ').map((w) => (w.length > 3 ? w.replace(/(s|x)$/, '') : w)).join(' ');

// lines : [{ line, recipe }] → [{ text, recipes:[…] }]
export function mergeLines(lines) {
  const map = new Map();
  for (const { line, recipe } of lines) {
    const p = parseLine(line);
    let kind = p.unit, qty = p.qty;
    if (kind === 'kg') { kind = 'g'; qty *= 1000; }
    if (kind === 'mg') { kind = 'g'; qty /= 1000; }
    if (kind === 'l' || kind === 'dl' || kind === 'cl') { qty *= { l: 1000, dl: 100, cl: 10 }[kind]; kind = 'ml'; }
    const name = p.name || line;
    const key = `${qty == null ? 'x' : kind || 'u'}|${singular(norm(name))}`;
    const cur = map.get(key);
    if (cur) {
      if (qty != null) cur.qty += qty;
      if (!cur.recipes.includes(recipe)) cur.recipes.push(recipe);
      cur.count++;
    } else map.set(key, { kind, qty, name, raw: line, recipes: [recipe], count: 1 });
  }
  return [...map.values()].map((e) => {
    let text;
    if (e.qty == null) text = e.raw;
    else if (e.count === 1) text = e.raw;
    else if (e.kind === 'g') text = e.qty >= 1000 ? `${nice(e.qty / 1000)} kg ${e.name}` : `${nice(e.qty)} g ${e.name}`;
    else if (e.kind === 'ml') text = e.qty >= 1000 ? `${nice(e.qty / 1000)} l ${e.name}` : e.qty >= 100 ? `${nice(e.qty / 10)} cl ${e.name}` : `${nice(e.qty)} ml ${e.name}`;
    else if (e.kind) text = `${nice(e.qty)} ${UNIT_LABEL[e.kind] || e.kind} ${/^[aeiouyhéèêâàîôœ]/i.test(e.name) ? 'd’' : 'de '}${e.name}`;
    else text = `${nice(e.qty)} ${e.name}`;
    return { text, recipes: e.recipes };
  });
}

// Lignes d'ingrédients de chaque repas planifié, à la bonne échelle de portions
export function linesFor(planEntries, getRecipe) {
  const out = [];
  for (const e of planEntries) {
    const r = getRecipe(e.recipeId);
    if (!r) continue;
    const base = parseInt(r.servings, 10) || 0;
    const f = base && e.servings ? e.servings / base : 1;
    for (const l of r.ingredients || []) if (!l.startsWith('## ')) out.push({ line: scaleLine(l, f), recipe: r.title });
  }
  return out;
}

// ---------- Synchronisation ----------
let timer;
function scheduleFlush() { clearTimeout(timer); timer = setTimeout(flush, 600); }

export async function refreshPlan() {
  if (!getConfig().token) return;
  try {
    const f = await ghGetFile(PATH);
    const remote = f.text ? JSON.parse(f.text) : [];
    list = ops.reduce(apply, remote);
    planState.error = null;
    persist(true);
    if (ops.length) scheduleFlush();
  } catch (e) { planState.error = e.message; }
}

async function flush(attempt = 0) {
  if (!getConfig().token || !ops.length || planState.syncing) return;
  planState.syncing = true;
  const sending = ops.slice();
  try {
    const f = await ghGetFile(PATH);
    const remote = f.text ? JSON.parse(f.text) : [];
    // on garde 8 semaines d'historique au maximum
    const keep = iso(monday(-8));
    const next = [...sending, { t: 'prune', before: keep }].reduce(apply, remote);
    await ghPutFile(PATH, b64FromUtf8(JSON.stringify(next, null, 1) + '\n'), `Planning : ${next.length} repas prévu(s)`, f.sha);
    ops = ops.slice(sending.length);
    list = ops.reduce(apply, next);
    planState.error = null;
    persist(true);
  } catch (e) {
    planState.error = e.message;
    if (e.status === 409 && attempt < 3) { planState.syncing = false; return setTimeout(() => flush(attempt + 1), 800); }
  } finally {
    planState.syncing = false;
  }
  if (ops.length) scheduleFlush();
}
