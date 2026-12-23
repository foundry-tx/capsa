// Reads bookmarks, notes and images from files/folders the user picks. Pure file reading, no network.
const fs = require('fs');
const path = require('path');

const IMG_EXT = new Set(['png', 'jpg', 'jpeg', 'gif', 'webp', 'svg', 'avif', 'bmp']);
const NOTE_EXT = new Set(['md', 'markdown', 'txt']);
const { decode } = require('./html-meta');
const { tooBig } = require('./media');
const { fromCsv, fromJson } = require('./import-tables');

const MAX_NOTE = 5e6, MAX_IMAGE = 40e6, MAX_BOOKMARKS = 100e6, MAX_FILES = 200000, MAX_TABLE = 60e6;

// "HREF" or "ADD_DATE" from the inside of an <A ...> tag, written with double quotes, single quotes or none.
const attr = (tag, name) => { const m = new RegExp(`\\b${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, 'i').exec(tag); return m ? m[1] ?? m[2] ?? m[3] : undefined; };
const stripTags = (s) => s.replace(/<[^>]*>/g, '');

// Netscape bookmark export (Chrome, Edge, Firefox, Safari). Folder names become tags.
// One linear pass (indexOf only), so a damaged or hostile file cannot make it slow.
function parseBookmarks(html) {
  html = String(html || '');
  const lower = html.replace(/[A-Z]/g, (c) => String.fromCharCode(c.charCodeAt(0) + 32));
  const out = [], stack = []; let pending = null, i = 0, noH3End = false, noAEnd = false; // once a closing tag is missing, none follows: never search again
  while ((i = lower.indexOf('<', i)) !== -1) {
    const gt = lower.indexOf('>', i + 1);
    if (gt === -1) break;
    const next = lower.charCodeAt(i + 1), two = lower.slice(i + 1, i + 3);
    if (two === 'h3' && !/[a-z0-9]/.test(lower[i + 3] || '')) {
      const end = noH3End ? -1 : lower.indexOf('</h3', gt);
      if (end === -1) { noH3End = true; i = gt + 1; continue; }
      pending = decode(stripTags(html.slice(gt + 1, end))).trim(); i = end + 4; continue;
    }
    if (next === 97 /* a */ && /\s/.test(lower[i + 2] || '')) {
      const end = noAEnd ? -1 : lower.indexOf('</a', gt);
      if (end === -1) { noAEnd = true; i = gt + 1; continue; }
      const tag = html.slice(i + 2, gt), href = attr(tag, 'href');
      if (href && /^https?:/i.test(decode(href))) {
        const added = attr(tag, 'add_date');
        out.push({ url: decode(href), title: decode(stripTags(html.slice(gt + 1, end))).trim(), created: added && /^\d+$/.test(added) ? +added * 1000 : Date.now(), folders: stack.filter(Boolean) });
      }
      i = end + 3; continue;
    }
    if (two === 'dl') { stack.push(pending); pending = null; }
    else if (lower.slice(i + 1, i + 4) === '/dl') stack.pop();
    i = gt + 1;
  }
  return out;
}

// Every file under the given paths. Shortcuts that lead back into a folder already visited (loops) are followed only once.
function walk(paths) {
  const files = [], seen = new Set();
  const visit = (p, depth) => {
    if (files.length >= MAX_FILES) return;
    let real, st;
    try { real = fs.realpathSync(p); st = fs.statSync(real); } catch { return; }
    if (seen.has(real)) return;
    seen.add(real);
    if (st.isDirectory()) { if (depth < 8) { let names = []; try { names = fs.readdirSync(real); } catch { /* unreadable folder */ } for (const n of names) visit(path.join(p, n), depth + 1); } }
    else files.push({ p: real, st });
  };
  paths.forEach((p) => visit(p, 0));
  return files;
}

function scan(paths, media) {
  const res = { notes: [], images: [], bookmarks: [], pdfs: [], skipped: [] };
  for (const { p, st } of walk(paths)) {
    const ext = path.extname(p).slice(1).toLowerCase(), name = path.basename(p, path.extname(p));
    try {
      if (NOTE_EXT.has(ext)) { if (st.size > MAX_NOTE) res.skipped.push({ name: path.basename(p), why: 'too large for a note' }); else res.notes.push({ title: name, text: fs.readFileSync(p, 'utf8'), created: st.mtimeMs }); }
      else if (IMG_EXT.has(ext)) { if (st.size > MAX_IMAGE) res.skipped.push({ name: path.basename(p), why: 'picture too large' }); else { const buf = fs.readFileSync(p), big = tooBig(buf); if (big) res.skipped.push({ name: path.basename(p), why: `picture too large (${big.w} x ${big.h} pixels)` }); else res.images.push({ title: name, image: media.put(buf, ext === 'jpeg' ? 'jpg' : ext), created: st.mtimeMs }); } }
      else if (ext === 'pdf') res.pdfs.push({ path: p, name: path.basename(p), created: st.mtimeMs });
      else if (ext === 'csv' || ext === 'json') {
        if (st.size > MAX_TABLE) { res.skipped.push({ name: path.basename(p), why: 'too large' }); continue; }
        const t = fs.readFileSync(p, 'utf8'), r = ext === 'csv' ? fromCsv(t) : fromJson(t);
        if (r.skipped) res.skipped.push({ name: path.basename(p), why: r.skipped });
        r.bookmarks.forEach((b) => res.bookmarks.push({ ...b, folders: b.folders || [] }));
        r.notes.forEach((n) => res.notes.push(n));
      }
      else if (ext === 'html' || ext === 'htm') {
        if (st.size > MAX_BOOKMARKS) { res.skipped.push({ name: path.basename(p), why: 'too large' }); continue; }
        const html = fs.readFileSync(p, 'utf8');
        if (/NETSCAPE-Bookmark|<DT><A/i.test(html)) res.bookmarks.push(...parseBookmarks(html));
      }
    } catch { /* unreadable file: skip it, keep going */ }
  }
  return res;
}

module.exports = { parseBookmarks, scan, walk, IMG_EXT, NOTE_EXT };
