// JSONバックアップ・復元（写真も含めて1ファイル）
import * as db from './db.js';

export const BACKUP_FORMAT = 'shucho-tasting-backup';
export const SCHEMA_VERSION = 1;

function bufToB64(buf) {
  const u8 = new Uint8Array(buf);
  let s = '';
  for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000));
  return btoa(s);
}
function b64ToBuf(b64) {
  const s = atob(b64);
  const u8 = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) u8[i] = s.charCodeAt(i);
  return u8.buffer;
}

const stamp = () => {
  const d = new Date();
  const p = n => String(n).padStart(2, '0');
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}`;
};

// バックアップファイル(File)を作る。共有シートはユーザー操作直後に呼ぶ必要があるため、作成と共有を分けている。
export async function createBackupFile(appVersion) {
  const [products, tastings, photos, thumbs] = await Promise.all(db.STORES.map(s => db.getAll(s)));
  const data = {
    format: BACKUP_FORMAT,
    schemaVersion: SCHEMA_VERSION,
    appVersion,
    exportedAt: new Date().toISOString(),
    counts: { products: products.length, tastings: tastings.length, photos: photos.length },
    products,
    tastings,
    photos: photos.map(p => ({ id: p.id, type: p.type, w: p.w, h: p.h, data: bufToB64(p.buf) })),
    thumbs: thumbs.map(p => ({ id: p.id, type: p.type, w: p.w, h: p.h, data: bufToB64(p.buf) })),
  };
  const json = JSON.stringify(data);
  return new File([json], `shucho-backup-${stamp()}.json`, { type: 'application/json' });
}

// 共有シート（iPhone：「"ファイル"に保存」）→ 使えなければダウンロード
export async function deliverFile(file) {
  if (navigator.canShare && navigator.canShare({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title: '酒帖バックアップ' });
      return 'shared';
    } catch (e) {
      if (e && e.name === 'AbortError') return 'cancelled';
    }
  }
  const url = URL.createObjectURL(file);
  const a = document.createElement('a');
  a.href = url; a.download = file.name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
  return 'downloaded';
}

// mode: 'merge'（統合：同じ記録は更新日時が新しい方を採用） | 'replace'（全置換）
export async function importBackup(file, mode) {
  let data;
  try { data = JSON.parse(await file.text()); }
  catch { throw new Error('JSONファイルとして読み込めませんでした'); }
  if (!data || data.format !== BACKUP_FORMAT) throw new Error('酒帖のバックアップファイルではありません');
  if ((data.schemaVersion || 0) > SCHEMA_VERSION) throw new Error('より新しいバージョンのアプリで作成されたファイルです。アプリを更新してください');
  for (const k of ['products', 'tastings']) if (!Array.isArray(data[k])) throw new Error('ファイルの内容が不完全です');

  const conv = arr => (arr || []).filter(p => p && p.id && p.data).map(p => ({ id: p.id, type: p.type || 'image/jpeg', w: p.w, h: p.h, buf: b64ToBuf(p.data) }));
  let products = data.products.filter(x => x && x.id);
  let tastings = data.tastings.filter(x => x && x.id && x.productId);
  const photos = conv(data.photos), thumbs = conv(data.thumbs);

  if (mode === 'replace') {
    await db.clearAll();
  } else {
    const newer = async (store, arr) => {
      const cur = new Map((await db.getAll(store)).map(x => [x.id, x]));
      return arr.filter(x => !cur.has(x.id) || (x.updatedAt || '') >= (cur.get(x.id).updatedAt || ''));
    };
    products = await newer('products', products);
    tastings = await newer('tastings', tastings);
  }
  await db.putMany({ products, tastings, photos, thumbs });
  return { products: products.length, tastings: tastings.length, photos: photos.length };
}
