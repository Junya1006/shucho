// 写真の読み込み・縮小・撮影日取得
import { readExifDate } from './exif.js';

function loadImage(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => { resolve(img); setTimeout(() => URL.revokeObjectURL(url), 1000); };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('この画像形式は読み込めませんでした')); };
    img.src = url;
  });
}

function resize(img, maxSide, quality) {
  const w = img.naturalWidth, h = img.naturalHeight;
  const scale = Math.min(1, maxSide / Math.max(w, h));
  const cw = Math.round(w * scale), ch = Math.round(h * scale);
  const canvas = document.createElement('canvas');
  canvas.width = cw; canvas.height = ch;
  const ctx = canvas.getContext('2d');
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, 0, 0, cw, ch);
  return new Promise((resolve, reject) => {
    canvas.toBlob(async blob => {
      if (!blob) return reject(new Error('画像の変換に失敗しました'));
      resolve({ buf: await blob.arrayBuffer(), type: 'image/jpeg', w: cw, h: ch });
    }, 'image/jpeg', quality);
  });
}

// 戻り値: { full, thumb, exifDate, fileDate }
export async function processImage(file) {
  const raw = await file.arrayBuffer();
  const exifDate = readExifDate(raw);
  const img = await loadImage(file);
  const full = await resize(img, 1280, 0.82);
  const thumb = await resize(img, 360, 0.74);
  // EXIFが無い場合の予備：ファイル更新日時（直前に撮影・取得されたものは「今」になるため除外）
  let fileDate = null;
  if (file.lastModified && Math.abs(Date.now() - file.lastModified) > 10 * 60 * 1000) {
    const d = new Date(file.lastModified);
    fileDate = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  }
  return { full, thumb, exifDate, fileDate };
}
