// 6軸レーダーチャート（SVG・ライブラリ不使用）

export const AXES = [
  { key: 'sweet',  label: '甘味',           short: '甘味' },
  { key: 'umami',  label: '旨味',           short: '旨味' },
  { key: 'acid',   label: '酸味',           short: '酸味' },
  { key: 'aroma',  label: '香りの華やかさ', short: '華やかさ' },
  { key: 'smooth', label: 'なめらかさ',     short: 'なめらか' },
  { key: 'kire',   label: 'キレ',           short: 'キレ' },
];
export const MAX = 5;

// series: [{ values:{sweet:..}, color:'#..', fill:'rgba(..)', dashed:bool }]
export function radarSVG(series, { size = 280, labels = true, grid = true } = {}) {
  const pad = labels ? 52 : 4;
  const cx = size / 2, cy = size / 2;
  const r = size / 2 - pad;
  const n = AXES.length;
  const pt = (i, v) => {
    const a = (-90 + (360 / n) * i) * Math.PI / 180;
    const rr = r * (v / MAX);
    return [cx + rr * Math.cos(a), cy + rr * Math.sin(a)];
  };
  const f = x => x.toFixed(1);
  const ex = labels ? 26 : 0; // 左右のラベルがはみ出さないよう横に余白を足す
  let s = `<svg class="radar" viewBox="${-ex} 0 ${size + ex * 2} ${size}" width="${size + ex * 2}" height="${size}" role="img" aria-label="レーダーチャート">`;
  if (grid) {
    for (let lv = 1; lv <= MAX; lv++) {
      const pts = AXES.map((_, i) => pt(i, lv).map(f).join(',')).join(' ');
      s += `<polygon points="${pts}" class="rg ${lv === MAX ? 'rg-outer' : ''}"/>`;
    }
    AXES.forEach((_, i) => {
      const [x, y] = pt(i, MAX);
      s += `<line x1="${cx}" y1="${cy}" x2="${f(x)}" y2="${f(y)}" class="ra"/>`;
    });
  }
  for (const se of series) {
    if (!se || !se.values) continue;
    const vals = AXES.map(a => Number(se.values[a.key]) || 0);
    const pts = vals.map((v, i) => pt(i, v).map(f).join(',')).join(' ');
    const color = se.color || 'var(--gold)';
    const fill = se.fill || 'rgba(200,169,106,.28)';
    s += `<polygon points="${pts}" fill="${fill}" stroke="${color}" stroke-width="${labels ? 2 : 1.5}" stroke-linejoin="round" ${se.dashed ? 'stroke-dasharray="5 4"' : ''}/>`;
    if (labels) vals.forEach((v, i) => {
      const [x, y] = pt(i, v);
      s += `<circle cx="${f(x)}" cy="${f(y)}" r="3" fill="${color}"/>`;
    });
  }
  if (labels) {
    AXES.forEach((ax, i) => {
      const a = (-90 + (360 / n) * i) * Math.PI / 180;
      const lx = cx + (r + 18) * Math.cos(a), ly = cy + (r + 18) * Math.sin(a);
      const anchor = Math.abs(Math.cos(a)) < 0.2 ? 'middle' : (Math.cos(a) > 0 ? 'start' : 'end');
      const dy = Math.sin(a) > 0.5 ? 10 : (Math.sin(a) < -0.5 ? -2 : 4);
      s += `<text x="${f(lx)}" y="${f(ly + dy)}" text-anchor="${anchor}" class="rl">${ax.short}</text>`;
    });
  }
  return s + '</svg>';
}
