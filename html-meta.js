// Safe, linear-time reading of web pages: entities, <meta> tags, <title>, reader text and JSON-LD blocks.
// Everything here walks the page once with indexOf. There are no lazy "[\s\S]*?" patterns, so a hostile or
// broken page (thousands of unclosed tags) can never make it take quadratic time and freeze the app.

const NAMED = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', ensp: ' ', emsp: ' ', thinsp: ' ', shy: '',
  lsquo: '‘', rsquo: '’', sbquo: '‚', ldquo: '“', rdquo: '”', bdquo: '„',
  ndash: '–', mdash: '—', hellip: '…', bull: '•', middot: '·', laquo: '«', raquo: '»',
  copy: '©', reg: '®', trade: '™', deg: '°', plusmn: '±', times: '×', divide: '÷',
  euro: '€', pound: '£', yen: '¥', cent: '¢', sect: '§', para: '¶', frac12: '½', frac14: '¼',
  eacute: 'é', egrave: 'è', ecirc: 'ê', agrave: 'à', aacute: 'á', acirc: 'â', auml: 'ä', aring: 'å',
  ccedil: 'ç', iacute: 'í', ntilde: 'ñ', oacute: 'ó', ouml: 'ö', uacute: 'ú', uuml: 'ü', szlig: 'ß',
  Eacute: 'É', Auml: 'Ä', Ouml: 'Ö', Uuml: 'Ü',
};

// "&#8217;", "&#x2019;", "&rsquo;", "&amp;" -> the real character. One pass, so "&amp;lt;" correctly becomes "&lt;".
function decode(s) {
  return String(s == null ? '' : s).replace(/&(#x[0-9a-fA-F]{1,6}|#[0-9]{1,7}|[A-Za-z][A-Za-z0-9]{1,8});/g, (whole, body) => {
    if (body[0] === '#') {
      const cp = body[1] === 'x' || body[1] === 'X' ? parseInt(body.slice(2), 16) : parseInt(body.slice(1), 10);
      return cp > 0 && cp <= 0x10ffff && !(cp >= 0xd800 && cp <= 0xdfff) ? String.fromCodePoint(cp) : whole;
    }
    return Object.prototype.hasOwnProperty.call(NAMED, body) ? NAMED[body] : whole;
  });
}

const lowerAscii = (s) => s.replace(/[A-Z]/g, (c) => String.fromCharCode(c.charCodeAt(0) + 32)); // keeps every index in place (toLowerCase can change length)

// The attributes of one small tag string such as `<meta property="og:title" content="Don't">`.
const ATTR = /([^\s"'<>\/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;
function attrs(tag) {
  const out = {};
  ATTR.lastIndex = 0;
  let m, n = 0;
  while ((m = ATTR.exec(tag)) && n++ < 40) {
    const k = m[1].toLowerCase();
    if (!(k in out)) out[k] = m[2] ?? m[3] ?? m[4] ?? '';
  }
  return out;
}

const MAX_TAG = 4000; // a real tag is never this long; longer means garbage

// Every <meta> tag as { key -> value } (first one wins), keyed by property, name and itemprop. Cached for the last page.
let lastHtml = null, lastMap = null;
function metaMap(html) {
  html = String(html || '');
  if (html === lastHtml) return lastMap;
  const map = Object.create(null), lower = lowerAscii(html);
  let i = 0;
  while ((i = lower.indexOf('<meta', i)) !== -1) {
    const next = lower.charCodeAt(i + 5);
    const gt = lower.indexOf('>', i + 5);
    if (gt === -1) break; // no more tags anywhere
    if (gt - i <= MAX_TAG && (next === 32 || next === 9 || next === 10 || next === 13 || next === 47)) {
      const a = attrs(html.slice(i + 5, gt));
      if (a.content !== undefined) for (const key of [a.property, a.name, a.itemprop]) if (key) { const k = key.toLowerCase(); if (!(k in map)) map[k] = a.content; }
    }
    i = gt + 1;
  }
  lastHtml = html; lastMap = map;
  return map;
}

// First of the given names that exists on the page.
function meta(html, ...names) {
  const map = metaMap(html);
  for (const n of names) { const v = map[String(n).toLowerCase()]; if (v !== undefined && v !== '') return decode(v).trim(); }
  return '';
}

function titleOf(html) {
  html = String(html || '');
  const lower = lowerAscii(html), i = lower.indexOf('<title');
  if (i === -1) return '';
  const gt = lower.indexOf('>', i);
  if (gt === -1 || gt - i > MAX_TAG) return '';
  const end = lower.indexOf('<', gt + 1);
  return decode(html.slice(gt + 1, end === -1 ? Math.min(html.length, gt + 1 + 500) : end)).replace(/\s+/g, ' ').trim();
}

const SKIP = new Set(['script', 'style', 'nav', 'header', 'footer', 'aside', 'form', 'noscript', 'svg', 'iframe', 'template']);

// Text of the page's <p> paragraphs (inside <article> or <main> when there is one), clutter removed.
// End of the tag that starts at `lt`: the first ">" outside quoted attribute values, or -1. Scans each character once.
function tagEnd(html, lt, to) {
  let q = '';
  for (let k = lt + 1; k < to; k++) {
    const c = html[k];
    if (q) { if (c === q) q = ''; } else if (c === '"' || c === "'") { if (html[k - 1] === '=' || /\s/.test(html[k - 1]) || html[k - 2] === '=') q = c; } else if (c === '>') return k;
  }
  return -1;
}
function readerText(html, { maxParas = 80, minLen = 60, maxChars = 300000 } = {}) {
  html = String(html || '');
  const lower = lowerAscii(html);
  let from = 0, to = html.length;
  for (const tag of ['article', 'main']) {
    const a = lower.indexOf('<' + tag);
    if (a !== -1) {
      const b = lower.indexOf('</' + tag, a);
      from = a; to = b === -1 ? html.length : b; break;
    }
  }
  const paras = [];
  let inP = false, buf = '', total = 0, i = from;
  const flush = () => {
    if (inP) {
      const t = decode(buf).replace(/\s+/g, ' ').trim();
      if (t.length >= minLen) { paras.push(t); total += t.length; }
    }
    inP = false; buf = '';
  };
  while (i < to && paras.length < maxParas && total < maxChars) {
    const lt = lower.indexOf('<', i);
    const stop = lt === -1 || lt >= to ? to : lt;
    if (inP && buf.length < 20000) buf += html.slice(i, stop);
    if (stop >= to) break;
    if (lower.startsWith('<!--', lt)) { const e = lower.indexOf('-->', lt + 4); i = e === -1 ? to : e + 3; continue; }
    let gt = lower.indexOf('>', lt + 1);
    if (gt === -1) break; // no closing ">" anywhere after this point
    if (/['"]/.test(html.slice(lt, gt)) || gt - lt > MAX_TAG) gt = tagEnd(html, lt, to); // a quoted value may hold ">" (Wikipedia keeps whole templates in attributes)
    if (gt === -1) break;
    let j = lt + 1; const closing = lower[j] === '/'; if (closing) j++;
    let k = j; while (k < gt && ((lower.charCodeAt(k) >= 97 && lower.charCodeAt(k) <= 122) || (lower.charCodeAt(k) >= 48 && lower.charCodeAt(k) <= 57))) k++;
    const name = lower.slice(j, k);
    if (!closing && SKIP.has(name)) {
      const close = lower.indexOf('</' + name, gt + 1);
      if (close === -1) break; // an unclosed script/style swallows the rest of the page
      const e = lower.indexOf('>', close);
      i = e === -1 ? to : e + 1; continue;
    }
    if (name === 'p') { if (closing) flush(); else { flush(); inP = true; } }
    i = gt + 1;
  }
  flush();
  return paras.slice(0, maxParas).join('\n\n').slice(0, maxChars);
}

// Contents of every <script type="application/ld+json"> block (linear scan; at most `max` blocks).
function ldBlocks(html, max = 20) {
  html = String(html || '');
  const lower = lowerAscii(html), out = [];
  let i = 0;
  while (out.length < max && (i = lower.indexOf('<script', i)) !== -1) {
    const gt = lower.indexOf('>', i + 7);
    if (gt === -1) break;
    if (gt - i <= MAX_TAG && /ld\+json/i.test(lower.slice(i, gt))) {
      const close = lower.indexOf('</script', gt + 1);
      if (close === -1) break;
      out.push(html.slice(gt + 1, Math.min(close, gt + 1 + 500000)));
      i = close + 8;
    } else {
      i = gt + 1;
    }
  }
  return out;
}


// Turns the bytes of a web page into text using the page's own character set (header, byte-order mark or <meta>), the way a browser does.
// Without this, any page that is not UTF-8 (older Japanese, Russian, Chinese and Western European sites) is read as garbage.
function decodeHtml(buf, contentType = '') {
  const clean = (v) => String(v || '').trim().replace(/^["']+|["']+$/g, '').toLowerCase();
  let label = '';
  if (buf[0] === 0xef && buf[1] === 0xbb && buf[2] === 0xbf) label = 'utf-8';
  else if (buf[0] === 0xff && buf[1] === 0xfe) label = 'utf-16le';
  else if (buf[0] === 0xfe && buf[1] === 0xff) label = 'utf-16be';
  if (!label) { const m = /charset\s*=\s*["']?([\w.:-]+)/i.exec(String(contentType)); if (m) label = clean(m[1]); }
  if (!label) { const m = /<meta[^>]{0,300}?charset\s*=\s*["']?\s*([\w.:-]+)/i.exec(buf.subarray(0, 4096).toString('latin1')); if (m) label = clean(m[1]); }
  const tryLabel = (l, fatal) => { try { return new TextDecoder(l, { fatal }).decode(buf); } catch { return null; } };
  if (label) { const t = tryLabel(label, false); if (t != null) return t; }
  return tryLabel('utf-8', true) ?? tryLabel('windows-1252', false) ?? buf.toString('utf8'); // no declared set: UTF-8 if it is valid UTF-8, otherwise the old Western default
}

module.exports = { decodeHtml, decode, attrs, meta, metaMap, titleOf, readerText, ldBlocks, lowerAscii };
