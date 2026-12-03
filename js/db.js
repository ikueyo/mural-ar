// IndexedDB：進度與錄音都存在這台 iPad 上（離線可用）
const DB = 'mural-ar';
let dbp;
function open() {
  dbp ??= new Promise((ok, err) => {
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => {
      r.result.createObjectStore('kv');
      r.result.createObjectStore('rec');
    };
    r.onsuccess = () => ok(r.result);
    r.onerror = () => err(r.error);
  });
  return dbp;
}
async function tx(store, mode, fn) {
  const db = await open();
  return new Promise((ok, err) => {
    const t = db.transaction(store, mode);
    const req = fn(t.objectStore(store));
    t.oncomplete = () => ok(req?.result);
    t.onerror = () => err(t.error);
  });
}
export const get = (k) => tx('kv', 'readonly', (s) => s.get(k));
export const set = (k, v) => tx('kv', 'readwrite', (s) => s.put(v, k));
export const getRec = (k) => tx('rec', 'readonly', (s) => s.get(k));
export const setRec = (k, blob) => tx('rec', 'readwrite', (s) => s.put(blob, k));
export async function clearGroup(group) {
  await tx('kv', 'readwrite', (s) => s.delete('progress:' + group));
  const db = await open();
  await new Promise((ok) => {
    const t = db.transaction('rec', 'readwrite');
    const s = t.objectStore('rec');
    s.openCursor().onsuccess = (e) => {
      const c = e.target.result;
      if (!c) return;
      if (String(c.key).startsWith(group + ':')) c.delete();
      c.continue();
    };
    t.oncomplete = ok;
  });
}
