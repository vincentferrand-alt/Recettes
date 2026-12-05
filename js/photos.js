// Photos : redimensionnement local et recherche de photos libres de droits.

const MAX = 1400;

export async function resizeToJpeg(source, max = MAX, quality = 0.82) {
  const bmp = await loadBitmap(source);
  const scale = Math.min(1, max / Math.max(bmp.width, bmp.height));
  const w = Math.round(bmp.width * scale), h = Math.round(bmp.height * scale);
  const canvas = document.createElement('canvas');
  canvas.width = w; canvas.height = h;
  canvas.getContext('2d').drawImage(bmp, 0, 0, w, h);
  return new Promise((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Conversion impossible'))), 'image/jpeg', quality));
}

async function loadBitmap(source) {
  if (typeof source === 'string') {
    const res = await fetch(source, { mode: 'cors' });
    if (!res.ok) throw new Error(`Image inaccessible (${res.status})`);
    source = await res.blob();
  }
  try {
    return await createImageBitmap(source, { imageOrientation: 'from-image' });
  } catch {
    // Repli (anciens Safari)
    const url = URL.createObjectURL(source);
    const img = new Image();
    img.src = url;
    await img.decode();
    URL.revokeObjectURL(url);
    return img;
  }
}

// Recherche de photos réelles sous licence libre (Openverse, puis Wikimedia Commons).
export async function searchFreePhotos(query) {
  const q = query.trim();
  if (!q) return [];
  const results = [];
  try {
    const res = await fetch(`https://api.openverse.org/v1/images/?q=${encodeURIComponent(q)}&license_type=commercial,modification&page_size=18&mature=false`);
    if (res.ok) {
      const j = await res.json();
      for (const it of j.results || []) {
        results.push({
          thumb: it.thumbnail || it.url,
          url: it.url,
          credit: { author: it.creator || 'Auteur inconnu', license: `${(it.license || '').toUpperCase()} ${it.license_version || ''}`.trim(), link: it.foreign_landing_url || it.url, source: it.provider || 'Openverse' },
        });
      }
    }
  } catch (e) { console.warn('Openverse', e); }
  if (results.length < 6) {
    try {
      const api = `https://commons.wikimedia.org/w/api.php?action=query&generator=search&gsrsearch=${encodeURIComponent(`filetype:bitmap ${q}`)}&gsrnamespace=6&gsrlimit=18&prop=imageinfo&iiprop=url|extmetadata&iiurlwidth=900&format=json&origin=*`;
      const j = await (await fetch(api)).json();
      for (const p of Object.values(j.query?.pages || {})) {
        const ii = p.imageinfo?.[0];
        if (!ii) continue;
        const md = ii.extmetadata || {};
        results.push({
          thumb: ii.thumburl, url: ii.thumburl,
          credit: {
            author: (md.Artist?.value || 'Wikimedia Commons').replace(/<[^>]+>/g, '').trim(),
            license: md.LicenseShortName?.value || 'Licence libre',
            link: ii.descriptionurl, source: 'Wikimedia Commons',
          },
        });
      }
    } catch (e) { console.warn('Wikimedia', e); }
  }
  return results;
}
