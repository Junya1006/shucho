// 写真のEXIFから撮影日時（DateTimeOriginal）を読み取る。外部ライブラリ不使用。
// JPEG / HEIC どちらも「Exif\0\0 + TIFFヘッダ」を探して解析する。
// 戻り値: 'YYYY-MM-DD' または null

export function readExifDate(buffer) {
  const u8 = new Uint8Array(buffer);
  const dv = new DataView(buffer);
  const limit = Math.min(u8.length - 16, 8 * 1024 * 1024);
  for (let i = 0; i < limit; i++) {
    if (u8[i] === 0x45 && u8[i + 1] === 0x78 && u8[i + 2] === 0x69 && u8[i + 3] === 0x66 &&
        u8[i + 4] === 0 && u8[i + 5] === 0) {
      const t = i + 6;
      const bo = dv.getUint16(t);
      if (bo === 0x4949 || bo === 0x4d4d) {
        const d = parseTiff(dv, t, bo === 0x4949);
        if (d) return d;
      }
    }
  }
  return null;
}

function readAscii(dv, off, count) {
  let s = '';
  for (let i = 0; i < count && off + i < dv.byteLength; i++) {
    const c = dv.getUint8(off + i);
    if (c === 0) break;
    s += String.fromCharCode(c);
  }
  return s;
}

function readIFD(dv, t, off, le, cb) {
  if (off + 2 > dv.byteLength) return;
  const n = dv.getUint16(off, le);
  for (let i = 0; i < n; i++) {
    const e = off + 2 + i * 12;
    if (e + 12 > dv.byteLength) break;
    cb(dv.getUint16(e, le), dv.getUint16(e + 2, le), dv.getUint32(e + 4, le), e + 8);
  }
}

function parseTiff(dv, t, le) {
  try {
    if (dv.getUint16(t + 2, le) !== 42) return null;
    const ifd0 = t + dv.getUint32(t + 4, le);
    let dt = null, exifPtr = null;
    readIFD(dv, t, ifd0, le, (tag, type, count, v) => {
      if (tag === 0x8769) exifPtr = dv.getUint32(v, le);
      if (tag === 0x0132 && type === 2) dt = readAscii(dv, t + dv.getUint32(v, le), count);
    });
    if (exifPtr != null) {
      let orig = null, digi = null;
      readIFD(dv, t, t + exifPtr, le, (tag, type, count, v) => {
        if (tag === 0x9003 && type === 2) orig = readAscii(dv, t + dv.getUint32(v, le), count);
        if (tag === 0x9004 && type === 2) digi = readAscii(dv, t + dv.getUint32(v, le), count);
      });
      dt = orig || digi || dt;
    }
    return toISODate(dt);
  } catch (e) {
    return null;
  }
}

function toISODate(s) {
  if (!s) return null;
  const m = /^(\d{4})[:\-](\d{2})[:\-](\d{2})/.exec(s.trim());
  if (!m) return null;
  const [y, mo, d] = [+m[1], +m[2], +m[3]];
  if (y < 1990 || y > 2100 || mo < 1 || mo > 12 || d < 1 || d > 31) return null;
  return `${m[1]}-${m[2]}-${m[3]}`;
}
