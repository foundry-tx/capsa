// Reads exports from other tools that come as a table or a list: CSV (Raindrop, mymind-style, Pocket CSV, spreadsheets) and
// JSON (Karakeep, Pocket-style lists, generic arrays). Pure text parsing, no network. Every loop is linear and every size is
// capped, so a damaged or hostile file cannot make it slow or fill memory.

const MAX_ROWS = 200000, MAX_FIELD = 2e6, MAX_TAGS = 20;

// RFC 4180 reader, tolerant: quoted fields with commas, quotes ("") and line breaks, CRLF or LF, a leading BOM, ; or tab as separator.
function parseCsv(text) {
  text = String(text || '').replace(/^﻿/, '');
  const firstLine = text.slice(0, text.search(/\r|\n|$/));
  const count = (ch) => firstLine.split(ch).length - 1;
  const sep = count('\t') > count(',') && count('\t') > count(';') ? '\t' : count(';') > count(',') ? ';' : ',';
  const rows = []; let row = [], field = '', quoted = false, i = 0;
  const push = () => { row.push(field.length > MAX_FIELD ? field.slice(0, MAX_FIELD) : field); field = ''; };
  for (; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"') { if (text[i + 1] === '"') { field += '"'; i++; } else quoted = false; }
      else field += c;
    } else if (c === '"' && field === '') quoted = true;
    else if (c === sep) push();
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      push(); if (row.length > 1 || row[0] !== '') rows.push(row); row = [];
      if (rows.length >= MAX_ROWS) return rows;
    } else field += c;
  }
  if (field !== '' || row.length) { push(); if (row.length > 1 || row[0] !== '') rows.push(row); }
  return rows;
}

const FIELD_NAMES = {
  url: ['url', 'link', 'href', 'given_url', 'resolved_url', 'source', 'source_url', 'address', 'uri', 'web_url'],
  title: ['title', 'name', 'heading', 'page_title', 'given_title', 'resolved_title'],
  note: ['note', 'notes', 'comment', 'comments', 'description', 'excerpt', 'summary', 'annotation'],
  text: ['content', 'text', 'body', 'markdown', 'card_text', 'article'],
  tags: ['tags', 'tag', 'labels', 'label', 'keywords'],
  created: ['created', 'created_at', 'createdat', 'created_on', 'date', 'date_added', 'added', 'added_at', 'time_added', 'saved', 'saved_at', 'timestamp', 'time'],
  folders: ['folder', 'folders', 'collection', 'collections', 'space', 'spaces', 'list', 'category', 'path'],
};
const norm = (h) => String(h || '').trim().toLowerCase().replace(/[\s-]+/g, '_');
const WANT = new Map(); for (const [k, names] of Object.entries(FIELD_NAMES)) names.forEach((n) => { if (!WANT.has(n)) WANT.set(n, k); });

function splitList(v) {
  if (Array.isArray(v)) return v.map((x) => (x == null ? '' : typeof x === 'object' ? x.name || x.tag || x.label || '' : x)).map((s) => String(s).trim()).filter(Boolean).slice(0, MAX_TAGS);
  if (v && typeof v === 'object') return splitList(Object.keys(v)); // Pocket writes tags as { design: {...} }
  return String(v || '').split(/[,;|]|\s{2,}/).map((s) => s.replace(/^[#"'\s]+|["'\s]+$/g, '').trim()).filter(Boolean).slice(0, MAX_TAGS);
}
function toTime(v) {
  if (v == null || v === '') return null;
  if (typeof v === 'number' || /^\d+(\.\d+)?$/.test(String(v).trim())) { const n = +v; if (!isFinite(n) || n <= 0) return null; return n < 1e11 ? Math.round(n * 1000) : Math.round(n); }
  const t = Date.parse(String(v)); return isFinite(t) && t > 0 ? t : null;
}
const webUrl = (v) => { v = String(v || '').trim(); return /^https?:\/\/[^\s]+$/i.test(v) && v.length <= 8000 ? v : ''; };
const str = (v, max = 5000) => (v == null ? '' : String(typeof v === 'object' ? '' : v)).slice(0, max).trim();

// One record, however the other tool named its fields -> { kind: 'bookmark' | 'note', ... } or null.
function toRecord(get) {
  const url = webUrl(get('url')), title = str(get('title')), note = str(get('note'), 50000), body = str(get('text'), 5e6);
  const created = toTime(get('created')) || Date.now(), tags = splitList(get('tags')), folders = splitList(get('folders'));
  if (url) return { kind: 'bookmark', url, title: title || url, note: note || (body && body.length < 2000 ? body : ''), created, tags, folders };
  const text = body || note;
  if (text) return { kind: 'note', title: title || text.split(/\n/)[0].slice(0, 80), text, created, tags };
  return null;
}

function fromCsv(text) {
  const rows = parseCsv(text); if (rows.length < 2) return { bookmarks: [], notes: [] };
  const cols = new Map(); rows[0].forEach((h, i) => { const k = WANT.get(norm(h)); if (k && !cols.has(k)) cols.set(k, i); });
  if (!cols.size || (!cols.has('url') && !cols.has('text') && !cols.has('note'))) return { bookmarks: [], notes: [] };
  const out = { bookmarks: [], notes: [] };
  for (let r = 1; r < rows.length; r++) {
    const row = rows[r], rec = toRecord((k) => (cols.has(k) ? row[cols.get(k)] : ''));
    if (rec) (rec.kind === 'bookmark' ? out.bookmarks : out.notes).push(rec);
  }
  return out;
}

const LIST_KEYS = ['bookmarks', 'items', 'links', 'cards', 'entries', 'data', 'list', 'saves', 'results'];
function findList(j, depth = 0) {
  if (Array.isArray(j)) return j;
  if (!j || typeof j !== 'object' || depth > 3) return null;
  if (j.list && typeof j.list === 'object' && !Array.isArray(j.list)) return Object.values(j.list).slice(0, MAX_ROWS); // Pocket's own JSON
  for (const k of LIST_KEYS) { const l = findList(j[k], depth + 1); if (l) return l; }
  return null;
}
const own = (o, k) => (o && typeof o === 'object' && Object.prototype.hasOwnProperty.call(o, k) ? o[k] : undefined);
function fromJson(text) {
  let j; try { j = JSON.parse(String(text || '').replace(/^﻿/, '')); } catch { return { bookmarks: [], notes: [] }; }
  if (j && !Array.isArray(j) && Array.isArray(j.items) && ('spaces' in j || 'settings' in j)) return { bookmarks: [], notes: [], skipped: 'this is a Capsa backup, use Settings, Import backup' };
  const list = findList(j); if (!list) return { bookmarks: [], notes: [] };
  const out = { bookmarks: [], notes: [] };
  for (const o of list.slice(0, MAX_ROWS)) {
    if (!o || typeof o !== 'object') continue;
    const content = own(o, 'content'), inner = content && typeof content === 'object' ? content : null;
    const get = (k) => {
      const listy = k === 'tags' || k === 'folders', ok = (v) => v != null && v !== '' && (listy || typeof v !== 'object');
      for (const n of FIELD_NAMES[k]) {
        const v = own(o, n); if (ok(v)) return v;
        const w = inner && own(inner, n); if (ok(w)) return w;
      }
      for (const key of Object.keys(o)) { if (WANT.get(norm(key)) === k) { const v = o[key]; if (ok(v)) return v; } }
      return k === 'text' && typeof content === 'string' ? content : '';
    };
    const rec = toRecord(get); if (rec) (rec.kind === 'bookmark' ? out.bookmarks : out.notes).push(rec);
  }
  return out;
}

module.exports = { parseCsv, fromCsv, fromJson, toTime, splitList };
