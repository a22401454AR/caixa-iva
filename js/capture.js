// Captura de documentos: foto / imagem / PDF -> pré-visualização comprimida + leitura do QR Code AT.

let pdfjsPromise = null;
function loadPdfjs() {
  if (!pdfjsPromise && globalThis.__loadPdfjs) pdfjsPromise = globalThis.__loadPdfjs(); // versão ficheiro único
  if (!pdfjsPromise) {
    pdfjsPromise = import('../vendor/pdfjs/pdf.min.mjs').then(m => {
      m.GlobalWorkerOptions.workerSrc = new URL('../vendor/pdfjs/pdf.worker.min.mjs', import.meta.url).href;
      return m;
    });
  }
  return pdfjsPromise;
}

export function randomId() {
  const b = new Uint8Array(16);
  crypto.getRandomValues(b);
  return [...b].map(x => x.toString(16).padStart(2, '0')).join('');
}

async function hashBuffer(buf) {
  if (globalThis.crypto?.subtle) {
    const h = await crypto.subtle.digest('SHA-256', buf);
    return [...new Uint8Array(h)].map(x => x.toString(16).padStart(2, '0')).join('');
  }
  // Fallback (contexto http na rede local): FNV-1a 32 bits com duas sementes.
  const bytes = new Uint8Array(buf);
  let h1 = 0x811c9dc5, h2 = 0x01000193 ^ bytes.length;
  for (let i = 0; i < bytes.length; i++) {
    h1 = Math.imul(h1 ^ bytes[i], 16777619) >>> 0;
    h2 = Math.imul(h2 ^ bytes[bytes.length - 1 - i], 16777619) >>> 0;
  }
  return 'fnv' + h1.toString(16) + h2.toString(16) + bytes.length.toString(16);
}

function loadImage(blob) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(blob);
    const img = new Image();
    img.onload = () => { URL.revokeObjectURL(url); resolve(img); };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('Não foi possível abrir a imagem')); };
    img.src = url;
  });
}

function toCanvas(src, maxSide) {
  const w = src.naturalWidth || src.width, h = src.naturalHeight || src.height;
  const scale = Math.min(1, maxSide / Math.max(w, h));
  const c = document.createElement('canvas');
  c.width = Math.round(w * scale);
  c.height = Math.round(h * scale);
  const ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, c.width, c.height);
  ctx.drawImage(src, 0, 0, c.width, c.height);
  return c;
}

function canvasToBlob(canvas, type = 'image/jpeg', q = 0.82) {
  return new Promise(res => canvas.toBlob(res, type, q));
}

function looksLikeAT(s) {
  return typeof s === 'string' && /A:[A-Z0-9]+\*B:/.test(s);
}

async function decodeQR(src) {
  // 1) Leitor nativo do sistema (Chrome Android e outros), quando existe.
  if ('BarcodeDetector' in window) {
    try {
      const det = new window.BarcodeDetector({ formats: ['qr_code'] });
      const res = await det.detect(src);
      const hit = res.find(r => looksLikeAT(r.rawValue)) || res[0];
      if (hit?.rawValue) return hit.rawValue;
    } catch { /* continua com jsQR */ }
  }
  // 2) jsQR em várias resoluções (o QR numa foto de fatura costuma ser pequeno).
  if (typeof window.jsQR !== 'function') return null;
  const w = src.naturalWidth || src.width, h = src.naturalHeight || src.height;
  for (const side of [1600, 2400, 1100, 800]) {
    if (side > Math.max(w, h) * 1.05 && side !== 1600) continue;
    const c = toCanvas(src, side);
    const data = c.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, c.width, c.height);
    const r = window.jsQR(data.data, c.width, c.height, { inversionAttempts: 'attemptBoth' });
    if (r?.data) return r.data;
  }
  return null;
}

/**
 * Processa um ficheiro (foto, imagem ou PDF).
 * Devolve { file: registo para IndexedDB, qrRaw: texto do QR ou null }.
 */
export async function processFile(file) {
  const isPdf = file.type === 'application/pdf' || /\.pdf$/i.test(file.name || '');
  const buf = await file.arrayBuffer();
  const hash = await hashBuffer(buf);
  const rec = { id: randomId(), name: file.name || (isPdf ? 'documento.pdf' : 'foto.jpg'), type: isPdf ? 'pdf' : 'image', hash, createdAt: new Date().toISOString() };
  let qrRaw = null;

  if (isPdf) {
    const pdfjs = await loadPdfjs();
    const pdf = await pdfjs.getDocument({ data: new Uint8Array(buf.slice(0)) }).promise;
    rec.pages = pdf.numPages;
    rec.original = new Blob([buf], { type: 'application/pdf' });
    for (let i = 1; i <= Math.min(pdf.numPages, 3); i++) {
      const page = await pdf.getPage(i);
      const viewport = page.getViewport({ scale: 2.5 });
      const c = document.createElement('canvas');
      c.width = Math.floor(viewport.width);
      c.height = Math.floor(viewport.height);
      const ctx = c.getContext('2d', { willReadFrequently: true });
      await page.render({ canvasContext: ctx, viewport }).promise;
      if (i === 1) rec.preview = await canvasToBlob(toCanvas(c, 1600));
      if (!qrRaw) qrRaw = await decodeQR(c);
      if (qrRaw) break;
    }
  } else {
    const img = await loadImage(file);
    qrRaw = await decodeQR(img);
    rec.preview = await canvasToBlob(toCanvas(img, 1600));
  }
  return { file: rec, qrRaw };
}

/** Só imagem (ex.: foto do fecho de caixa em papel), sem leitura de QR. */
export async function processPhoto(file) {
  const img = await loadImage(file);
  const preview = await canvasToBlob(toCanvas(img, 1600));
  return { id: randomId(), name: file.name || 'foto.jpg', type: 'image', preview, createdAt: new Date().toISOString() };
}
