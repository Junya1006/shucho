// 端末内データベース（IndexedDB）
// ストア構成:
//   products : 客観的な商品情報（銘柄・蔵元・産地・特定名称など）
//   tastings : 主観的なテイスティング記録（飲んだ日・6軸評価・★・メモ）→ productId で products を参照
//   photos   : ラベル写真（長辺1280px JPEG）
//   thumbs   : 一覧用サムネイル（長辺360px JPEG）
// 将来のクラウド同期に備え、全レコードに id(UUID) / createdAt / updatedAt / schema を持たせる。

const DB_NAME = 'shucho-tasting';
const DB_VERSION = 1;
export const STORES = ['products', 'tastings', 'photos', 'thumbs'];

let dbPromise = null;

export function openDB() {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains('products')) {
        const s = db.createObjectStore('products', { keyPath: 'id' });
        s.createIndex('kind', 'kind');
      }
      if (!db.objectStoreNames.contains('tastings')) {
        const s = db.createObjectStore('tastings', { keyPath: 'id' });
        s.createIndex('productId', 'productId');
        s.createIndex('date', 'date');
      }
      if (!db.objectStoreNames.contains('photos')) db.createObjectStore('photos', { keyPath: 'id' });
      if (!db.objectStoreNames.contains('thumbs')) db.createObjectStore('thumbs', { keyPath: 'id' });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return dbPromise;
}

function reqP(req) {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function run(stores, mode, fn) {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(stores, mode);
    let result;
    Promise.resolve(fn(tx)).then(r => { result = r; }, reject);
    tx.oncomplete = () => resolve(result);
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error || new Error('transaction aborted'));
  });
}

export const getAll = store => run([store], 'readonly', tx => reqP(tx.objectStore(store).getAll()));
export const get = (store, id) => run([store], 'readonly', tx => reqP(tx.objectStore(store).get(id)));
export const put = (store, obj) => run([store], 'readwrite', tx => { tx.objectStore(store).put(obj); });
export const remove = (store, id) => run([store], 'readwrite', tx => { tx.objectStore(store).delete(id); });

export const clearAll = () => run(STORES, 'readwrite', tx => { STORES.forEach(s => tx.objectStore(s).clear()); });

// { products:[], tastings:[], photos:[], thumbs:[] } をまとめて1トランザクションで保存
export const putMany = data => run(STORES, 'readwrite', tx => {
  for (const s of STORES) for (const obj of (data[s] || [])) tx.objectStore(s).put(obj);
});

export function uid() {
  if (crypto.randomUUID) return crypto.randomUUID();
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, c => {
    const r = (crypto.getRandomValues(new Uint8Array(1))[0] & 15);
    return (c === 'x' ? r : (r & 3) | 8).toString(16);
  });
}
