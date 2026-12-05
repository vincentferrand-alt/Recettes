// Lecture de code-barres avec la caméra, puis valeurs nutritionnelles via Open Food Facts.
// Android/Chrome : détecteur intégré (BarcodeDetector). iPad/Safari et autres : bibliothèque ZXing (js/vendor).

function loadZxing() {
  if (window.ZXing) return Promise.resolve(window.ZXing);
  return new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = 'js/vendor/zxing.min.js';
    s.onload = () => resolve(window.ZXing);
    s.onerror = () => reject(new Error('Lecteur de code-barres indisponible'));
    document.head.appendChild(s);
  });
}

const validEan = (code) => /^\d{8}$|^\d{12,14}$/.test(code);

// Ouvre la caméra ; renvoie le code lu (ou tapé), ou null si on ferme.
export function scanBarcode() {
  return new Promise((resolve) => {
    const el = document.createElement('dialog'); // <dialog> pour passer au-dessus des autres fenêtres ouvertes
    el.className = 'scanner';
    el.setAttribute('role', 'dialog');
    el.setAttribute('aria-label', 'Scanner un code-barres');
    el.innerHTML = `
      <div class="scanner-top">
        <b>Scanner un code-barres</b>
        <button class="icon-btn" data-x aria-label="Fermer"><svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6 6 18"/></svg></button>
      </div>
      <div class="scanner-view">
        <video playsinline muted autoplay></video>
        <div class="scanner-frame" aria-hidden="true"></div>
        <p class="scanner-msg">Vise le code-barres du produit</p>
      </div>
      <form class="scanner-manual">
        <input type="text" inputmode="numeric" pattern="[0-9]*" placeholder="ou tape les chiffres du code" aria-label="Code-barres">
        <button class="btn primary" type="submit">OK</button>
      </form>`;
    document.body.appendChild(el);
    el.showModal();
    el.addEventListener('cancel', (e) => { e.preventDefault(); finish(null); });
    const video = el.querySelector('video');
    const msg = el.querySelector('.scanner-msg');
    let stream = null, reader = null, raf = 0, finished = false;

    const finish = (code) => {
      if (finished) return;
      finished = true;
      cancelAnimationFrame(raf);
      try { reader?.reset(); } catch {}
      stream?.getTracks().forEach((t) => t.stop());
      el.close();
      el.remove();
      if (code) navigator.vibrate?.(80);
      resolve(code || null);
    };
    el.querySelector('[data-x]').onclick = () => finish(null);
    el.querySelector('form').onsubmit = (e) => {
      e.preventDefault();
      const v = e.target.querySelector('input').value.replace(/\D/g, '');
      if (validEan(v)) finish(v); else msg.textContent = 'Le code doit avoir 8 ou 13 chiffres.';
    };

    (async () => {
      const constraints = { video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } }, audio: false };
      try {
        if ('BarcodeDetector' in window) {
          const formats = (await window.BarcodeDetector.getSupportedFormats?.()) || [];
          if (formats.includes('ean_13')) {
            const det = new window.BarcodeDetector({ formats: ['ean_13', 'ean_8', 'upc_a', 'upc_e'].filter((f) => formats.includes(f)) });
            stream = await navigator.mediaDevices.getUserMedia(constraints);
            if (finished) return finish(null);
            video.srcObject = stream;
            await video.play();
            let last = 0;
            const loop = async (t) => {
              if (finished) return;
              if (t - last > 200 && video.readyState >= 2) {
                last = t;
                try {
                  const codes = await det.detect(video);
                  const c = codes.find((x) => validEan(x.rawValue));
                  if (c) return finish(c.rawValue);
                } catch {}
              }
              raf = requestAnimationFrame(loop);
            };
            raf = requestAnimationFrame(loop);
            return;
          }
        }
        const ZX = await loadZxing();
        if (finished) return;
        const hints = new Map();
        hints.set(ZX.DecodeHintType.POSSIBLE_FORMATS, [ZX.BarcodeFormat.EAN_13, ZX.BarcodeFormat.EAN_8, ZX.BarcodeFormat.UPC_A, ZX.BarcodeFormat.UPC_E]);
        hints.set(ZX.DecodeHintType.TRY_HARDER, true);
        reader = new ZX.BrowserMultiFormatReader(hints, 250);
        await reader.decodeFromConstraints(constraints, video, (result) => {
          if (result && validEan(result.getText())) finish(result.getText());
        });
      } catch (e) {
        msg.textContent = e && e.name === 'NotAllowedError'
          ? 'Accès à la caméra refusé. Autorise-le dans les réglages, ou tape le code ci-dessous.'
          : 'Caméra indisponible. Tape le code ci-dessous.';
        el.querySelector('.scanner-manual input').focus();
      }
    })();
  });
}

// Fiche produit Open Food Facts → valeurs pour 100 g.
export async function fetchProduct(code) {
  const url = `https://world.openfoodfacts.org/api/v2/product/${encodeURIComponent(code)}.json?fields=code,product_name,product_name_fr,generic_name_fr,brands,quantity,nutriments,image_front_small_url`;
  const res = await fetch(url);
  if (!res.ok && res.status !== 404) throw new Error(`Open Food Facts indisponible (${res.status})`);
  const j = await res.json();
  if (!j.product || j.status === 0) throw new Error('Produit inconnu sur Open Food Facts');
  const p = j.product, n = p.nutriments || {};
  const num = (v) => (v === undefined || v === null || v === '' ? null : Math.round(parseFloat(v) * 100) / 100);
  let kcal = num(n['energy-kcal_100g']);
  if (kcal == null && n.energy_100g != null) kcal = Math.round(parseFloat(n.energy_100g) / 4.184);
  const label = [p.product_name_fr || p.product_name || p.generic_name_fr || `Produit ${code}`, (p.brands || '').split(',')[0].trim()].filter(Boolean).join(' · ');
  if (kcal == null) throw new Error(`« ${label} » n’a pas de valeurs nutritionnelles sur Open Food Facts`);
  return {
    code, name: `${label} (code-barres)`, label, quantity: p.quantity || '', image: p.image_front_small_url || '',
    kcal, carbs: num(n.carbohydrates_100g), protein: num(n.proteins_100g), fat: num(n.fat_100g), sugar: num(n.sugars_100g), fiber: num(n.fiber_100g),
  };
}

