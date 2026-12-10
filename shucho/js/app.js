// 酒帖 — 日本酒・ワイン テイスティング記録 PWA
import * as db from './db.js';
import { AXES, radarSVG } from './radar.js';
import { processImage } from './image.js';
import { SEED } from './seed.js';
import { createBackupFile, deliverFile, importBackup } from './backup.js';

export const APP_VERSION = '0.1.0';

// ---------- 小道具 ----------
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const main = $('#main');
const KIND = { sake: '日本酒', wine: 'ワイン' };
const SAKE_CATS = ['純米大吟醸', '大吟醸', '純米吟醸', '吟醸', '特別純米', '純米', '特別本醸造', '本醸造', '普通酒', 'その他'];
const WINE_COLORS = ['赤', '白', 'ロゼ', 'スパークリング', 'オレンジ', '甘口・デザート'];
const TEMPS = ['冷', '常温', '燗'];
const DATE_SRC = { photo: '写真の撮影日', file: '写真ファイルの日時', today: '今日', manual: '手入力' };
const PREFS = ['北海道','青森県','岩手県','宮城県','秋田県','山形県','福島県','茨城県','栃木県','群馬県','埼玉県','千葉県','東京都','神奈川県','新潟県','富山県','石川県','福井県','山梨県','長野県','岐阜県','静岡県','愛知県','三重県','滋賀県','京都府','大阪府','兵庫県','奈良県','和歌山県','鳥取県','島根県','岡山県','広島県','山口県','徳島県','香川県','愛媛県','高知県','福岡県','佐賀県','長崎県','熊本県','大分県','宮崎県','鹿児島県','沖縄県'];
const COUNTRIES = ['フランス','イタリア','スペイン','ドイツ','ポルトガル','アメリカ','チリ','アルゼンチン','オーストラリア','ニュージーランド','南アフリカ','日本'];
const PRODUCT_FIELDS = ['kind', 'name', 'producer', 'region', 'category', 'rice', 'polish', 'abv', 'grape', 'vintage', 'color'];

const pad2 = n => String(n).padStart(2, '0');
const ymd = d => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
const fmtDate = s => {
  if (!s) return '';
  const [y, m, d] = s.split('-').map(Number);
  const w = '日月火水木金土'[new Date(y, m - 1, d).getDay()];
  return `${y}/${pad2(m)}/${pad2(d)}（${w}）`;
};
const norm = s => (s || '').normalize('NFKC').toLowerCase()
  .replace(/[ァ-ヶ]/g, c => String.fromCharCode(c.charCodeAt(0) - 0x60))
  .replace(/[\s・･\-‐ー〜~'’.,]/g, '');
const productKey = p => `${p.kind}|${norm(p.name)}|${norm(p.producer)}`;
const starsHTML = n => `<span class="stars">${[1, 2, 3, 4, 5].map(i => `<i class="${i <= n ? 'on' : ''}">★</i>`).join('')}</span>`;
const avg = arr => arr.length ? arr.reduce((a, b) => a + b, 0) / arr.length : null;

function toast(msg, ms = 2400) {
  const t = $('#toast');
  t.textContent = msg; t.hidden = false; t.classList.add('show');
  clearTimeout(toast._t);
  toast._t = setTimeout(() => { t.classList.remove('show'); setTimeout(() => { t.hidden = true; }, 250); }, ms);
}

// ---------- データ ----------
const state = { products: new Map(), tastings: [] };
async function loadAll() {
  const [p, t] = await Promise.all([db.getAll('products'), db.getAll('tastings')]);
  state.products = new Map(p.map(x => [x.id, x]));
  state.tastings = t;
}
const prodOf = t => state.products.get(t.productId) || { name: '（不明な銘柄）', kind: 'sake' };
const usageCount = (productId, exceptTastingId) => state.tastings.filter(t => t.productId === productId && t.id !== exceptTastingId).length;

const urlCache = new Map();
async function photoURL(id, store = 'thumbs') {
  if (!id) return null;
  const k = store + ':' + id;
  if (urlCache.has(k)) return urlCache.get(k);
  const rec = await db.get(store, id);
  if (!rec) return null;
  const u = URL.createObjectURL(new Blob([rec.buf], { type: rec.type }));
  urlCache.set(k, u);
  return u;
}
function dropPhotoURL(id) {
  for (const s of ['thumbs:', 'photos:']) {
    const u = urlCache.get(s + id);
    if (u) { URL.revokeObjectURL(u); urlCache.delete(s + id); }
  }
}
async function fillPhotos(root) {
  for (const img of $$('img[data-photo]', root)) {
    const u = await photoURL(img.dataset.photo, img.dataset.store || 'thumbs');
    if (u) img.src = u;
  }
}

// ---------- ルーティング ----------
function parseHash() {
  const h = location.hash.slice(1) || '/list';
  const [path, qs] = h.split('?');
  return { parts: path.split('/').filter(Boolean), q: new URLSearchParams(qs || '') };
}
async function route() {
  const { parts, q } = parseHash();
  const page = parts[0] || 'list';
  document.body.dataset.page = page;
  $$('.tabbar a').forEach(a => a.classList.toggle('on', a.dataset.tab === page));
  window.scrollTo(0, 0);
  try {
    switch (page) {
      case 'new': return await renderForm(null, q);
      case 'edit': return await renderForm(parts[1], q);
      case 'detail': return await renderDetail(parts[1]);
      case 'compare': return await renderCompare(q);
      case 'settings': return await renderSettings();
      default: return await renderList();
    }
  } catch (e) {
    console.error(e);
    main.innerHTML = `<div class="empty"><p>エラーが発生しました</p><small>${esc(e.message)}</small></div>`;
  }
}
const topbar = (title, { back = false, right = '' } = {}) => `
  <header class="topbar">
    ${back ? `<button class="tb-btn" data-act="back" aria-label="戻る">‹ 戻る</button>` : '<span class="tb-space"></span>'}
    <h2>${title}</h2>
    ${right || '<span class="tb-space"></span>'}
  </header>`;
main.addEventListener('click', e => {
  if (e.target.closest('[data-act="back"]')) {
    if (history.length > 1) history.back(); else location.hash = '#/list';
  }
});

// ---------- 一覧 ----------
const listState = { q: '', kind: 'all', sort: 'new' };

function filteredTastings() {
  const nq = norm(listState.q);
  let arr = state.tastings.filter(t => {
    const p = prodOf(t);
    if (listState.kind !== 'all' && p.kind !== listState.kind) return false;
    if (!nq) return true;
    return [p.name, p.yomi, p.producer, p.region, p.category, p.color, p.grape, p.rice, t.memo].some(v => norm(v).includes(nq));
  });
  const byDate = (a, b) => (b.date || '').localeCompare(a.date || '') || (b.createdAt || '').localeCompare(a.createdAt || '');
  if (listState.sort === 'old') arr.sort((a, b) => -byDate(a, b));
  else if (listState.sort === 'rating') arr.sort((a, b) => (b.rating || 0) - (a.rating || 0) || byDate(a, b));
  else arr.sort(byDate);
  return arr;
}

function cardHTML(t) {
  const p = prodOf(t);
  return `
  <a class="card" href="#/detail/${t.id}">
    <div class="thumb">${t.photoId ? `<img data-photo="${t.photoId}" alt="">` : `<span class="noimg">${p.kind === 'wine' ? '葡' : '酒'}</span>`}</div>
    <div class="card-body">
      <div class="card-top"><span class="badge ${p.kind}">${KIND[p.kind] || ''}</span><span class="date">${fmtDate(t.date)}</span></div>
      <div class="card-name">${esc(p.name)}</div>
      <div class="card-sub">${esc([p.category || p.color, p.producer, p.region].filter(Boolean).join('・'))}</div>
      ${starsHTML(t.rating || 0)}
    </div>
    <div class="mini">${radarSVG([{ values: t.scores }], { size: 64, labels: false })}</div>
  </a>`;
}

async function renderList() {
  main.innerHTML = `
    <header class="brandbar">
      <h1 class="brand">酒帖<small>TASTING NOTE</small></h1>
      <span class="count">${state.tastings.length}<small>件</small></span>
    </header>
    <div class="list-tools">
      <input type="search" id="q" placeholder="銘柄・蔵元・産地・メモで検索" value="${esc(listState.q)}" enterkeyhint="search">
      <div class="tool-row">
        <div class="chips">${['all', 'sake', 'wine'].map(k => `<button class="chip ${listState.kind === k ? 'on' : ''}" data-kind="${k}">${k === 'all' ? 'すべて' : KIND[k]}</button>`).join('')}</div>
        <select id="sort" aria-label="並び順">
          <option value="new">新しい順</option><option value="old">古い順</option><option value="rating">評価順</option>
        </select>
      </div>
    </div>
    <div id="cards" class="cards"></div>`;
  $('#sort').value = listState.sort;
  $('#q').addEventListener('input', e => { listState.q = e.target.value; drawCards(); });
  $('#sort').addEventListener('change', e => { listState.sort = e.target.value; drawCards(); });
  $$('.chip', main).forEach(b => b.addEventListener('click', () => {
    listState.kind = b.dataset.kind;
    $$('.chip', main).forEach(x => x.classList.toggle('on', x === b));
    drawCards();
  }));
  await drawCards();
}

async function drawCards() {
  const box = $('#cards');
  if (!box) return;
  if (!state.tastings.length) {
    box.innerHTML = `<div class="empty">
      <p class="empty-title">まだ記録がありません</p>
      <p>飲んだお酒のラベルを撮って、<br>最初の一杯を記録しましょう。</p>
      <a class="btn primary" href="#/new">＋ 記録する</a></div>`;
    return;
  }
  const items = filteredTastings();
  box.innerHTML = items.length ? items.map(cardHTML).join('') : `<div class="empty"><p>該当する記録がありません</p></div>`;
  await fillPhotos(box);
}

// ---------- 記録フォーム ----------
let form = null;
let lastKind = localStorage.getItem('lastKind') || 'sake';

async function renderForm(id, q) {
  let t = null, p = null;
  if (id) {
    t = state.tastings.find(x => x.id === id);
    if (!t) return notFound();
    p = state.products.get(t.productId) || {};
  }
  const preset = q && q.get('product') ? state.products.get(q.get('product')) : null;
  const src = p || preset || {};
  form = {
    tastingId: t?.id || null,
    productId: t?.productId || preset?.id || null,
    origProductId: t?.productId || null,
    kind: src.kind || lastKind,
    name: src.name || '', producer: src.producer || '', region: src.region || '', category: src.category || '',
    rice: src.rice || '', polish: src.polish || '', abv: src.abv || '', grape: src.grape || '', vintage: src.vintage || '', color: src.color || '',
    date: t?.date || ymd(new Date()), dateSource: t?.dateSource || 'today',
    scores: { ...(t?.scores || {}) }, rating: t?.rating || 0, memo: t?.memo || '', temp: t?.temp || '',
    photoId: t?.photoId || null, newPhoto: null, removePhoto: false, previewUrl: null,
    dirty: false,
  };

  main.innerHTML = `
  ${topbar(id ? '記録を編集' : '新しい記録', { back: true })}
  <form id="f" class="form" autocomplete="off" novalidate>
    <div class="seg kind-seg" role="tablist">
      <button type="button" data-kind="sake">日本酒</button><button type="button" data-kind="wine">ワイン</button>
    </div>

    <section class="photo-box" id="photoBox"></section>
    <input type="file" id="photoInput" accept="image/*" hidden>

    <h3 class="sec">商品情報<small>銘柄・蔵元などの客観情報</small></h3>
    <div class="field sugg-wrap">
      <label for="name">銘柄 <em>必須</em></label>
      <input id="name" data-k="name" placeholder="例：獺祭／オーパス・ワン（ひらがな可）" autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false">
      <div class="sugg" id="sugg" hidden></div>
      <div class="linked" id="linked" hidden></div>
    </div>
    <div class="field"><label for="producer" class="lbl-producer">酒蔵</label><input id="producer" data-k="producer"></div>
    <div class="field"><label for="region">産地</label><input id="region" data-k="region" list="regions" placeholder="都道府県・国・地域"></div>
    <details class="more" id="more">
      <summary>詳細情報（任意）</summary>
      <div class="sake-only">
        <div class="field"><label for="category">特定名称</label>
          <select id="category" data-k="category"><option value="">—</option>${SAKE_CATS.map(c => `<option>${c}</option>`).join('')}</select></div>
        <div class="grid2">
          <div class="field"><label for="rice">酒米</label><input id="rice" data-k="rice" placeholder="山田錦 など"></div>
          <div class="field"><label for="polish">精米歩合（%）</label><input id="polish" data-k="polish" inputmode="decimal"></div>
        </div>
      </div>
      <div class="wine-only">
        <div class="grid2">
          <div class="field"><label for="color">タイプ</label>
            <select id="color" data-k="color"><option value="">—</option>${WINE_COLORS.map(c => `<option>${c}</option>`).join('')}</select></div>
          <div class="field"><label for="vintage">ヴィンテージ</label><input id="vintage" data-k="vintage" inputmode="numeric" placeholder="2020"></div>
        </div>
        <div class="field"><label for="grape">品種</label><input id="grape" data-k="grape" placeholder="ピノ・ノワール など"></div>
      </div>
      <div class="field"><label for="abv">アルコール度数（%）</label><input id="abv" data-k="abv" inputmode="decimal"></div>
    </details>

    <h3 class="sec">テイスティング<small>あなたの主観評価</small></h3>
    <div class="field">
      <label for="date">飲んだ日</label>
      <div class="date-row"><input type="date" id="date"><span class="src-badge" id="dateSrc"></span></div>
    </div>
    <div class="field sake-only">
      <label>温度</label>
      <div class="seg small" id="temp">${TEMPS.map(x => `<button type="button" data-v="${x}">${x}</button>`).join('')}</div>
    </div>

    <div class="score-block">
      <div class="radar-live" id="radarLive"></div>
      <div class="scores" id="scores">
        ${AXES.map(a => `
          <div class="score-row" data-axis="${a.key}">
            <span class="ax">${a.label}</span>
            <div class="dots">${[0, 1, 2, 3, 4, 5].map(v => `<button type="button" data-v="${v}" aria-label="${a.label} ${v}">${v}</button>`).join('')}</div>
          </div>`).join('')}
      </div>
    </div>

    <div class="field">
      <label>総合評価</label>
      <div class="rating" id="rating">${[1, 2, 3, 4, 5].map(i => `<button type="button" data-v="${i}" aria-label="★${i}">★</button>`).join('')}</div>
    </div>
    <div class="field"><label for="memo">メモ</label><textarea id="memo" rows="3" placeholder="香り、料理との相性、印象など"></textarea></div>

    ${id ? '' : '<p class="hint">写真を選ぶと、飲んだ日が撮影日に自動で設定されます。</p>'}
    <div class="save-bar"><button type="submit" class="btn primary block" id="saveBtn">保存する</button></div>
  </form>
  <datalist id="regions">${[...PREFS, ...COUNTRIES].map(r => `<option value="${r}">`).join('')}</datalist>`;

  for (const k of ['name', 'producer', 'region', 'category', 'rice', 'polish', 'abv', 'grape', 'vintage', 'color']) $('#' + k).value = form[k];
  $('#date').value = form.date;
  $('#memo').value = form.memo;
  if (['category', 'rice', 'polish', 'abv', 'grape', 'vintage', 'color'].some(k => form[k])) $('#more').open = true;

  applyKind(); updateDateBadge(); updateScores(); updateRating(); updateTemp(); updateLinked(); await drawPhotoBox();

  // イベント
  $$('.kind-seg button').forEach(b => b.addEventListener('click', () => { form.kind = b.dataset.kind; form.dirty = true; applyKind(); }));
  $$('[data-k]', main).forEach(el => el.addEventListener('input', () => {
    form[el.dataset.k] = el.value; form.dirty = true;
    if (el.dataset.k === 'name') onNameInput();
  }));
  $('#date').addEventListener('change', e => { form.date = e.target.value; form.dateSource = 'manual'; form.dirty = true; updateDateBadge(); });
  $('#memo').addEventListener('input', e => { form.memo = e.target.value; form.dirty = true; });
  $('#scores').addEventListener('click', e => {
    const b = e.target.closest('button[data-v]'); if (!b) return;
    const axis = b.closest('.score-row').dataset.axis;
    const v = Number(b.dataset.v);
    form.scores[axis] = form.scores[axis] === v ? null : v; // 同じ値をもう一度タップで未評価に戻す
    form.dirty = true; updateScores();
  });
  $('#rating').addEventListener('click', e => {
    const b = e.target.closest('button[data-v]'); if (!b) return;
    const v = Number(b.dataset.v);
    form.rating = form.rating === v ? 0 : v; form.dirty = true; updateRating();
  });
  $('#temp').addEventListener('click', e => {
    const b = e.target.closest('button[data-v]'); if (!b) return;
    form.temp = form.temp === b.dataset.v ? '' : b.dataset.v; form.dirty = true; updateTemp();
  });
  $('#photoInput').addEventListener('change', onPhotoChosen);
  const nameEl = $('#name'), sugg = $('#sugg');
  nameEl.addEventListener('focus', onNameInput);
  nameEl.addEventListener('blur', () => setTimeout(() => { sugg.hidden = true; }, 150));
  sugg.addEventListener('pointerdown', e => e.preventDefault());
  sugg.addEventListener('click', e => {
    const li = e.target.closest('[data-i]'); if (!li) return;
    applySuggestion(suggCache[Number(li.dataset.i)]);
  });
  $('#f').addEventListener('submit', e => { e.preventDefault(); saveForm(); });
}

function applyKind() {
  $$('.kind-seg button').forEach(b => b.classList.toggle('on', b.dataset.kind === form.kind));
  $('#f').dataset.kind = form.kind;
  $('.lbl-producer').textContent = form.kind === 'wine' ? '生産者・ワイナリー' : '酒蔵';
}
function updateDateBadge() {
  const el = $('#dateSrc');
  el.textContent = DATE_SRC[form.dateSource] || '';
  el.className = 'src-badge ' + form.dateSource;
}
function updateScores() {
  $$('.score-row').forEach(row => {
    const v = form.scores[row.dataset.axis];
    $$('button', row).forEach(b => {
      const n = Number(b.dataset.v);
      b.classList.toggle('on', v != null && n === v);
      b.classList.toggle('fill', v != null && n <= v && n > 0);
    });
  });
  $('#radarLive').innerHTML = radarSVG([{ values: form.scores }], { size: 220 });
}
function updateRating() { $$('#rating button').forEach(b => b.classList.toggle('on', Number(b.dataset.v) <= form.rating)); }
function updateTemp() { $$('#temp button').forEach(b => b.classList.toggle('on', b.dataset.v === form.temp)); }
function updateLinked() {
  const el = $('#linked');
  const p = form.productId && state.products.get(form.productId);
  if (!p) { el.hidden = true; return; }
  const n = usageCount(p.id, form.tastingId);
  el.hidden = false;
  el.innerHTML = n ? `過去の記録 ${n} 件と同じ銘柄として保存されます` : `登録済みの銘柄として保存されます`;
}

async function drawPhotoBox() {
  const box = $('#photoBox');
  let url = form.previewUrl;
  if (!url && form.photoId && !form.removePhoto) url = await photoURL(form.photoId, 'photos');
  if (url) {
    box.innerHTML = `<img src="${url}" alt="ラベル写真"><div class="photo-actions">
      <button type="button" class="btn ghost sm" data-ph="change">写真を変更</button>
      <button type="button" class="btn ghost sm" data-ph="remove">削除</button></div>`;
  } else {
    box.innerHTML = `<button type="button" class="photo-cta" data-ph="change">
      <span class="cam" aria-hidden="true"><svg viewBox="0 0 24 24" width="30" height="30"><path fill="none" stroke="currentColor" stroke-width="1.5" d="M3 8h3l2-3h8l2 3h3v11H3z"/><circle cx="12" cy="13" r="4" fill="none" stroke="currentColor" stroke-width="1.5"/></svg></span>
      <span>ラベル写真を撮る／選ぶ</span></button>`;
  }
  $$('[data-ph]', box).forEach(b => b.addEventListener('click', () => {
    if (b.dataset.ph === 'change') $('#photoInput').click();
    else { form.removePhoto = true; form.newPhoto = null; form.previewUrl = null; form.dirty = true; drawPhotoBox(); }
  }));
}

async function onPhotoChosen(e) {
  const file = e.target.files && e.target.files[0];
  e.target.value = '';
  if (!file) return;
  const box = $('#photoBox');
  box.innerHTML = `<div class="photo-loading">写真を処理しています…</div>`;
  try {
    const r = await processImage(file);
    form.newPhoto = { full: r.full, thumb: r.thumb };
    form.removePhoto = false;
    if (form.previewUrl) URL.revokeObjectURL(form.previewUrl);
    form.previewUrl = URL.createObjectURL(new Blob([r.full.buf], { type: r.full.type }));
    form.dirty = true;
    if (form.dateSource !== 'manual') {
      const d = r.exifDate || r.fileDate;
      if (d) {
        form.date = d; form.dateSource = r.exifDate ? 'photo' : 'file';
        $('#date').value = d; updateDateBadge();
        toast(`飲んだ日を ${fmtDate(d)} に設定しました`);
      }
    }
  } catch (err) {
    toast(err.message || '写真を読み込めませんでした');
  }
  await drawPhotoBox();
}

// --- 銘柄候補 ---
let suggCache = [];
function onNameInput() {
  const sugg = $('#sugg');
  const val = $('#name').value;
  // 紐付け済み銘柄と名前が変わったら紐付けを外す
  const linked = form.productId && state.products.get(form.productId);
  if (linked && norm(linked.name) !== norm(val)) { form.productId = null; updateLinked(); }
  const nq = norm(val);
  if (!nq) { sugg.hidden = true; return; }
  const used = new Map();
  state.tastings.forEach(t => used.set(t.productId, (used.get(t.productId) || 0) + 1));
  const match = p => [p.name, p.yomi, p.producer].some(v => norm(v).includes(nq));
  const starts = p => norm(p.name).startsWith(nq) || norm(p.yomi).startsWith(nq);
  const res = [], seen = new Set();
  for (const p of state.products.values()) if (match(p)) { res.push({ src: 'history', p, n: used.get(p.id) || 0 }); seen.add(productKey(p)); }
  for (const p of SEED) if (!seen.has(productKey(p)) && match(p)) res.push({ src: 'seed', p, n: 0 });
  res.sort((a, b) =>
    (b.p.kind === form.kind) - (a.p.kind === form.kind) ||
    (b.src === 'history') - (a.src === 'history') ||
    starts(b.p) - starts(a.p) || b.n - a.n);
  suggCache = res.slice(0, 8);
  if (!suggCache.length) { sugg.hidden = true; return; }
  sugg.innerHTML = suggCache.map((r, i) => `
    <button type="button" class="sugg-item" data-i="${i}">
      <span class="s-name">${esc(r.p.name)}${r.p.vintage ? ` <small>${esc(r.p.vintage)}</small>` : ''}</span>
      <span class="s-sub">${esc([KIND[r.p.kind], r.p.producer, r.p.region].filter(Boolean).join('・'))}</span>
      <span class="s-tag ${r.src}">${r.src === 'history' ? `記録${r.n ? r.n + '件' : 'あり'}` : '候補'}</span>
    </button>`).join('');
  sugg.hidden = false;
}

function applySuggestion(r) {
  if (!r) return;
  const p = r.p;
  for (const k of PRODUCT_FIELDS) {
    if (k === 'kind') continue;
    if (r.src === 'history' || p[k]) form[k] = p[k] || '';
    const el = $('#' + k); if (el) el.value = form[k];
  }
  form.kind = p.kind; applyKind();
  form.productId = r.src === 'history' ? p.id : null;
  form.dirty = true;
  if (['category', 'rice', 'polish', 'abv', 'grape', 'vintage', 'color'].some(k => form[k])) $('#more').open = true;
  $('#sugg').hidden = true;
  $('#name').blur();
  updateLinked();
}

async function saveForm() {
  if (!form.name.trim()) { toast('銘柄を入力してください'); $('#name').focus(); return; }
  const btn = $('#saveBtn'); btn.disabled = true;
  try {
    const now = new Date().toISOString();
    const info = {};
    for (const k of PRODUCT_FIELDS) info[k] = typeof form[k] === 'string' ? form[k].trim() : form[k];
    if (info.kind === 'sake') { info.grape = ''; info.vintage = ''; info.color = ''; }
    else { info.category = ''; info.rice = ''; info.polish = ''; }

    // 商品（客観情報）を決定
    let product;
    if (form.productId && state.products.get(form.productId)) {
      product = { ...state.products.get(form.productId), ...info, updatedAt: now };
    } else {
      const key = productKey(info);
      const existing = [...state.products.values()].find(p => productKey(p) === key);
      if (existing) {
        const merged = { ...existing };
        for (const k of PRODUCT_FIELDS) if (info[k]) merged[k] = info[k];
        product = { ...merged, updatedAt: now };
      } else if (form.origProductId && state.products.get(form.origProductId) && usageCount(form.origProductId, form.tastingId) === 0) {
        // この記録だけが使っていた銘柄 → 名前の修正として扱う
        product = { ...state.products.get(form.origProductId), ...info, updatedAt: now };
      } else {
        const seed = SEED.find(s => productKey(s) === key);
        product = { id: db.uid(), schema: 1, ...info, yomi: seed?.yomi || '', createdAt: now, updatedAt: now };
      }
    }

    // 写真
    let photoId = form.photoId;
    if (form.removePhoto && photoId) {
      await db.remove('photos', photoId); await db.remove('thumbs', photoId); dropPhotoURL(photoId); photoId = null;
    }
    if (form.newPhoto) {
      if (photoId) dropPhotoURL(photoId);
      photoId = photoId || db.uid();
      await db.put('photos', { id: photoId, ...form.newPhoto.full });
      await db.put('thumbs', { id: photoId, ...form.newPhoto.thumb });
    }

    // テイスティング（主観評価）
    const old = form.tastingId && state.tastings.find(t => t.id === form.tastingId);
    const scores = {};
    AXES.forEach(a => { scores[a.key] = form.scores[a.key] ?? null; });
    const tasting = {
      id: form.tastingId || db.uid(), schema: 1,
      productId: product.id,
      date: form.date || ymd(new Date()), dateSource: form.dateSource,
      scores, rating: form.rating || 0, memo: form.memo.trim(),
      temp: product.kind === 'sake' ? form.temp : '',
      photoId,
      createdAt: old?.createdAt || now, updatedAt: now,
    };
    await db.put('products', product);
    await db.put('tastings', tasting);
    if (form.previewUrl) URL.revokeObjectURL(form.previewUrl);
    lastKind = product.kind; localStorage.setItem('lastKind', lastKind);
    form.dirty = false;
    await loadAll();
    toast('保存しました');
    location.replace('#/detail/' + tasting.id);
  } catch (e) {
    console.error(e);
    toast('保存に失敗しました：' + e.message, 4000);
    btn.disabled = false;
  }
}

// ---------- 詳細 ----------
function notFound() {
  main.innerHTML = `${topbar('', { back: true })}<div class="empty"><p>記録が見つかりません</p><a class="btn" href="#/list">一覧へ</a></div>`;
}

async function renderDetail(id) {
  const t = state.tastings.find(x => x.id === id);
  if (!t) return notFound();
  const p = prodOf(t);
  const others = state.tastings.filter(x => x.productId === t.productId && x.id !== t.id).sort((a, b) => b.date.localeCompare(a.date));
  const objRows = [
    ['種類', KIND[p.kind]], ['特定名称', p.category], ['タイプ', p.color], [p.kind === 'wine' ? '生産者' : '酒蔵', p.producer], ['産地', p.region],
    ['酒米', p.rice], ['精米歩合', p.polish && p.polish + '%'], ['品種', p.grape], ['ヴィンテージ', p.vintage], ['度数', p.abv && p.abv + '%'],
  ].filter(r => r[1]);
  main.innerHTML = `
  ${topbar('記録', { back: true, right: `<a class="tb-btn right" href="#/edit/${t.id}">編集</a>` })}
  <article class="detail">
    ${t.photoId ? `<div class="hero"><img data-photo="${t.photoId}" data-store="photos" alt="ラベル写真"></div>` : ''}
    <div class="d-head">
      <span class="badge ${p.kind}">${KIND[p.kind]}</span>
      <h1 class="d-name">${esc(p.name)}</h1>
      <p class="d-sub">${esc([p.producer, p.region].filter(Boolean).join('・'))}</p>
      <div class="d-rating">${starsHTML(t.rating || 0)}</div>
    </div>

    <section class="panel">
      <div class="d-date">${fmtDate(t.date)} <span class="src-badge ${t.dateSource}">${DATE_SRC[t.dateSource] || ''}</span>${t.temp ? `<span class="tag">${esc(t.temp)}</span>` : ''}</div>
      <div class="radar-wrap">${radarSVG([{ values: t.scores }], { size: 280 })}</div>
      <ul class="bars">${AXES.map(a => {
        const v = t.scores?.[a.key];
        return `<li><span>${a.label}</span><i style="--w:${v == null ? 0 : v * 20}%"></i><b>${v == null ? '—' : v}</b></li>`;
      }).join('')}</ul>
      ${t.memo ? `<div class="memo">${esc(t.memo).replace(/\n/g, '<br>')}</div>` : ''}
    </section>

    <section class="panel">
      <h3 class="sec">商品情報</h3>
      <dl class="kv">${objRows.map(r => `<dt>${r[0]}</dt><dd>${esc(r[1])}</dd>`).join('')}</dl>
    </section>

    ${others.length ? `<section class="panel"><h3 class="sec">同じ銘柄の記録 <small>${others.length}件</small></h3>
      <ul class="others">${others.map(o => `<li><a href="#/detail/${o.id}">${fmtDate(o.date)} ${starsHTML(o.rating || 0)}</a>
        <a class="mini-link" href="#/compare?a=${t.id}&b=${o.id}">比較</a></li>`).join('')}</ul></section>` : ''}

    <div class="actions">
      <a class="btn" href="#/compare?a=${t.id}">他の銘柄と比較</a>
      <a class="btn" href="#/new?product=${t.productId}">この銘柄をもう一度記録</a>
      <button class="btn danger" id="delBtn">この記録を削除</button>
    </div>
  </article>`;
  await fillPhotos(main);
  $('#delBtn').addEventListener('click', async () => {
    if (!confirm(`「${p.name}」（${fmtDate(t.date)}）の記録を削除します。元に戻せません。よろしいですか？`)) return;
    await db.remove('tastings', t.id);
    if (t.photoId) { await db.remove('photos', t.photoId); await db.remove('thumbs', t.photoId); dropPhotoURL(t.photoId); }
    await loadAll();
    toast('削除しました');
    location.replace('#/list');
  });
}

// ---------- 比較・分析 ----------
function profileOf(list) {
  if (!list.length) return null;
  const v = {};
  AXES.forEach(a => {
    const xs = list.map(t => t.scores?.[a.key]).filter(x => x != null);
    v[a.key] = xs.length ? avg(xs) : null;
  });
  return v;
}

async function renderCompare(q) {
  const list = [...state.tastings].sort((a, b) => (b.date || '').localeCompare(a.date || ''));
  if (!list.length) {
    main.innerHTML = `${topbar('比較・分析')}<div class="empty"><p>記録が2件以上あると比較できます</p><a class="btn primary" href="#/new">＋ 記録する</a></div>`;
    return;
  }
  const high = state.tastings.filter(t => t.rating >= 4);
  const pref = profileOf(high);
  let a = q.get('a'); if (!list.find(t => t.id === a)) a = list[0].id;
  let b = q.get('b');
  if (b !== 'pref' && !list.find(t => t.id === b)) b = list.find(t => t.id !== a)?.id || (pref ? 'pref' : '');
  const label = t => `${fmtDate(t.date)}　${prodOf(t).name}`;
  const opts = sel => list.map(t => `<option value="${t.id}" ${t.id === sel ? 'selected' : ''}>${esc(label(t))}</option>`).join('');
  const A = list.find(t => t.id === a);
  const B = b === 'pref' ? null : list.find(t => t.id === b);
  const vB = b === 'pref' ? pref : B?.scores;
  const nameB = b === 'pref' ? `★4以上の平均（${high.length}件）` : (B ? prodOf(B).name : '—');
  const fmt1 = x => x == null ? '—' : (Number.isInteger(x) ? String(x) : x.toFixed(1));

  main.innerHTML = `
  ${topbar('比較・分析')}
  <section class="panel">
    <div class="cmp-pick">
      <label class="pick a"><span>A</span><select id="selA">${opts(a)}</select></label>
      <label class="pick b"><span>B</span><select id="selB">
        ${pref ? `<option value="pref" ${b === 'pref' ? 'selected' : ''}>★4以上の平均（あなたの好み）</option>` : ''}
        ${opts(b)}</select></label>
    </div>
    <div class="radar-wrap">${radarSVG([
      { values: A.scores, color: 'var(--gold)', fill: 'rgba(200,169,106,.30)' },
      vB ? { values: vB, color: 'var(--blue)', fill: 'rgba(127,167,201,.22)', dashed: b === 'pref' } : null,
    ], { size: 300 })}</div>
    <div class="legend"><span class="lg a">${esc(prodOf(A).name)}</span><span class="lg b">${esc(nameB)}</span></div>
    <table class="cmp-table">
      <thead><tr><th></th><th class="a">A</th><th class="b">B</th><th>差 (A−B)</th></tr></thead>
      <tbody>${AXES.map(ax => {
        const va = A.scores?.[ax.key], vb = vB?.[ax.key];
        const d = va != null && vb != null ? va - vb : null;
        return `<tr><th>${ax.label}</th><td>${fmt1(va)}</td><td>${fmt1(vb)}</td><td class="${d > 0 ? 'pos' : d < 0 ? 'neg' : ''}">${d == null ? '—' : (d > 0 ? '+' : '') + fmt1(d)}</td></tr>`;
      }).join('')}
      <tr><th>総合評価</th><td>${A.rating ? '★' + A.rating : '—'}</td><td>${b === 'pref' ? '—' : (B?.rating ? '★' + B.rating : '—')}</td><td></td></tr></tbody>
    </table>
  </section>
  ${analysisHTML()}`;
  const go = () => location.replace(`#/compare?a=${$('#selA').value}&b=${$('#selB').value}`);
  $('#selA').addEventListener('change', go);
  $('#selB').addEventListener('change', go);
}

function analysisHTML() {
  const ts = state.tastings;
  const rated = ts.filter(t => t.rating > 0);
  const high = ts.filter(t => t.rating >= 4), low = ts.filter(t => t.rating > 0 && t.rating <= 2);
  const nSake = ts.filter(t => prodOf(t).kind === 'sake').length;
  let trend = '';
  if (high.length >= 2 && low.length >= 1) {
    const ph = profileOf(high), pl = profileOf(low);
    const diffs = AXES.map(a => ({ a, d: (ph[a.key] ?? 0) - (pl[a.key] ?? 0) }))
      .filter(x => ph[x.a.key] != null && pl[x.a.key] != null)
      .sort((x, y) => Math.abs(y.d) - Math.abs(x.d)).slice(0, 2).filter(x => Math.abs(x.d) >= 0.5);
    trend = diffs.length
      ? `高評価（★4以上・${high.length}件）は、低評価（★2以下・${low.length}件）に比べて ${diffs.map(x => `<b>${x.a.label}</b>が${x.d > 0 ? '+' : ''}${x.d.toFixed(1)}`).join('、')} という傾向です。`
      : `高評価と低評価で、味の軸に大きな差はまだ見られません。`;
  } else {
    trend = `★4以上の記録が2件、★2以下の記録が1件以上そろうと、好みの傾向を表示します。`;
  }
  const top = [...rated].sort((a, b) => b.rating - a.rating || b.date.localeCompare(a.date)).slice(0, 3);
  return `
  <section class="panel">
    <h3 class="sec">嗜好サマリー</h3>
    <div class="stats">
      <div><b>${ts.length}</b><span>記録</span></div>
      <div><b>${nSake}</b><span>日本酒</span></div>
      <div><b>${ts.length - nSake}</b><span>ワイン</span></div>
      <div><b>${rated.length ? avg(rated.map(t => t.rating)).toFixed(1) : '—'}</b><span>平均★</span></div>
    </div>
    <p class="trend">${trend}</p>
    ${top.length ? `<h4 class="sub-sec">お気に入り上位</h4><ol class="top">${top.map(t => `<li><a href="#/detail/${t.id}">${esc(prodOf(t).name)}</a> ${starsHTML(t.rating)}</li>`).join('')}</ol>` : ''}
  </section>`;
}

// ---------- 設定・バックアップ ----------
let preparedBackup = null;

async function renderSettings() {
  const est = navigator.storage?.estimate ? await navigator.storage.estimate().catch(() => null) : null;
  const persisted = navigator.storage?.persisted ? await navigator.storage.persisted().catch(() => false) : false;
  const photos = state.tastings.filter(t => t.photoId).length;
  const standalone = matchMedia('(display-mode: standalone)').matches || navigator.standalone;
  main.innerHTML = `
  ${topbar('設定・バックアップ')}
  ${standalone ? '' : `<section class="panel notice"><b>ホーム画面に追加してお使いください</b>
    <p>Safariの共有ボタン（□に↑）→「ホーム画面に追加」。ホーム画面から開いたアプリと、Safariで開いたページはデータが別々に保存されます。</p></section>`}
  <section class="panel">
    <h3 class="sec">データ</h3>
    <dl class="kv">
      <dt>記録</dt><dd>${state.tastings.length} 件（写真 ${photos} 枚）</dd>
      <dt>登録銘柄</dt><dd>${state.products.size} 件</dd>
      ${est ? `<dt>使用容量</dt><dd>約 ${(est.usage / 1024 / 1024).toFixed(1)} MB</dd>` : ''}
      <dt>保存の保護</dt><dd>${persisted ? '有効' : `未設定 <button class="btn sm" id="persistBtn">有効にする</button>`}</dd>
    </dl>
  </section>
  <section class="panel">
    <h3 class="sec">バックアップ（書き出し）</h3>
    <p class="note">写真を含む全データを1つのJSONファイルにまとめます。iPhoneでは共有シートの「"ファイル"に保存」→ iCloud Drive を選ぶと安全です。</p>
    <div class="btn-row">
      <button class="btn primary" id="mkBackup">① バックアップを作成</button>
      <button class="btn" id="saveBackup" ${preparedBackup ? '' : 'disabled'}>② 保存・共有</button>
    </div>
    <p class="note small" id="bkInfo">${preparedBackup ? `作成済み：${esc(preparedBackup.name)}（${(preparedBackup.size / 1024 / 1024).toFixed(2)} MB）` : ''}</p>
  </section>
  <section class="panel">
    <h3 class="sec">復元（読み込み）</h3>
    <div class="seg small" id="impMode">
      <button type="button" data-v="merge" class="on">今のデータに統合</button>
      <button type="button" data-v="replace">すべて置き換え</button>
    </div>
    <p class="note small">統合：同じ記録は更新日時が新しい方を残します。置き換え：今の端末のデータを消してからファイルの内容を読み込みます。</p>
    <button class="btn" id="impBtn">バックアップファイルを選ぶ</button>
    <input type="file" id="impFile" accept=".json,application/json" hidden>
  </section>
  <section class="panel">
    <h3 class="sec">その他</h3>
    <button class="btn danger" id="wipeBtn">すべてのデータを削除</button>
    <p class="note small">酒帖 v${APP_VERSION}・データはこの端末の中にだけ保存され、外部には送信されません。</p>
  </section>`;

  $('#persistBtn')?.addEventListener('click', async () => {
    const ok = await navigator.storage.persist().catch(() => false);
    toast(ok ? '保存の保護を有効にしました' : 'この環境では設定できませんでした（ホーム画面から開くと保護されやすくなります）', 3500);
    renderSettings();
  });
  $('#mkBackup').addEventListener('click', async () => {
    const b = $('#mkBackup'); b.disabled = true; b.textContent = '作成中…';
    try {
      preparedBackup = await createBackupFile(APP_VERSION);
      $('#bkInfo').textContent = `作成済み：${preparedBackup.name}（${(preparedBackup.size / 1024 / 1024).toFixed(2)} MB）`;
      $('#saveBackup').disabled = false;
      toast('作成しました。「② 保存・共有」を押してください');
    } catch (e) { toast('作成に失敗しました：' + e.message, 4000); }
    b.disabled = false; b.textContent = '① バックアップを作成';
  });
  $('#saveBackup').addEventListener('click', async () => {
    if (!preparedBackup) return;
    const r = await deliverFile(preparedBackup);
    if (r !== 'cancelled') { localStorage.setItem('lastBackup', new Date().toISOString()); toast(r === 'shared' ? '共有シートを開きました' : 'ダウンロードしました'); }
  });
  let impMode = 'merge';
  $$('#impMode button').forEach(b => b.addEventListener('click', () => {
    impMode = b.dataset.v; $$('#impMode button').forEach(x => x.classList.toggle('on', x === b));
  }));
  $('#impBtn').addEventListener('click', () => $('#impFile').click());
  $('#impFile').addEventListener('change', async e => {
    const f = e.target.files[0]; e.target.value = '';
    if (!f) return;
    if (impMode === 'replace' && !confirm('この端末の今のデータをすべて消して、ファイルの内容に置き換えます。よろしいですか？')) return;
    try {
      const r = await importBackup(f, impMode);
      urlCache.forEach(u => URL.revokeObjectURL(u)); urlCache.clear();
      await loadAll();
      toast(`復元しました（記録 ${r.tastings} 件・写真 ${r.photos} 枚）`, 3500);
      renderSettings();
    } catch (err) { toast(err.message, 4500); }
  });
  $('#wipeBtn').addEventListener('click', async () => {
    if (!confirm('すべての記録と写真を削除します。先にバックアップを取りましたか？')) return;
    if (!confirm('本当に削除しますか？この操作は元に戻せません。')) return;
    await db.clearAll(); urlCache.clear(); await loadAll();
    toast('すべて削除しました'); location.hash = '#/list';
  });
}

// ---------- 起動 ----------
window.addEventListener('beforeunload', e => { if (form?.dirty && document.body.dataset.page && ['new', 'edit'].includes(document.body.dataset.page)) { e.preventDefault(); e.returnValue = ''; } });
window.addEventListener('hashchange', () => {
  // 入力途中で別画面へ移るときの確認
  route();
});

function registerSW() {
  if (!('serviceWorker' in navigator)) return;
  navigator.serviceWorker.register('./sw.js').then(reg => {
    const show = w => {
      const bar = $('#updateBar');
      bar.hidden = false;
      $('#updateBtn').onclick = () => w.postMessage('skipWaiting');
    };
    if (reg.waiting && navigator.serviceWorker.controller) show(reg.waiting);
    reg.addEventListener('updatefound', () => {
      const nw = reg.installing;
      nw && nw.addEventListener('statechange', () => { if (nw.state === 'installed' && navigator.serviceWorker.controller) show(nw); });
    });
  }).catch(e => console.warn('SW登録失敗', e));
  let reloaded = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => { if (!reloaded) { reloaded = true; location.reload(); } });
}

(async function init() {
  try { await loadAll(); }
  catch (e) {
    main.innerHTML = `<div class="empty"><p>データベースを開けませんでした</p><small>${esc(e.message)}<br>プライベートブラウズでは利用できない場合があります。</small></div>`;
    return;
  }
  await route();
  registerSW();
})();
