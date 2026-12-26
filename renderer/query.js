'use strict';
/* Search syntax (Track 5). A query is a list of clauses that must all hold; a clause is one or more alternatives
   joined by "||". Plain words keep Capsa's ranked, typo-tolerant search; everything else is an exact filter.
     shoes blue            both (plain words, ranked)
     cats || dogs          either
     -red   -"in stock"    must not contain (a colour word also excludes that colour)
     "exact phrase"        those words in that order
     tag:travel  #travel   site:github.com   type:recipe   color:cobalt   object:dog   text:invoice   format:pdf
     created:2024-05  created:2024-05-01..2024-06-15  before:2024-01-01  after:2023-06  published:2023
     notes links images quotes highlights articles books recipes products videos music songs pdfs todos palettes repos papers movies websites gone
     pinned   trash        "may 19th", "19 may", plus every natural date the plain search knows ("last week", "in march")
   Pure functions (also loaded by the tests as a Node module). */
(function (root) {
  const fold = (t) => { t = String(t || '').toLowerCase(); return /[^\x00-\x7f]/.test(t) ? t.normalize('NFKD').replace(/[̀-ͯ]/g, '').normalize('NFC').replace(/ß/g, 'ss') : t; };
  const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
  const MON_RE = '(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)';
  const monthIndex = (w) => MONTHS.findIndex((m) => m.startsWith(String(w).toLowerCase().slice(0, 3)));

  const TYPE_WORDS = {
    notes: { type: 'note' }, links: { type: 'link' }, images: { type: 'image' }, pictures: { type: 'image' }, photos: { type: 'image' },
    quotes: { type: 'quote', notKind: 'highlight' }, highlights: { kind: 'highlight' }, capsules: { type: 'capsule' },
    articles: { kind: 'article' }, books: { kind: 'book' }, recipes: { kind: 'recipe' }, products: { kind: 'product' }, videos: { kind: 'video' }, music: { kind: 'music' }, songs: { kind: 'music' },
    pdfs: { pdf: true }, gone: { gone: true }, dead: { gone: true }, broken: { gone: true }, todos: { todo: true }, tasks: { todo: true }, palettes: { kind: 'palette' }, repos: { kind: 'repo' }, papers: { kind: 'paper' },
    movies: { kind: 'movie' }, films: { kind: 'movie' }, games: { kind: 'game' }, homes: { kind: 'home' }, websites: { website: true },
  };
  const singular = (w) => { w = String(w).toLowerCase(); return TYPE_WORDS[w] || TYPE_WORDS[w + 's'] || (w === 'pdf' ? TYPE_WORDS.pdfs : w === 'todo' ? TYPE_WORDS.todos : null); };
  const OPS = new Set(['tag', 'site', 'type', 'color', 'colour', 'object', 'text', 'format', 'created', 'updated', 'bumped', 'published', 'before', 'after']);

  // "2024", "2024-05", "2024-05-19", or "a..b" -> [from, to) in ms; null when unreadable.
  function isoRange(v, now = new Date()) {
    const one = (s, end) => {
      const m = /^(\d{4})(?:-(\d{1,2})(?:-(\d{1,2}))?)?$/.exec(String(s).trim()); if (!m) return null;
      const y = +m[1], mo = m[2] ? +m[2] - 1 : null, d = m[3] ? +m[3] : null;
      if (mo != null && (mo < 0 || mo > 11)) return null;
      const from = new Date(y, mo ?? 0, d ?? 1).getTime();
      const to = d != null ? new Date(y, mo, d + 1).getTime() : mo != null ? new Date(y, mo + 1, 1).getTime() : new Date(y + 1, 0, 1).getTime();
      return end ? to : from;
    };
    const s = String(v || '').trim();
    if (s.includes('..')) { const [a, b] = s.split('..'); const f = a ? one(a, false) : 0, t = b ? one(b, true) : Infinity; return f == null || t == null ? null : [f, t]; }
    const f = one(s, false), t = one(s, true); return f == null ? null : [f, t];
  }

  function tokenize(q) {
    const s = String(q || ''), out = []; let i = 0;
    while (i < s.length) {
      if (/\s/.test(s[i])) { i++; continue; }
      if (s.startsWith('||', i)) { out.push({ or: true }); i += 2; continue; }
      let neg = false; if (s[i] === '-' && i + 1 < s.length && !/[\s-]/.test(s[i + 1])) { neg = true; i++; }
      let op = ''; const m = /^([a-z]+):(?=\S)/i.exec(s.slice(i));
      if (m && OPS.has(m[1].toLowerCase())) { op = m[1].toLowerCase(); i += m[0].length; }
      let val = '', quoted = false;
      if (s[i] === '"') { const e = s.indexOf('"', i + 1); val = e === -1 ? s.slice(i + 1) : s.slice(i + 1, e); i = e === -1 ? s.length : e + 1; quoted = true; }
      else { const w = /^(?:(?!\|\|)[^\s"])+/.exec(s.slice(i)); val = w ? w[0] : ''; i += Math.max(1, val.length); } // a word stops at "||"
      if (!val && !quoted && !op) continue;
      if (!op && !quoted && val.length > 1 && val[0] === '#') { op = 'tag'; val = val.slice(1); }
      if (val || quoted) out.push({ neg, op, val, quoted });
    }
    return out;
  }

  function atomOf(t, now) {
    const v = t.val;
    switch (t.op) {
      case 'tag': return { k: 'tag', v: fold(v) };
      case 'site': return { k: 'site', v: fold(v).replace(/^https?:\/\//, '').replace(/^www\./, '').replace(/\/.*$/, '') };
      case 'type': { const tw = singular(v); return tw ? { k: 'kind', v: tw } : { k: 'kind', v: { kind: fold(v) } }; }
      case 'color': case 'colour': return { k: 'color', v: fold(v) };
      case 'object': return { k: 'object', v: fold(v) };
      case 'text': return { k: 'ocr', v: fold(v) };
      case 'format': return { k: 'format', v: fold(v).replace(/^\./, '') };
      case 'created': case 'updated': case 'bumped': case 'published': { const r = isoRange(v, now); return r ? { k: 'date', field: t.op === 'bumped' ? 'updated' : t.op, r } : { k: 'never' }; }
      case 'before': { const r = isoRange(v, now); return r ? { k: 'date', field: 'created', r: [0, r[0]] } : { k: 'never' }; }
      case 'after': { const r = isoRange(v, now); return r ? { k: 'date', field: 'created', r: [r[1], Infinity] } : { k: 'never' }; }
    }
    if (t.quoted) return { k: 'phrase', v: fold(v) };
    const lw = v.toLowerCase();
    if (lw === 'trash') return { k: 'trash' };
    if (lw === 'pinned') return { k: 'pinned' };
    if (TYPE_WORDS[lw]) return { k: 'kind', v: TYPE_WORDS[lw] };
    return { k: 'word', v: fold(v) };
  }

  // A day of a month ("may 19th", "19 may", "on may 19"): the most recent such day that is not in the future.
  function dayOfMonth(text, now = new Date()) {
    const re = new RegExp(`\\b(?:on\\s+)?(?:${MON_RE}\\s+(\\d{1,2})(?:st|nd|rd|th)?|(\\d{1,2})(?:st|nd|rd|th)?\\s+(?:of\\s+)?${MON_RE})\\b(?!\\s*\\d{4})`, 'i');
    const m = re.exec(text); if (!m) return null;
    const mo = monthIndex(m[1] || m[4]), d = +(m[2] || m[3]); if (mo < 0 || d < 1 || d > 31) return null;
    let y = now.getFullYear(); if (new Date(y, mo, d) > now) y--;
    return { range: [new Date(y, mo, d).getTime(), new Date(y, mo, d + 1).getTime()], rest: (text.slice(0, m.index) + ' ' + text.slice(m.index + m[0].length)).replace(/\s+/g, ' ').trim() };
  }

  const cache = new Map();
  function parse(q, now = new Date()) {
    const key = String(q || ''); const hit = cache.get(key); if (hit) return hit;
    const day = dayOfMonth(key, now), text = day ? day.rest : key;
    const toks = tokenize(text), clauses = [], not = []; let trash = false, cur = null, joinNext = false;
    for (const t of toks) {
      if (t.or) { joinNext = !!cur; continue; }
      const a = atomOf(t, now);
      if (a.k === 'trash' && !t.neg) { trash = true; joinNext = false; continue; }
      if (t.neg) { not.push(a); joinNext = false; continue; }
      if (joinNext && cur) cur.push(a); else { cur = [a]; clauses.push(cur); }
      joinNext = false;
    }
    if (day) clauses.push([{ k: 'date', field: 'created', r: day.range }]);
    // Plain part: single words and phrases that must all appear. These go to the ranked search; the rest are filters.
    const plainParts = [], filters = [];
    for (const c of clauses) {
      if (c.length === 1 && c[0].k === 'word') plainParts.push(c[0].v);
      else if (c.length === 1 && c[0].k === 'phrase') plainParts.push(`"${c[0].v}"`);
      else filters.push(c);
    }
    const out = { clauses: filters, not, trash, plain: plainParts.join(' '), special: filters.length > 0 || not.length > 0 || trash };
    if (cache.size > 300) cache.clear(); cache.set(key, out);
    return out;
  }

  // Does an item pass the filters? H supplies what lives in the app: { colorMatches(it, w), wordMatch(it, w), literal(it, w) }.
  function hostOf(it) { try { return new URL(it.url).hostname.replace(/^www\./, '').toLowerCase(); } catch { return fold(it.site || ''); } }
  function extOf(it) {
    if (it.pdf) return 'pdf';
    for (const u of [it.image, it.url, it.localPath]) { const m = /\.([a-z0-9]{2,5})(?:[?#]|$)/i.exec(String(u || '')); if (m) return m[1].toLowerCase().replace('jpeg', 'jpg'); }
    return '';
  }
  function atomPasses(it, a, H) {
    switch (a.k) {
      case 'tag': return (it.tags || []).some((t) => { const f = fold(t); return f === a.v || f.replace(/\s+/g, '-') === a.v || f.replace(/[\s-]+/g, '') === a.v.replace(/[\s-]+/g, ''); });
      case 'site': { const h = hostOf(it); return !!a.v && (h === a.v || h.endsWith('.' + a.v) || fold(it.site || '').includes(a.v)); }
      case 'kind': { const k = a.v;
        if (k.type && it.type !== k.type) return false;
        if (k.notKind && it.kind === k.notKind) return false;
        if (k.kind && it.kind !== k.kind) return false;
        if (k.pdf && !it.pdf) return false;
        if (k.todo && !/(^|\n)\s*[-*]?\s*\[ \]/.test(String(it.text || ''))) return false;
        if (k.gone && !it.gone) return false;
        if (k.website && !(it.type === 'link' && (!it.kind || it.kind === 'article'))) return false;
        return true; }
      case 'color': return H.colorMatches(it, 'color:' + a.v);
      case 'object': { const objs = [...(it.aiObjects || []), ...(Array.isArray(it.objects) ? it.objects.map((o) => (typeof o === 'string' ? o : o && (o.label || o.name || o.class))) : [])].map(fold);
        return objs.some((o) => o === a.v || o === a.v + 's' || o + 's' === a.v || o.split(/\s+/).includes(a.v)); }
      case 'ocr': return fold(`${it.ocr || ''} ${it.pdfText || ''} ${it.text || ''} ${it.memo || ''}`).includes(a.v);
      case 'format': return extOf(it) === a.v || (a.v === 'jpeg' && extOf(it) === 'jpg');
      case 'date': { const raw = it[a.field]; const t = typeof raw === 'number' ? raw : raw ? Date.parse(raw) : NaN; return Number.isFinite(t) && t >= a.r[0] && t < a.r[1]; }
      case 'pinned': return !!it.pinned;
      case 'phrase': return H.literal(it, a.v);
      case 'word': return H.wordMatch(it, a.v);
      case 'never': return false;
      default: return false;
    }
  }
  function negPasses(it, a, H) { // something to exclude: plain words are matched literally (no fuzzy spelling), colour words by colour too
    if (a.k === 'word') return H.literal(it, a.v) || H.colorMatches(it, a.v);
    return atomPasses(it, a, H);
  }
  function filtersPass(it, ast, H) {
    for (const c of ast.clauses) if (!c.some((a) => atomPasses(it, a, H))) return false;
    for (const a of ast.not) if (negPasses(it, a, H)) return false;
    return true;
  }

  const api = { parse, tokenize, filtersPass, isoRange, dayOfMonth, TYPE_WORDS, fold };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.Query = api;
})(typeof window !== 'undefined' ? window : globalThis);
