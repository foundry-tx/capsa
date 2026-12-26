// Strict validation for data that comes from outside the running app: sync folders, backup files, imports.
// Every field is checked for type and size, bad items are repaired or dropped, and one broken item can never break the library.

const MAX_ITEMS = 200000;
const ID_RE = /^[^\s/\\\u0000-\u001f]{1,200}$/; // printable, no spaces or slashes
const BAD_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
const isObj = (v) => v && typeof v === 'object' && !Array.isArray(v);

// Longest allowed text for each known field (anything else is capped at LIMIT_DEFAULT).
// These caps only exist so a hostile file cannot fill memory. They must stay far above anything a person really saves
// (a whole book is about 1 million characters, a 1,000-page PDF about 3 million), because the cut-off text is lost for good.
const LIMITS = { text: 30e6, ocr: 10e6, pdfText: 60e6, article: 3e6, summary: 1e5, memo: 5e6, title: 5000, url: 8000, image: 45e6 };
const LIMIT_DEFAULT = 4000;
const STRING_FIELDS = ['title', 'text', 'url', 'image', 'summary', 'memo', 'ocr', 'pdfText', 'article', 'site', 'author', 'published', 'kind', 'section', 'imageKind', 'pdfKind', 'isbn', 'localPath'];
const NUMBER_FIELDS = ['width', 'height', 'readMin', 'remindAt', 'unlockAt', 'seen', 'later', 'readDone', 'people', 'faces', 'objChecked', 'checked']; // later / readDone are timestamps
const BOOL_FIELDS = ['pinned', 'trashed', 'archived', 'opened'];
const ARRAY_FIELDS = ['tags', 'manualTags', 'palette', 'textColors', 'objects', 'qr', 'boxes']; // people and faces are counts (numbers), not lists

const clampNum = (v, lo, hi) => (Number.isFinite(v) && v >= lo && v <= hi ? v : null);
const toNum = (v) => (typeof v === 'number' ? v : typeof v === 'string' && v.trim() !== '' ? Number(v) : NaN);
const smallJson = (v, max) => { try { return JSON.stringify(v).length <= max; } catch { return false; } };

// A shallow, safe copy of a plain object: no prototype tricks, only small primitive or nested-small values.
function plain(o, maxBytes = 50000) {
  if (!isObj(o) || !smallJson(o, maxBytes)) return null;
  const out = {};
  for (const [k, v] of Object.entries(o)) {
    if (BAD_KEYS.has(k)) continue;
    if (v === null || ['string', 'number', 'boolean'].includes(typeof v) || Array.isArray(v) || isObj(v)) out[k] = v;
  }
  return out;
}

// Returns a repaired copy of one item, or null if it cannot be used at all.
// opts.httpUrl(url) -> truthy when the url is a safe web link; opts.isLocalVideo(path); opts.remoteImages allows https images.
function sanitizeItem(raw, opts = {}) {
  if (!isObj(raw)) return null;
  const id = raw.id;
  if (typeof id !== 'string' || !ID_RE.test(id) || BAD_KEYS.has(id)) return null;
  if (typeof raw.type !== 'string' || !/^[a-z][a-z0-9_-]{1,24}$/i.test(raw.type)) return null;

  const it = {};
  for (const [k, v] of Object.entries(raw)) if (!BAD_KEYS.has(k)) it[k] = v;

  // times
  const now = Date.now();
  let created = clampNum(toNum(raw.created), 0, 4.1e12), updated = clampNum(toNum(raw.updated), 0, 4.1e12);
  created = created ?? updated ?? now; updated = updated ?? created;
  it.created = created; it.updated = updated;

  // strings: wrong type is removed, over-long text is cut
  for (const k of STRING_FIELDS) {
    if (!(k in it)) continue;
    if (typeof it[k] !== 'string') { delete it[k]; continue; }
    const lim = LIMITS[k] || LIMIT_DEFAULT;
    if (it[k].length > lim) { if (k === 'image' || k === 'url') delete it[k]; else it[k] = it[k].slice(0, lim); }
  }
  for (const k of NUMBER_FIELDS) if (k in it) { const n = toNum(it[k]); if (Number.isFinite(n)) it[k] = n; else delete it[k]; }
  for (const k of ['people', 'faces']) if (k in it) { if (Number.isInteger(it[k]) && it[k] >= 0 && it[k] <= 1000) continue; delete it[k]; } // a count; the lists some older files held are dropped and found again
  for (const k of BOOL_FIELDS) if (k in it) it[k] = !!it[k];

  // arrays: always real arrays; tags are short strings
  for (const k of ARRAY_FIELDS) if (k in it && !Array.isArray(it[k])) delete it[k];
  for (const k of ['tags', 'manualTags']) {
    if (Array.isArray(it[k])) it[k] = [...new Set(it[k].filter((t) => typeof t === 'string').map((t) => t.trim().slice(0, 80)).filter(Boolean))].slice(0, 200);
  }
  if (!Array.isArray(it.tags)) it.tags = [];
  for (const k of ['objects', 'qr', 'boxes', 'textColors']) if (Array.isArray(it[k]) && !smallJson(it[k], 100000)) delete it[k];
  // A palette is a list of { hex, pct } (older files may hold plain "#hex" strings): keep both, drop anything else.
  const HEX = /^#[0-9a-f]{3,8}$/i;
  if (Array.isArray(it.palette)) it.palette = it.palette.filter((c) => (typeof c === 'string' && HEX.test(c)) || (c && typeof c === 'object' && typeof c.hex === 'string' && HEX.test(c.hex) && (c.pct === undefined || Number.isFinite(c.pct)))).slice(0, 12);
  // Face data (only when the person switched matching on): up to 12 faces, each a box and a 1,024-number list stored as base64; a suggested name; names the person said no to.
  if ('faceVecs' in it) {
    const ok = (v) => isObj(v) && Array.isArray(v.b) && v.b.length === 4 && v.b.every((n) => Number.isFinite(n) && n >= -1 && n <= 2) && typeof v.e === 'string' && v.e.length === 1368 && /^[A-Za-z0-9+/]+={0,2}$/.test(v.e);
    it.faceVecs = Array.isArray(it.faceVecs) ? it.faceVecs.filter(ok).slice(0, 12).map((v) => ({ b: v.b, e: v.e })) : [];
  }
  if ('suggest' in it) { const s = it.suggest; if (isObj(s) && typeof s.name === 'string' && s.name.trim() && Number.isFinite(s.s)) { it.suggest = { name: s.name.trim().slice(0, 80), s: Math.max(0, Math.min(1, s.s)) }; if (s.by === 'text') it.suggest.by = 'text'; } else delete it.suggest; }
  if ('personAuto' in it && (it.personAuto !== 1 || typeof it.person !== 'string' || !it.person)) delete it.personAuto;
  if ('noName' in it) { it.noName = Array.isArray(it.noName) ? it.noName.filter((n) => typeof n === 'string' && n.trim()).map((n) => n.trim().slice(0, 80)).slice(0, 50) : []; if (!it.noName.length) delete it.noName; }
  if ('faceDone' in it) { if (it.faceDone !== 1) delete it.faceDone; }
  if (it.color != null && !(typeof it.color === 'string' && /^#[0-9a-f]{3,8}$/i.test(it.color))) it.color = null;

  // links and images: only safe schemes; a remote image (a tracking pixel in a shared file) is dropped unless allowed
  if (it.url && !(opts.httpUrl ? opts.httpUrl(it.url) : /^https?:\/\//i.test(it.url))) delete it.url;
  if (it.image) {
    const local = /^mind-media:\/\/f\/[\w.-]+$/i.test(it.image) || /^data:image\/[\w+.-]+;base64,[A-Za-z0-9+/=]+$/i.test(it.image);
    const remote = opts.remoteImages && /^https?:\/\//i.test(it.image);
    if (!local && !remote) delete it.image;
  }

  // nested objects: plain, small, and only the safe parts we rely on
  if ('pdf' in it) {
    const p = plain(it.pdf, 5000);
    if (p && typeof p.file === 'string' && /^mind-media:\/\/f\/[\w.-]+\.pdf$/i.test(p.file)) it.pdf = p; else delete it.pdf;
  }
  if ('audio' in it) {
    const a = plain(it.audio, 5000);
    const file = a && typeof a.file === 'string' && /^mind-media:\/\/f\/[\w.-]+\.(mp3|m4a|aac|ogg|oga|opus|flac|wav)$/i.test(a.file);
    const yt = a && a.file === undefined && typeof a.yt === 'string' && /^[\w-]{11}$/.test(a.yt); // a song played by YouTube's own player
    const service = a && a.file === undefined && (a.service === 'spotify' || a.service === 'apple') && typeof a.id === 'string' && /^[A-Za-z0-9]{1,40}$/.test(a.id) // a song from a music service
      && (!a.preview || /^https:\/\/(p\.scdn\.co|audio-ssl\.itunes\.apple\.com)\//.test(a.preview));
    if (file || yt || service) it.audio = a; else delete it.audio;
  }
  if ('video' in it) { const v = plain(it.video, 5000); if (v) { if (v.thumb && !(typeof v.thumb === 'string' && /^https?:\/\//i.test(v.thumb))) delete v.thumb; it.video = v; } else delete it.video; }
  for (const k of ['detected']) if (k in it) { const v = plain(it[k], 50000); if (v) it[k] = v; else delete it[k]; }
  // typed details from a page: a known @type and short plain values only (strings, numbers, short string lists, a rating)
  if ('entity' in it) {
    const e = plain(it.entity, 30000), TYPES = /^(Recipe|Book|Product|Movie|TVEpisode|VideoGame|Property|Repository|Paper)$/;
    if (e && typeof e['@type'] === 'string' && TYPES.test(e['@type'])) {
      for (const [k, v] of Object.entries(e)) {
        if (typeof v === 'string') e[k] = v.slice(0, 2000);
        else if (typeof v === 'number') { if (!Number.isFinite(v)) delete e[k]; }
        else if (typeof v === 'boolean') continue;
        else if (Array.isArray(v)) e[k] = v.filter((x) => typeof x === 'string').map((x) => x.slice(0, 1000)).slice(0, 80);
        else if (k === 'rating' && isObj(v)) e[k] = { value: Number(v.value) || 0, best: Number(v.best) || 5, count: Number.isFinite(v.count) ? v.count : null };
        else delete e[k];
      }
      it.entity = e;
    } else delete it.entity;
  }
  if ('gone' in it) { const g = it.gone; if (isObj(g) && Number.isFinite(g.at) && g.at > 0 && (g.status === 404 || g.status === 410)) it.gone = { at: g.at, status: g.status }; else delete it.gone; }
  if ('swatches' in it) { if (Array.isArray(it.swatches)) it.swatches = it.swatches.filter((h) => typeof h === 'string' && /^#[0-9a-f]{6}$/i.test(h)).slice(0, 16); else delete it.swatches; }
  if (it.localPath && !(typeof it.localPath === 'string' && opts.isLocalVideo && opts.isLocalVideo(it.localPath))) delete it.localPath;

  // anything else we do not know about must be small and plain
  const known = new Set([...STRING_FIELDS, ...NUMBER_FIELDS, ...BOOL_FIELDS, ...ARRAY_FIELDS, 'id', 'type', 'created', 'updated', 'pdf', 'audio', 'video', 'detected', 'entity', 'swatches', 'gone']);
  for (const k of Object.keys(it)) {
    if (known.has(k)) continue;
    const v = it[k];
    if (v === null || typeof v === 'boolean' || typeof v === 'number' && Number.isFinite(v)) continue;
    if (typeof v === 'string') { if (v.length > LIMIT_DEFAULT) it[k] = v.slice(0, LIMIT_DEFAULT); continue; }
    if ((Array.isArray(v) || isObj(v)) && smallJson(v, 50000)) continue;
    delete it[k];
  }
  return it;
}

// Whole library / sync file. Returns null when it is not a library at all.
function sanitizeData(d, opts = {}) {
  if (!isObj(d) || !Array.isArray(d.items)) return null;
  const items = new Map();
  for (const raw of d.items.slice(0, MAX_ITEMS)) {
    const it = sanitizeItem(raw, opts);
    if (!it) continue;
    const have = items.get(it.id);
    if (!have || it.updated >= have.updated) items.set(it.id, it); // a duplicate id keeps the newest copy
  }
  const out = { items: [...items.values()] };
  if (Array.isArray(d.spaces)) {
    out.spaces = d.spaces.slice(0, 500).filter((s) => isObj(s) && typeof s.id === 'string' && ID_RE.test(s.id) && !BAD_KEYS.has(s.id) && typeof s.name === 'string' && typeof s.rule === 'string')
      .map((s) => {
        const o = { id: s.id, name: s.name.slice(0, 200), rule: s.rule.slice(0, 1000) };
        if (typeof s.color === 'string' && /^#[0-9a-f]{6}$/i.test(s.color)) o.color = s.color;
        for (const k of ['include', 'exclude']) if (Array.isArray(s[k])) { const v = s[k].filter((x) => typeof x === 'string' && ID_RE.test(x)).slice(0, 20000); if (v.length) o[k] = v; }
        return o;
      });
  }
  if (isObj(d.deleted)) {
    out.deleted = {};
    let n = 0;
    for (const [k, v] of Object.entries(d.deleted)) {
      if (n >= MAX_ITEMS) break;
      const ts = toNum(v);
      if (!BAD_KEYS.has(k) && ID_RE.test(k) && Number.isFinite(ts) && ts >= 0 && ts <= 4.1e12) { out.deleted[k] = ts; n++; }
    }
  }
  if (d.theme === 'light' || d.theme === 'dark') out.theme = d.theme;
  if (Array.isArray(d.sections) && smallJson(d.sections, 400000)) out.sections = d.sections.filter(isObj).slice(0, 300).map((s) => plain(s, 20000)).filter(Boolean);
  return out;
}

// The light check applied to every save from the window: an item must have an id, a type and real timestamps.
function saveable(it) {
  return isObj(it) && typeof it.id === 'string' && it.id.length > 0 && it.id.length <= 200 && !BAD_KEYS.has(it.id) && typeof it.type === 'string' && it.type.length > 0
    && Number.isFinite(it.created) && (it.updated === undefined || Number.isFinite(it.updated));
}

module.exports = { sanitizeItem, sanitizeData, saveable, plain };
