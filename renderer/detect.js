'use strict';
// Detectors: colors, image kinds, similar images, quotes, color codes, writing systems, videos, text inside images.
// Everything here runs on this computer. Loaded after sections.js; shares app globals.

/* =====================================================================
   Colors: names, palettes, search by color word
   ===================================================================== */
const COLOR_TABLE = [
  ['Red', 'red', '#e5252a'], ['Crimson', 'red', '#b3122e'], ['Maroon', 'red', '#7a1020'], ['Pink', 'pink', '#f4a6c0'], ['Hot pink', 'pink', '#ec4899'],
  ['Magenta', 'pink', '#c026d3'], ['Salmon', 'pink', '#fa8072'], ['Purple', 'purple', '#7c3aed'], ['Lavender', 'purple', '#b9a7f0'], ['Indigo', 'blue', '#3730a3'],
  ['Navy', 'blue', '#1e2a5e'], ['Blue', 'blue', '#2563eb'], ['Sky blue', 'blue', '#7cc4f5'], ['Cyan', 'teal', '#22d3ee'], ['Teal', 'teal', '#0f8f8a'],
  ['Turquoise', 'teal', '#40e0d0'], ['Green', 'green', '#22a447'], ['Lime', 'green', '#9be23a'], ['Olive', 'green', '#6b7a1f'], ['Forest', 'green', '#1f5c36'],
  ['Mint', 'green', '#a6e8c4'], ['Yellow', 'yellow', '#f6dd3b'], ['Gold', 'yellow', '#d9a520'], ['Amber', 'orange', '#f59e0b'], ['Orange', 'orange', '#fb7a1e'],
  ['Coral', 'orange', '#ff6f61'], ['Peach', 'orange', '#ffc9a3'], ['Brown', 'brown', '#7b4a26'], ['Tan', 'brown', '#c8a27a'], ['Beige', 'brown', '#e8dcc2'],
  ['Cream', 'white', '#f7f1e1'], ['White', 'white', '#ffffff'], ['Silver', 'gray', '#c4c7cc'], ['Gray', 'gray', '#8a8f98'], ['Charcoal', 'gray', '#3a3d44'], ['Black', 'black', '#0e0f12'],
];
const hexToRgb = (h) => { let x = String(h).replace('#', ''); if (x.length === 3) x = [...x].map((c) => c + c).join(''); const n = parseInt(x.slice(0, 6), 16) || 0; return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; };
const rgbToHex = (r, g, b) => `#${[r, g, b].map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('')}`;
function rgbToLab(r, g, b) {
  const f = (c) => { c /= 255; return c > 0.04045 ? ((c + 0.055) / 1.055) ** 2.4 : c / 12.92; };
  const R = f(r), G = f(g), B = f(b);
  const X = (R * 0.4124 + G * 0.3576 + B * 0.1805) / 0.95047, Y = R * 0.2126 + G * 0.7152 + B * 0.0722, Z = (R * 0.0193 + G * 0.1192 + B * 0.9505) / 1.08883;
  const t = (v) => (v > 0.008856 ? Math.cbrt(v) : 7.787 * v + 16 / 116);
  return [116 * t(Y) - 16, 500 * (t(X) - t(Y)), 200 * (t(Y) - t(Z))];
}
const dLab = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
function rgbToHsl(r, g, b) {
  r /= 255; g /= 255; b /= 255; const mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2, d = mx - mn;
  if (!d) return [0, 0, Math.round(l * 100)];
  const s = d / (1 - Math.abs(2 * l - 1)), h = mx === r ? ((g - b) / d + 6) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [Math.round(h * 60), Math.round(s * 100), Math.round(l * 100)];
}
const hslToHex = (h, s, l) => { s /= 100; l /= 100; const k = (n) => (n + h / 30) % 12, a = s * Math.min(l, 1 - l), f = (n) => l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1))); return rgbToHex(f(0) * 255, f(8) * 255, f(4) * 255); };

const TABLE_LAB = COLOR_TABLE.map(([name, family, hex]) => ({ name, family, lab: rgbToLab(...hexToRgb(hex)) }));
const nameCache = new Map();
function nearestColor(hex) {
  let v = nameCache.get(hex);
  if (!v) {
    const lab = rgbToLab(...hexToRgb(hex)); let best = TABLE_LAB[0], bd = Infinity;
    for (const t of TABLE_LAB) { const d = dLab(lab, t.lab); if (d < bd) { bd = d; best = t; } }
    v = { name: best.name, family: best.family }; nameCache.set(hex, v);
  }
  return v;
}
const COLOR_WORDS = new Set([...COLOR_TABLE.flatMap(([n, f]) => [n.toLowerCase(), f]), 'grey']);
// Does this item contain a (meaningful amount of the) named color? Powers searches like "blue" or "coral".
// Colour names that people mostly type to mean the thing itself. Typed plainly they are ordinary words, so "coffee" does
// not fill the results with every brown picture; "color:coffee" still asks for the colour.
const THING_WORDS = new Set('apricot butter camel charcoal cherry chocolate coffee copper coral cream denim forest graphite lavender lemon lilac lime mint moss mustard olive peach plum rose royal rust sage salmon sand sky slate snow tan tangerine wine'.split(' '));
// A colour word ("cobalt", "terracotta", "blue"), a hex code, or "color:<either>" finds pictures with that colour among
// their main colours, judged by perceptual distance; a family word ("blue") also takes every shade of that family.
function colorMatches(it, word) {
  if (THING_WORDS.has(String(word).toLowerCase().trim())) return false;
  const target = Colour.colourTarget(word); if (!target) return false;
  if (Colour.itemDistance(it, target, 10) < Colour.MATCH(target)) return true;
  let w = String(word).toLowerCase().replace(/^colou?r:/, ''); if (w === 'grey') w = 'gray';
  if (!FAMILIES.has(w)) return false;
  const pal = it.palette && it.palette.length ? it.palette : it.color ? [{ hex: it.color, pct: 100 }] : [];
  return pal.some((p) => { const hex = typeof p === 'string' ? p : p.hex, pct = typeof p === 'string' ? 100 : p.pct; return pct >= 10 && nearestColor(hex).family === w; });
}
const FAMILIES = new Set(COLOR_TABLE.map(([, f]) => f));

// The main colours of a picture and how much of it each covers: OKLAB median cut, ranked by what the eye notices (color.js).
const PALETTE_V = 2; // bump to recompute every picture's colours in the background
const extractPalette = (data, k = 6) => Colour.paletteOf(data, k);

/* =====================================================================
   Images: what kind is it, how big, which colors, which others look alike
   ===================================================================== */
const loadImg = (src) => new Promise((res, rej) => { const i = new Image(); i.crossOrigin = 'anonymous'; i.onload = () => res(i); i.onerror = () => rej(new Error('image failed to load')); i.src = src; });
const SCREEN_RATIOS = [16 / 9, 16 / 10, 21 / 9, 19.5 / 9, 18 / 9, 9 / 16, 10 / 16, 9 / 19.5, 9 / 18];

// A best guess from the picture's shape and pixels (no AI model). Photos of flat things can fool it.
function classifyImage(s, hint = '') {
  const ratio = s.w / s.h, big = Math.max(s.w, s.h), hasAlpha = s.transp > 0.02;
  if (/screen ?shot|screen ?capture|snipping|\bsnip\b/i.test(hint)) return 'screenshot';
  if (s.white >= 0.55 && s.sat < 0.12 && ratio > 0.55 && ratio < 0.85) return 'document';
  if ((hasAlpha && s.colors <= 12) || (big <= 512 && s.colors <= 14 && ratio > 0.7 && ratio < 1.43 && s.flat > 0.7)) return 'logo';
  const screenish = big >= 800 && SCREEN_RATIOS.some((r) => Math.abs(ratio / r - 1) < 0.02);
  if (screenish && s.flat >= 0.5 && s.colors <= 60) return 'screenshot';
  if (s.flat >= 0.55 && s.colors <= 26) return 'illustration';
  return 'photo';
}
function dHash(img) { // 64-bit "difference hash": similar pictures get similar hashes
  const c = document.createElement('canvas'); c.width = 9; c.height = 8;
  const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(img, 0, 0, 9, 8);
  const d = g.getImageData(0, 0, 9, 8).data, lum = (i) => d[i] * 0.299 + d[i + 1] * 0.587 + d[i + 2] * 0.114; let bits = '';
  for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) { const i = (y * 9 + x) * 4; bits += lum(i) > lum(i + 4) ? '1' : '0'; }
  let hex = ''; for (let i = 0; i < 64; i += 4) hex += parseInt(bits.slice(i, i + 4), 2).toString(16);
  return hex;
}
const hamming = (a, b) => { let n = 0; for (let i = 0; i < 16; i++) { let x = parseInt(a[i], 16) ^ parseInt(b[i], 16); while (x) { n += x & 1; x >>= 1; } } return n; };
const similarTo = (it) => (it.hash ? db.items.filter((o) => o !== it && !o.trashed && o.hash && hamming(it.hash, o.hash) <= 10).sort((a, b) => hamming(it.hash, a.hash) - hamming(it.hash, b.hash)).slice(0, 6) : []);

async function analyzeImage(src, hint = '') {
  const img = await loadImg(src), w = img.naturalWidth, h = img.naturalHeight;
  if (!w || !h) return null;
  const sc = Math.min(1, 96 / Math.max(w, h)), sw = Math.max(8, Math.round(w * sc)), sh = Math.max(8, Math.round(h * sc));
  const cv = document.createElement('canvas'); cv.width = sw; cv.height = sh;
  const g = cv.getContext('2d', { willReadFrequently: true }); g.drawImage(img, 0, 0, sw, sh);
  const d = g.getImageData(0, 0, sw, sh).data, N = sw * sh, gray = new Float32Array(N), bins = new Map();
  let transp = 0, luma = 0, sat = 0, white = 0, black = 0;
  for (let i = 0, p = 0; i < N; i++, p += 4) {
    const r = d[p], gg = d[p + 1], b = d[p + 2], a = d[p + 3];
    if (a < 200) transp++;
    const mx = Math.max(r, gg, b), mn = Math.min(r, gg, b), L = 0.2126 * r + 0.7152 * gg + 0.0722 * b;
    gray[i] = L; luma += L; sat += mx ? (mx - mn) / mx : 0; if (mn > 235) white++; if (mx < 25) black++;
    const key = ((r >> 4) << 8) | ((gg >> 4) << 4) | (b >> 4); bins.set(key, (bins.get(key) || 0) + 1);
  }
  let flat = 0, edge = 0;
  for (let y = 0; y < sh - 1; y++) for (let x = 0; x < sw - 1; x++) {
    const i = y * sw + x, dx = Math.abs(gray[i] - gray[i + 1]), dy = Math.abs(gray[i] - gray[i + sw]);
    if (dx < 6 && dy < 6) flat++; if (dx + dy > 60) edge++;
  }
  const M = (sw - 1) * (sh - 1);
  const stats = { w, h, transp: transp / N, luma: luma / N, sat: sat / N, white: white / N, black: black / N, flat: flat / M, edge: edge / M, colors: [...bins.values()].filter((c) => c / N >= 0.005).length };
  return { w, h, kind: classifyImage(stats, hint), stats, palette: extractPalette(d, 5), hash: dHash(img), th: thumbHashOf(img) };
}
// A ~25-byte blurred preview (ThumbHash) shown the moment a card appears, before the real picture has loaded.
function thumbHashOf(img) {
  try {
    const w = img.naturalWidth, h = img.naturalHeight, s = 100 / Math.max(w, h), tw = Math.max(1, Math.round(w * s)), th = Math.max(1, Math.round(h * s));
    const cv = document.createElement('canvas'); cv.width = tw; cv.height = th;
    const g = cv.getContext('2d', { willReadFrequently: true }); g.drawImage(img, 0, 0, tw, th);
    const bytes = ThumbHash.rgbaToThumbHash(tw, th, g.getImageData(0, 0, tw, th).data);
    return btoa(String.fromCharCode(...bytes));
  } catch { return null; }
}
const thumbUrls = new Map(); // ThumbHash -> its decoded picture, made once per hash
function thumbUrl(th) {
  if (!th || typeof th !== 'string') return null;
  let u = thumbUrls.get(th);
  if (u === undefined) { try { u = ThumbHash.thumbHashToDataURL(Uint8Array.from(atob(th), (c) => c.charCodeAt(0))); } catch { u = null; } thumbUrls.set(th, u); }
  return u;
}

/* =====================================================================
   Text: quotes, color codes, writing systems
   ===================================================================== */
function cleanAuthor(a) {
  a = String(a || '').replace(/^[\s\-–—―~]+/, '').replace(/[\s,.;:]+$/, '').trim();
  const words = a.split(/\s+/);
  if (!a || a.length > 60 || words.length > 7 || /[.!?]\s/.test(a) || /^(https?:|www\.)/i.test(a)) return '';
  return a;
}
// "quote" — Author, a line then — Author, text wrapped in quotation marks, or > blockquotes. Explicit markers only.
function detectQuote(raw) {
  const t = String(raw || '').trim();
  if (t.length < 12 || t.length > 800) return null;
  if (/```|^\s*(def|function|const|let|var|import|SELECT|class)\b/m.test(t) || codeScore(t) >= 5) return null;
  const strip = (s) => s.replace(/^["“”«‘'\s]+|["”“»’'\s]+$/g, '').trim();
  const DASH = '[-–—―~]+';
  let m = t.match(new RegExp(`^["“«‘]([\\s\\S]{8,}?)["”»’]\\s*${DASH}\\s*([^\\n]{2,70})$`));            // “quote” — Author
  if (m) { const a = cleanAuthor(m[2]); if (a) return { text: strip(m[1]), author: a }; }
  m = t.match(new RegExp(`^([\\s\\S]{12,}?[.!?…”"’'])\\s*\\n\\s*(?:—|–|―|--|~)\\s*([^\\n]{2,70})$`));    // line, then — Author on its own line
  if (m && m[1].split(/\s+/).length >= 4) { const a = cleanAuthor(m[2]); if (a && a.split(/\s+/).length <= 5) return { text: strip(m[1]), author: a }; }
  const lines = t.split('\n');
  if (lines.every((l) => !l.trim() || /^\s*>/.test(l))) {                                                         // > blockquote
    let body = lines.map((l) => l.replace(/^\s*>\s?/, '')).join('\n').trim(), author = '';
    const am = body.match(/\n\s*(?:—|–|―|--|~)\s*([^\n]{2,70})$/); if (am) { author = cleanAuthor(am[1]); if (author) body = body.slice(0, am.index).trim(); }
    if (body.length >= 12) return { text: body, author };
  }
  if (/^["“«][\s\S]{10,}["”»]$/.test(t) && (t.match(/["“”«»]/g) || []).length === 2) return { text: strip(t), author: '' }; // fully quoted
  return null;
}

function findColorCodes(text) {
  const out = []; const add = (h) => { h = h.toLowerCase(); if (!out.includes(h)) out.push(h); };
  for (const m of text.matchAll(/#([0-9a-f]{8}|[0-9a-f]{6}|[0-9a-f]{3})\b/gi)) {
    const v = m[1]; if (v.length === 3 && !/[a-f]/i.test(v)) continue;           // "#123" is an issue number, not a color
    add(`#${v.length === 3 ? [...v].map((c) => c + c).join('') : v.slice(0, 6)}`);
  }
  for (const m of text.matchAll(/rgba?\(\s*(\d{1,3})\s*[, ]\s*(\d{1,3})\s*[, ]\s*(\d{1,3})/gi)) if (+m[1] < 256 && +m[2] < 256 && +m[3] < 256) add(rgbToHex(+m[1], +m[2], +m[3]));
  for (const m of text.matchAll(/hsla?\(\s*(\d{1,3})(?:deg)?\s*[, ]\s*(\d{1,3})%\s*[, ]\s*(\d{1,3})%/gi)) if (+m[1] <= 360 && +m[2] <= 100 && +m[3] <= 100) add(hslToHex(+m[1], +m[2], +m[3]));
  return out;
}

const SCRIPTS = [['devanagari', /[ऀ-ॿ]/g], ['bengali', /[ঀ-৿]/g], ['gurmukhi', /[਀-੿]/g], ['gujarati', /[઀-૿]/g], ['tamil', /[஀-௿]/g],
  ['telugu', /[ఀ-౿]/g], ['kannada', /[ಀ-೿]/g], ['malayalam', /[ഀ-ൿ]/g], ['arabic', /[؀-ۿ]/g], ['hebrew', /[֐-׿]/g],
  ['thai', /[฀-๿]/g], ['korean', /[가-힯]/g], ['japanese', /[぀-ヿ]/g], ['chinese', /[一-鿿]/g], ['cyrillic', /[Ѐ-ӿ]/g], ['greek', /[Ͱ-Ͽ]/g]];
function detectScript(text) {
  const letters = (String(text).match(/\p{L}/gu) || []).length; if (letters < 6) return '';
  let best = '', bn = 0; const counts = {};
  for (const [name, re] of SCRIPTS) { const n = (text.match(re) || []).length; counts[name] = n; if (n > bn) { bn = n; best = name; } }
  if (best === 'chinese' && counts.japanese > 0) best = 'japanese';
  return bn / letters >= 0.3 ? best : '';
}

function addDetectTag(it, tag) {
  tag = String(tag || '').toLowerCase(); if (!tag) return false;
  if (it.type === 'note' || it.type === 'quote' || it.type === 'capsule') { if ((it.manualTags || []).includes(tag)) return false; (it.manualTags ||= []).push(tag); retag(it); return true; }
  if ((it.tags || []).includes(tag)) return false; (it.tags ||= []).push(tag); return true;
}
function refreshTextDetection(it) { it.det = 0; return detectText(it); }
function detectText(it) {
  if (it.det === 1) return false; it.det = 1;
  const text = isSealed(it) ? '' : it.text || '';
  if (!isTextItem(it) || !text) return true;
  const cols = findColorCodes(text);
  if (cols.length) { it.textColors = cols.slice(0, 8); if (!it.palette) it.color = it.color || cols[0]; addDetectTag(it, 'color'); } else delete it.textColors;
  const sc = detectScript(text); if (sc) { it.script = sc; addDetectTag(it, sc); } else delete it.script;
  const isbn = findIsbn(text); if (isbn) { it.isbn = isbn; addDetectTag(it, 'book'); } else delete it.isbn;
  return true;
}
async function detectTextAll() {
  const list = db.items.filter((i) => i.det !== 1);
  for (let i = 0; i < list.length; i += 300) { list.slice(i, i + 300).forEach(detectText); await new Promise((r) => setTimeout(r, 0)); }
  if (list.length) persist();
}

// Saving pasted text: if it is clearly a quote, keep it as one (with its author)
function captureText(text) {
  const hx = hexList(text); if (hx) return savePalette(hx); // only colour codes: a palette card
  const q = detectQuote(text);
  if (q) {
    saveNote(q.text, '', 'quote', { author: q.author, site: q.author });
    render(); toast(q.author ? `Saved as a quote by ${q.author}` : 'Saved as a quote'); return;
  }
  saveNote(text); render(); toast('Note saved');
}
function findQuotesInNotes() {
  const found = live().filter((i) => i.type === 'note' && i.text).map((i) => ({ it: i, q: detectQuote(i.text) })).filter((x) => x.q);
  if (!found.length) return toast('No quotes found in your notes');
  openOverlay(el('div', { className: 'modal focus settings' }, el('div', { className: 'side' },
    el('h2', {}, `${found.length} quote${found.length === 1 ? '' : 's'} found`),
    el('div', { className: 'qlist' }, found.slice(0, 40).map(({ q }) => el('p', {}, `“${q.text.slice(0, 120)}${q.text.length > 120 ? '…' : ''}”`, q.author ? el('i', {}, ` — ${q.author}`) : ''))),
    el('div', { className: 'row' },
      el('button', { className: 'pill', onclick: () => { found.forEach(({ it, q }) => { it.type = 'quote'; it.text = q.text; it.author = q.author; if (q.author) it.site = q.author; retag(it); delete it.sectionAuto; autoSection(it); }); persist(); closeModal(); toast(`${found.length} converted to quotes`); } }, 'Convert them to quotes'),
      el('button', { className: 'pill ghost', onclick: closeModal }, 'Cancel')))));
}

/* =====================================================================
   Links: what the page turned out to be
   ===================================================================== */
const isRepoUrl = (u) => /^https?:\/\/(www\.)?(github|gitlab|bitbucket)\.(com|org)\/[^/]+\/[^/?#]+\/?$/i.test(u || '');
function applyWebDetection(it, m) {
  if (m.video) { it.video = m.video; it.kind = 'video'; addDetectTag(it, 'video'); addDetectTag(it, m.video.provider); }
  else if (m.fileKind === 'pdf' || m.fileKind === 'audio') { it.kind = m.fileKind; addDetectTag(it, m.fileKind); }
  else if (m.recipe) { it.kind = 'recipe'; addDetectTag(it, 'recipe'); }
  else if (m.book) it.kind = 'book';
  else if (m.price || m.product) it.kind = 'product';
  else if (m.readMin >= 3) it.kind = 'article';
  else if (isRepoUrl(it.url)) it.kind = 'repo';
  if (m.entity && typeof m.entity === 'object') { // typed details from the page's own structured data
    it.entity = m.entity; const k = ENTITY_KIND[m.entity['@type']];
    if (k && (!it.kind || it.kind === 'article' || ['recipe', 'book', 'movie', 'tv', 'game', 'home', 'paper', 'repo'].includes(k)) && !(m.video && /^(YouTube|Vimeo|TikTok|Twitch)$/.test(m.video.provider))) it.kind = k; // a recipe page with a clip is still a recipe
    if (k && k !== 'product') addDetectTag(it, k);
  }
  if (m.pdfFile) { // a linked PDF is kept as a real file and read like any other PDF
    it.pdf = { file: m.pdfFile, name: m.title || 'document.pdf', size: m.pdfSize || 0, pages: 0, done: false, autoTitle: true };
    it.title = String(it.title || '').replace(/\.pdf$/i, '');
  }
  if (m.price) { it.price = m.price; addDetectTag(it, 'price'); }
  if (m.author) it.author = m.author;
  if (m.published) it.published = m.published;
  if (m.readMin) it.readMin = m.readMin;
}
async function tagVideosByUrl(items) { // from the address alone, no network needed
  const todo = items.filter((i) => i.url && !i.video && !i.vchk);
  for (let i = 0; i < todo.length; i += 200) {
    const chunk = todo.slice(i, i + 200), found = await window.mind.detectUrls(chunk.map((c) => c.url));
    chunk.forEach((it, j) => { it.vchk = 1; const f = found[j]; if (f) { it.video = { provider: f.provider, id: f.id, duration: null }; it.kind = 'video'; addDetectTag(it, 'video'); addDetectTag(it, f.provider); autoSection(it); } });
  }
}
const tagVideoByUrl = (it) => tagVideosByUrl([it]);

/* =====================================================================
   Local video files + screen color picker
   ===================================================================== */
async function probeVideo(url) {
  const v = document.createElement('video'); v.muted = true; v.preload = 'auto'; v.crossOrigin = 'anonymous'; v.src = url;
  const once = (ev, ms = 8000) => new Promise((res, rej) => {
    const t = setTimeout(() => rej(new Error(`${ev} timed out`)), ms);
    v.addEventListener(ev, () => { clearTimeout(t); res(); }, { once: true });
    v.addEventListener('error', () => { clearTimeout(t); rej(new Error('cannot play this file')); }, { once: true });
  });
  try {
    await once('loadedmetadata');
    if (!Number.isFinite(v.duration)) { v.currentTime = 1e101; await once('seeked').catch(() => {}); } // some recordings hide their length until you seek
    const dur = Number.isFinite(v.duration) ? v.duration : null;
    v.currentTime = dur ? Math.min(1, dur * 0.1) : 0; await once('seeked').catch(() => {});
    const sc = Math.min(1, 480 / Math.max(v.videoWidth, v.videoHeight, 1)), c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(v.videoWidth * sc)); c.height = Math.max(1, Math.round(v.videoHeight * sc));
    c.getContext('2d').drawImage(v, 0, 0, c.width, c.height);
    return { thumb: c.toDataURL('image/jpeg', 0.82), duration: dur, w: v.videoWidth, h: v.videoHeight };
  } finally { v.removeAttribute('src'); v.load(); }
}
async function addLocalVideo(p) {
  if (!p) return;
  if (db.items.some((i) => i.localPath === p && !i.trashed)) return toast('That video is already saved');
  const name = p.split(/[\\/]/).pop().replace(/\.[^.]+$/, '');
  let info = null; try { info = await probeVideo(await window.mind.fileUrl(p)); } catch { /* still save it, just without a thumbnail */ }
  const thumb = info ? (await window.mind.storeImage(info.thumb)) || '' : '';
  const it = withSection({ id: uid(), type: 'link', kind: 'video', title: name, text: '', url: '', localPath: p, tags: ['link', 'video', 'local'], created: Date.now(), pinned: false, color: null,
    video: { provider: 'Local file', duration: info?.duration || null, w: info?.w, h: info?.h }, ...(thumb ? { image: thumb } : {}) });
  db.items.unshift(it); persist(); render(); toast(`Video saved${info?.duration ? ` (${fmtDuration(info.duration)})` : ''}`); detectQueue();
}
async function addVideoFiles() { const paths = await window.mind.pickVideos(); for (const p of paths) await addLocalVideo(p); }

function saveColor(hex) {
  const [r, g, b] = hexToRgb(hex), [h, s, l] = rgbToHsl(r, g, b), n = nearestColor(hex).name;
  saveNote(`${hex.toUpperCase()}\nrgb(${r}, ${g}, ${b})\nhsl(${h}, ${s}%, ${l}%)`, `${n} ${hex.toUpperCase()}`, 'note', { swatch: true, color: hex, palette: [{ hex, pct: 100 }], manualTags: ['color', n.toLowerCase()] });
  navigator.clipboard?.writeText(hex).catch(() => {}); render(); toast(`${n} ${hex} saved and copied`);
}
async function pickScreenColor() {
  if (!('EyeDropper' in window)) return toast('Color picking is not available on this system');
  try { saveColor((await new EyeDropper().open()).sRGBHex); } catch { /* picker cancelled */ }
}

/* =====================================================================
   Background pipeline: analyse images, then read their text
   ===================================================================== */
const ocrEnabled = () => { try { return localStorage.getItem('ocr') !== 'off'; } catch { return true; } };
const localImg = (it) => typeof it.image === 'string' && (it.image.startsWith('mind-media://') || it.image.startsWith('data:'));
const needsAnalysis = (it) => !it.trashed && localImg(it) && it.analyzed !== 1;
// Pictures analysed before previews existed only get their size and preview filled in, plus their colour palette if it is
// missing (an earlier version's clean-up dropped palettes by mistake). Tags and everything else are left alone.
// thV marks it tried, so a broken file is never retried forever.
const needsThumb = (it) => !it.trashed && localImg(it) && it.analyzed === 1 && (it.thV !== 1 || it.palV !== PALETTE_V);
async function thumbItem(it) {
  try {
    const a = await analyzeImage(it.image, it.title || '');
    if (a) {
      if (!(it.w > 0 && it.h > 0)) { it.w = a.w; it.h = a.h; }
      if (a.th) it.th = a.th;
      if (it.palV !== PALETTE_V && a.palette.length) { it.palette = a.palette; it.color = a.palette[0].hex; } // perceptual colours (Track 4)
    }
  } catch { /* unreadable file: the card keeps a plain placeholder */ }
  it.thV = 1; it.palV = PALETTE_V; dirty.add(it.id);
}
const needsOcr = (it) => !it.trashed && it.type === 'image' && (!it.ocrDone || (!it.ocr && it.ocrV !== 2 && typeof smartOcrReady === 'function' && smartOcrReady())) && typeof it.image === 'string' && it.image.startsWith('mind-media://') && !/\.svg$/i.test(it.image);

function applyAnalysis(it, a) {
  it.analyzed = 1; it.w = a.w; it.h = a.h; it.palette = a.palette; it.hash = a.hash; it.thV = 1; if (a.th) it.th = a.th;
  if (a.palette[0]) it.color = a.palette[0].hex;
  it.palV = PALETTE_V;
  if (it.type === 'image') {
    it.imageKind = a.kind; addDetectTag(it, a.kind);
    const r = a.w / a.h; addDetectTag(it, r > 2.2 ? 'panorama' : r > 1.15 ? 'landscape' : r < 0.87 ? 'portrait' : 'square');
    if (a.stats.luma < 70) addDetectTag(it, 'dark');
    if (a.w * a.h < 150000) addDetectTag(it, 'low-res'); else if (a.w * a.h >= 8e6) addDetectTag(it, 'high-res');
  }
  autoSection(it);
}
async function analyzeItem(it) {
  try { const a = await analyzeImage(it.image, it.title || ''); if (a) applyAnalysis(it, a); else it.analyzed = 1; } catch { it.analyzed = 1; }
  if (it.type === 'image' && !/\.svg$/i.test(it.image || '')) { // QR codes: decoded here, never opened automatically
    try { const qr = await scanQr(it.image); if (qr) { it.qr = qr; addDetectTag(it, 'qr-code'); it.detected = { ...(it.detected || {}), qr: true }; } } catch { /* no code found */ }
  }
}
function cleanOcr(text, conf) {
  const t = String(text || '').replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
  const alnum = (t.match(/[A-Za-z0-9]/g) || []).length;
  return conf >= 55 && alnum >= 8 && alnum / t.length >= 0.5 ? t : '';
}
function applyOcr(it, r) {
  it.ocrDone = true; if (r && r.engine === 'paddle') it.ocrV = 2; // 2 = read with the newer engine; pictures read only by the old one are re-read once it is available
  if (!r || !r.ok) return;
  const text = cleanOcr(r.text, r.confidence); if (!text) return;
  it.ocr = text.slice(0, 6000);
  const code = codeInfo(text);
  if (code.isCode) { addDetectTag(it, 'code-screenshot'); if (code.lang) addDetectTag(it, code.lang); it.detected = { ...(it.detected || {}), code: code.lang || true }; }
  const q = detectQuote(text);
  if (q) { addDetectTag(it, 'quote'); it.detected = { ...(it.detected || {}), quote: q }; if (q.author) it.author = q.author; }
  applyOcrExtras(it, text); // book numbers (ISBN) and video-player screenshots
}
let detecting = false;
async function detectQueue() {
  if (detecting) return; detecting = true; let round = 0;
  try {
    for (;;) {
      const batch = db.items.filter(needsAnalysis).slice(0, 6);
      if (batch.length) {
        setStatus(`Analyzing images… ${db.items.filter(needsAnalysis).length} left`);
        await Promise.all(batch.map(analyzeItem)); persist(); if (++round % 10 === 0 && $('#overlay').hidden) render(); continue;
      }
      const tb = db.items.filter(needsThumb).slice(0, 24);
      if (tb.length) { setStatus(`Updating picture previews and colours… ${db.items.filter(needsThumb).length} left`); await Promise.all(tb.map(thumbItem)); persist(); continue; }
      if (objectsEnabled() && !objectsBroken) {
        const o = db.items.find(needsObjects);
        if (o) { setStatus(`Finding people and objects… ${db.items.filter(needsObjects).length} left`); await runObjects(o); persist(); if (++round % 5 === 0 && $('#overlay').hidden) render(); continue; }
      }
      if (faceMatchOn() && objectsEnabled() && !objectsBroken) {
        const f = db.items.find(needsFaces);
        if (f) { setStatus(`Learning faces… ${db.items.filter(needsFaces).length} left`); await runFaces(f); persist(); if (++round % 5 === 0 && $('#overlay').hidden) render(); continue; }
      }
      if (!ocrEnabled()) break;
      const next = db.items.find(needsOcr); if (!next) break;
      setStatus(`Reading text in images… ${db.items.filter(needsOcr).length} left`);
      applyOcr(next, await (typeof smartOcr === 'function' ? smartOcr(next.image) : window.mind.ocr(next.image)).catch(() => null)); autoSection(next); persist(); if (++round % 5 === 0 && $('#overlay').hidden) render();
    }
  } finally { detecting = false; setStatus(''); if (typeof suggestFaces === 'function') suggestFaces(); if ($('#overlay').hidden) render(); }
}
function rescanAll() {
  db.items.forEach((i) => { delete i.analyzed; delete i.ocrDone; delete i.det; delete i.objDone; if (i.pdf) i.pdf.done = false; }); // PDFs are re-read too
  persist(); toast('Re-scanning everything in the background…'); detectTextAll(); detectQueue(); pdfQueue();
}

/* =====================================================================
   How detections look
   ===================================================================== */
const fmtDuration = (s) => { s = Math.round(s); const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), x = s % 60; return h ? `${h}:${String(m).padStart(2, '0')}:${String(x).padStart(2, '0')}` : `${m}:${String(x).padStart(2, '0')}`; };
const fmtPrice = (p) => { try { return p.currency ? new Intl.NumberFormat(undefined, { style: 'currency', currency: p.currency }).format(p.amount) : String(p.amount); } catch { return `${p.amount} ${p.currency}`; } };

// The cover keeps its exact final size from the first frame (stored width and height, or a fixed 4:3 frame when unknown) and shows
// the blurred preview until the picture has loaded, then fades the picture in. Nothing around it ever moves.
function coverEl(it) {
  const ratio = coverRatio(it); shownRatio.set(it.id, ratio); // very tall pictures are cropped, not shown a screen high
  const ph = thumbUrl(it.th), bg = ph ? `background-image:url("${ph}")` : it.color && /^#[0-9a-f]{6}$/i.test(it.color) ? `background-color:${it.color}` : '';
  const img = el('img', { className: 'cover', src: it.image, alt: '', loading: 'lazy', decoding: 'async', onload() { this.classList.add('in'); }, onerror() { this.classList.add('broken'); } });
  if (img.complete && img.naturalWidth) img.classList.add('in');
  const box = el('div', { className: 'cover-box', style: `aspect-ratio:${1 / ratio};${bg}` }, img);
  if (!it.video) return box;
  return el('div', { className: 'thumb' }, box, el('span', { className: 'play' }, '▶'), it.video.duration ? el('span', { className: 'dur' }, fmtDuration(it.video.duration)) : '');
}
function paletteBarEl(it) {
  if (it.palette && it.palette.length > 1) return el('div', { className: 'bar pbar' }, it.palette.map((p) => el('i', { style: `background:${p.hex};flex:${Math.max(p.pct, 3)}` })));
  return it.color ? el('div', { className: 'bar', style: `background:${it.color}` }) : null;
}
function detectChipsEl(it) {
  const chips = [];
  const chip = (t, cls = '') => chips.push(el('span', { className: `dchip ${cls}` }, t));
  if (it.type === 'quote' && it.author) chips.push(el('span', { className: 'qauthor' }, `— ${it.author}`));
  if (it.price) chip(fmtPrice(it.price), 'price');
  if (it.readMin) chip(`${it.readMin} min read`);
  if (it.video && !it.video.duration && it.video.provider !== 'Local file') chip(it.video.provider);
  if (it.person) { chip(it.person, 'who'); if (it.personAuto) chips[chips.length - 1].setAttribute('title', 'Named automatically from the face. Open the picture to undo'); }
  else if (it.suggest && faceMatchOn()) {
    const n = it.suggest.name, b = el('button', { className: 'dchip ask', type: 'button', title: it.suggest.by === 'text' ? `The words in the picture mention ${n}. Click to confirm` : `Looks like ${n}. Click to confirm`, onclick: (e) => { e.stopPropagation(); setPerson(it, n); } }, `${n}?`);
    b.setAttribute('aria-label', `Is this ${n}? Click to confirm`); chips.push(b);
  }
  if (it.type === 'image' && it.imageKind && it.imageKind !== 'photo') chip(it.imageKind); // "photo" is what most pictures are: saying so tells nothing
  if (it.pdf) {
    chip('PDF', 'price'); if (it.pdf.pages) chip(`${it.pdf.pages} page${it.pdf.pages === 1 ? '' : 's'}`); if (it.pdf.size) chip(fmtBytes(it.pdf.size));
    if (it.pdf.lastPage > 1) chip(`on p. ${it.pdf.lastPage}`); if (it.pdfKind) chip(it.pdfKind); if (!it.pdf.done) chip('reading…');
  }
  if (it.people) chip(`${it.people} ${it.people === 1 ? 'person' : 'people'}`);
  (it.objects || []).slice(0, 3).forEach((o) => chip(o.count > 1 ? `${o.count} ${o.label}s` : o.label));
  if (it.isbn) chip('book · ISBN');
  if (it.qr) chip('QR code');
  if (it.detected?.video) chip('video player');
  if (it.detected?.quote) chip('contains a quote');
  if (it.detected?.code) chip('code screenshot');
  if (it.textColors?.length) chips.push(el('span', { className: 'dots' }, it.textColors.slice(0, 6).map((h) => el('i', { title: `${nearestColor(h).name} ${h}`, style: `background:${h}` }))));
  return chips.length ? el('div', { className: 'dchips' }, chips) : null;
}
const swatchBtn = (hex) => el('button', { className: 'sw', title: `${nearestColor(hex).name} ${hex}. Click to find this colour, right-click to copy`,
  onclick: (e) => { e.stopPropagation(); state = { ...state, view: 'all', color: hex, query: '' }; $('#search').value = ''; closeModal(); syncSwatches(); toast(`Showing things in ${nearestColor(hex).name.toLowerCase()} ${hex}`); },
  oncontextmenu: (e) => { e.preventDefault(); e.stopPropagation(); navigator.clipboard?.writeText(hex).catch(() => {}); toast(`${hex} copied`); } });

function detectedPanel(it) {
  const rows = [];
  const add = (label, value) => { if (value) rows.push(el('div', { className: 'drow' }, el('span', { className: 'meta' }, label), typeof value === 'string' ? el('span', {}, value) : value)); };
  if (it.type === 'image' && it.imageKind) add('Looks like', it.imageKind);
  if (it.w) add('Size', `${it.w} × ${it.h}px · ${((it.w * it.h) / 1e6).toFixed(1)} MP`);
  if (it.video) {
    add('Video', [it.video.provider, it.video.duration ? fmtDuration(it.video.duration) : ''].filter(Boolean).join(' · '));
    add('Channel', it.video.author); if (it.video.published && !isNaN(Date.parse(it.video.published))) add('Published', fmtDate(Date.parse(it.video.published)));
  }
  if (it.price) add('Price', fmtPrice(it.price));
  if (it.author && it.type !== 'quote' && it.type !== 'image') add('Author', it.author);
  if (it.published && !it.video && !isNaN(Date.parse(it.published))) add('Published', fmtDate(Date.parse(it.published)));
  if (it.readMin) add('Reading time', `${it.readMin} min`);
  if (it.script) add('Writing system', it.script);
  if (it.palette?.length) add('Colors', el('span', { className: 'pal' }, it.palette.map((p) => swatchBtn(p.hex))));
  if (it.textColors?.length) add('Color codes', el('span', { className: 'pal' }, it.textColors.map(swatchBtn)));
  if (it.detected?.quote) add('Quote in image', `“${it.detected.quote.text.slice(0, 160)}”${it.detected.quote.author ? ` — ${it.detected.quote.author}` : ''}`);
  if (it.type === 'image' && it.objDone === 1) {
    if (it.people) add('People', `${it.people} ${it.people === 1 ? 'person' : 'people'}${it.faces ? `, ${it.faces} ${it.faces === 1 ? 'face' : 'faces'}` : ''}`);
    if (it.objects && it.objects.length) add('Also in the image', el('span', { className: 'related' }, it.objects.map((o) => el('span', { className: 'chip' }, o.count > 1 ? `${o.count} × ${o.label}` : o.label))));
    if (it.boxes && it.boxes.length) add('Detections', el('button', { className: 'pill ghost', onclick() { const m = this.closest('.modal'); m.classList.toggle('showboxes'); this.textContent = m.classList.contains('showboxes') ? 'Hide outlines' : 'Show outlines'; } }, 'Show outlines'));
  }
  if (it.isbn) add('Book', el('span', {}, `ISBN ${it.isbn} `, el('button', { className: 'sw', onclick: () => { navigator.clipboard?.writeText(it.isbn).catch(() => {}); toast('ISBN copied'); } }, 'copy')));
  if (it.qr) rows.push(el('div', { className: 'drow' }, el('span', { className: 'meta' }, 'QR code'), el('span', { className: 'qrtext' }, it.qr),
    el('button', { className: 'sw', onclick: () => { navigator.clipboard?.writeText(it.qr).catch(() => {}); toast('Copied'); } }, 'copy'),
    /^https?:\/\/\S+$/i.test(it.qr) ? el('button', { className: 'sw', onclick: () => { closeModal(); saveUrl(it.qr); } }, 'save link') : ''));
  pdfRows(it).forEach((r) => rows.push(r));
  const sim = similarTo(it);
  if (sim.length) add('Looks similar', el('span', { className: 'related' }, sim.map((o) => el('span', { className: 'chip', onclick: () => openItem(o) }, (o.title || o.type).slice(0, 26)))));
  if (it.ocr) rows.push(el('details', { className: 'ocr' }, el('summary', {}, 'Text found in this image'), el('pre', {}, it.ocr),
    el('button', { className: 'pill ghost', onclick: () => { navigator.clipboard?.writeText(it.ocr).catch(() => {}); toast('Text copied'); } }, 'Copy text')));
  return rows.length ? el('div', { className: 'detected' }, el('div', { className: 'dhead' }, 'Detected'), ...rows) : null;
}
