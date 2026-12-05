// Stockage local (IndexedDB) + synchronisation avec le dépôt GitHub.
// Les recettes vivent dans data/recipes.json et les photos dans images/.
// Sans jeton GitHub, les modifications restent sur l'appareil (et peuvent être exportées).

const DB_NAME = 'recettes';
const DATA_PATH = 'data/recipes.json';
const DEFAULT_REPO = { owner: 'vincentferrand-alt', repo: 'Recettes', branch: 'main' };

// ---------- IndexedDB minimal ----------
let dbPromise;
function db() {
  if (!dbPromise) {
    dbPromise = new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => {
        req.result.createObjectStore('kv');
        req.result.createObjectStore('images');
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }
  return dbPromise;
}
async function idb(store, mode, fn) {
  const d = await db();
  return new Promise((resolve, reject) => {
    const tx = d.transaction(store, mode);
    const req = fn(tx.objectStore(store));
    tx.oncomplete = () => resolve(req && req.result);
    tx.onerror = () => reject(tx.error);
  });
}
const kvGet = (k) => idb('kv', 'readonly', (s) => s.get(k));
const kvSet = (k, v) => idb('kv', 'readwrite', (s) => s.put(v, k));
export const imageGet = (k) => idb('images', 'readonly', (s) => s.get(k));
const imageSet = (k, v) => idb('images', 'readwrite', (s) => s.put(v, k));

// ---------- Config ----------
export function getConfig() {
  let saved = {};
  try { saved = JSON.parse(localStorage.getItem('recettes.config') || '{}'); } catch {}
  const guess = { ...DEFAULT_REPO };
  const m = location.hostname.match(/^([^.]+)\.github\.io$/i);
  if (m) {
    guess.owner = m[1];
    const first = location.pathname.split('/').filter(Boolean)[0];
    if (first) guess.repo = first;
  }
  return { ...guess, token: '', ...saved };
}
export function setConfig(cfg) {
  localStorage.setItem('recettes.config', JSON.stringify(cfg));
}
export function rawUrl(path) {
  const c = getConfig();
  return `https://raw.githubusercontent.com/${c.owner}/${c.repo}/${c.branch}/${path}`;
}

export function lastSync() {
  const v = localStorage.getItem('recettes.lastSync');
  return v ? new Date(v) : null;
}
function markSynced() { localStorage.setItem('recettes.lastSync', new Date().toISOString()); }

// Code de configuration à partager (QR code / lien) : contient le jeton, à ne donner qu'à la famille.
export function setupCode() {
  const c = getConfig();
  const json = JSON.stringify({ o: c.owner, r: c.repo, b: c.branch, t: c.token });
  return b64FromUtf8(json).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
export function setupLink() {
  const base = location.origin + location.pathname.replace(/index\.html$/, '');
  return `${base}#setup=${setupCode()}`;
}
// Accepte un lien complet ou le code seul. Renvoie true si la configuration a été appliquée.
export function applySetup(input) {
  const m = String(input || '').trim().match(/(?:#setup=)?([A-Za-z0-9_-]{20,})\s*$/);
  if (!m) return false;
  try {
    const j = JSON.parse(utf8FromB64(m[1].replace(/-/g, '+').replace(/_/g, '/')));
    if (!j.t || !j.o || !j.r) return false;
    setConfig({ ...getConfig(), owner: j.o, repo: j.r, branch: j.b || 'main', token: j.t });
    return true;
  } catch { return false; }
}

// ---------- Etat ----------
let remote = [];                 // dernière version connue du dépôt
let edits = { upserts: {}, deletes: [] }; // modifications pas encore envoyées
let listeners = new Set();
export const state = { recipes: [], syncing: false, lastError: null, loaded: false };

function recompute() {
  const map = new Map(remote.map((r) => [r.id, r]));
  for (const id of edits.deletes) map.delete(id);
  for (const [id, r] of Object.entries(edits.upserts)) map.set(id, r);
  state.recipes = [...map.values()];
  listeners.forEach((fn) => fn(state));
}
export function subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn); }
export function pendingCount() { return Object.keys(edits.upserts).length + edits.deletes.length; }
export function getRecipe(id) { return state.recipes.find((r) => r.id === id); }

// ---------- Utilitaires ----------
export function slugify(s) {
  return (s || 'recette').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
    .replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60) || 'recette';
}
export function newId(title) {
  const base = slugify(title);
  let id = base, i = 2;
  const ids = new Set(state.recipes.map((r) => r.id));
  while (ids.has(id)) id = `${base}-${i++}`;
  return id;
}
function b64FromUtf8(str) {
  const bytes = new TextEncoder().encode(str);
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}
function utf8FromB64(b64) {
  const bin = atob(b64.replace(/\n/g, ''));
  const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
  return new TextDecoder().decode(bytes);
}
async function b64FromBlob(blob) {
  const buf = new Uint8Array(await blob.arrayBuffer());
  let bin = '';
  for (let i = 0; i < buf.length; i += 0x8000) bin += String.fromCharCode(...buf.subarray(i, i + 0x8000));
  return btoa(bin);
}
function sortRecipes(list) {
  return [...list].sort((a, b) => a.title.localeCompare(b.title, 'fr', { sensitivity: 'base' }));
}

// ---------- API GitHub ----------
async function gh(path, opts = {}) {
  const c = getConfig();
  const res = await fetch(`https://api.github.com/repos/${c.owner}/${c.repo}${path ? `/${path}` : ''}`, {
    ...opts,
    headers: {
      Accept: 'application/vnd.github+json',
      Authorization: `Bearer ${c.token}`,
      'X-GitHub-Api-Version': '2022-11-28',
      ...(opts.headers || {}),
    },
    cache: 'no-store',
  });
  if (!res.ok && res.status !== 404) {
    const msg = await res.text().catch(() => '');
    const err = new Error(`GitHub ${res.status} : ${msg.slice(0, 200)}`);
    err.status = res.status;
    throw err;
  }
  return res;
}
async function ghGetFile(path) {
  const c = getConfig();
  const res = await gh(`contents/${path}?ref=${encodeURIComponent(c.branch)}`);
  if (res.status === 404) return { sha: null, text: null };
  const j = await res.json();
  let text = j.content ? utf8FromB64(j.content) : null;
  if (text === null && j.download_url) text = await (await fetch(j.download_url, { cache: 'no-store' })).text();
  return { sha: j.sha, text };
}
async function ghPutFile(path, contentB64, message, sha) {
  const c = getConfig();
  const body = { message, content: contentB64, branch: c.branch };
  if (sha) body.sha = sha;
  const res = await gh(`contents/${path}`, { method: 'PUT', body: JSON.stringify(body) });
  return res.json();
}
export async function testToken() {
  const res = await gh('');
  if (res.status === 404) throw new Error('Dépôt introuvable (vérifie le nom ou les droits du jeton).');
  const j = await res.json();
  if (!j.permissions?.push) throw new Error("Le jeton peut lire le dépôt mais pas écrire. Donne-lui l'accès « Contents : Read and write ».");
  return j;
}

// ---------- Chargement ----------
export async function init() {
  const [cached, savedEdits] = await Promise.all([kvGet('remote'), kvGet('edits')]);
  if (cached) remote = cached;
  if (savedEdits) edits = savedEdits;
  recompute();
  await refresh();
  state.loaded = true;
  recompute();
}

export async function refresh() {
  try {
    let list;
    const c = getConfig();
    if (c.token) {
      const f = await ghGetFile(DATA_PATH);
      list = f.text ? JSON.parse(f.text) : [];
    } else {
      const res = await fetch(`${DATA_PATH}?t=${Date.now()}`, { cache: 'no-store' });
      if (!res.ok) throw new Error(`Chargement impossible (${res.status})`);
      list = await res.json();
    }
    remote = Array.isArray(list) ? list : list.recipes || [];
    await kvSet('remote', remote);
    state.lastError = null;
    if (c.token) markSynced();
  } catch (e) {
    console.warn(e);
    state.lastError = navigator.onLine ? e.message : 'Hors ligne';
  }
  recompute();
  if (pendingCount() && getConfig().token) sync();
}

// ---------- Modifications ----------
export async function saveRecipe(recipe) {
  const now = new Date().toISOString();
  recipe.updatedAt = now;
  recipe.createdAt = recipe.createdAt || now;
  edits.upserts[recipe.id] = recipe;
  edits.deletes = edits.deletes.filter((id) => id !== recipe.id);
  await kvSet('edits', edits);
  recompute();
  scheduleSync();
  return recipe;
}
export async function saveMany(recipes) {
  const now = new Date().toISOString();
  for (const r of recipes) {
    r.createdAt = r.createdAt || now;
    r.updatedAt = now;
    edits.upserts[r.id] = r;
  }
  await kvSet('edits', edits);
  recompute();
  scheduleSync();
}
export async function deleteRecipe(id) {
  delete edits.upserts[id];
  if (remote.some((r) => r.id === id)) edits.deletes.push(id);
  await kvSet('edits', edits);
  recompute();
  scheduleSync();
}

// Enregistre une photo (Blob JPEG déjà redimensionné) et renvoie son chemin dans le dépôt.
export async function storeImage(id, blob) {
  const path = `images/${id}-${Date.now().toString(36)}.jpg`;
  await imageSet(path, blob);
  const pending = (await kvGet('pendingImages')) || [];
  pending.push(path);
  await kvSet('pendingImages', pending);
  return path;
}

// ---------- Synchronisation ----------
let syncTimer;
function scheduleSync() {
  clearTimeout(syncTimer);
  if (getConfig().token) syncTimer = setTimeout(sync, 800);
}

export async function sync() {
  const c = getConfig();
  if (!c.token || state.syncing) return;
  if (!pendingCount()) return;
  state.syncing = true; recompute();
  try {
    // 1. Photos en attente (seulement celles encore utilisées)
    const pending = (await kvGet('pendingImages')) || [];
    const used = new Set(Object.values(edits.upserts).map((r) => r.image));
    const left = [];
    for (const path of pending) {
      if (!used.has(path)) continue;
      const blob = await imageGet(path);
      if (!blob) continue;
      try {
        await ghPutFile(path, await b64FromBlob(blob), `Photo : ${path}`);
      } catch (e) {
        if (e.status !== 422) { left.push(path); throw e; } // 422 = existe déjà
      }
    }
    await kvSet('pendingImages', left);

    // 2. Fichier des recettes (on relit la dernière version pour ne rien écraser)
    const f = await ghGetFile(DATA_PATH);
    const latest = f.text ? JSON.parse(f.text) : [];
    const map = new Map(latest.map((r) => [r.id, r]));
    const names = [];
    for (const id of edits.deletes) { if (map.has(id)) names.push(`− ${map.get(id).title}`); map.delete(id); }
    for (const [id, r] of Object.entries(edits.upserts)) { map.set(id, r); names.push(r.title); }
    const next = sortRecipes([...map.values()]);
    const msg = names.length === 1 ? `Recette : ${names[0]}` : `Recettes : ${names.length} modifications`;
    await ghPutFile(DATA_PATH, b64FromUtf8(JSON.stringify(next, null, 2) + '\n'), msg, f.sha);

    remote = next;
    edits = { upserts: {}, deletes: [] };
    await Promise.all([kvSet('remote', remote), kvSet('edits', edits)]);
    state.lastError = null;
    markSynced();
  } catch (e) {
    console.error(e);
    state.lastError = e.status === 401 ? 'Jeton GitHub invalide ou expiré' : (navigator.onLine ? e.message : 'Hors ligne');
    if (e.status === 409) setTimeout(sync, 1500); // conflit : on réessaie avec la version fraîche
  } finally {
    state.syncing = false;
    recompute();
  }
}

export function exportJSON() {
  return JSON.stringify(sortRecipes(state.recipes), null, 2);
}

export { ghGetFile, ghPutFile, b64FromUtf8 };
