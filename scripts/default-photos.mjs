// Ajoute une photo réelle libre de droits aux recettes qui n'en ont pas.
// Lancé par GitHub Actions avant chaque publication (voir .github/workflows/pages.yml).
// Sources : Openverse (Flickr, etc.) puis Wikimedia Commons. Licences permettant la réutilisation.

import { readFile, writeFile, mkdir } from 'node:fs/promises';

const DATA = 'data/recipes.json';
const UA = 'RecettesApp/1.0 (+https://github.com/topics/recipes; static recipe notebook)';
const MAX_BYTES = 4_000_000;

const recipes = JSON.parse(await readFile(DATA, 'utf8'));
await mkdir('images', { recursive: true });

const stripHtml = (s) => String(s || '').replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();

async function openverse(q) {
  const url = `https://api.openverse.org/v1/images/?q=${encodeURIComponent(q)}&license_type=commercial,modification&page_size=10&mature=false&extension=jpg`;
  const res = await fetch(url, { headers: { 'User-Agent': UA } });
  if (!res.ok) throw new Error(`Openverse ${res.status}`);
  const j = await res.json();
  return (j.results || [])
    .filter((r) => !r.width || r.width >= 640)
    .map((r) => ({
      url: r.url,
      credit: {
        author: r.creator || 'Auteur inconnu',
        license: `${String(r.license || '').toUpperCase()} ${r.license_version || ''}`.trim(),
        link: r.foreign_landing_url || r.url,
        source: r.provider || 'Openverse',
      },
    }));
}

async function wikimedia(q) {
  const url = `https://commons.wikimedia.org/w/api.php?action=query&generator=search&gsrsearch=${encodeURIComponent(`filetype:bitmap ${q}`)}&gsrnamespace=6&gsrlimit=10&prop=imageinfo&iiprop=url|extmetadata|size&iiurlwidth=1200&format=json`;
  const res = await fetch(url, { headers: { 'User-Agent': UA } });
  if (!res.ok) throw new Error(`Wikimedia ${res.status}`);
  const j = await res.json();
  return Object.values(j.query?.pages || {})
    .sort((a, b) => a.index - b.index)
    .map((p) => p.imageinfo?.[0])
    .filter((ii) => ii && ii.width >= 640 && /\.jpe?g$/i.test(ii.url))
    .map((ii) => ({
      url: ii.thumburl || ii.url,
      credit: {
        author: stripHtml(ii.extmetadata?.Artist?.value) || 'Wikimedia Commons',
        license: ii.extmetadata?.LicenseShortName?.value || 'Licence libre',
        link: ii.descriptionurl,
        source: 'Wikimedia Commons',
      },
    }));
}

async function download(url) {
  const res = await fetch(url, { headers: { 'User-Agent': UA }, redirect: 'follow' });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const type = res.headers.get('content-type') || '';
  if (!type.startsWith('image/jpeg')) throw new Error(`type ${type}`);
  const buf = Buffer.from(await res.arrayBuffer());
  if (buf.length > MAX_BYTES || buf.length < 15_000) throw new Error(`taille ${buf.length}`);
  return buf;
}

let changed = 0;
for (const r of recipes) {
  if (r.image) continue;
  const q = r.photoQuery || r.title;
  let candidates = [];
  for (const src of [openverse, wikimedia]) {
    try { candidates = candidates.concat(await src(q)); } catch (e) { console.warn(`${r.id}: ${e.message}`); }
  }
  const skip = new Set(r.photoSkip || []);
  for (const c of candidates) {
    if (skip.has(c.credit.link) || skip.has(c.url)) continue;
    try {
      const buf = await download(c.url);
      const path = `images/${r.id}.jpg`;
      await writeFile(path, buf);
      r.image = path;
      r.imageCredit = c.credit;
      changed++;
      console.log(`✓ ${r.title} ← ${c.credit.source} (${c.credit.license}, ${c.credit.author})`);
      break;
    } catch (e) {
      console.warn(`  ${r.id}: ${c.url} ignorée (${e.message})`);
    }
  }
  if (!r.image) console.warn(`✗ ${r.title} : aucune photo trouvée`);
}

if (changed) {
  await writeFile(DATA, JSON.stringify(recipes, null, 2) + '\n');
  console.log(`${changed} photo(s) ajoutée(s).`);
} else {
  console.log('Aucune photo à ajouter.');
}
