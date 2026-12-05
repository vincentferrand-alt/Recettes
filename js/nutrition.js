// Calcul des valeurs nutritionnelles à partir des ingrédients, avec la table Ciqual de l'Anses.
// data/ciqual.json : valeurs pour 100 g. Chaque ligne d'ingrédient → aliment Ciqual + poids en grammes.

let table = null;
export async function loadCiqual() {
  if (table) return table;
  const res = await fetch('data/ciqual.json');
  if (!res.ok) throw new Error('Table Ciqual indisponible');
  const j = await res.json();
  table = j.foods.map(([name, kcal, carbs, protein, fat, sugar, fiber]) => ({
    name, kcal, carbs, protein, fat, sugar, fiber, key: norm(name), tokens: tokens(name),
  }));
  table.source = j.source;
  return table;
}

export function norm(s) {
  return String(s || '').toLowerCase().replace(/œ/g, 'oe').replace(/æ/g, 'ae')
    .normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[’'`]/g, ' ').replace(/\s+/g, ' ').trim();
}
const STOP = new Set(['de', 'du', 'des', 'd', 'la', 'le', 'les', 'l', 'a', 'au', 'aux', 'et', 'ou', 'en', 'un', 'une', 'pour', 'par', 'avec', 'sans', 'selon', 'gout', 'environ', 'bien', 'gros', 'grosse', 'petit', 'petite', 'petits', 'petites', 'grand', 'grande', 'grands', 'grandes', 'moyen', 'moyenne', 'moyens', 'moyennes', 'beau', 'belle', 'bon', 'bonne', 'frais', 'fraiche', 'fraiches', 'entier', 'entiere', 'egoutte', 'egouttes', 'egouttee', 'egouttees', 'portion', 'portions', 'cuillere', 'soupe', 'cafe', 'c', 'pincee', 'tete', 'tetes', 'morceau', 'morceaux', 'filet', 'conserve', 'boite', 'aliment', 'sachet', 'spray', 'choix', 'arome', 'aromes', 'gout', 'facultatif', 'option']);
const singular = (w) => (w.length > 3 ? w.replace(/(eaux|aux)$/, 'al').replace(/[sx]$/, '') : w);
function tokens(s) { return norm(s).split(/[^a-z0-9]+/).filter((w) => w && !STOP.has(w)).map(singular); }

// Correspondances directes vers les noms Ciqual (vérifiés dans la table 2025).
const ALIASES = [
  [/huile d olive/, "Huile d'olive vierge extra"],
  [/huile de tournesol|huile neutre|huile vegetale|^huile$/, 'Huile de tournesol'],
  [/huile de colza/, 'Huile de colza'],
  [/lait de coco|creme de coco/, 'Lait de coco'],
  [/lait d amande|boisson (a l )?amande/, "Boisson à l'amande, nature, sans sucres ajoutés, non enrichie, préemballée"],
  [/lait d avoine|boisson (a l )?avoine/, "Boisson à l'avoine, nature, sans sucres ajoutés, non enrichie, préemballée"],
  [/lait demi|^lait$/, 'Lait demi-écrémé (aliment moyen)'],
  [/lait entier/, 'Lait entier (aliment moyen)'],
  [/riz basmati|riz thai/, 'Riz thaï ou basmati, cru'],
  [/riz blanc|^riz$/, 'Riz blanc, cru'],
  [/quinoa/, 'Quinoa, cru'],
  [/pois chiche.*(conserve|egoutt)|pois chiche/, 'Pois chiche, appertisé, égoutté'],
  [/brochette.*(poulet|volaille)/, 'Brochette de volaille, cuite'],
  [/poulet|aiguillette|blanc de volaille/, 'Poulet, filet sans peau cru'],
  [/chipolata/, 'Chipolata crue'],
  [/patate douce/, 'Patate douce, crue'],
  [/pomme de terre|patate/, 'Pomme de terre, sans peau, crue'],
  [/brocoli/, 'Brocoli, cru'],
  [/champignon/, 'Champignon de Paris ou champignon de couche, cru'],
  [/carotte/, 'Carotte, crue'],
  [/courgette/, 'Courgette, chair et peau, crue'],
  [/aubergine/, 'Aubergine, crue'],
  [/poivron jaune/, 'Poivron jaune, cru'],
  [/poivron vert/, 'Poivron vert, cru'],
  [/poivron/, 'Poivron rouge, cru'],
  [/oignon rouge/, 'Oignon rouge, cru'],
  [/oignon/, 'Oignon, cru'],
  [/creme (fraiche )?(epaisse|entiere)|creme fraiche/, 'Crème 30% MG, épaisse, rayon frais'],
  [/creme liquide|creme fluide|creme semi/, 'Crème 30% MG, fluide, UHT'],
  [/creme legere/, 'Crème 12 à 20% MG, légère, fluide, rayon frais'],
  [/coulis de tomate|passata/, 'Tomate, coulis, appertisé (purée de tomates mi-réduite à 11%)'],
  [/lait de soja|boisson (au )?soja/, 'Boisson au soja, nature, non enrichie, préemballée'],
  [/moutarde/, 'Moutarde'],
  [/vinaigre balsamique/, 'Vinaigre balsamique'],
  [/vinaigre/, 'Vinaigre'],
  [/sauce soja/, 'Sauce soja, préemballée'],
  [/levure chimique/, 'Levure chimique ou poudre à lever'],
  [/tomate.*(concass|pelee|conserve)/, 'Tomate, pelée, appertisée, au jus, non égouttée'],
  [/concentre de tomate|tomate.*concentre/, 'Tomate, concentré, appertisé'],
  [/tomate cerise/, 'Tomate cerise, crue'],
  [/tomate/, 'Tomate sans précision, crue (aliment moyen)'],
  [/ail en poudre|ail seche/, 'Ail séché, poudre'],
  [/gousse.*ail|^ail$/, 'Ail, cru'],
  [/paprika/, 'Paprika, poudre'],
  [/cumin/, 'Cumin, graine'],
  [/curry/, 'Curry, poudre'],
  [/poivre/, 'Poivre noir, poudre'],
  [/(^| )sel( |$)/, 'Sel blanc alimentaire, iodé, non fluoré (marin, ignigène ou gemme)'],
  [/amande/, 'Amande, avec peau, sans sel ajouté'],
  [/noisette/, 'Noisette, sans sel ajouté'],
  [/chia/, 'Chia, graine, séchée'],
  [/framboise/, 'Framboise, crue'],
  [/myrtille/, 'Myrtille, crue'],
  [/oeuf/, 'Oeuf cru'],
  [/farine/, 'Farine de blé tendre ou froment T55 (pour pains)'],
  [/sucre roux|cassonade/, 'Sucre roux'],
  [/sucre vanille/, 'Sucre vanillé'],
  [/sucre/, 'Sucre blanc'],
  [/miel/, 'Miel'],
  [/beurre demi/, 'Beurre sans précision sur la teneur en matière grasse (allégé ou non), demi-sel (aliment moyen)'],
  [/beurre/, 'Beurre ou assimilé sans précision sur la teneur en matière grasse, doux (aliment moyen)'],
  [/flocon.*avoine/, "Flocons d'avoine"],
  [/epinard/, 'Épinard, cru'],
  [/concombre/, 'Concombre, chair et peau, cru'],
  [/avocat/, 'Avocat, chair sans peau, sans noyau, cru'],
  [/banane/, 'Banane, chair sans peau, crue'],
  [/citron vert/, 'Citron vert ou lime, chair sans peau, sans pépins, cru'],
  [/citron/, 'Citron, chair sans peau, sans pépins, cru'],
  [/pomme/, 'Pomme, chair et peau, crue'],
  [/haricot vert/, 'Haricot vert, cru'],
  [/lardon/, 'Lardon nature, cru'],
  [/jambon/, 'Jambon cuit, choix'],
  [/emmental|gruyere rape|fromage rape/, 'Emmental ou emmenthal, râpé'],
  [/parmesan/, 'Parmesan'],
  [/mozzarella/, 'Mozzarella au lait de vache'],
  [/saumon fume/, 'Saumon, sauvage, fumé'],
  [/saumon/, 'Saumon, élevage, cru'],
  [/thon/, 'Thon, au naturel, appertisé, égoutté'],
  [/pates|spaghetti|penne|tagliatelle|coquillette|fusilli/, 'Pâtes sèches, standard, crues'],
  [/persil/, 'Persil, frais'],
  [/basilic/, 'Basilic, frais'],
  [/gingembre/, 'Gingembre, racine fraîche'],
  [/^eau$|eau du robinet/, 'Eau du robinet'],
];

// Poids moyen d'une pièce (g), pour « 2 carottes », « 1 oignon »…
const PIECES = [
  [/oeuf/, 55], [/carotte/, 125], [/courgette/, 250], [/aubergine/, 300], [/poivron/, 160], [/oignon/, 110], [/echalote/, 30],
  [/patate douce/, 300], [/pomme de terre/, 150], [/tomate cerise/, 15], [/tomate/, 120], [/brocoli/, 450], [/chou fleur/, 800],
  [/gousse.*ail|^ail$/, 5], [/citron vert/, 60], [/citron/, 100], [/orange/, 180], [/pomme/, 150], [/poire/, 160], [/banane/, 120],
  [/avocat/, 170], [/concombre/, 300], [/champignon/, 20], [/chipolata/, 55], [/saucisse/, 100], [/merguez/, 50],
  [/brochette/, 100], [/filet.*poulet|blanc.*poulet|poulet/, 150], [/steak/, 125], [/tranche.*jambon|jambon/, 45],
  [/yaourt/, 125], [/amande/, 1.2], [/noisette/, 1.3], [/framboise/, 4], [/myrtille/, 0.5],
];
const SIZE = [[/\b(grande?s?|gros(se)?s?)\b/, 1.4], [/\b(petite?s?)\b/, 0.65]];

// Poids d'une cuillère selon le type d'aliment (g).
function spoonWeight(name, kind) {
  const n = norm(name);
  const powder = /paprika|cumin|curry|curcuma|cannelle|ail en poudre|ail seche|gingembre|poivre|piment|muscade|herbe|origan|thym|epice|levure|cacao/.test(n);
  const salt = /(^| )sel( |$)/.test(n);
  const oil = /huile/.test(n);
  const dry = /sucre|farine|graine|chia|flocon|semoule|riz|quinoa/.test(n);
  if (kind === 'soupe') return powder ? 7 : salt ? 18 : oil ? 13.5 : dry ? 12 : 15;
  return powder ? 2.5 : salt ? 6 : oil ? 4.5 : dry ? 4 : 5;
}
const DENSITY = [[/huile/, 0.92], [/lait de coco/, 0.97], [/lait|boisson/, 1.03], [/miel/, 1.4], [/creme/, 1.0]];

const FRAC = { '½': 0.5, '⅓': 1 / 3, '⅔': 2 / 3, '¼': 0.25, '¾': 0.75, '⅛': 0.125 };
function parseQty(s) {
  const t = s.replace(/\s/g, '');
  if (FRAC[t]) return FRAC[t];
  if (/^\d+[½⅓⅔¼¾⅛]$/.test(t)) return parseInt(t, 10) + FRAC[t.slice(-1)];
  if (t.includes('/')) { const [a, b] = t.split('/'); return +a / +b; }
  return parseFloat(t.replace(',', '.'));
}

// « 300 g de riz basmati (60 g par portion) » → { qty: 300, unit: 'g', name: 'riz basmati', grams: 300 }
export function parseLine(line) {
  let s = String(line).replace(/\(.*?\)/g, ' ').replace(/\s+/g, ' ').trim();
  // « Quinoa : 240 g » (format Notion) → « 240 g Quinoa »
  const colon = s.match(/^([^:]+?)\s*:\s*(.+)$/);
  if (colon && /^\d/.test(colon[2])) s = `${colon[2]} ${colon[1]}`;
  const m = s.match(/^(\d+(?:[.,]\d+)?(?:\s*\/\s*\d+)?|\d*\s*[½⅓⅔¼¾⅛])\s*(.*)$/);
  if (!m) return { qty: null, unit: null, name: s, grams: null };
  const qty = parseQty(m[1]);
  let rest = m[2];
  const U = [
    ['kg', /^kg(?![a-zà-ÿ])\.?/i], ['g', /^(g|gr|grammes?)(?![a-zà-ÿ])\.?/i], ['mg', /^mg(?![a-zà-ÿ])/i],
    ['l', /^(l|litres?)(?![a-zà-ÿ])/i], ['dl', /^dl(?![a-zà-ÿ])/i], ['cl', /^cl(?![a-zà-ÿ])/i], ['ml', /^ml(?![a-zà-ÿ])/i],
    ['soupe', /^(c\.?\s*(a|à)\s*s\.?|c\.?\s*(a|à)\s*soupe|cuill[eè]res?\s*(a|à)\s*soupe|cas|càs|cs)(?![a-zà-ÿ])\.?/i],
    ['cafe', /^(c\.?\s*(a|à)\s*c\.?|c\.?\s*(a|à)\s*caf[ée]|cuill[eè]res?\s*(a|à)\s*caf[ée]|cac|càc|cc)(?![a-zà-ÿ])\.?/i],
    ['pincee', /^pinc[ée]es?(?![a-zà-ÿ])/i], ['verre', /^verres?(?![a-zà-ÿ])/i], ['tasse', /^tasses?(?![a-zà-ÿ])/i], ['bol', /^bols?(?![a-zà-ÿ])/i],
    ['sachet', /^sachets?(?![a-zà-ÿ])/i], ['tranche', /^tranches?(?![a-zà-ÿ])/i], ['gousse', /^gousses?(?![a-zà-ÿ])/i], ['poignee', /^poign[ée]es?(?![a-zà-ÿ])/i],
    ['boite', /^bo[iî]tes?(?![a-zà-ÿ])/i], ['brin', /^brins?(?![a-zà-ÿ])/i], ['botte', /^bottes?(?![a-zà-ÿ])/i], ['tete', /^t[êe]tes?(?![a-zà-ÿ])/i],
  ];
  let unit = null;
  for (const [u, re] of U) { const mm = rest.match(re); if (mm) { unit = u; rest = rest.slice(mm[0].length); break; } }
  const name = rest.replace(/^\s*(de|d['’]|des|du)\s*/i, '').trim();
  const n = norm(name);
  let grams = null;
  const vol = (ml) => ml * ((DENSITY.find(([re]) => re.test(n)) || [0, 1])[1]);
  switch (unit) {
    case 'kg': grams = qty * 1000; break;
    case 'g': grams = qty; break;
    case 'mg': grams = qty / 1000; break;
    case 'l': grams = vol(qty * 1000); break;
    case 'dl': grams = vol(qty * 100); break;
    case 'cl': grams = vol(qty * 10); break;
    case 'ml': grams = vol(qty); break;
    case 'soupe': grams = qty * spoonWeight(name, 'soupe'); break;
    case 'cafe': grams = qty * spoonWeight(name, 'cafe'); break;
    case 'pincee': grams = qty * 0.5; break;
    case 'verre': grams = vol(qty * 200); break;
    case 'tasse': grams = vol(qty * 240); break;
    case 'bol': grams = vol(qty * 300); break;
    case 'sachet': grams = qty * (/levure/.test(n) ? 11 : /vanill/.test(n) ? 7.5 : 10); break;
    case 'tranche': grams = qty * (/pain/.test(n) ? 35 : 30); break;
    case 'gousse': grams = qty * 5; break;
    case 'poignee': grams = qty * 30; break;
    case 'boite': grams = qty * 400; break;
    case 'brin': grams = qty * 2; break;
    case 'botte': grams = qty * 100; break;
    case 'tete': grams = qty * ((PIECES.find(([re]) => re.test(n)) || [0, 400])[1]); break;
    default: {
      const piece = PIECES.find(([re]) => re.test(n));
      if (piece) {
        const size = (SIZE.find(([re]) => re.test(n)) || [0, 1])[1];
        grams = qty * piece[1] * size;
      }
    }
  }
  return { qty, unit, name, grams: grams == null ? null : Math.round(grams * 10) / 10 };
}

// Les meilleurs aliments Ciqual pour un nom d'ingrédient (le premier est retenu par défaut).
export function matchFoods(name, limit = 8) {
  if (!table) return [];
  const n = norm(name);
  const out = [];
  const alias = ALIASES.find(([re]) => re.test(n));
  if (alias) {
    const f = table.find((x) => x.name === alias[1]);
    if (f) out.push(f);
  }
  const tk = tokens(name);
  if (tk.length) {
    const scored = [];
    for (const f of table) {
      let hit = 0;
      for (const t of tk) if (f.tokens.includes(t)) hit++;
      if (!hit) continue;
      let score = hit / tk.length * 10;
      if (f.tokens[0] === tk[0]) score += 3;
      if (/\bcru(e|s|es)?\b/.test(f.key)) score += 1;
      if (/prepar|preemball|fait maison|pour bebe|enrichi/.test(f.key)) score -= 2;
      score -= f.tokens.length * 0.15;
      scored.push([score, f]);
    }
    scored.sort((a, b) => b[0] - a[0]);
    for (const [, f] of scored) { if (out.length >= limit) break; if (!out.includes(f)) out.push(f); }
  }
  return out;
}

export function searchFoods(q, limit = 30) {
  if (!table) return [];
  const words = norm(q).split(' ').filter(Boolean);
  if (!words.length) return [];
  return table.filter((f) => words.every((w) => f.key.includes(w))).sort((a, b) => a.name.length - b.name.length).slice(0, limit);
}
export const foodByName = (name) => table?.find((f) => f.name === name) || null;

// Produit scanné (Open Food Facts) présenté comme un aliment de la table.
export function offFood(p) {
  return { name: p.name, kcal: p.kcal, carbs: p.carbs, protein: p.protein, fat: p.fat, sugar: p.sugar, fiber: p.fiber, off: p, key: norm(p.name), tokens: tokens(p.name) };
}

// Ligne ignorée (titre de section, « selon goût » sans quantité…)
export const isSkippable = (line) => line.startsWith('## ');

export function analyse(lines, saved = {}) {
  return lines.filter((l) => !isSkippable(l)).map((line) => {
    const p = parseLine(line);
    const prev = saved[line];
    const candidates = matchFoods(p.name);
    let food = prev?.off ? offFood(prev.off) : prev?.food ? foodByName(prev.food) : candidates[0] || null;
    if (food?.off) candidates.unshift(food);
    if (prev && prev.food === null) food = null;
    let grams = prev && prev.grams != null ? prev.grams : p.grams;
    if (grams == null && !prev && p.qty == null && /(^| )(sel|poivre|epice|herbe|arome)/.test(norm(p.name))) grams = 0;
    if (food && /arome|au choix/.test(norm(line)) && !prev) food = null;
    return { line, parsed: p, food, candidates, grams };
  });
}

export function totals(rows) {
  const t = { kcal: 0, carbs: 0, protein: 0, fat: 0, missing: 0 };
  for (const r of rows) {
    if (!r.food || r.grams == null) { if (r.food && !/^sel /.test(norm(r.food.name))) t.missing++; continue; }
    for (const k of ['kcal', 'carbs', 'protein', 'fat']) t[k] += (r.food[k] || 0) * r.grams / 100;
  }
  return t;
}
