import * as store from './store.js';
import { KNOWN_TAGS, blankRecipe, fromUrl, fromText, fromFile, scaleLine, normalizeTag } from './importers.js';
import { resizeToJpeg, searchFreePhotos } from './photos.js';
import * as shop from './shopping.js';
import * as planning from './planning.js';
import * as nutri from './nutrition.js';
import { scanBarcode, fetchProduct } from './barcode.js';

const $ = (sel, el = document) => el.querySelector(sel);
const $$ = (sel, el = document) => [...el.querySelectorAll(sel)];
const app = $('#app');
const dialog = $('#dialog');

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const norm = (s) => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

const ICON = {
  back: '<svg viewBox="0 0 24 24"><path d="M15 18l-6-6 6-6"/></svg>',
  search: '<svg viewBox="0 0 24 24"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>',
  camera: '<svg viewBox="0 0 24 24"><path d="M4 8h3l2-3h6l2 3h3v11H4z"/><circle cx="12" cy="13" r="3.5"/></svg>',
  edit: '<svg viewBox="0 0 24 24"><path d="M4 20h4L19 9l-4-4L4 16z"/></svg>',
  heart: '<svg viewBox="0 0 24 24"><path d="M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.6-7 10-7 10z"/></svg>',
  trash: '<svg viewBox="0 0 24 24"><path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"/></svg>',
  play: '<svg viewBox="0 0 24 24"><path d="M7 5v14l12-7z"/></svg>',
  link: '<svg viewBox="0 0 24 24"><path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1"/><path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"/></svg>',
  text: '<svg viewBox="0 0 24 24"><path d="M5 6h14M5 12h14M5 18h9"/></svg>',
  file: '<svg viewBox="0 0 24 24"><path d="M6 3h8l4 4v14H6z"/><path d="M14 3v4h4"/></svg>',
  pen: '<svg viewBox="0 0 24 24"><path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z"/></svg>',
  image: '<svg viewBox="0 0 24 24"><rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="9" cy="10" r="2"/><path d="m21 16-5-5-9 9"/></svg>',
  share: '<svg viewBox="0 0 24 24"><path d="M12 3v13M7 8l5-5 5 5"/><path d="M5 13v7h14v-7"/></svg>',
  x: '<svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6 6 18"/></svg>',
};

const EMOJI = [['Petit-déj', '🥐'], ['Dessert', '🍰'], ['Snack', '🥜'], ['Apéro', '🫒'], ['Boisson', '🥤'], ['Airfryer', '🍟'], ['Légumes', '🥦'], ['Light', '🥗'], ['Entrée', '🥗']];
const emojiFor = (r) => (EMOJI.find(([t]) => r.tags?.includes(t)) || [0, '🍽️'])[1];
const tagClass = (t) => ({ Light: 'light', Légumes: 'legumes', Airfryer: 'airfryer' }[t] || '');

function toast(msg, ms = 2600) {
  const t = $('#toast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(t._h);
  t._h = setTimeout(() => t.classList.remove('show'), ms);
}
function fmtTime(min) {
  if (!min) return '';
  return min < 60 ? `${min} min` : `${Math.floor(min / 60)} h${min % 60 ? String(min % 60).padStart(2, '0') : ''}`;
}

// ---------- Images ----------
const objectUrls = new Map();
async function resolveImage(path) {
  if (!path) return '';
  if (/^(https?:|data:|blob:)/.test(path)) return path;
  if (objectUrls.has(path)) return objectUrls.get(path);
  const blob = await store.imageGet(path).catch(() => null);
  if (blob) { const u = URL.createObjectURL(blob); objectUrls.set(path, u); return u; }
  return path;
}
function imgHtml(r, cls = '') {
  if (!r.image) return `<div class="placeholder ${cls}" aria-hidden="true">${emojiFor(r)}</div>`;
  return `<img data-img="${esc(r.image)}" alt="" loading="lazy" decoding="async">`;
}
function hydrateImages(root = app) {
  $$('img[data-img]', root).forEach(async (img) => {
    const path = img.dataset.img;
    img.onerror = () => {
      if (!img.dataset.retried && !/^(https?:|data:|blob:)/.test(path)) {
        img.dataset.retried = '1';
        img.src = store.rawUrl(path); // la photo vient d'être envoyée, le site n'est pas encore à jour
      } else {
        img.replaceWith(Object.assign(document.createElement('div'), { className: 'placeholder', textContent: '🍽️' }));
      }
    };
    img.src = await resolveImage(path);
  });
}

// ---------- Auteur ----------
const myName = () => localStorage.getItem('recettes.me') || '';
function ensureName() {
  let n = myName();
  if (!n) {
    n = (prompt('Ton prénom ? Il sera affiché sur les recettes que tu ajoutes.', '') || '').trim();
    if (n) localStorage.setItem('recettes.me', n);
  }
  return n;
}
const fmtDate = (iso) => { try { return new Date(iso).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' }); } catch { return ''; } };

// ---------- Etat de l'accueil ----------
const ui = { q: '', tags: new Set(), fav: false, by: '', sort: localStorage.getItem('recettes.sort') || 'az', scroll: 0 };
let draft = null;
let openCalcOnEdit = false;

// ---------- Router ----------
function route() {
  const h = location.hash.replace(/^#\/?/, '');
  const [view, id] = h.split('/');
  window.__cookCleanup?.();
  $('#fab-add').hidden = !!view && view !== '';
  if (!view) return renderHome();
  if (view === 'r') return renderDetail(decodeURIComponent(id || ''));
  if (view === 'courses') return renderShopping();
  if (view === 'semaine') return renderWeek(parseInt(id, 10) || 0);
  if (view === 'new') return renderForm(draft || blankRecipe(), true);
  if (view === 'edit') {
    const r = store.getRecipe(decodeURIComponent(id || ''));
    return r ? renderForm(structuredClone(r), false) : go('');
  }
  go('');
}
function go(path) { location.hash = `#/${path}`; }
window.addEventListener('hashchange', () => {
  if (!location.hash.replace(/^#\/?/, '') && ui.scroll) requestAnimationFrame(() => window.scrollTo(0, ui.scroll));
  route();
});

// ---------- Accueil ----------
function filtered() {
  const q = norm(ui.q);
  let list = store.state.recipes.filter((r) => {
    if (ui.fav && !r.favorite) return false;
    if (ui.by && (r.addedBy || '') !== ui.by) return false;
    for (const t of ui.tags) if (!r.tags?.includes(t)) return false;
    if (!q) return true;
    return norm(`${r.title} ${r.summary} ${(r.tags || []).join(' ')} ${(r.ingredients || []).join(' ')}`).includes(q);
  });
  const total = (r) => (r.prepTime || 0) + (r.cookTime || 0) || 9999;
  if (ui.sort === 'az') list.sort((a, b) => a.title.localeCompare(b.title, 'fr', { sensitivity: 'base' }));
  if (ui.sort === 'recent') list.sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')));
  if (ui.sort === 'time') list.sort((a, b) => total(a) - total(b));
  return list;
}
function renderHome() {
  document.title = 'Recettes';
  const all = store.state.recipes;
  const counts = new Map();
  all.forEach((r) => (r.tags || []).forEach((t) => counts.set(t, (counts.get(t) || 0) + 1)));
  const tagOrder = [...counts.keys()].sort((a, b) => {
    const ia = KNOWN_TAGS.indexOf(a), ib = KNOWN_TAGS.indexOf(b);
    return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib) || a.localeCompare(b, 'fr');
  });
  const favCount = all.filter((r) => r.favorite).length;
  const authors = [...new Set(all.map((r) => r.addedBy).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'fr'));
  if (ui.by && !authors.includes(ui.by)) ui.by = '';

  app.innerHTML = `
    <section class="hero">
      <h1>Mes recettes</h1>
      <p>${all.length ? `${all.length} recette${all.length > 1 ? 's' : ''} dans le carnet` : store.state.loaded ? 'Ton carnet est vide pour l’instant' : 'Chargement…'}</p>
    </section>
    <div class="search">
      ${ICON.search}
      <input type="search" id="q" placeholder="Chercher une recette, un ingrédient…" value="${esc(ui.q)}" autocomplete="off" enterkeyhint="search">
    </div>
    <div class="chips" role="toolbar" aria-label="Filtrer par tag">
      ${favCount ? `<button class="chip" data-fav aria-pressed="${ui.fav}">♥ Favoris<span class="n">${favCount}</span></button>` : ''}
      ${tagOrder.map((t) => `<button class="chip" data-tag="${esc(t)}" aria-pressed="${ui.tags.has(t)}">${esc(t)}<span class="n">${counts.get(t)}</span></button>`).join('')}
    </div>
    <div class="result-meta">
      <span id="count"></span>
      <span style="display:flex;gap:8px;flex-wrap:wrap;justify-content:flex-end">
      ${authors.length ? `<select id="by" aria-label="Ajoutées par">
        <option value="">Ajoutées par tout le monde</option>
        ${authors.map((a) => `<option value="${esc(a)}">Ajoutées par ${esc(a)}</option>`).join('')}
      </select>` : ''}
      <select id="sort" aria-label="Trier">
        <option value="az">A → Z</option>
        <option value="recent">Plus récentes</option>
        <option value="time">Plus rapides</option>
      </select>
      </span>
    </div>
    <div class="grid" id="grid"></div>`;
  $('#sort').value = ui.sort;
  if ($('#by')) { $('#by').value = ui.by; $('#by').addEventListener('change', (e) => { ui.by = e.target.value; renderGrid(); }); }
  renderGrid();

  $('#q').addEventListener('input', (e) => { ui.q = e.target.value; renderGrid(); });
  $('#sort').addEventListener('change', (e) => { ui.sort = e.target.value; localStorage.setItem('recettes.sort', ui.sort); renderGrid(); });
  $$('.chip[data-tag]').forEach((b) => b.addEventListener('click', () => {
    const t = b.dataset.tag;
    ui.tags.has(t) ? ui.tags.delete(t) : ui.tags.add(t);
    b.setAttribute('aria-pressed', ui.tags.has(t));
    renderGrid();
  }));
  $('.chip[data-fav]')?.addEventListener('click', (e) => {
    ui.fav = !ui.fav; e.currentTarget.setAttribute('aria-pressed', ui.fav); renderGrid();
  });
}
function renderGrid() {
  const list = filtered();
  const grid = $('#grid');
  if (!grid) return;
  $('#count').textContent = `${list.length} résultat${list.length > 1 ? 's' : ''}`;
  if (!list.length) {
    grid.innerHTML = `<div class="empty" style="grid-column:1/-1">
      <h2>${store.state.recipes.length ? 'Aucune recette ne correspond' : 'Ajoute ta première recette'}</h2>
      <p>${store.state.recipes.length ? 'Essaie un autre mot ou retire un filtre.' : 'Écris-la, colle un lien de site de recettes ou importe un fichier.'}</p>
    </div>`;
    return;
  }
  grid.innerHTML = list.map((r) => `
    <a class="card" href="#/r/${encodeURIComponent(r.id)}">
      <div class="card-img">${imgHtml(r)}${r.favorite ? `<span class="fav-badge" aria-label="Favori">${ICON.heart}</span>` : ''}</div>
      <div class="card-body">
        <h3 class="card-title">${esc(r.title)}</h3>
        <div class="card-meta">
          ${(r.prepTime || r.cookTime) ? `<span>⏱ ${fmtTime((r.prepTime || 0) + (r.cookTime || 0))}</span>` : ''}
          ${r.servings ? `<span>👤 ${r.servings}</span>` : ''}
          ${r.addedBy ? `<span class="card-author">par ${esc(r.addedBy)}</span>` : ''}
        </div>
        <div class="tags">${(r.tags || []).slice(0, 4).map((t) => `<span class="tag ${tagClass(t)}">${esc(t)}</span>`).join('')}</div>
      </div>
    </a>`).join('');
  $$('.card', grid).forEach((c) => c.addEventListener('click', () => { ui.scroll = window.scrollY; }));
  hydrateImages(grid);
}

// ---------- Fiche recette ----------
function listItems(lines, cls) {
  return lines.map((l) => l.startsWith('## ')
    ? `<li class="section">${esc(l.slice(3))}</li>`
    : cls === 'ing' ? `<li><input type="checkbox" tabindex="-1" aria-hidden="true"><span>${esc(l)}</span></li>` : `<li>${esc(l)}</li>`).join('');
}
function renderDetail(id) {
  const r = store.getRecipe(id);
  if (!r) {
    app.innerHTML = store.state.loaded ? `<div class="empty"><h2>Recette introuvable</h2><p><a href="#/">Retour aux recettes</a></p></div>` : '<p class="empty">Chargement…</p>';
    return;
  }
  document.title = `${r.title} · Recettes`;
  window.scrollTo(0, 0);
  const base = r.servings || 0;
  let servings = base;
  const credit = r.imageCredit
    ? `<span class="photo-credit">📷 ${r.imageCredit.link ? `<a href="${esc(r.imageCredit.link)}" target="_blank" rel="noopener">` : ''}${esc(r.imageCredit.author || r.imageCredit.source || '')}${r.imageCredit.license ? ` · ${esc(r.imageCredit.license)}` : ''}${r.imageCredit.link ? '</a>' : ''}</span>` : '';

  app.innerHTML = `
    <article class="detail">
      <a class="back" href="#/">${ICON.back} Recettes</a>
      <div class="detail-head">
        <div class="detail-photo">
          ${imgHtml(r)}
          ${credit}
          <button class="photo-btn" id="btn-photo">${ICON.camera} Changer la photo</button>
        </div>
        <div>
          <h1>${esc(r.title)}${r.favorite ? ` <span class="fav-mark" title="Favori" aria-label="Favori">${ICON.heart}</span>` : ''}</h1>
          ${r.summary ? `<p class="summary">${esc(r.summary)}</p>` : ''}
          ${r.addedBy ? `<p class="author">Ajoutée par <b>${esc(r.addedBy)}</b>${r.createdAt ? ` le ${fmtDate(r.createdAt)}` : ''}${r.updatedBy && r.updatedBy !== r.addedBy ? ` · modifiée par ${esc(r.updatedBy)}` : ''}</p>` : ''}
          <div class="tags">${(r.tags || []).map((t) => `<span class="tag ${tagClass(t)}">${esc(t)}</span>`).join('')}</div>
          <div class="facts">
            ${r.prepTime ? `<div class="fact">Préparation<b>${fmtTime(r.prepTime)}</b></div>` : ''}
            ${r.cookTime ? `<div class="fact">Cuisson<b>${fmtTime(r.cookTime)}</b></div>` : ''}
            ${base ? `<div class="fact">Portions<b>${base}</b></div>` : ''}
          </div>
          <div class="detail-actions">
            ${r.steps?.length ? `<button class="btn primary" id="btn-cook">${ICON.play} Mode cuisine</button>` : ''}
            <button class="btn" id="btn-plan">📅 Planifier</button>
            ${(r.ingredients || []).length ? `<button class="btn" id="btn-shop">🛒 Ajouter aux courses</button>` : ''}
            <a class="btn" href="#/edit/${encodeURIComponent(r.id)}">${ICON.edit} Modifier</a>
            <button class="btn fav-btn ${r.favorite ? 'on' : ''}" id="btn-fav" aria-pressed="${!!r.favorite}">${ICON.heart} ${r.favorite ? 'Retirer des favoris' : 'Ajouter aux favoris'}</button>
            ${navigator.share ? `<button class="btn ghost" id="btn-share" aria-label="Partager">${ICON.share}</button>` : ''}
          </div>
        </div>
      </div>
      <div class="detail-body">
        <section class="panel sticky">
          <h2>Ingrédients
            ${base ? `<span class="servings"><button id="s-minus" aria-label="Moins de portions">−</button><output id="s-val">${base} pers.</output><button id="s-plus" aria-label="Plus de portions">+</button></span>` : ''}
          </h2>
          <ul class="ingredients" id="ing">${listItems(r.ingredients || [], 'ing')}</ul>
          ${nutritionHtml(r)}
        </section>
        <section class="panel">
          <h2>Étapes</h2>
          <ol class="steps">${listItems(r.steps || [], 'step')}</ol>
          ${r.notes ? `<div class="notes">${esc(r.notes)}</div>` : ''}
          ${r.source ? `<div class="source">Source : ${/^https?:/.test(r.source) ? `<a href="${esc(r.source)}" target="_blank" rel="noopener">${esc(r.source)}</a>` : esc(r.source)}</div>` : ''}
          <div style="margin-top:22px"><button class="btn small danger" id="btn-del">${ICON.trash} Supprimer la recette</button></div>
        </section>
      </div>
    </article>`;
  hydrateImages();

  const updateServings = () => {
    $('#s-val').textContent = `${servings} pers.`;
    const f = servings / base;
    const items = (r.ingredients || []);
    $$('#ing li').forEach((li, i) => {
      if (!li.classList.contains('section')) $('span', li).textContent = scaleLine(items[i], f);
    });
  };
  $('#s-minus')?.addEventListener('click', () => { if (servings > 1) { servings--; updateServings(); } });
  $('#s-plus')?.addEventListener('click', () => { servings++; updateServings(); });
  $$('#ing li:not(.section)').forEach((li) => li.addEventListener('click', () => {
    li.classList.toggle('done'); $('input', li).checked = li.classList.contains('done');
  }));
  $('#btn-photo').addEventListener('click', () => openPhotoDialog(r, async (patch) => {
    await store.saveRecipe({ ...r, ...patch });
    renderDetail(r.id);
    toast('Photo mise à jour');
  }));
  $('#btn-fav').addEventListener('click', async () => {
    await store.saveRecipe({ ...r, favorite: !r.favorite });
    renderDetail(r.id);
  });
  $('#btn-share')?.addEventListener('click', () => {
    const text = `${r.title}\n\nIngrédients :\n${(r.ingredients || []).map((l) => `• ${l}`).join('\n')}\n\nÉtapes :\n${(r.steps || []).map((l, i) => `${i + 1}. ${l}`).join('\n')}`;
    navigator.share({ title: r.title, text, url: location.href }).catch(() => {});
  });
  $('#btn-cook')?.addEventListener('click', () => cookMode(r));
  bindNutrition(r);
  $('[data-calc]')?.addEventListener('click', () => { openCalcOnEdit = true; });
  $('#btn-plan')?.addEventListener('click', () => openPlan({ recipe: r, servings }));
  $('#btn-shop')?.addEventListener('click', () => {
    const f = base ? servings / base : 1;
    openAddToShop(r, (r.ingredients || []).filter((l) => !l.startsWith('## ')).map((l) => scaleLine(l, f)), servings);
  });
  $('#btn-del').addEventListener('click', async () => {
    if (!confirm(`Supprimer « ${r.title} » ?`)) return;
    await store.deleteRecipe(r.id);
    toast('Recette supprimée');
    go('');
  });
}

// ---------- Valeurs nutritionnelles ----------
// r.nutrition = { per: 'recipe' | 'portion' | '100g', kcal, carbs, protein, fat }, r.weight = poids du plat cuit (g)
const MACROS = [['kcal', 'Calories', 'kcal'], ['carbs', 'Glucides', 'g'], ['protein', 'Protéines', 'g'], ['fat', 'Lipides', 'g']];
const hasNutrition = (r) => r.nutrition && MACROS.some(([k]) => r.nutrition[k] != null && r.nutrition[k] !== '');
function nutritionBases(r, parts, weight) {
  const n = r.nutrition || {};
  const vals = Object.fromEntries(MACROS.map(([k]) => [k, n[k] == null || n[k] === '' ? null : +n[k]]));
  const mul = (f) => Object.fromEntries(MACROS.map(([k]) => [k, vals[k] == null || f == null ? null : vals[k] * f]));
  let total = null, per100 = null;
  if (n.per === 'recipe') total = vals;
  if (n.per === 'portion' && r.servings) total = mul(r.servings);
  if (n.per === '100g') per100 = vals;
  if (total && weight) per100 = Object.fromEntries(MACROS.map(([k]) => [k, total[k] == null ? null : total[k] * 100 / weight]));
  if (!total && per100 && weight) total = Object.fromEntries(MACROS.map(([k]) => [k, per100[k] == null ? null : per100[k] * weight / 100]));
  const perPart = total && parts ? Object.fromEntries(MACROS.map(([k]) => [k, total[k] == null ? null : total[k] / parts])) : null;
  return { total, per100, perPart };
}
const fmtN = (v, unit) => v == null ? '—' : `${unit === 'kcal' ? Math.round(v) : (Math.round(v * 10) / 10).toString().replace('.', ',')} ${unit}`;
function macroRow(label, vals) {
  if (!vals) return '';
  return `<tr><th scope="row">${label}</th>${MACROS.map(([k, , u]) => `<td>${fmtN(vals[k], u)}</td>`).join('')}</tr>`;
}
function nutritionHtml(r) {
  if (!hasNutrition(r)) return `<p class="nutri-empty"><a href="#/edit/${encodeURIComponent(r.id)}" data-calc>⚡ Calculer les valeurs nutritionnelles</a></p>`;
  const saved = JSON.parse(localStorage.getItem(`nutri.${r.id}`) || '{}');
  const isPer100 = r.nutrition.per === '100g';
  return `
    <div class="nutri" id="nutri">
      <h3>Valeurs nutritionnelles</h3>
      <div class="nutri-inputs">
        ${isPer100 ? '' : `<label>Parts réalisées<input type="number" min="0.5" step="0.5" inputmode="decimal" id="n-parts" value="${saved.parts || r.servings || 1}"></label>`}
        <label>Poids du plat cuit (g)<input type="number" min="1" inputmode="numeric" id="n-weight" value="${saved.weight || r.weight || ''}" placeholder="facultatif"></label>
        <label>Ma part (g)<input type="number" min="1" inputmode="numeric" id="n-mine" value="${saved.mine || ''}" placeholder="${isPer100 ? 'ex. 150' : 'facultatif'}"></label>
      </div>
      <div class="nutri-table-wrap"><table class="nutri-table" id="n-table"></table></div>
      <p class="hint" id="n-hint"></p>
    </div>`;
}
function bindNutrition(r) {
  const box = $('#nutri');
  if (!box) return;
  const draw = () => {
    const parts = parseFloat($('#n-parts', box)?.value) || null;
    const weight = parseFloat($('#n-weight', box).value) || null;
    const mine = parseFloat($('#n-mine', box).value) || null;
    localStorage.setItem(`nutri.${r.id}`, JSON.stringify({ parts: $('#n-parts', box)?.value, weight: $('#n-weight', box).value, mine: $('#n-mine', box).value }));
    const { total, per100, perPart } = nutritionBases(r, parts, weight);
    const minev = mine && per100 ? Object.fromEntries(MACROS.map(([k]) => [k, per100[k] == null ? null : per100[k] * mine / 100])) : null;
    const used = MACROS.filter(([k]) => [total, per100, perPart].some((v) => v && v[k] != null));
    const head = `<tr><th></th>${used.map(([, l]) => `<th scope="col">${l}</th>`).join('')}</tr>`;
    const row = (label, vals, cls = '') => vals ? `<tr class="${cls}"><th scope="row">${label}</th>${used.map(([k, , u]) => `<td>${fmtN(vals[k], u)}</td>`).join('')}</tr>` : '';
    $('#n-table', box).innerHTML = head
      + row(parts ? `Par part (plat en ${String(parts).replace('.', ',')})` : 'Par part', perPart, 'main')
      + row(`Ma part (${mine} g)`, minev, 'main')
      + row('Pour 100 g', per100)
      + row('Plat entier', total);
    $('#n-hint', box).textContent = !per100
      ? 'Indique le poids du plat cuit pour avoir les valeurs pour 100 g et pour ta part en grammes.'
      : (perPart && weight && parts ? `Une part pèse environ ${Math.round(weight / parts)} g.` : '');
  };
  $$('input', box).forEach((i) => i.addEventListener('input', draw));
  draw();
}

// ---------- Calcul automatique (Ciqual) ----------
async function openCalc({ lines, servings, saved, onApply }) {
  dialog.innerHTML = '<div class="sheet-inner"><h2>Calcul nutritionnel</h2><p class="lead">Chargement de la table Ciqual…</p></div>';
  dialog.showModal();
  try { await nutri.loadCiqual(); } catch (e) { dialog.querySelector('.lead').textContent = e.message; return; }
  const rows = nutri.analyse(lines, saved);
  const fmt1 = (v) => (Math.round(v * 10) / 10).toString().replace('.', ',');
  const draw = () => {
    const t = nutri.totals(rows);
    dialog.innerHTML = `
      <div class="sheet-inner calc">
        <h2>Calcul nutritionnel</h2>
        <p class="lead">Vérifie l’aliment reconnu et le poids de chaque ingrédient. Tout se modifie.</p>
        <div class="calc-rows">
          ${rows.map((x, i) => {
            const k = x.food && x.grams != null ? x.food.kcal * x.grams / 100 : null;
            const c = x.food && x.grams != null ? (x.food.carbs || 0) * x.grams / 100 : null;
            const opts = [...new Set([x.food, ...x.candidates].filter(Boolean))];
            return `<div class="calc-row ${x.food && x.grams == null ? 'warn' : ''}" data-i="${i}">
              <div class="calc-line">${esc(x.line)}</div>
              <div class="calc-ctrl">
                <select data-f="${i}" aria-label="Aliment Ciqual">
                  ${opts.map((f) => `<option value="${esc(f.name)}" ${x.food === f ? 'selected' : ''}>${esc(f.name)}</option>`).join('')}
                  <option value="__search">🔍 Chercher un autre aliment…</option>
                  <option value="__scan">📷 Scanner le produit (code-barres)…</option>
                  <option value="__none" ${!x.food ? 'selected' : ''}>Ne pas compter</option>
                </select>
                <label class="calc-g"><input type="number" min="0" step="any" inputmode="decimal" data-g="${i}" value="${x.grams ?? ''}" placeholder="?"> g</label>
              </div>
              <div class="calc-search" data-s="${i}" hidden><input type="search" placeholder="Ex. riz complet cru"><div class="calc-results"></div></div>
              <div class="calc-res">${k == null ? (x.food ? '⚠️ indique le poids' : 'non compté') : `${Math.round(k)} kcal · ${fmt1(c)} g glucides`}</div>
            </div>`;
          }).join('')}
        </div>
        <div class="calc-total">
          <div><b>Recette entière</b><span>${Math.round(t.kcal)} kcal · ${fmt1(t.carbs)} g glucides · ${fmt1(t.protein)} g protéines · ${fmt1(t.fat)} g lipides</span></div>
          ${servings ? `<div><b>Par portion (${servings})</b><span>${Math.round(t.kcal / servings)} kcal · ${fmt1(t.carbs / servings)} g glucides</span></div>` : ''}
          ${t.missing ? `<p class="warn-txt">⚠️ ${t.missing} ingrédient${t.missing > 1 ? 's' : ''} sans poids, donc pas compté${t.missing > 1 ? 's' : ''}.</p>` : ''}
          <p class="hint">Source : Anses, table Ciqual. Poids des pièces et des cuillères estimés.</p>
        </div>
        <div class="sheet-actions">
          <button class="btn" id="c-cancel">Annuler</button>
          <button class="btn primary" id="c-apply">Utiliser ces valeurs</button>
        </div>
      </div>`;
    $('#c-cancel', dialog).onclick = () => dialog.close();
    $('#c-apply', dialog).onclick = () => {
      const sources = Object.fromEntries(rows.map((x) => [x.line, { food: x.food ? x.food.name : null, grams: x.grams, ...(x.food?.off ? { off: x.food.off } : {}) }]));
      dialog.close();
      onApply(nutri.totals(rows), sources);
    };
    $$('select[data-f]', dialog).forEach((sel) => sel.addEventListener('change', () => {
      const x = rows[+sel.dataset.f];
      if (sel.value === '__scan') {
        scanBarcode().then(async (code) => {
          if (!code) return draw();
          toast('Recherche du produit…');
          try {
            const prod = await fetchProduct(code);
            x.food = nutri.offFood(prod);
            x.candidates.unshift(x.food);
            if (x.grams == null && /(\d+(?:[.,]\d+)?)\s*(g|ml)\b/i.test(prod.quantity)) {
              x.grams = parseFloat(prod.quantity.match(/(\d+(?:[.,]\d+)?)/)[1].replace(',', '.'));
            }
            toast(`${prod.label} : ${Math.round(prod.kcal)} kcal pour 100 g`, 4000);
          } catch (err) { toast(err.message, 5000); }
          draw();
        });
        return;
      }
      if (sel.value === '__search') {
        const box = $(`[data-s="${sel.dataset.f}"]`, dialog);
        box.hidden = false;
        const inp = $('input', box);
        inp.value = x.parsed.name;
        const show = () => {
          const res = nutri.searchFoods(inp.value);
          $('.calc-results', box).innerHTML = res.length
            ? res.map((f) => `<button type="button" data-n="${esc(f.name)}">${esc(f.name)} <small>${Math.round(f.kcal)} kcal/100 g</small></button>`).join('')
            : '<p class="hint">Aucun aliment. Essaie un seul mot.</p>';
          $$('button', box).forEach((b) => { b.onclick = () => {
            x.food = nutri.foodByName(b.dataset.n);
            if (!x.candidates.includes(x.food)) x.candidates.unshift(x.food);
            draw();
          }; });
        };
        inp.oninput = show; show(); inp.focus();
        return;
      }
      x.food = sel.value === '__none' ? null : nutri.foodByName(sel.value);
      draw();
    }));
    $$('input[data-g]', dialog).forEach((inp) => inp.addEventListener('change', () => {
      const v = inp.value.replace(',', '.');
      rows[+inp.dataset.g].grams = v === '' ? null : Math.max(0, parseFloat(v));
      const scroll = $('.sheet-inner', dialog).scrollTop;
      draw();
      $('.sheet-inner', dialog).scrollTop = scroll;
    }));
  };
  draw();
}

// ---------- Mode cuisine ----------
// Repère les durées dans une étape : "7 minutes", "15 à 20 min", "2 heures", "1 h 30".
export function findDurations(text) {
  const out = [];
  const re = /(\d+(?:[.,]\d+)?)\s*(?:(?:à|-|ou)\s*(\d+(?:[.,]\d+)?)\s*)?(h(?:eures?)?|min(?:utes?|tes?)?|mn|s(?:ec(?:ondes?)?)?)\b(?:\s*(\d{1,2})(?!\s*°))?/gi;
  let m;
  while ((m = re.exec(text))) {
    const unit = m[3].toLowerCase();
    const n = parseFloat((m[2] || m[1]).replace(',', '.')); // on prend la durée haute
    let sec = unit.startsWith('h') ? n * 3600 : unit.startsWith('s') ? n : n * 60;
    if (unit.startsWith('h') && m[4]) sec += parseInt(m[4], 10) * 60;
    if (sec >= 10 && sec <= 24 * 3600) out.push({ sec: Math.round(sec), label: m[0].trim() });
  }
  return out;
}
const fmtClock = (s) => {
  s = Math.max(0, Math.ceil(s));
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), x = s % 60;
  return h ? `${h}:${String(m).padStart(2, '0')}:${String(x).padStart(2, '0')}` : `${m}:${String(x).padStart(2, '0')}`;
};

// Minuteurs : continuent quand on change d'étape, sonnent et vibrent à la fin.
const timers = [];
let audioCtx;
function unlockAudio() {
  try { audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)(); audioCtx.resume(); } catch {}
}
function ring() {
  navigator.vibrate?.([400, 200, 400, 200, 400]);
  if (!audioCtx) return;
  const t0 = audioCtx.currentTime;
  for (let i = 0; i < 6; i++) {
    const o = audioCtx.createOscillator(), g = audioCtx.createGain();
    o.type = 'sine'; o.frequency.value = i % 2 ? 660 : 880;
    g.gain.setValueAtTime(0.0001, t0 + i * 0.35);
    g.gain.exponentialRampToValueAtTime(0.4, t0 + i * 0.35 + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + i * 0.35 + 0.3);
    o.connect(g).connect(audioCtx.destination);
    o.start(t0 + i * 0.35); o.stop(t0 + i * 0.35 + 0.32);
  }
}
function startTimer(label, sec) {
  unlockAudio();
  if (window.Notification && Notification.permission === 'default') Notification.requestPermission().catch(() => {});
  timers.push({ id: Math.random().toString(36).slice(2), label, total: sec, end: Date.now() + sec * 1000, paused: null, done: false });
  drawTimers();
}
function drawTimers() {
  const bar = $('#cook-timers');
  if (!bar) return;
  bar.innerHTML = timers.map((t) => {
    const left = t.paused ?? (t.end - Date.now()) / 1000;
    return `<div class="timer ${t.done ? 'ring' : ''}" data-id="${t.id}">
      <span class="t-label">${esc(t.label)}</span>
      <b class="t-time">${t.done ? 'Terminé !' : fmtClock(left)}</b>
      ${t.done ? '' : `<button class="t-btn" data-act="pause" aria-label="${t.paused != null ? 'Reprendre' : 'Pause'}">${t.paused != null ? '▶' : '❚❚'}</button>
      <button class="t-btn" data-act="plus" aria-label="Ajouter une minute">+1</button>`}
      <button class="t-btn" data-act="stop" aria-label="Arrêter">✕</button>
    </div>`;
  }).join('');
  bar.hidden = !timers.length;
}
function tickTimers() {
  let changed = false;
  for (const t of timers) {
    if (t.done || t.paused != null) continue;
    if (Date.now() >= t.end) {
      t.done = true; changed = true;
      ring();
      if (document.hidden && window.Notification?.permission === 'granted') {
        navigator.serviceWorker?.ready.then((reg) => reg.showNotification('⏰ Minuteur terminé', { body: t.label, tag: t.id, requireInteraction: true })).catch(() => {});
      }
    }
  }
  const bar = $('#cook-timers');
  if (!bar) return;
  if (changed) return drawTimers();
  for (const t of timers) {
    const el = bar.querySelector(`[data-id="${t.id}"] .t-time`);
    if (el && !t.done) el.textContent = fmtClock(t.paused ?? (t.end - Date.now()) / 1000);
  }
  // une sonnerie toutes les 4 s tant qu'un minuteur terminé n'est pas arrêté
  if (timers.some((t) => t.done) && Math.floor(Date.now() / 1000) % 4 === 0) ring();
}

async function cookMode(r) {
  const steps = [];
  let section = '';
  for (const s of r.steps || []) s.startsWith('## ') ? (section = s.slice(3)) : steps.push({ text: s, section });
  if (!steps.length) return;
  let i = Math.min(+sessionStorage.getItem(`cook.${r.id}`) || 0, steps.length - 1);
  let lock = null;
  const keepAwake = async () => { try { lock = await navigator.wakeLock?.request('screen'); } catch {} };
  await keepAwake();
  const onVis = () => { if (document.visibilityState === 'visible') keepAwake(); };
  document.addEventListener('visibilitychange', onVis);
  const el = document.createElement('div');
  el.className = 'cook';
  el.setAttribute('role', 'dialog');
  el.setAttribute('aria-label', 'Mode cuisine');
  document.body.appendChild(el);
  document.body.style.overflow = 'hidden';
  const ingredients = (r.ingredients || []).map((l) => l.startsWith('## ') ? `<li class="section">${esc(l.slice(3))}</li>` : `<li>${esc(l)}</li>`).join('');
  el.innerHTML = `
    <div class="cook-top">
      <h2>${esc(r.title)}</h2>
      <div style="display:flex;gap:6px">
        ${ingredients ? `<button class="btn small" id="cook-ing">Ingrédients</button>` : ''}
        <button class="icon-btn" id="cook-x" aria-label="Fermer le mode cuisine">${ICON.x}</button>
      </div>
    </div>
    <div class="progress"><i></i></div>
    <div class="cook-main">
      <div class="cook-step" id="cook-step"></div>
      <aside class="cook-ing" id="cook-ing-panel" hidden><h3>Ingrédients</h3><ul>${ingredients}</ul></aside>
    </div>
    <div class="cook-timers" id="cook-timers" hidden></div>
    <div class="cook-nav">
      <button class="btn" id="cook-prev">← Précédente</button>
      <button class="btn primary" id="cook-next"></button>
    </div>`;
  const draw = () => {
    sessionStorage.setItem(`cook.${r.id}`, i);
    const st = steps[i];
    const durs = findDurations(st.text);
    $('.progress > i', el).style.width = `${((i + 1) / steps.length) * 100}%`;
    $('#cook-step', el).innerHTML = `
      <div class="num">Étape ${i + 1} sur ${steps.length}${st.section ? ` · ${esc(st.section)}` : ''}</div>
      <p>${esc(st.text)}</p>
      ${durs.length ? `<div class="timer-starts">${durs.map((d, k) => `<button class="btn timer-start" data-k="${k}">⏱ Lancer ${fmtClock(d.sec)}</button>`).join('')}</div>` : ''}
      <button class="btn small ghost" id="cook-custom" style="margin-top:14px;align-self:flex-start">+ Minuteur personnalisé</button>`;
    $$('.timer-start', el).forEach((b) => b.onclick = () => {
      const d = durs[+b.dataset.k];
      startTimer(`Étape ${i + 1} · ${st.text.slice(0, 40)}${st.text.length > 40 ? '…' : ''}`, d.sec);
    });
    $('#cook-custom', el).onclick = () => {
      const v = prompt('Durée du minuteur (en minutes) :', '5');
      const n = parseFloat(String(v || '').replace(',', '.'));
      if (n > 0) startTimer(`Minuteur ${fmtClock(n * 60)}`, Math.round(n * 60));
    };
    $('#cook-prev', el).disabled = i === 0;
    $('#cook-next', el).textContent = i === steps.length - 1 ? 'Terminé ✓' : 'Suivante →';
  };
  $('#cook-x', el).onclick = close;
  $('#cook-ing', el)?.addEventListener('click', () => { const pnl = $('#cook-ing-panel', el); pnl.hidden = !pnl.hidden; });
  $('#cook-prev', el).onclick = () => { if (i > 0) { i--; draw(); } };
  $('#cook-next', el).onclick = () => {
    if (i < steps.length - 1) { i++; draw(); }
    else { sessionStorage.removeItem(`cook.${r.id}`); close(); toast('Bon appétit ! 🍽️'); }
  };
  $('#cook-timers', el).addEventListener('click', (e) => {
    const b = e.target.closest('.t-btn'); if (!b) return;
    const t = timers.find((x) => x.id === b.closest('.timer').dataset.id); if (!t) return;
    if (b.dataset.act === 'stop') timers.splice(timers.indexOf(t), 1);
    if (b.dataset.act === 'plus') { if (t.paused != null) t.paused += 60; else t.end += 60000; }
    if (b.dataset.act === 'pause') {
      if (t.paused != null) { t.end = Date.now() + t.paused * 1000; t.paused = null; }
      else t.paused = (t.end - Date.now()) / 1000;
    }
    drawTimers();
  });
  // balayage gauche / droite
  let x0 = null;
  el.addEventListener('touchstart', (e) => { x0 = e.touches[0].clientX; }, { passive: true });
  el.addEventListener('touchend', (e) => {
    if (x0 == null) return;
    const dx = e.changedTouches[0].clientX - x0; x0 = null;
    if (Math.abs(dx) > 70) (dx < 0 ? $('#cook-next', el) : $('#cook-prev', el)).click();
  });
  const key = (e) => {
    if (e.key === 'ArrowRight' || e.key === ' ') { e.preventDefault(); $('#cook-next', el).click(); }
    if (e.key === 'ArrowLeft') $('#cook-prev', el).click();
    if (e.key === 'Escape') close();
  };
  const tick = setInterval(tickTimers, 250);
  function close() {
    if (timers.some((t) => !t.done) && !confirm('Des minuteurs tournent encore. Quitter le mode cuisine les arrête. Quitter ?')) return;
    timers.length = 0;
    clearInterval(tick);
    lock?.release?.().catch(() => {});
    document.removeEventListener('keydown', key);
    document.removeEventListener('visibilitychange', onVis);
    document.body.style.overflow = '';
    el.remove();
    window.__cookCleanup = null;
  }
  window.__cookCleanup = close;
  document.addEventListener('keydown', key);
  draw();
  drawTimers();
}

// ---------- Formulaire ----------
function renderForm(r, isNew) {
  document.title = `${isNew ? 'Nouvelle recette' : r.title} · Recettes`;
  window.scrollTo(0, 0);
  const tags = new Set(r.tags || []);
  const allTags = [...new Set([...KNOWN_TAGS, ...store.state.recipes.flatMap((x) => x.tags || []), ...tags])];
  let photo = { image: r.image, imageCredit: r.imageCredit };

  app.innerHTML = `
    <form class="form" id="form" autocomplete="off">
      <a class="back" href="${isNew ? '#/' : `#/r/${encodeURIComponent(r.id)}`}">${ICON.back} Annuler</a>
      <h1>${isNew ? 'Nouvelle recette' : 'Modifier la recette'}</h1>
      <div class="field">
        <label for="f-title">Titre</label>
        <input type="text" id="f-title" required value="${esc(r.title)}" placeholder="Ex. Frites de patate douce au airfryer">
      </div>
      <div class="field">
        <span class="label">Photo</span>
        <div class="form-photo">
          <div class="thumb" id="f-thumb"></div>
          <button type="button" class="btn" id="f-photo">${ICON.camera} Choisir une photo</button>
          <span class="hint">Sans photo, j'en cherche une libre de droits à l'enregistrement.</span>
        </div>
      </div>
      <div class="field">
        <label for="f-summary">Description <span class="hint">(facultatif)</span></label>
        <input type="text" id="f-summary" value="${esc(r.summary)}" placeholder="Une phrase pour donner envie">
      </div>
      <div class="row">
        <div class="field"><label for="f-serv">Portions</label><input type="number" id="f-serv" min="1" inputmode="numeric" value="${r.servings ?? ''}"></div>
        <div class="field"><label for="f-prep">Préparation (min)</label><input type="number" id="f-prep" min="0" inputmode="numeric" value="${r.prepTime ?? ''}"></div>
        <div class="field"><label for="f-cook">Cuisson (min)</label><input type="number" id="f-cook" min="0" inputmode="numeric" value="${r.cookTime ?? ''}"></div>
      </div>
      <div class="field">
        <span class="label">Tags</span>
        <div class="tag-picker" id="f-tags">
          ${allTags.map((t) => `<button type="button" class="chip" data-tag="${esc(t)}" aria-pressed="${tags.has(t)}">${esc(t)}</button>`).join('')}
          <input type="text" id="f-newtag" placeholder="+ autre tag" style="width:130px;border:1px dashed var(--line);border-radius:999px;padding:7px 12px;background:transparent" enterkeyhint="done">
        </div>
      </div>
      <div class="field">
        <label for="f-ing">Ingrédients <span class="hint">— un par ligne. « ## Pâte » pour un sous-titre.</span></label>
        <textarea id="f-ing" placeholder="200 g de farine&#10;2 œufs&#10;1 pincée de sel">${esc((r.ingredients || []).join('\n'))}</textarea>
      </div>
      <div class="field">
        <label for="f-steps">Étapes <span class="hint">— une par ligne.</span></label>
        <textarea id="f-steps" style="min-height:200px" placeholder="Préchauffer le four à 180 °C.&#10;Mélanger la farine et les œufs.">${esc((r.steps || []).join('\n'))}</textarea>
      </div>
      <div class="field">
        <label for="f-notes">Notes <span class="hint">(astuces, variantes)</span></label>
        <textarea id="f-notes" style="min-height:90px">${esc(r.notes)}</textarea>
      </div>
      <div class="field">
        <label for="f-source">Source <span class="hint">(lien ou livre)</span></label>
        <input type="text" id="f-source" value="${esc(r.source)}">
      </div>
      <fieldset class="field nutri-form">
        <legend class="label">Valeurs nutritionnelles <span class="hint">(facultatif)</span></legend>
        <button type="button" class="btn small primary" id="f-calc" style="margin-bottom:12px">⚡ Calculer depuis les ingrédients</button>
        <div class="row">
          <div class="field"><label for="f-nper">Valeurs pour</label>
            <select id="f-nper">
              <option value="portion">1 portion</option>
              <option value="recipe">la recette entière</option>
              <option value="100g">100 g</option>
            </select></div>
          <div class="field"><label for="f-kcal">Calories (kcal)</label><input type="number" id="f-kcal" min="0" step="any" inputmode="decimal" value="${r.nutrition?.kcal ?? ''}"></div>
          <div class="field"><label for="f-carbs">Glucides (g)</label><input type="number" id="f-carbs" min="0" step="any" inputmode="decimal" value="${r.nutrition?.carbs ?? ''}"></div>
          <div class="field"><label for="f-prot">Protéines (g)</label><input type="number" id="f-prot" min="0" step="any" inputmode="decimal" value="${r.nutrition?.protein ?? ''}"></div>
          <div class="field"><label for="f-fat">Lipides (g)</label><input type="number" id="f-fat" min="0" step="any" inputmode="decimal" value="${r.nutrition?.fat ?? ''}"></div>
          <div class="field"><label for="f-weight">Poids du plat cuit (g)</label><input type="number" id="f-weight" min="0" step="any" inputmode="decimal" value="${r.weight ?? ''}"></div>
        </div>
      </fieldset>
      <div class="form-actions">
        <a class="btn" href="${isNew ? '#/' : `#/r/${encodeURIComponent(r.id)}`}">Annuler</a>
        <button class="btn primary" type="submit" id="f-save">Enregistrer</button>
      </div>
    </form>`;

  $('#f-nper').value = r.nutrition?.per || 'portion';
  let nutritionSources = r.nutritionSources || null;
  const runCalc = () => openCalc({
    lines: $('#f-ing').value.split('\n').map((x) => x.trim()).filter(Boolean),
    servings: parseFloat($('#f-serv').value) || null,
    saved: nutritionSources || {},
    onApply: (t, sources) => {
      nutritionSources = sources;
      $('#f-nper').value = 'recipe';
      const r1 = (v) => (Math.round(v * 10) / 10).toString();
      $('#f-kcal').value = Math.round(t.kcal); $('#f-carbs').value = r1(t.carbs); $('#f-prot').value = r1(t.protein); $('#f-fat').value = r1(t.fat);
      $('fieldset.nutri-form').scrollIntoView({ behavior: 'smooth', block: 'center' });
      toast('Valeurs calculées. Pense à enregistrer.');
    },
  });
  $('#f-calc').addEventListener('click', runCalc);
  if (openCalcOnEdit) { openCalcOnEdit = false; setTimeout(runCalc, 300); }
  const drawThumb = () => {
    $('#f-thumb').innerHTML = imgHtml({ ...r, ...photo, tags: [...tags] });
    hydrateImages($('#f-thumb'));
  };
  drawThumb();

  $('#f-photo').addEventListener('click', () => openPhotoDialog({ ...r, title: $('#f-title').value || r.title }, (patch) => { photo = patch; drawThumb(); }));
  $('#f-tags').addEventListener('click', (e) => {
    const b = e.target.closest('.chip');
    if (!b) return;
    const t = b.dataset.tag;
    tags.has(t) ? tags.delete(t) : tags.add(t);
    b.setAttribute('aria-pressed', tags.has(t));
  });
  $('#f-newtag').addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' && e.key !== ',') return;
    e.preventDefault();
    const t = normalizeTag(e.target.value);
    if (!t) return;
    tags.add(t);
    if (!$(`.chip[data-tag="${CSS.escape(t)}"]`)) {
      e.target.insertAdjacentHTML('beforebegin', `<button type="button" class="chip" data-tag="${esc(t)}" aria-pressed="true">${esc(t)}</button>`);
    } else $(`.chip[data-tag="${CSS.escape(t)}"]`).setAttribute('aria-pressed', 'true');
    e.target.value = '';
  });

  $('#form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const pending = normalizeTag($('#f-newtag').value);
    if (pending) tags.add(pending);
    const lines = (v) => v.split('\n').map((s) => s.trim()).filter(Boolean);
    const num = (v) => (v === '' ? null : Math.max(0, parseInt(v, 10)) || null);
    const out = {
      ...r,
      title: $('#f-title').value.trim(),
      summary: $('#f-summary').value.trim(),
      servings: num($('#f-serv').value),
      prepTime: num($('#f-prep').value),
      cookTime: num($('#f-cook').value),
      tags: [...tags],
      ingredients: lines($('#f-ing').value),
      steps: lines($('#f-steps').value).map((s) => s.replace(/^\d+[.)]\s+/, '')),
      notes: $('#f-notes').value.trim(),
      source: $('#f-source').value.trim(),
      ...photo,
    };
    const dec = (id) => { const v = $(id).value.replace(',', '.'); return v === '' ? null : Math.max(0, parseFloat(v)); };
    const nut = { per: $('#f-nper').value, kcal: dec('#f-kcal'), carbs: dec('#f-carbs'), protein: dec('#f-prot'), fat: dec('#f-fat') };
    out.nutrition = ['kcal', 'carbs', 'protein', 'fat'].some((k) => nut[k] != null) ? nut : null;
    out.weight = dec('#f-weight');
    out.nutritionSources = out.nutrition ? nutritionSources : null;
    delete out.remoteImage; delete out.imageData;
    if (!out.title) return;
    if (isNew) out.id = store.newId(out.title);
    const me = ensureName();
    if (me) { if (isNew) out.addedBy = me; else out.updatedBy = me; }
    const btn = $('#f-save');
    btn.disabled = true;
    if (!out.image) {
      btn.textContent = 'Recherche d’une photo…';
      Object.assign(out, await autoPhoto(out).catch(() => ({})));
    }
    await store.saveRecipe(out);
    draft = null;
    toast(isNew ? 'Recette ajoutée' : 'Recette enregistrée');
    go(`r/${encodeURIComponent(out.id)}`);
  });
}

// Photo par défaut : première photo libre de droits trouvée pour le titre.
async function autoPhoto(r) {
  const results = await searchFreePhotos(r.photoQuery || r.title);
  for (const p of results.slice(0, 3)) {
    const patch = await adoptRemotePhoto(r, p.url, p.credit).catch(() => null);
    if (patch) return patch;
  }
  return {};
}
async function adoptRemotePhoto(r, url, credit) {
  try {
    const blob = await resizeToJpeg(url);
    return { image: await store.storeImage(store.slugify(r.title), blob), imageCredit: credit || null };
  } catch {
    return { image: url, imageCredit: credit || null }; // le site refuse la copie : on affiche l'original
  }
}

// ---------- Dialogue photo ----------
function openPhotoDialog(r, onDone) {
  dialog.innerHTML = `
    <div class="sheet-inner">
      <h2>Photo de la recette</h2>
      <p class="lead">Prends ta propre photo ou choisis-en une libre de droits.</p>
      <div class="option-list">
        <label class="option" for="ph-file">
          <span class="ic">${ICON.camera}</span>
          <span><b>Ma photo</b><small>Appareil photo ou galerie</small></span>
        </label>
        <input type="file" id="ph-file" accept="image/*" hidden>
      </div>
      <form id="ph-search" style="display:flex;gap:8px">
        <input type="search" id="ph-q" value="${esc(r.title)}" style="flex:1;border:1px solid var(--line);border-radius:999px;padding:10px 16px;background:var(--surface)" aria-label="Rechercher une photo libre de droits">
        <button class="btn" type="submit">${ICON.search}</button>
      </form>
      <div class="photo-results" id="ph-results"></div>
      <div class="sheet-actions">
        ${r.image ? '<button class="btn danger" id="ph-remove">Retirer la photo</button>' : ''}
        <button class="btn" id="ph-close">Fermer</button>
      </div>
    </div>`;
  dialog.showModal();
  const close = () => dialog.close();
  $('#ph-close', dialog).onclick = close;
  $('#ph-remove', dialog)?.addEventListener('click', () => { 
    // on retient la photo refusée pour ne pas qu'elle revienne automatiquement
    const photoSkip = [...(r.photoSkip || []), r.imageCredit?.link || r.image].filter((x) => x && /^https?:/.test(x));
    onDone({ image: '', imageCredit: null, photoSkip });
    close();
  });
  $('#ph-file', dialog).addEventListener('change', async (e) => {
    const f = e.target.files[0];
    if (!f) return;
    toast('Préparation de la photo…');
    try {
      const blob = await resizeToJpeg(f);
      const path = await store.storeImage(store.slugify(r.title || 'recette'), blob);
      close();
      onDone({ image: path, imageCredit: null });
    } catch (err) { toast(`Photo illisible : ${err.message}`); }
  });
  const search = async () => {
    const box = $('#ph-results', dialog);
    box.innerHTML = '<p class="hint">Recherche…</p>';
    const res = await searchFreePhotos($('#ph-q', dialog).value);
    if (!res.length) { box.innerHTML = '<p class="hint">Aucune photo trouvée. Essaie un mot plus simple (ex. « lasagnes »).</p>'; return; }
    box.innerHTML = res.map((p, i) => `<button type="button" data-i="${i}" title="${esc(p.credit.author)} · ${esc(p.credit.license)}"><img src="${esc(p.thumb)}" alt="" loading="lazy"></button>`).join('');
    $$('button', box).forEach((b) => b.addEventListener('click', async () => {
      const p = res[+b.dataset.i];
      box.innerHTML = '<p class="hint">Enregistrement…</p>';
      const patch = await adoptRemotePhoto(r, p.url, p.credit);
      close();
      onDone(patch);
    }));
  };
  $('#ph-search', dialog).addEventListener('submit', (e) => { e.preventDefault(); search(); });
  search();
}

// ---------- Dialogue d'ajout ----------
function openAddDialog() {
  dialog.innerHTML = `
    <div class="sheet-inner">
      <h2>Ajouter une recette</h2>
      <p class="lead">Choisis le plus rapide pour toi.</p>
      <div class="option-list">
        <button class="option" data-a="write"><span class="ic">${ICON.pen}</span><span><b>L'écrire</b><small>Formulaire simple</small></span></button>
        <button class="option" data-a="url"><span class="ic">${ICON.link}</span><span><b>Depuis un lien</b><small>Marmiton, 750g, Cuisine AZ, BBC Good Food… tout site au format standard schema.org</small></span></button>
        <button class="option" data-a="text"><span class="ic">${ICON.text}</span><span><b>Coller du texte</b><small>Depuis un message, une note, un PDF…</small></span></button>
        <label class="option" for="add-file"><span class="ic">${ICON.file}</span><span><b>Importer un fichier</b><small>Paprika (.paprikarecipes), Mealie / Tandoor (.json), page web (.html), sauvegarde de cette appli</small></span></label>
        <input type="file" id="add-file" hidden accept=".json,.paprikarecipes,.paprikarecipe,.zip,.html,.htm,.txt,.md">
      </div>
      <div id="add-extra"></div>
      <div class="sheet-actions"><button class="btn" id="add-close">Fermer</button></div>
    </div>`;
  dialog.showModal();
  $('#add-close', dialog).onclick = () => dialog.close();
  const extra = $('#add-extra', dialog);

  $$('.option[data-a]', dialog).forEach((b) => b.addEventListener('click', () => {
    const a = b.dataset.a;
    if (a === 'write') { draft = null; dialog.close(); go('new'); return; }
    if (a === 'url') {
      extra.innerHTML = `<form id="add-url-f" class="field"><label for="add-url">Lien de la recette</label>
        <input type="url" id="add-url" placeholder="https://…" required inputmode="url">
        <button class="btn primary" type="submit" style="margin-top:8px">Importer</button></form>`;
      $('#add-url', dialog).focus();
      $('#add-url-f', dialog).addEventListener('submit', async (e) => {
        e.preventDefault();
        const btn = $('button[type=submit]', e.target);
        btn.disabled = true; btn.textContent = 'Lecture de la page…';
        try {
          const [r] = await fromUrl($('#add-url', dialog).value.trim());
          await openDraft(r);
        } catch (err) {
          btn.disabled = false; btn.textContent = 'Importer';
          toast(`Import impossible : ${err.message}. Essaie « Coller du texte ».`, 5000);
        }
      });
    }
    if (a === 'text') {
      extra.innerHTML = `<form id="add-text-f" class="field"><label for="add-text">Texte de la recette</label>
        <textarea id="add-text" placeholder="Titre&#10;&#10;Ingrédients&#10;200 g de farine&#10;…&#10;&#10;Préparation&#10;Mélanger…"></textarea>
        <button class="btn primary" type="submit" style="margin-top:8px">Continuer</button></form>`;
      $('#add-text', dialog).focus();
      $('#add-text-f', dialog).addEventListener('submit', async (e) => {
        e.preventDefault();
        await openDraft(fromText($('#add-text', dialog).value));
      });
    }
  }));

  $('#add-file', dialog).addEventListener('change', async (e) => {
    const f = e.target.files[0];
    if (!f) return;
    try {
      const list = await fromFile(f);
      if (list.length === 1) return openDraft(list[0]);
      if (!confirm(`${list.length} recettes trouvées. Les importer toutes ?`)) return;
      dialog.close();
      await importMany(list);
    } catch (err) { toast(`Import impossible : ${err.message}`, 5000); }
  });
}

async function prepareImported(r, existingIds) {
  if (!r.id || existingIds.has(r.id)) {
    const base = store.slugify(r.title);
    let id = base, i = 2;
    while (existingIds.has(id)) id = `${base}-${i++}`;
    r.id = id;
  }
  existingIds.add(r.id);
  if (r.imageData) {
    try {
      const blob = await resizeToJpeg(await (await fetch(r.imageData)).blob());
      r.image = await store.storeImage(r.id, blob);
    } catch {}
  } else if (r.remoteImage && !r.image) {
    let host = '';
    try { host = new URL(r.source || r.remoteImage).hostname.replace(/^www\./, ''); } catch {}
    r.image = r.remoteImage;
    r.imageCredit = { source: host, author: host, link: r.source || '' };
  }
  delete r.imageData; delete r.remoteImage;
  return r;
}
async function openDraft(r) {
  draft = await prepareImported(r, new Set(store.state.recipes.map((x) => x.id)));
  draft.addedBy = draft.addedBy || '';
  draft.id = '';
  dialog.close();
  if (location.hash === '#/new') route(); else go('new');
}
async function importMany(list) {
  toast(`Import de ${list.length} recettes…`, 10000);
  const ids = new Set(store.state.recipes.map((x) => x.id));
  const out = [];
  const me = ensureName();
  for (const r of list) { const x = await prepareImported(r, ids); if (me && !x.addedBy) x.addedBy = me; out.push(x); }
  await store.saveMany(out);
  toast(`${out.length} recettes importées`);
  go('');
}

// ---------- Courses ----------
function openAddToShop(r, lines, servings) {
  dialog.innerHTML = `
    <div class="sheet-inner">
      <h2>Ajouter aux courses</h2>
      <p class="lead">${esc(r.title)}${servings ? ` · ${servings} pers.` : ''}<br>Décoche ce que tu as déjà.</p>
      <ul class="shop-pick">
        ${lines.map((l, i) => {
          const staple = shop.aisleOf(l) === 'Épices & condiments';
          return `<li><label><input type="checkbox" data-i="${i}" ${staple ? '' : 'checked'}><span>${esc(l)}</span></label></li>`;
        }).join('')}
      </ul>
      <div class="sheet-actions">
        <button class="btn" id="sp-cancel">Annuler</button>
        <button class="btn primary" id="sp-ok">Ajouter</button>
      </div>
    </div>`;
  dialog.showModal();
  $('#sp-cancel', dialog).onclick = () => dialog.close();
  $('#sp-ok', dialog).onclick = () => {
    const picked = $$('input:checked', dialog).map((c) => lines[+c.dataset.i]);
    const n = shop.addItems(picked, { recipe: r.title, recipeId: r.id, by: myName() || undefined });
    dialog.close();
    toast(n ? `${n} article${n > 1 ? 's' : ''} ajouté${n > 1 ? 's' : ''} aux courses` : 'Rien à ajouter');
  };
}

function renderShopping() {
  document.title = 'Courses · Recettes';
  const all = shop.items();
  const todo = all.filter((i) => !i.done);
  const done = all.filter((i) => i.done);
  const itemHtml = (i) => `
    <li class="${i.done ? 'done' : ''}">
      <label><input type="checkbox" data-id="${i.id}" ${i.done ? 'checked' : ''}>
        <span>${esc(i.text)}${i.recipe ? `<small>${esc(i.recipe)}${i.by ? ` · ${esc(i.by)}` : ''}</small>` : i.by ? `<small>${esc(i.by)}</small>` : ''}</span>
      </label>
    </li>`;
  app.innerHTML = `
    <section class="shop">
      <a class="back" href="#/">${ICON.back} Recettes</a>
      <div class="shop-head">
        <h1>Courses</h1>
        <p>${todo.length ? `${todo.length} article${todo.length > 1 ? 's' : ''} à acheter` : all.length ? 'Tout est acheté 🎉' : 'La liste est vide'}${store.getConfig().token ? ' · partagée' : ' · sur cet appareil'}</p>
      </div>
      <form id="shop-add" class="search" style="margin:14px 0">
        <svg viewBox="0 0 24 24"><path d="M12 5v14M5 12h14"/></svg>
        <input type="text" id="shop-in" placeholder="Ajouter un article (ex. 6 œufs)" autocomplete="off" enterkeyhint="done">
      </form>
      ${todo.length ? shop.groupByAisle(todo).map(([label, its]) => `
        <div class="aisle">
          <h2><span aria-hidden="true">${shop.aisleEmoji(label)}</span> ${esc(label)} <span class="n">${its.length}</span></h2>
          <ul class="shop-list">${its.map(itemHtml).join('')}</ul>
        </div>`).join('') : ''}
      ${done.length ? `
        <div class="aisle done-group">
          <h2>✓ Dans le panier <span class="n">${done.length}</span></h2>
          <ul class="shop-list">${done.map(itemHtml).join('')}</ul>
        </div>` : ''}
      ${!all.length ? `<div class="empty"><h2>Rien pour l’instant</h2><p>Sur une recette, touche « 🛒 Ajouter aux courses », ou ajoute un article ci-dessus.</p></div>` : ''}
      ${all.length ? `<div class="detail-actions" style="margin-top:22px">
        ${navigator.share ? '<button class="btn" id="shop-share">Partager la liste</button>' : '<button class="btn" id="shop-copy">Copier la liste</button>'}
        ${done.length ? '<button class="btn" id="shop-clean">Retirer les articles cochés</button>' : ''}
        <button class="btn danger" id="shop-clear">Tout effacer</button>
      </div>` : ''}
    </section>`;
  $('#shop-add').addEventListener('submit', (e) => {
    e.preventDefault();
    const v = $('#shop-in').value.trim();
    if (!v) return;
    shop.addItems(v.split(/\s*[,;]\s*|\n/).filter(Boolean), { by: myName() || undefined });
    renderShopping();
    $('#shop-in').focus();
  });
  $$('.shop-list input').forEach((c) => c.addEventListener('change', () => {
    shop.toggle(c.dataset.id, c.checked);
    setTimeout(renderShopping, 250);
  }));
  $('#shop-share')?.addEventListener('click', () => navigator.share({ title: 'Liste de courses', text: shop.shareText() }).catch(() => {}));
  $('#shop-copy')?.addEventListener('click', async () => { await navigator.clipboard.writeText(shop.shareText()); toast('Liste copiée'); });
  $('#shop-clean')?.addEventListener('click', () => { shop.removeIds(done.map((i) => i.id)); renderShopping(); });
  $('#shop-clear')?.addEventListener('click', () => { if (confirm('Effacer toute la liste de courses ?')) { shop.clearAll(); renderShopping(); } });
}
function updateCartBadge() {
  const n = shop.remaining();
  const b = $('#cart-badge');
  b.hidden = !n;
  b.textContent = n > 99 ? '99+' : n;
}
shop.onShopChange((fromRemote) => {
  updateCartBadge();
  if (fromRemote && location.hash.startsWith('#/courses') && !document.activeElement?.matches('#shop-in')) renderShopping();
});
updateCartBadge();

// ---------- Planning de la semaine ----------
const DAY = (d) => d.toLocaleDateString('fr-FR', { weekday: 'long' });
const DAYSHORT = (d) => d.toLocaleDateString('fr-FR', { weekday: 'short', day: 'numeric', month: 'short' });
const cap = (t) => t.charAt(0).toUpperCase() + t.slice(1);
const defaultMeal = (r) => (r?.tags?.includes('Petit-déj') ? 'Petit-déj' : r?.tags?.includes('Snack') ? 'Snack' : new Date().getHours() < 14 ? 'Midi' : 'Soir');

// openPlan({ recipe, servings }) : choisir le jour ; openPlan({ date }) : choisir la recette
function openPlan({ recipe = null, servings = null, date = null }) {
  const days = Array.from({ length: 14 }, (_, i) => { const d = new Date(); d.setDate(d.getDate() + i); return d; });
  const st = { recipe, date: date || planning.iso(days[0]), meal: defaultMeal(recipe), servings: servings || parseInt(recipe?.servings, 10) || 2, q: '' };
  const recipeList = () => {
    const q = norm(st.q);
    return store.state.recipes.filter((x) => !q || norm(`${x.title} ${(x.tags || []).join(' ')}`).includes(q))
      .sort((a, b) => (b.favorite ? 1 : 0) - (a.favorite ? 1 : 0) || a.title.localeCompare(b.title, 'fr'));
  };
  const draw = () => {
    dialog.innerHTML = `
      <div class="sheet-inner plan-sheet">
        <h2>${st.recipe ? `Planifier « ${esc(st.recipe.title)} »` : `Ajouter un repas · ${esc(cap(DAYSHORT(planning.fromIso(st.date))))}`}</h2>
        ${st.recipe ? '' : `
          <div class="search" style="margin:10px 0"><svg viewBox="0 0 24 24"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>
            <input type="search" id="pl-q" placeholder="Chercher une recette" value="${esc(st.q)}" autocomplete="off"></div>
          <ul class="plan-pick">${recipeList().map((x) => `<li><button type="button" data-rid="${esc(x.id)}">${x.favorite ? '♥ ' : ''}${esc(x.title)}</button></li>`).join('') || '<li class="muted">Aucune recette</li>'}</ul>`}
        ${st.recipe ? `
          <h3>Quel jour ?</h3>
          <div class="chips plan-days">${days.map((d) => { const v = planning.iso(d); return `<button type="button" class="chip" aria-pressed="${v === st.date}" data-date="${v}">${esc(cap(DAYSHORT(d)))}</button>`; }).join('')}</div>
          <h3>Quel repas ?</h3>
          <div class="chips">${planning.MEALS.map((m) => `<button type="button" class="chip" aria-pressed="${m === st.meal}" data-meal="${m}">${m}</button>`).join('')}</div>
          <h3>Pour combien ?</h3>
          <span class="servings"><button type="button" id="pl-minus" aria-label="Moins">−</button><output>${st.servings} pers.</output><button type="button" id="pl-plus" aria-label="Plus">+</button></span>
          <div class="sheet-actions">
            <button class="btn" id="pl-cancel">${date && !recipe ? 'Retour' : 'Annuler'}</button>
            <button class="btn primary" id="pl-ok">Ajouter au planning</button>
          </div>` : `<div class="sheet-actions"><button class="btn" id="pl-cancel">Annuler</button></div>`}
      </div>`;
    $('#pl-q', dialog)?.addEventListener('input', (e) => {
      st.q = e.target.value;
      const pos = e.target.selectionStart;
      draw();
      const i = $('#pl-q', dialog); i.focus(); i.setSelectionRange(pos, pos);
    });
    $$('[data-rid]', dialog).forEach((b) => b.onclick = () => {
      st.recipe = store.getRecipe(b.dataset.rid);
      st.meal = defaultMeal(st.recipe);
      st.servings = parseInt(st.recipe.servings, 10) || 2;
      draw();
    });
    $$('[data-date]', dialog).forEach((b) => b.onclick = () => { st.date = b.dataset.date; draw(); });
    $$('[data-meal]', dialog).forEach((b) => b.onclick = () => { st.meal = b.dataset.meal; draw(); });
    $('#pl-minus', dialog)?.addEventListener('click', () => { st.servings = Math.max(1, st.servings - 1); draw(); });
    $('#pl-plus', dialog)?.addEventListener('click', () => { st.servings += 1; draw(); });
    $('#pl-cancel', dialog).onclick = () => { if (date && !recipe && st.recipe) { st.recipe = null; draw(); } else dialog.close(); };
    $('#pl-ok', dialog)?.addEventListener('click', () => {
      planning.plan({ date: st.date, meal: st.meal, recipeId: st.recipe.id, title: st.recipe.title, servings: st.servings, by: myName() || undefined });
      dialog.close();
      toast(`Prévu ${DAY(planning.fromIso(st.date))} (${st.meal.toLowerCase()})`);
      if (location.hash.startsWith('#/semaine')) renderWeek(weekOffset);
    });
  };
  draw();
  if (!dialog.open) dialog.showModal();
}

let weekOffset = 0;
function renderWeek(offset = 0) {
  weekOffset = offset;
  document.title = 'Semaine · Recettes';
  const days = planning.weekDays(offset);
  const from = planning.iso(days[0]), to = planning.iso(days[6]);
  const list = planning.inRange(from, to);
  const today = planning.iso(new Date());
  const label = offset === 0 ? 'Cette semaine' : offset === 1 ? 'Semaine prochaine' : offset === -1 ? 'Semaine dernière' : `Semaine du ${days[0].toLocaleDateString('fr-FR', { day: 'numeric', month: 'long' })}`;
  const range = `${days[0].toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' })} – ${days[6].toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' })}`;
  const entryHtml = (e) => {
    const r = store.getRecipe(e.recipeId);
    return `<li class="plan-entry">
      <a href="#/r/${encodeURIComponent(e.recipeId)}">
        <span class="plan-thumb">${r ? imgHtml(r) : '<div class="placeholder">🍽️</div>'}</span>
        <span class="plan-txt"><small>${esc(e.meal)}${e.servings ? ` · ${e.servings} pers.` : ''}${e.by ? ` · ${esc(e.by)}` : ''}</small><b>${esc(r?.title || e.title)}</b></span>
      </a>
      <button class="plan-del" data-del="${e.id}" aria-label="Retirer du planning">${ICON.x}</button>
    </li>`;
  };
  app.innerHTML = `
    <section class="week">
      <a class="back" href="#/">${ICON.back} Recettes</a>
      <div class="week-head">
        <button class="icon-btn" id="wk-prev" aria-label="Semaine précédente">${ICON.back}</button>
        <div><h1>${label}</h1><p>${range} · ${list.length} repas prévu${list.length > 1 ? 's' : ''}${store.getConfig().token ? ' · partagé' : ''}</p></div>
        <button class="icon-btn flip" id="wk-next" aria-label="Semaine suivante">${ICON.back}</button>
      </div>
      ${offset !== 0 ? '<p style="text-align:center;margin:0 0 10px"><a href="#/semaine">Revenir à cette semaine</a></p>' : ''}
      <div class="week-grid">
        ${days.map((d) => {
          const v = planning.iso(d);
          const its = list.filter((e) => e.date === v);
          return `<div class="day ${v === today ? 'today' : ''} ${v < today ? 'past' : ''}">
            <h2>${esc(cap(DAY(d)))} <span>${d.getDate()}</span></h2>
            <ul>${its.map(entryHtml).join('')}</ul>
            <button class="day-add" data-add="${v}">+ Ajouter</button>
          </div>`;
        }).join('')}
      </div>
      ${list.length ? `<div class="detail-actions" style="margin-top:22px;justify-content:center">
        <button class="btn primary" id="wk-shop">🛒 Ajouter la semaine aux courses</button>
      </div>` : `<div class="empty"><h2>Rien de prévu</h2><p>Touche « + Ajouter » sur un jour, ou « 📅 Planifier » sur une recette.</p></div>`}
    </section>`;
  hydrateImages(app);
  $('#wk-prev').onclick = () => go(`semaine/${offset - 1}`);
  $('#wk-next').onclick = () => go(`semaine/${offset + 1}`);
  $$('[data-add]').forEach((b) => b.onclick = () => openPlan({ date: b.dataset.add }));
  $$('[data-del]').forEach((b) => b.onclick = () => { planning.remove([b.dataset.del]); renderWeek(offset); });
  $('#wk-shop')?.addEventListener('click', () => openWeekShop(list.filter((e) => e.date >= (offset === 0 ? today : from)), label));
}

function openWeekShop(list, label) {
  const merged = planning.mergeLines(planning.linesFor(list, store.getRecipe));
  if (!merged.length) return toast('Ces recettes n’ont pas d’ingrédients');
  const groups = shop.groupByAisle(merged.map((m, i) => ({ ...m, i, aisle: shop.aisleOf(m.text) })));
  dialog.innerHTML = `
    <div class="sheet-inner">
      <h2>Courses · ${esc(label.toLowerCase())}</h2>
      <p class="lead">${list.length} repas · quantités additionnées. Décoche ce que tu as déjà.</p>
      ${groups.map(([aisle, its]) => `
        <h3 class="pick-aisle">${shop.aisleEmoji(aisle)} ${esc(aisle)}</h3>
        <ul class="shop-pick">${its.map((m) => `<li><label><input type="checkbox" data-i="${m.i}" ${aisle === 'Épices & condiments' ? '' : 'checked'}><span>${esc(m.text)}<small>${esc(m.recipes.join(', '))}</small></span></label></li>`).join('')}</ul>`).join('')}
      <div class="sheet-actions">
        <button class="btn" id="ws-cancel">Annuler</button>
        <button class="btn primary" id="ws-ok">Ajouter</button>
      </div>
    </div>`;
  dialog.showModal();
  $('#ws-cancel', dialog).onclick = () => dialog.close();
  $('#ws-ok', dialog).onclick = () => {
    const picked = $$('input:checked', dialog).map((c) => merged[+c.dataset.i].text);
    const n = shop.addItems(picked, { recipe: `Planning (${label.toLowerCase()})`, by: myName() || undefined });
    dialog.close();
    toast(n ? `${n} article${n > 1 ? 's' : ''} ajouté${n > 1 ? 's' : ''} aux courses` : 'Rien à ajouter');
  };
}
planning.onPlanChange((fromRemote) => {
  if (fromRemote && location.hash.startsWith('#/semaine') && !dialog.open) renderWeek(weekOffset);
});

// ---------- Réglages ----------
function fmtSync(d) {
  if (!d) return 'jamais';
  const now = new Date();
  const time = d.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
  const days = Math.floor((new Date(now.toDateString()) - new Date(d.toDateString())) / 864e5);
  if (days === 0) return `aujourd’hui à ${time}`;
  if (days === 1) return `hier à ${time}`;
  return `le ${d.toLocaleDateString('fr-FR', { day: 'numeric', month: 'long' })} à ${time}`;
}

function openSettings() {
  const c = store.getConfig();
  const pending = store.pendingCount();
  const last = store.lastSync();
  const tokenSteps = `
        <ol style="padding-left:20px;color:var(--ink-2)">
          <li>Ouvre <a href="https://github.com/settings/personal-access-tokens/new" target="_blank" rel="noopener">github.com → Nouveau jeton</a>.</li>
          <li>Nom : « Recettes ». Expiration : la plus longue proposée.</li>
          <li><b>Repository access</b> : « Only select repositories » → <b>${esc(c.repo)}</b>.</li>
          <li><b>Permissions</b> → « Add permissions » → cherche <b>contents</b> et coche-le, puis passe-le en <b>Read and write</b>.</li>
          <li>« Generate token », copie-le et colle-le ci-dessous.</li>
        </ol>`;
  const tokenForm = `
      <form id="set-f">
        <div class="row">
          <div class="field"><label for="s-owner">Compte GitHub</label><input type="text" id="s-owner" value="${esc(c.owner)}" autocapitalize="off"></div>
          <div class="field"><label for="s-repo">Dépôt</label><input type="text" id="s-repo" value="${esc(c.repo)}" autocapitalize="off"></div>
        </div>
        <div class="field"><label for="s-token">Jeton d'accès</label><input type="password" id="s-token" value="${esc(c.token)}" placeholder="github_pat_…" autocapitalize="off" autocomplete="off"></div>
        <div class="sheet-actions" style="justify-content:flex-start">
          <button class="btn primary" type="submit">Enregistrer et tester</button>
          ${c.token ? '<button class="btn" type="button" id="s-forget">Oublier le jeton</button>' : ''}
        </div>
      </form>`;
  const hr = '<hr style="border:0;border-top:1px solid var(--line);margin:20px 0">';

  dialog.innerHTML = `
    <div class="sheet-inner">
      <h2>Réglages</h2>
      <form id="s-me-f" class="field" style="margin-top:12px">
        <label for="s-me">Ton prénom <span class="hint">(affiché sur les recettes que tu ajoutes depuis cet appareil)</span></label>
        <div style="display:flex;gap:8px"><input type="text" id="s-me" value="${esc(myName())}" placeholder="Ex. Vincent" style="flex:1"><button class="btn" type="submit">OK</button></div>
      </form>
      ${c.token ? `
        <p class="lead" style="margin-bottom:8px">✓ Synchronisation activée sur cet appareil.</p>
        <p style="margin:0 0 4px">Dernière synchronisation : <b>${fmtSync(last)}</b></p>
        <p style="margin:0 0 12px;color:var(--ink-2)">${pending ? `${pending} modification${pending > 1 ? 's' : ''} en attente d’envoi.` : 'Tout est à jour.'}${store.state.lastError ? `<br><span style="color:var(--accent)">${esc(store.state.lastError)}</span>` : ''}</p>
        <div class="sheet-actions" style="justify-content:flex-start;margin-top:0">
          <button class="btn" id="s-sync">Synchroniser maintenant</button>
        </div>
        ${hr}
        <h3 style="font:650 19px var(--serif);margin:0 0 6px">Ajouter un appareil ou une personne</h3>
        <p style="margin:0 0 12px;color:var(--ink-2)">Scanne ce QR code avec l’appareil photo de l’autre téléphone ou tablette : l’appli s’ouvre déjà connectée, et vous pourrez ajouter des recettes tous les deux.</p>
        <div id="s-qr-box"></div>
        <div class="sheet-actions" style="justify-content:flex-start;margin-top:0">
          <button class="btn primary" id="s-qr">Afficher le QR code</button>
          <button class="btn" id="s-copy">Copier le lien</button>
        </div>
        <p style="font-size:13px;color:var(--ink-2);margin:10px 0 0">🔒 Ce QR code donne le droit de modifier tes recettes : ne le montre qu’à ta famille.</p>
        ${hr}
        <details>
          <summary style="cursor:pointer;font-weight:600">Connexion GitHub</summary>
          ${tokenSteps}
          ${tokenForm}
        </details>
      ` : `
        <p class="lead">Pour que les ajouts apparaissent sur tous vos appareils, l’appli les enregistre dans le dépôt GitHub.</p>
        <form id="s-join" class="field">
          <label for="s-join-in">On t’a envoyé un lien ou un QR code ?</label>
          <span class="hint">Scanne le QR code avec l’appareil photo, ou colle le lien ici.</span>
          <input type="text" id="s-join-in" placeholder="https://…#setup=…" autocapitalize="off" autocomplete="off">
          <button class="btn primary" type="submit" style="margin-top:8px;align-self:flex-start">Se connecter</button>
        </form>
        ${hr}
        <details>
          <summary style="cursor:pointer;font-weight:600">Sinon, créer un jeton (2 min)</summary>
          ${tokenSteps}
        </details>
        ${tokenForm}
        ${pending ? `<p style="margin:14px 0 0">${pending} modification${pending > 1 ? 's' : ''} pour l’instant seulement sur cet appareil.</p>` : ''}
      `}
      ${hr}
      <div class="sheet-actions" style="justify-content:flex-start;margin-top:0">
        <button class="btn" id="s-export">Exporter mes recettes (.json)</button>
        <button class="btn ghost" id="s-close">Fermer</button>
      </div>
    </div>`;
  dialog.showModal();
  $('#s-close', dialog).onclick = () => dialog.close();
  $('#s-me-f', dialog).addEventListener('submit', (e) => {
    e.preventDefault();
    const n = $('#s-me', dialog).value.trim();
    n ? localStorage.setItem('recettes.me', n) : localStorage.removeItem('recettes.me');
    toast(n ? `Enchanté ${n} !` : 'Prénom retiré');
  });
  $('#s-forget', dialog)?.addEventListener('click', () => {
    if (!confirm('Oublier le jeton sur cet appareil ? Les ajouts ne seront plus synchronisés.')) return;
    store.setConfig({ ...c, token: '' }); toast('Jeton oublié sur cet appareil'); openSettings();
  });
  $('#s-sync', dialog)?.addEventListener('click', async () => { await store.refresh(); await store.sync(); toast(store.state.lastError || 'Synchronisé ✓'); openSettings(); });
  $('#s-qr', dialog)?.addEventListener('click', async (e) => {
    const box = $('#s-qr-box', dialog);
    if (box.innerHTML) { box.innerHTML = ''; e.target.textContent = 'Afficher le QR code'; return; }
    const { default: qrcode } = await import('./vendor/qrcode.js');
    const qr = qrcode(0, 'M');
    qr.addData(store.setupLink());
    qr.make();
    box.innerHTML = `<div style="background:#fff;padding:14px;border-radius:14px;width:min(280px,100%);margin:0 0 12px">${qr.createSvgTag({ cellSize: 6, margin: 0, scalable: true })}</div>`;
    $('svg', box).style.cssText = 'width:100%;height:auto;display:block';
    e.target.textContent = 'Masquer le QR code';
  });
  $('#s-copy', dialog)?.addEventListener('click', async () => {
    try { await navigator.clipboard.writeText(store.setupLink()); toast('Lien copié. Envoie-le uniquement à ta famille.'); }
    catch { prompt('Copie ce lien :', store.setupLink()); }
  });
  $('#s-join', dialog)?.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!store.applySetup($('#s-join-in', dialog).value)) { toast('Lien non reconnu. Vérifie qu’il est complet.', 5000); return; }
    await connectAfterSetup();
  });
  $('#s-export', dialog).onclick = () => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([store.exportJSON()], { type: 'application/json' }));
    a.download = `recettes-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
  };
  $('#set-f', dialog).addEventListener('submit', async (e) => {
    e.preventDefault();
    const next = { ...c, owner: $('#s-owner', dialog).value.trim(), repo: $('#s-repo', dialog).value.trim(), token: $('#s-token', dialog).value.trim() };
    store.setConfig(next);
    try {
      await store.testToken();
      toast('Connexion réussie ✓');
      shop.refreshShop(); planning.refreshPlan();
      await store.refresh();
      await store.sync();
      dialog.close();
    } catch (err) { toast(err.message, 6000); }
  });
}

async function connectAfterSetup() {
  try {
    await store.testToken();
    shop.refreshShop(); planning.refreshPlan();
    await store.refresh();
    await store.sync();
    if (dialog.open) dialog.close();
    const standalone = matchMedia('(display-mode: standalone)').matches || navigator.standalone;
    toast(standalone ? 'Connecté ✓ Tu peux ajouter des recettes.' : 'Connecté ✓ Installe maintenant l’appli sur l’écran d’accueil.', 6000);
  } catch (err) {
    toast(`Connexion impossible : ${err.message}`, 6000);
  }
}

// ---------- Indicateur de synchro ----------
function updateStatus() {
  const el = $('#sync-status');
  const n = store.pendingCount();
  const hasToken = !!store.getConfig().token;
  el.classList.remove('warn');
  if (store.state.syncing) { el.hidden = false; el.textContent = 'Envoi…'; return; }
  if (store.state.lastError && (n || !store.state.recipes.length)) { el.hidden = false; el.classList.add('warn'); el.textContent = store.state.lastError; return; }
  if (n) { el.hidden = false; el.classList.toggle('warn', !hasToken); el.textContent = hasToken ? `${n} en attente` : `${n} sur cet appareil`; return; }
  el.hidden = true;
}
$('#sync-status').addEventListener('click', openSettings);

// ---------- Démarrage ----------
$('#fab-add').addEventListener('click', openAddDialog);
$('#btn-settings').addEventListener('click', openSettings);
dialog.addEventListener('click', (e) => { if (e.target === dialog) dialog.close(); });

let renderQueued = false;
store.subscribe(() => {
  updateStatus();
  if (renderQueued) return;
  renderQueued = true;
  requestAnimationFrame(() => {
    renderQueued = false;
    const h = location.hash.replace(/^#\/?/, '');
    // ne pas effacer un formulaire en cours de saisie
    if (!h) { if ($('#grid')) { renderGrid(); $('.hero p').textContent = `${store.state.recipes.length} recette${store.state.recipes.length > 1 ? 's' : ''} dans le carnet`; } else renderHome(); }
    else if (h.startsWith('r/') && !document.querySelector('.cook') && !dialog.open) route();
  });
});

window.addEventListener('online', () => { store.refresh(); shop.refreshShop(); planning.refreshPlan(); });
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') { store.refresh(); shop.refreshShop(); planning.refreshPlan(); } });

// Partage vers l'appli (Android) : ?url=… ou ?text=…
const params = new URLSearchParams(location.search);
const sharedUrl = params.get('url') || (params.get('text') || '').match(/https?:\/\/\S+/)?.[0];

const setupMatch = location.hash.match(/^#setup=([A-Za-z0-9_-]+)/);
if (setupMatch) {
  history.replaceState(null, '', location.pathname + location.search + '#/');
  if (store.applySetup(setupMatch[1])) setTimeout(connectAfterSetup, 300);
  else setTimeout(() => toast('Lien de configuration invalide', 5000), 300);
}

route();
store.init().then(async () => {
  shop.refreshShop(); planning.refreshPlan();
  if (sharedUrl) {
    history.replaceState(null, '', location.pathname + '#/');
    toast('Import de la recette partagée…', 6000);
    try { const [r] = await fromUrl(sharedUrl); await openDraft(r); } catch (e) { toast(`Import impossible : ${e.message}`, 5000); }
  }
});

if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('sw.js').catch((e) => console.warn('SW', e));
}
