// Liste de courses partagée : data/courses.json dans le dépôt (si jeton), sinon sur l'appareil.
// Chaque action est une « opération » rejouée sur la dernière version du fichier,
// pour que deux personnes puissent cocher/ajouter en même temps sans s'écraser.

import { getConfig, ghGetFile, ghPutFile, b64FromUtf8 } from './store.js';

const PATH = 'data/courses.json';
const LS_LIST = 'recettes.courses';
const LS_OPS = 'recettes.courses.ops';

export const AISLES = [
  ['Fruits & légumes', '🥕', /(?<![a-zà-ÿœ])(aubergine|courgette|carotte|poivron|tomate|oignon|[ée]chalote|ail\b|gousse|pomme(?! de terre)|poire|banane|citron|orange|fraise|framboise|myrtille|fruit|l[ée]gume|salade|laitue|roquette|[ée]pinard|brocoli|chou|champignon|patate douce|pomme de terre|patate|poireau|concombre|avocat|herbe|persil|basilic|coriandre|menthe|ciboulette|thym|romarin|gingembre|radis|betterave|haricot vert|petits? pois|courge|potiron|butternut|fenouil|c[ée]leri|asperge|mangue|ananas|kiwi|raisin|cerise|abricot|p[êe]che|melon|past[èe]que)/i],
  ['Viandes & poissons', '🥩', /(?<![a-zà-ÿœ])(poulet|dinde|b(oe|œ)uf|veau|porc|agneau|canard|jambon|lardon|bacon|saucisse|chipolata|merguez|steak|viande|hach[ée]|filet|aiguillette|escalope|poisson|saumon|thon|cabillaud|crevette|moule|colin|truite|sardine|chorizo|brochette)/i],
  ['Crèmerie & œufs', '🧀', /(?<![a-zà-ÿœ])((oe|œ)ufs?|lait(?! de coco)|beurre|cr[èe]me|yaourt|fromage|parmesan|mozzarella|feta|ch[èe]vre|emmental|gruy[èe]re|ricotta|mascarpone|skyr|fromage blanc)/i],
  ['Boulangerie', '🥖', /(?<![a-zà-ÿœ])(pain|baguette|brioche|tortilla|wrap|p[âa]te feuillet[ée]e|p[âa]te bris[ée]e|p[âa]te sabl[ée]e)/i],
  ['Épices & condiments', '🧂', /(?<![a-zà-ÿœ])(sel|poivre|[ée]pice|paprika|cumin|curry|curcuma|cannelle|muscade|piment|herbes de provence|moutarde|vinaigre|sauce|ketchup|mayonnaise|soja|bouillon|ar[ôo]me|vanille|levure)/i],
  ['Épicerie', '🥫', /(?<![a-zà-ÿœ])(riz|p[âa]tes|quinoa|semoule|boulgour|lentille|pois chiche|haricot|farine|sucre|miel|huile|lait de coco|conserve|chia|graine|amande|noisette|noix|cacahu[èe]te|flocon|avoine|chocolat|cacao|biscuit|c[ée]r[ée]ale|maïs|olive|tomate concass[ée]e|coulis|confiture)/i],
  ['Surgelés', '🧊', /(?<![a-zà-ÿœ])(surgel[ée]|glace|glaçon)/i],
  ['Boissons', '🥤', /(?<![a-zà-ÿœ])(eau|jus|vin|bi[èe]re|soda|caf[ée]|th[ée]|sirop)/i],
];
export const OTHER = ['Autres', '🛒'];

export function aisleOf(text) {
  // on regarde d'abord le nom de l'ingrédient (après la quantité)
  const name = String(text).replace(/^[\d.,/½¼¾⅓⅔\s]+(g|kg|ml|cl|l|c\.?\s*à\s*(soupe|café)|cuill[eè]res?|pinc[ée]es?|tranches?|bo[iî]tes?|sachets?)?\s*(de|d['’])?\s*/i, '');
  for (const [label, , re] of AISLES) if (re.test(name)) return label;
  return OTHER[0];
}

let list = load(LS_LIST, []);
let ops = load(LS_OPS, []);
const listeners = new Set();
export const shopState = { syncing: false, error: null };

function load(k, d) { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } }
function persist(fromRemote = false) {
  localStorage.setItem(LS_LIST, JSON.stringify(list));
  localStorage.setItem(LS_OPS, JSON.stringify(ops));
  listeners.forEach((fn) => fn(fromRemote));
}
export const onShopChange = (fn) => (listeners.add(fn), () => listeners.delete(fn));
export const items = () => list;
export const remaining = () => list.filter((i) => !i.done).length;

function apply(arr, op) {
  const a = arr.slice();
  if (op.t === 'add') { for (const it of op.items) if (!a.some((x) => x.id === it.id)) a.push(it); }
  if (op.t === 'toggle') { const it = a.find((x) => x.id === op.id); if (it) Object.assign(it, { done: op.done }); }
  if (op.t === 'remove') return a.filter((x) => !op.ids.includes(x.id));
  if (op.t === 'clear') return [];
  return a.map((x) => ({ ...x }));
}
function act(op) {
  list = apply(list.map((x) => ({ ...x })), op);
  ops.push(op);
  persist();
  scheduleFlush();
}

const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
export function addItems(lines, meta = {}) {
  const its = lines.map((text) => ({ id: uid(), text, aisle: aisleOf(text), done: false, ...meta, at: new Date().toISOString() }));
  if (its.length) act({ t: 'add', items: its });
  return its.length;
}
export const toggle = (id, done) => act({ t: 'toggle', id, done });
export const removeIds = (ids) => ids.length && act({ t: 'remove', ids });
export const clearAll = () => act({ t: 'clear' });

// ---------- Synchronisation ----------
let timer;
function scheduleFlush() { clearTimeout(timer); timer = setTimeout(flush, 600); }

export async function refreshShop() {
  if (!getConfig().token) return;
  try {
    const f = await ghGetFile(PATH);
    const remote = f.text ? JSON.parse(f.text) : [];
    list = ops.reduce(apply, remote.map((x) => ({ ...x })));
    shopState.error = null;
    persist(true);
    if (ops.length) scheduleFlush();
  } catch (e) { shopState.error = e.message; listeners.forEach((fn) => fn()); }
}

async function flush(attempt = 0) {
  if (!getConfig().token || !ops.length || shopState.syncing) return;
  shopState.syncing = true;
  const sending = ops.slice();
  try {
    const f = await ghGetFile(PATH);
    const remote = f.text ? JSON.parse(f.text) : [];
    const next = sending.reduce(apply, remote.map((x) => ({ ...x })));
    await ghPutFile(PATH, b64FromUtf8(JSON.stringify(next, null, 1) + '\n'), `Courses : ${next.filter((i) => !i.done).length} article(s) à acheter`, f.sha);
    ops = ops.slice(sending.length);
    list = ops.reduce(apply, next.map((x) => ({ ...x })));
    shopState.error = null;
    persist(true);
  } catch (e) {
    shopState.error = e.message;
    if (e.status === 409 && attempt < 3) { shopState.syncing = false; return setTimeout(() => flush(attempt + 1), 800); }
  } finally {
    shopState.syncing = false;
  }
  if (ops.length) scheduleFlush();
}

export function shareText() {
  const groups = groupByAisle(list.filter((i) => !i.done));
  return groups.map(([label, its]) => `${label}\n${its.map((i) => `• ${i.text}`).join('\n')}`).join('\n\n');
}
export function groupByAisle(arr) {
  const order = [...AISLES.map((a) => a[0]), OTHER[0]];
  const map = new Map();
  for (const i of arr) {
    const k = order.includes(i.aisle) ? i.aisle : OTHER[0];
    if (!map.has(k)) map.set(k, []);
    map.get(k).push(i);
  }
  return order.filter((k) => map.has(k)).map((k) => [k, map.get(k)]);
}
export const aisleEmoji = (label) => (AISLES.find((a) => a[0] === label) || OTHER)[1];
