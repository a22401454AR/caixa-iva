// Persistência local (IndexedDB): funciona sem internet e os dados ficam no próprio dispositivo.

const DB_NAME = 'caixa-iva-restaurante';
const DB_VERSION = 1;
let dbPromise = null;

function open() {
  if (!dbPromise) {
    dbPromise = new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains('kv')) db.createObjectStore('kv');
        if (!db.objectStoreNames.contains('files')) db.createObjectStore('files', { keyPath: 'id' });
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }
  return dbPromise;
}

function tx(store, mode, fn) {
  return open().then(db => new Promise((resolve, reject) => {
    const t = db.transaction(store, mode);
    const s = t.objectStore(store);
    let result;
    Promise.resolve(fn(s)).then(r => { result = r; });
    t.oncomplete = () => resolve(result);
    t.onerror = () => reject(t.error);
    t.onabort = () => reject(t.error);
  }));
}
const reqP = r => new Promise((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });

export function emptyState() {
  return {
    version: 1,
    company: { name: '', nif: '', region: 'PT', regime: 'quarterly', cashTolerance: 0 },
    docs: [],
    payments: [],
    sales: [],
    closings: [],
    suppliers: {},
    vatCarry: {},
  };
}

export async function loadState() {
  const s = await tx('kv', 'readonly', st => reqP(st.get('state')));
  const base = emptyState();
  if (!s) return base;
  return { ...base, ...s, company: { ...base.company, ...(s.company || {}) } };
}

export function saveState(state) {
  return tx('kv', 'readwrite', st => { st.put(state, 'state'); });
}

export function putFile(rec) {
  return tx('files', 'readwrite', st => { st.put(rec); });
}
export function getFile(id) {
  return tx('files', 'readonly', st => reqP(st.get(id)));
}
export function deleteFile(id) {
  return tx('files', 'readwrite', st => { st.delete(id); });
}
export function allFiles() {
  return tx('files', 'readonly', st => reqP(st.getAll()));
}
export async function clearAll() {
  await tx('kv', 'readwrite', st => { st.clear(); });
  await tx('files', 'readwrite', st => { st.clear(); });
}

export async function requestPersistence() {
  try { if (navigator.storage?.persist) await navigator.storage.persist(); } catch { /* sem efeito */ }
}
