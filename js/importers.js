// Import de recettes depuis des formats standards :
//  - schema.org/Recipe (JSON-LD), utilisé par presque tous les sites de recettes
//  - Paprika (.paprikarecipes / .paprikarecipe)
//  - Mealie (export JSON), Tandoor et autres exports proches de schema.org
//  - le format JSON de cette appli (export / sauvegarde)
//  - texte libre copié-collé

import { unzip, gunzip } from './zip.js';

export const KNOWN_TAGS = [
  'Petit-déj', 'Entrée', 'Repas', 'Accompagnement', 'Dessert', 'Snack', 'Apéro', 'Boisson',
  'Light', 'Légumes', 'Végétarien', 'Airfryer', 'Rapide', 'Batch cooking', 'Four', 'Sans gluten',
];

const TAG_RULES = [
  [/petit[- ]?d[ée]j|breakfast|brunch/i, 'Petit-déj'],
  [/entr[ée]e|starter|appetizer/i, 'Entrée'],
  [/plat|main|d[îi]ner|d[ée]jeuner|lunch|dinner|repas/i, 'Repas'],
  [/accompagnement|side/i, 'Accompagnement'],
  [/dessert|g[aâ]teau|cake|tarte sucr/i, 'Dessert'],
  [/go[ûu]ter|snack|en-cas/i, 'Snack'],
  [/ap[ée]ro|ap[ée]ritif/i, 'Apéro'],
  [/boisson|drink|smoothie|cocktail/i, 'Boisson'],
  [/light|l[ée]ger|healthy|minceur|low[- ]?cal/i, 'Light'],
  [/l[ée]gume|vegetable|veggie/i, 'Légumes'],
  [/v[ée]g[ée]tarien|vegetarian|vegan|v[ée]gan/i, 'Végétarien'],
  [/air ?fryer|friteuse [àa] air|cookeo|ninja/i, 'Airfryer'],
  [/rapide|quick|express|easy/i, 'Rapide'],
  [/batch/i, 'Batch cooking'],
  [/sans gluten|gluten[- ]free/i, 'Sans gluten'],
];

export function normalizeTag(t) {
  const s = String(t || '').trim();
  if (!s) return null;
  for (const [re, tag] of TAG_RULES) if (re.test(s)) return tag;
  return s.charAt(0).toUpperCase() + s.slice(1);
}
export function guessTags(recipe) {
  const text = `${recipe.title} ${(recipe.ingredients || []).join(' ')} ${(recipe.steps || []).join(' ')}`;
  const tags = new Set(recipe.tags || []);
  if (/air ?fryer|friteuse [àa] air/i.test(text)) tags.add('Airfryer');
  return [...tags];
}

const clean = (s) => String(s ?? '').replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ')
  .replace(/&amp;/g, '&').replace(/&#39;|&apos;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
  .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(+n)).replace(/\s+/g, ' ').trim();

// "PT1H20M" -> 80 (minutes)
export function isoToMinutes(v) {
  if (v == null || v === '') return null;
  if (typeof v === 'number') return v;
  const m = String(v).match(/P(?:(\d+)D)?T?(?:(\d+)H)?(?:(\d+)M)?/i);
  if (m && (m[1] || m[2] || m[3])) return (+m[1] || 0) * 1440 + (+m[2] || 0) * 60 + (+m[3] || 0);
  const h = String(v).match(/(\d+)\s*h(?:eures?)?\s*(\d+)?/i);
  if (h) return +h[1] * 60 + (+h[2] || 0);
  const n = String(v).match(/(\d+)/);
  return n ? +n[1] : null;
}
function toServings(v) {
  if (Array.isArray(v)) v = v[0];
  const n = String(v ?? '').match(/(\d+)/);
  return n ? +n[1] : null;
}
function lines(v) {
  if (!v) return [];
  if (Array.isArray(v)) return v.flatMap(lines);
  return String(v).split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
}

export function blankRecipe() {
  return {
    id: '', title: '', summary: '', servings: 4, prepTime: null, cookTime: null,
    ingredients: [], steps: [], tags: [], image: '', imageCredit: null, source: '', notes: '',
    favorite: false,
  };
}

// ---------- schema.org ----------
function findRecipeNodes(node, out = []) {
  if (!node || typeof node !== 'object') return out;
  if (Array.isArray(node)) { node.forEach((n) => findRecipeNodes(n, out)); return out; }
  const type = node['@type'];
  if (type === 'Recipe' || (Array.isArray(type) && type.includes('Recipe'))) out.push(node);
  if (node['@graph']) findRecipeNodes(node['@graph'], out);
  if (node.mainEntity) findRecipeNodes(node.mainEntity, out);
  return out;
}
function instructions(v, out = []) {
  if (!v) return out;
  if (typeof v === 'string') { lines(clean(v.replace(/<\/(p|li)>|<br\s*\/?>/gi, '\n'))).forEach((l) => out.push(l)); return out; }
  if (Array.isArray(v)) { v.forEach((x) => instructions(x, out)); return out; }
  if (v['@type'] === 'HowToSection' || v.itemListElement) {
    if (v.name) out.push(`## ${clean(v.name)}`);
    instructions(v.itemListElement, out);
    return out;
  }
  const t = clean(v.text || v.name || v.description || '');
  if (t) out.push(t);
  return out;
}
function imageUrl(v) {
  if (!v) return '';
  if (typeof v === 'string') return v;
  if (Array.isArray(v)) return imageUrl(v[v.length > 1 ? 1 : 0] ?? v[0]);
  return v.url || v.contentUrl || '';
}
export function fromSchema(node, sourceUrl = '') {
  const r = blankRecipe();
  r.title = clean(node.name) || 'Recette sans titre';
  r.summary = clean(node.description).slice(0, 400);
  r.servings = toServings(node.recipeYield) || 4;
  r.prepTime = isoToMinutes(node.prepTime);
  r.cookTime = isoToMinutes(node.cookTime);
  if (!r.prepTime && !r.cookTime) r.prepTime = isoToMinutes(node.totalTime);
  const ingr = node.recipeIngredient || node.ingredients || [];
  r.ingredients = (Array.isArray(ingr) ? ingr : [ingr]).map((i) =>
    typeof i === 'string' ? clean(i) : clean(i.display || i.originalText || [i.quantity, i.unit?.name, i.food?.name, i.note].filter(Boolean).join(' '))
  ).filter(Boolean);
  r.steps = instructions(node.recipeInstructions);
  const kw = []
    .concat(node.recipeCategory || [], node.recipeCuisine || [], node.tags || [], node.keywords || [])
    .flatMap((k) => (typeof k === 'string' ? k.split(',') : [k.name]));
  r.tags = [...new Set(kw.map(normalizeTag).filter((t) => KNOWN_TAGS.includes(t)))];
  r.source = node.url || node.orgURL || sourceUrl || '';
  r.remoteImage = imageUrl(node.image);
  r.tags = guessTags(r);
  return r;
}
export function fromHtml(html, url = '') {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const nodes = [];
  doc.querySelectorAll('script[type="application/ld+json"]').forEach((s) => {
    try { findRecipeNodes(JSON.parse(s.textContent), nodes); } catch {}
  });
  if (nodes.length) return nodes.map((n) => fromSchema(n, url));
  return [];
}

const PROXIES = [
  (u) => u,
  (u) => `https://api.allorigins.win/raw?url=${encodeURIComponent(u)}`,
  (u) => `https://corsproxy.io/?url=${encodeURIComponent(u)}`,
];
export async function fromUrl(url) {
  let lastErr;
  for (const p of PROXIES) {
    try {
      const res = await fetch(p(url));
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const html = await res.text();
      const found = fromHtml(html, url);
      if (found.length) return found;
      lastErr = new Error("Aucune recette structurée trouvée sur cette page.");
    } catch (e) { lastErr = e; }
  }
  throw lastErr || new Error('Page inaccessible');
}

// ---------- Paprika ----------
function fromPaprika(p) {
  const r = blankRecipe();
  r.title = p.name || 'Recette';
  r.summary = p.description || '';
  r.servings = toServings(p.servings) || 4;
  r.prepTime = isoToMinutes(p.prep_time);
  r.cookTime = isoToMinutes(p.cook_time);
  r.ingredients = lines(p.ingredients);
  r.steps = lines(p.directions);
  r.notes = p.notes || '';
  r.source = p.source_url || p.source || '';
  r.tags = [...new Set((p.categories || []).map(normalizeTag).filter(Boolean))];
  if (p.photo_data) r.imageData = `data:image/jpeg;base64,${p.photo_data}`;
  else if (p.image_url) r.remoteImage = p.image_url;
  r.favorite = !!p.on_favorites;
  r.tags = guessTags(r);
  return r;
}

// ---------- Format de l'appli ----------
function fromNative(o) {
  if (!o || typeof o !== 'object' || !o.title || !Array.isArray(o.ingredients)) return null;
  return { ...blankRecipe(), ...o };
}

// ---------- JSON quelconque ----------
export function fromJsonValue(v, sourceName = '') {
  const arr = Array.isArray(v) ? v : (v.recipes || v.items || [v]);
  const out = [];
  for (const o of arr) {
    const native = fromNative(o);
    if (native) { out.push(native); continue; }
    const schema = findRecipeNodes(o);
    if (schema.length) { schema.forEach((n) => out.push(fromSchema(n))); continue; }
    if (o && (o.name && (o.recipeIngredient || o.ingredients || o.directions))) {
      out.push(o.directions !== undefined ? fromPaprika(o) : fromSchema(o));
    }
  }
  if (!out.length) throw new Error(`Format non reconnu${sourceName ? ` (${sourceName})` : ''}.`);
  return out;
}

// ---------- Texte libre ----------
export function fromText(text) {
  const all = text.split(/\r?\n/).map((l) => l.trim());
  const r = blankRecipe();
  let mode = 'head';
  const head = [];
  for (const raw of all) {
    const l = raw.replace(/^[-•*·]\s*/, '');
    if (!raw) continue;
    if (/^(ingr[ée]dients?)\s*:?$/i.test(l)) { mode = 'ing'; continue; }
    if (/^(pr[ée]paration|[ée]tapes?|instructions?|recette|m[ée]thode|directions?)\s*:?$/i.test(l)) { mode = 'steps'; continue; }
    if (/^notes?\s*:?$/i.test(l)) { mode = 'notes'; continue; }
    const serv = l.match(/(?:pour|portions?|personnes?|parts?)\D{0,12}(\d+)/i);
    if (mode === 'head' && serv && head.length) { r.servings = +serv[1]; continue; }
    if (mode === 'head') head.push(l);
    else if (mode === 'ing') r.ingredients.push(l);
    else if (mode === 'steps') r.steps.push(l.replace(/^(\d+|[ée]tape \d+)[.)\-:]\s*/i, ''));
    else r.notes += (r.notes ? '\n' : '') + l;
  }
  r.title = head.shift() || 'Nouvelle recette';
  r.summary = head.join(' ');
  if (!r.ingredients.length && !r.steps.length) {
    // pas de rubriques : on considère que les lignes courtes sont des ingrédients
    for (const l of head.splice(0)) (l.length < 60 ? r.ingredients : r.steps).push(l);
    r.summary = '';
  }
  r.tags = guessTags(r);
  return r;
}

// ---------- Fichiers ----------
export async function fromFile(file) {
  const name = file.name.toLowerCase();
  const buf = new Uint8Array(await file.arrayBuffer());
  if (name.endsWith('.paprikarecipes') || (buf[0] === 0x50 && buf[1] === 0x4b)) {
    const entries = await unzip(buf);
    const out = [];
    for (const e of entries) {
      if (e.name.endsWith('/')) continue;
      let data = e.data;
      if (data[0] === 0x1f && data[1] === 0x8b) data = await gunzip(data);
      const text = new TextDecoder().decode(data);
      if (e.name.endsWith('.html') || e.name.endsWith('.htm')) { out.push(...fromHtml(text)); continue; }
      if (e.name.endsWith('.md') || e.name.endsWith('.txt')) { out.push(fromText(text)); continue; }
      try { out.push(...fromJsonValue(JSON.parse(text), e.name)); } catch {}
    }
    if (!out.length) throw new Error('Aucune recette trouvée dans ce fichier.');
    return out;
  }
  let data = buf;
  if (buf[0] === 0x1f && buf[1] === 0x8b) data = await gunzip(buf); // .paprikarecipe seul
  const text = new TextDecoder().decode(data);
  if (/\.html?$/.test(name)) {
    const r = fromHtml(text);
    if (!r.length) throw new Error('Aucune recette structurée dans cette page.');
    return r;
  }
  if (/\.(md|txt)$/.test(name)) return [fromText(text)];
  return fromJsonValue(JSON.parse(text), file.name);
}

// ---------- Quantités ----------
const FRACTIONS = { '½': 0.5, '⅓': 1 / 3, '⅔': 2 / 3, '¼': 0.25, '¾': 0.75, '⅛': 0.125 };
function fmt(n) {
  if (n >= 10) return String(Math.round(n));
  const r = Math.round(n * 100) / 100;
  const nice = [[0.25, '¼'], [0.5, '½'], [0.75, '¾'], [1 / 3, '⅓'], [2 / 3, '⅔']];
  const whole = Math.floor(r), frac = r - whole;
  for (const [v, s] of nice) if (Math.abs(frac - v) < 0.02) return (whole ? whole : '') + s;
  return String(r).replace('.', ',');
}
// Multiplie la première quantité trouvée en début de ligne.
export function scaleLine(line, factor) {
  if (factor === 1) return line;
  return line.replace(/^(\d+(?:[.,]\d+)?(?:\s*\/\s*\d+)?|[½⅓⅔¼¾⅛]|\d+\s*[½⅓⅔¼¾⅛])/, (m) => {
    let v;
    const t = m.replace(/\s/g, '');
    if (FRACTIONS[t]) v = FRACTIONS[t];
    else if (/^\d+[½⅓⅔¼¾⅛]$/.test(t)) v = parseInt(t, 10) + FRACTIONS[t.slice(-1)];
    else if (t.includes('/')) { const [a, b] = t.split('/'); v = +a / +b; }
    else v = parseFloat(t.replace(',', '.'));
    return Number.isFinite(v) ? fmt(v * factor) : m;
  });
}
