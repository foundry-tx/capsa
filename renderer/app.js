'use strict';
const $ = (s, r = document) => r.querySelector(s);
const el = (t, props = {}, ...kids) => {
  const n = Object.assign(document.createElement(t), props);
  kids.flat().forEach((k) => n.append(k?.nodeType ? k : document.createTextNode(k ?? '')));
  return n;
};
const uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36);
const STOP = new Set('the a an and or of to in on for with is are was be it this that as at by from you your we our not but have has can will just more about into than then they their its'.split(' '));

let db = { items: [], spaces: [], deleted: {}, theme: null, sections: null };
let settings = {};
let graphRaf = 0;
let moreObs = null, renderKeepY = 0;
let state = { view: 'all', query: '', tag: null, type: null, color: null, space: null };
const PALETTE = ['#e5484d', '#ff5924', '#f5b72f', '#46a758', '#12a594', '#3e63dd', '#8e4ec6', '#1a1a1a', '#e8e8e8'];
const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];

/* ---------- persistence + change stamping (drives folder sync) ---------- */
const snap = new Map();
const sigOf = (it) => { const { updated, seen, article, pdfText, ...rest } = it; return JSON.stringify(rest); }; // article text never changes after saving, so skip it: keeps saves fast with huge libraries
const dirty = new Set(); // ids to upsert into the database
const jobChanges = []; // background work to record, saved in the same transaction as the items
const gone = new Set();  // ids to delete from the database
function stamp() { db.items.forEach((it) => { const s = sigOf(it); if (snap.get(it.id) !== s) { snap.set(it.id, s); it.updated = Date.now(); dirty.add(it.id); } }); }
function takeChange() {
  stamp();
  const jobs = jobChanges.splice(0);
  const change = { upsert: db.items.filter((i) => dirty.has(i.id)), remove: [...gone], spaces: db.spaces, deleted: db.deleted, theme: db.theme, sections: db.sections, jobs };
  const ids = [...dirty], rm = [...gone]; dirty.clear(); gone.clear();
  return { change, restore: () => { ids.forEach((i) => dirty.add(i)); rm.forEach((i) => gone.add(i)); jobChanges.unshift(...jobs); } };
}
let syncDirty = true; // something changed here that the shared sync folder has not received yet
let saveTimer, failStreak = 0;
async function flush() {
  const { change, restore } = takeChange();
  try { await window.mind.save(change); failStreak = 0; syncDirty = true; }
  catch (e) { // disk full, file locked by a backup tool...: keep every change and really try again, a little later each time
    restore(); failStreak++; toast('Could not save your changes. Trying again…');
    clearTimeout(saveTimer); saveTimer = setTimeout(async () => { saveTimer = null; await flush(); if (!failStreak) syncSoon(); }, Math.min(30000, 2000 * failStreak));
  }
}
const persistNow = () => { clearTimeout(saveTimer); saveTimer = null; return flush().then(syncSoon); }; // new items: on disk at once, not 250 ms later
const persist = () => { clearTimeout(saveTimer); saveTimer = setTimeout(async () => { saveTimer = null; await flush(); syncSoon(); }, 250); };
// Closing the window must never drop the last edit: write synchronously if anything is still waiting (including after a failed save).
addEventListener('beforeunload', () => { if (saveTimer || dirty.size || gone.size) { clearTimeout(saveTimer); window.mind.saveSync(takeChange().change); } });
const toast = (msg) => { const t = $('#toast'); t.textContent = msg; t.hidden = false; clearTimeout(toast.t); toast.t = setTimeout(() => (t.hidden = true), 2400); };
function removeItem(it) { db.items = db.items.filter((x) => x !== it); db.deleted[it.id] = Date.now(); snap.delete(it.id); dirty.delete(it.id); gone.add(it.id); persist(); }

/* ---------- sync across devices via a user-chosen folder ---------- */
// A second line of defence in the window: whatever arrives, every item has the basic shapes the rest of the code relies on.
function normalizeItem(it) {
  if (!Array.isArray(it.tags)) it.tags = [];
  if (it.manualTags != null && !Array.isArray(it.manualTags)) delete it.manualTags;
  for (const k of ['title', 'text', 'summary', 'memo', 'ocr', 'pdfText', 'article', 'site', 'url', 'author']) if (it[k] != null && typeof it[k] !== 'string') delete it[k];
  if (!Number.isFinite(it.created)) it.created = Number.isFinite(it.updated) ? it.updated : Date.now();
  return it;
}
function mergeRemote(r) {
  let ch = false; db.deleted ||= {};
  for (const [id, ts] of Object.entries(r.deleted || {})) if ((db.deleted[id] || 0) < ts) { db.deleted[id] = ts; ch = true; }
  const local = new Map(db.items.map((i) => [i.id, i]));
  for (const ri of r.items || []) {
    const t = db.deleted[ri.id]; if (t && t >= (ri.updated || 0)) continue;
    const li = local.get(ri.id);
    normalizeItem(ri);
    if (!li) { db.items.push(ri); snap.set(ri.id, sigOf(ri)); dirty.add(ri.id); ch = true; }
    else if ((ri.updated || 0) > (li.updated || 0)) { db.items[db.items.indexOf(li)] = ri; snap.set(ri.id, sigOf(ri)); dirty.add(ri.id); ch = true; }
  }
  const n = db.items.length;
  db.items = db.items.filter((i) => { const t = db.deleted[i.id]; const del = t && t >= (i.updated || 0); if (del) { gone.add(i.id); dirty.delete(i.id); } return !del; });
  if (db.items.length !== n) ch = true;
  const ids = new Set(db.spaces.map((s) => s.id));
  const before = db.spaces.length; db.spaces = db.spaces.filter((s) => !db.deleted['space:' + s.id]); if (db.spaces.length !== before) ch = true; // deleted on another device
  (r.spaces || []).forEach((s) => { if (!ids.has(s.id) && !db.deleted['space:' + s.id]) { db.spaces.push(s); ch = true; } });
  const haveSec = new Set(db.sections.map((s) => s.id));
  (r.sections || []).forEach((s) => { if (!haveSec.has(s.id)) { db.sections.push(s); ch = true; } });
  db.items.sort((a, b) => b.created - a.created);
  return ch;
}
let syncing = false;
async function syncNow() {
  if (syncing || !settings.syncDir) return; syncing = true;
  try {
    const remote = await window.mind.syncPull();
    if (remote && mergeRemote(remote)) { await flush(); if ($('#overlay').hidden) render(); }
    if (syncDirty) { syncDirty = false; try { await window.mind.syncPush(db); } catch (e) { syncDirty = true; throw e; } } // only write the shared file when something here changed
  } catch { /* offline folder; retry on next tick */ } finally { syncing = false; }
}
setInterval(syncNow, 20000);
let syncTimer; const syncSoon = () => { clearTimeout(syncTimer); syncTimer = setTimeout(syncNow, 3000); };
addEventListener('focus', syncNow);

/* ---------- local, private enrichment ---------- */
function keywords(text, n = 5) {
  const freq = {};
  (text.toLowerCase().match(/[a-z][a-z'-]{3,}/g) || []).forEach((w) => { if (!STOP.has(w)) freq[w] = (freq[w] || 0) + 1; });
  return Object.entries(freq).sort((a, b) => b[1] - a[1]).slice(0, n).map((e) => e[0]);
}
function summarize(text) {
  const s = text.replace(/\s+/g, ' ').match(/[^.!?]+[.!?]/g) || [];
  if (s.length < 3) return '';
  const kw = new Set(keywords(text, 12));
  return s.map((x, i) => ({ x, i, sc: x.toLowerCase().split(/\W+/).filter((w) => kw.has(w)).length }))
    .sort((a, b) => b.sc - a.sc).slice(0, 2).sort((a, b) => a.i - b.i).map((o) => o.x.trim()).join(' ');
}
function dominantColor(src) {
  return new Promise((res) => {
    const img = new Image(); img.crossOrigin = 'anonymous';
    img.onload = () => {
      try {
        const c = document.createElement('canvas'); c.width = c.height = 24;
        const x = c.getContext('2d'); x.drawImage(img, 0, 0, 24, 24);
        const d = x.getImageData(0, 0, 24, 24).data; let r = 0, g = 0, b = 0, n = 0;
        for (let i = 0; i < d.length; i += 4) { r += d[i]; g += d[i + 1]; b += d[i + 2]; n++; }
        res('#' + [r, g, b].map((v) => Math.round(v / n).toString(16).padStart(2, '0')).join(''));
      } catch { res(null); }
    };
    img.onerror = () => res(null); img.src = src;
  });
}
const hexRGB = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const colorDist = (a, b) => { const A = hexRGB(a), B = hexRGB(b); return Math.hypot(A[0] - B[0], A[1] - B[1], A[2] - B[2]); };
function hueOf(h) {
  const [r, g, b] = hexRGB(h).map((v) => v / 255); const mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn;
  if (d < 0.08) return 360 + (1 - mx) * 40;
  const k = mx === r ? ((g - b) / d + 6) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return k * 60;
}
// Optional: richer summaries/tags via the user's own API key (configured in Settings).
// New tags from the AI reuse the library's existing spelling: "recipes" becomes "recipe" if that is already a tag, and so on.
function reuseTags(tags) {
  const have = new Map(); for (const i of db.items) for (const t of i.tags || []) have.set(tagKey(t), t);
  return [...new Set(tags.map((t) => have.get(tagKey(t)) || t))];
}
const tagKey = (t) => String(t).toLowerCase().replace(/[\s_-]+/g, ' ').trim().replace(/(ies)$/, 'y').replace(/([^s])s$/, '$1');
async function enhance(it, quiet) {
  if (it.type === 'image') return;
  const r = await window.mind.aiEnrich({ title: it.title, text: it.article || it.text });
  if (!r.ok) { if (!quiet && !r.off) toast(r.error); return; } // switched off or not available: Capsa's own summary and tags stay
  const tags = reuseTags(r.tags);
  if (it.type === 'note' || it.type === 'quote') it.manualTags = [...new Set([...(it.manualTags || []), ...tags])];
  else { it.summary = r.summary || it.summary; it.tags = [...new Set([...(it.tags || []), ...tags])]; }
  retag(it); autoSection(it); persist(); if ($('#overlay').hidden) render(); if (!quiet) toast('Enhanced with AI');
}

/* ---------- saving ---------- */
/* ---------- background jobs ----------
   Saving never waits for the network or for analysis: the item is stored at once, together with a job row in the same
   transaction, and the work happens here afterwards. Jobs survive restarts, are retried with back-off when they fail
   (for example while offline), and are safe to run twice. */
const JOB_STAGES = {}; // stage name -> async (item) => void; throws to retry later
function enqueue(id, stage) { jobChanges.push({ item: id, stage, op: 'add' }); }
let jobsRunning = false, jobTimer = 0;
const FETCH_TRIES = 8; // the same number as Store.MAX_TRIES: after this many attempts the job stays failed
async function runJobs() {
  if (jobsRunning) return; jobsRunning = true; clearTimeout(jobTimer);
  let next = null;
  try {
    for (let guard = 0; guard < 50; guard++) {
      const r = await window.mind.jobsDue(); next = r.next;
      if (!r.due.length) break;
      for (const j of r.due) {
        const it = db.items.find((i) => i.id === j.item), fn = JOB_STAGES[j.stage];
        if (!it || it.trashed || !fn) { jobChanges.push({ item: j.item, stage: j.stage, op: 'done' }); continue; } // nothing left to do
        try { await fn(it); jobChanges.push({ item: j.item, stage: j.stage, op: 'done' }); }
        catch (e) {
          jobChanges.push({ item: j.item, stage: j.stage, op: 'fail', error: String(e && e.message || e) });
          if (j.stage === 'fetch') { it.fetchFailed = true; if ((j.tries || 0) + 1 >= FETCH_TRIES) delete it.fetching; dirty.add(it.id); }
        }
        await persistNow();
      }
      if ($('#overlay').hidden) render();
    }
  } finally { jobsRunning = false; }
  if (next) jobTimer = setTimeout(runJobs, Math.max(1000, next - Date.now() + 50));
}
addEventListener('online', async () => { await window.mind.jobsWake(); runJobs(); }); // back online: retry waiting fetches now

async function saveUrl(url) {
  const dupe = findByUrl(url);
  if (dupe) { if (dupe.trashed) restoreItem(dupe); render(); toast('Already in your mind'); return openItem(dupe); }
  let host = url; try { host = new URL(url).hostname.replace(/^www\./, ''); } catch { /* keep the url */ }
  const item = { id: uid(), type: 'link', url, created: Date.now(), pinned: false, title: url, text: '', tags: ['link'], color: null, site: host, fetching: true };
  autoSection(item); db.items.unshift(item); enqueue(item.id, 'fetch');
  const saved = persistNow(); render(); toast('Saved'); await saved;
  runJobs(); return item;
}
// Stage "fetch": read the saved page and fill in title, picture, summary, tags and detections. Throws (to retry later) only when
// the page could not be reached at all; an error page or a non-web link just leaves a plain link.
JOB_STAGES.fetch = async (item) => {
  const url = item.url, m = await window.mind.fetchPage(url);
  if (!m.ok && /fetch failed|network|ERR_(NAME_NOT_RESOLVED|INTERNET_DISCONNECTED|CONNECTION|TIMED_OUT|NETWORK|ADDRESS_UNREACHABLE|PROXY)|ENOTFOUND|EAI_AGAIN|ECONN|timed? ?out|aborted/i.test(String(m.error || ''))) throw new Error(m.error || 'offline'); // not reachable now: try again later
  const keepTitle = item.title !== url ? item.title : null; // the user renamed it while it was being fetched
  if (m.ok) {
    item.title = m.title || url; item.text = m.description || ''; item.image = m.image; item.site = m.site; item.article = m.article;
    const blob = `${m.title} ${m.description} ${m.article}`;
    item.summary = summarize(m.article || m.description);
    item.tags = [...new Set([m.product ? 'product' : m.article?.length > 1500 ? 'article' : 'link', m.site?.split('.')[0], ...keywords(blob, 4, m.title)].filter(Boolean))];
    if (m.product) item.kind = 'product';
    else if (/book/i.test(m.type)) item.kind = 'book';
    else if (/video/i.test(m.type) || /youtube\.com|youtu\.be|vimeo\.com/i.test(url)) item.kind = 'video';
    else if (/recipe|ingredients/i.test(blob)) { item.kind = 'recipe'; item.tags.push('recipe'); }
    else if (m.article?.length > 1500) item.kind = 'article';
    applyWebDetection(item, m);
    if (m.image) item.color = await dominantColor(m.image);
  } else { item.tags = [...new Set([...(item.tags || []), 'link', new URL(url).hostname.replace(/^www\./, '').split('.')[0]])]; await tagVideoByUrl(item); }
  if (keepTitle) item.title = keepTitle;
  await sortIfSong(item); // a song goes to Music
  if (!item.image && !item.video && !item.pdf && !item.noShot && (m.ok ? m.fileKind !== 'image' && !m.fileKind : /^HTTP (4|5)\d\d/.test(m.error || ''))) enqueue(item.id, 'shot'); // no picture (or the page refused a plain fetch): take one of the page in a real browser
  delete item.fetching; delete item.fetchFailed; autoSection(item); dirty.add(item.id);
  enhance(item, true); detectQueue(); pdfQueue();
};
async function saveImageData(data, name) {
  const url = await window.mind.storeImage(data); // saved as a file on disk, never inside the database
  if (!url) return toast('That picture could not be saved. It may be over 150 megapixels, or a format Capsa cannot open.');
  const color = await dominantColor(url);
  db.items.unshift(withSection({ id: uid(), type: 'image', title: name || 'Image', image: url, color, tags: ['image'], created: Date.now(), pinned: false, text: '' }));
  persist(); render(); toast('Image saved'); detectQueue();
}
async function saveImage(file) {
  const data = await new Promise((r) => { const f = new FileReader(); f.onload = () => r(f.result); f.readAsDataURL(file); });
  return saveImageData(data, file.name);
}
function saveNote(text, title = '', type = 'note', extra = {}) {
  const it = { id: uid(), type, title, text, created: Date.now(), pinned: false, tags: [], color: null, ...extra };
  retag(it); refreshTextDetection(it); autoSection(it); db.items.unshift(it); persist(); return it;
}
function saveHighlight(src, text) {
  saveNote(text, '', 'quote', { url: src.url, site: src.site || src.title, kind: 'highlight', from: src.id }); render(); toast('Highlight saved');
}
function retag(it) {
  if (it.type === 'note' || it.type === 'quote' || it.type === 'capsule') it.tags = [...new Set([it.type, ...(it.manualTags || []), ...keywords(`${it.title} ${it.text}`, 3, it.title)])];
}

/* ---------- queries: keyword, tag, type, brand, date, color ---------- */
function dateRange(q) {
  const now = new Date(), day = 864e5, d0 = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const wk = d0 - ((now.getDay() + 6) % 7) * day, y = now.getFullYear(), mo = now.getMonth();
  let range = null;
  // Words inside "quotes" are never read as dates: "march of the penguins" or "today i learned" search for exactly that.
  const quoted = [];
  let rest = String(q).replace(/"[^"]*"/g, (m) => `\u0001${quoted.push(m) - 1}\u0001`);
  const take = (re, fn) => { const x = rest.match(re); if (x) { const r = fn(x); if (r) { range = r; rest = rest.replace(re, ' '); } } };
  const monthRange = (m, yy) => [new Date(yy, m, 1).getTime(), new Date(yy, m + 1, 1).getTime()];
  const MON = MONTHS.join('|');
  take(/\btoday\b/i, () => [d0, d0 + day]);
  take(/\byesterday\b/i, () => [d0 - day, d0]);
  take(/\bthis week\b/i, () => [wk, Infinity]);
  take(/\blast week\b/i, () => [wk - 7 * day, wk]);
  take(/\bthis month\b/i, () => [new Date(y, mo, 1).getTime(), Infinity]);
  take(/\blast month\b/i, () => [new Date(y, mo - 1, 1).getTime(), new Date(y, mo, 1).getTime()]);
  take(/\bthis year\b/i, () => [new Date(y, 0, 1).getTime(), Infinity]);
  take(/\blast year\b/i, () => [new Date(y - 1, 0, 1).getTime(), new Date(y, 0, 1).getTime()]);
  // "march 2024" is a month of a year; "in march", "during may", "last october" name a month. A bare "march" or "may" inside other words is just a word.
  take(new RegExp(`\\b(${MON})\\s+((?:19[89]|20[0-9])\\d)\\b`, 'i'), (x) => (+x[2] <= y + 1 ? monthRange(MONTHS.indexOf(x[1].toLowerCase()), +x[2]) : null));
  take(/\b(19[89]\d|20\d\d)\b/, (x) => (+x[1] <= y + 1 ? [new Date(+x[1], 0, 1).getTime(), new Date(+x[1] + 1, 0, 1).getTime()] : null)); // "2048" is a number, not a year
  const monthWord = (x) => { const m = MONTHS.indexOf(x.toLowerCase()), yy = new Date(y, m, 1) > now ? y - 1 : y; return monthRange(m, yy); };
  take(new RegExp(`\\b(?:in|during|from|since|until|of|on|last|this)\\s+(${MON})\\b`, 'i'), (x) => monthWord(x[1]));
  if (!range && new RegExp(`^\\s*(${MON})\\s*$`, 'i').test(rest)) take(new RegExp(`\\b(${MON})\\b`, 'i'), (x) => monthWord(x[1])); // the month on its own
  rest = rest.replace(/\u0001(\d+)\u0001/g, (_, n) => quoted[+n]);
  return { rest, range };
}
function matches(it, q) {
  const { rest, range } = dateRange(q);
  if (range && !(it.created >= range[0] && it.created < range[1])) return false;
  const hay = `${it.title} ${isSealed(it) ? '' : it.text} ${it.url || ''} ${it.site || ''} ${it.summary || ''} ${(it.moods || []).join(' ')} ${(it.tags || []).join(' ')} ${it.type} ${it.kind || ''} ${sectionById(sectionOf(it)).name} ${it.ocr || ''} ${it.pdfText || ''} ${it.author || ''} ${it.imageKind || ''} ${it.video ? it.video.provider : ''}`.toLowerCase();
  return rest.toLowerCase().split(/\s+/).filter(Boolean).every((w) => hay.includes(w) || colorMatches(it, w)); // a color word like "blue" also finds blue-looking items
}
function visible() {
  let list = state.view === 'trash' ? db.items.filter((i) => i.trashed) : live();
  if (state.view === 'top') list = list.filter((i) => i.pinned);
  if (state.view === 'moodboard') list = list.filter((i) => i.image && i.color);
  if (state.view === 'sections' && state.section) list = list.filter((i) => sectionOf(i) === state.section);
  if (state.space) { const sp = db.spaces.find((s) => s.id === state.space); if (sp) list = list.filter((i) => matches(i, sp.rule)); }
  if (state.tag) list = list.filter((i) => i.tags?.includes(state.tag));
  if (state.mood && state.view === 'sections' && state.section === 'music') list = list.filter((i) => i.moods?.includes(state.mood));
  if (state.type) list = list.filter((i) => i.type === state.type);
  if (state.query) list = list.filter((i) => matches(i, state.query));
  if (state.color) {
    const target = Colour.hexToOklab(state.color), dOf = new Map(); // perceptual distance to the closest of each item's main colours
    for (const i of list) if (i.color || i.palette?.length) dOf.set(i, Colour.itemDistance(i, target, 6));
    list = list.filter((i) => dOf.has(i)).sort((a, b) => dOf.get(a) - dOf.get(b));
    if (state.view !== 'moodboard') list = list.filter((i) => dOf.get(i) < 20);
  } else if (state.view === 'moodboard') list.sort((a, b) => hueOf(a.color) - hueOf(b.color));
  return list;
}
const live = () => db.items.filter((i) => !i.trashed && !i.archived); // archived items are out of sight everywhere
const liveAll = () => db.items.filter((i) => !i.trashed);
const backlinks = (it) => live().filter((o) => o.id !== it.id && (o.type === 'note' || o.type === 'quote') && o.text.includes(`[[${it.title}]]`));

/* ---------- trash (30-day safety net) ---------- */
function trashItem(it) { it.trashed = Date.now(); it.pinned = false; persist(); }
function restoreItem(it) { delete it.trashed; persist(); }
function emptyTrash() { db.items.filter((i) => i.trashed).forEach(removeItem); render(); toast('Trash emptied'); }
function openTrashed(it) {
  openOverlay(el('div', { className: 'modal focus settings' }, el('div', { className: 'side' },
    el('h2', {}, it.title || 'Untitled'), el('p', { className: 'meta' }, `In Trash since ${new Date(it.trashed).toLocaleDateString()}`),
    it.text ? el('p', {}, it.text.slice(0, 400)) : '',
    el('div', { className: 'row' },
      el('button', { className: 'pill', onclick: () => { restoreItem(it); closeModal(); toast('Restored'); } }, 'Restore'),
      el('button', { className: 'pill ghost', onclick: () => { trashItem(it); closeModal(); } }, 'Delete forever')))));
}

/* ---------- related items ---------- */
const KINDS = ['note', 'link', 'image', 'quote', 'capsule'];
function relatedEl(it) {
  const mine = new Set(it.tags || []); const back = backlinks(it);
  const scored = live().filter((o) => o.id !== it.id).map((o) => ({
    o, s: (o.tags || []).filter((t) => mine.has(t) && !KINDS.includes(t)).length * 2
      + (it.color && o.color && colorDist(it.color, o.color) < 60 ? 1 : 0) + (back.includes(o) ? 3 : 0),
  })).filter((x) => x.s >= 2).sort((a, b) => b.s - a.s).slice(0, 5);
  if (!scored.length) return null;
  return el('div', { className: 'related' }, el('span', { className: 'meta' }, 'Related'),
    ...scored.map(({ o }) => el('span', { className: 'chip', onclick: () => openItem(o) }, (o.title || o.text || o.type).slice(0, 32))));
}

/* ---------- markdown preview (HTML-escaped first, so notes can never inject markup) ---------- */
const esc = (s) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
function mdToHtml(src) {
  const inline = (text) => {
    const codes = [];
    let s = text.replace(/`([^`]+)`/g, (_m, c) => `\u0002${codes.push(`<code>${c}</code>`) - 1}\u0002`); // code is set aside so nothing inside it is formatted
    s = s.replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, (_m, t, u) => `<a data-url="${u}">${t}</a>`) // [text](https://...) only for web links
      .replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/~~(.+?)~~/g, '<s>$1</s>')
      .replace(/(^|[^*])\*(?![\s*])([^*]+?)\*/g, '$1<i>$2</i>').replace(/\[\[(.+?)\]\]/g, '<a data-note="$1">$1</a>')
      .replace(/(^|[\s(])((?:https?:\/\/|www\.)[^\s<)]+)/g, (_m, pre, u) => { const t = u.match(/[.,;:!?]+$/)?.[0] || '', link = u.slice(0, u.length - t.length); return `${pre}<a data-url="${/^www\./i.test(link) ? 'https://' : ''}${link}">${link}</a>${t}`; });
    return s.replace(/\u0002(\d+)\u0002/g, (_m, i) => codes[+i]);
  };
  const lines = esc(src).split('\n'), cells = (r) => r.trim().replace(/^\||\|$/g, '').split('|').map((c) => c.trim());
  let out = '', list = '', fence = null;
  const close = () => { if (list) { out += `</${list}>`; list = ''; } };
  const open = (kind) => { if (list !== kind) { close(); out += `<${kind}>`; list = kind; } };
  for (let li = 0; li < lines.length; li++) {
    const raw = lines[li]; let m;
    if (fence !== null) { // inside a ``` block: shown exactly as written
      if (/^\s*```/.test(raw)) { out += `<pre><code>${fence.join('\n')}</code></pre>`; fence = null; } else fence.push(raw);
      continue;
    }
    if (/^\s*```/.test(raw)) { close(); fence = []; continue; }
    if ((m = raw.match(/^(#{1,3}) (.*)/))) { close(); out += `<h${m[1].length}>${inline(m[2])}</h${m[1].length}>`; }
    else if (/^\s*([-*_])(\s*\1){2,}\s*$/.test(raw)) { close(); out += '<hr>'; }
    else if (/^\s*\|.*\|\s*$/.test(raw) && /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/.test(lines[li + 1] || '')) { // a table: header row, separator row, body rows
      close(); const head = cells(raw); li += 2; let body = '';
      for (; li < lines.length && /^\s*\|.*\|\s*$/.test(lines[li]); li++) body += `<tr>${cells(lines[li]).map((c) => `<td>${inline(c)}</td>`).join('')}</tr>`;
      li--; out += `<table><thead><tr>${head.map((c) => `<th>${inline(c)}</th>`).join('')}</tr></thead><tbody>${body}</tbody></table>`;
    }
    else if ((m = raw.match(/^[-*] \[( |x|X)\] (.*)/))) { open('ul'); out += `<li class="task"><input type="checkbox" data-line="${li}"${m[1] === ' ' ? '' : ' checked'}> ${inline(m[2])}</li>`; }
    else if ((m = raw.match(/^[-*] (.*)/))) { open('ul'); out += `<li>${inline(m[1])}</li>`; }
    else if ((m = raw.match(/^(\d{1,9})[.)] (.*)/))) { if (list !== 'ol') { close(); out += `<ol start="${m[1]}">`; list = 'ol'; } out += `<li>${inline(m[2])}</li>`; }
    else if ((m = raw.match(/^&gt; ?(.*)/))) { close(); out += `<blockquote>${inline(m[1])}</blockquote>`; }
    else if (!raw.trim()) close();
    else { close(); out += `<p>${inline(raw)}</p>`; }
  }
  if (fence !== null) out += `<pre><code>${fence.join('\n')}</code></pre>`; // a block left open at the end of the note
  close(); return out;
}

/* ---------- small in-app dialog (Electron has no window.prompt) ---------- */
let pendingAsk = null;
function ask(title, fields, ok = 'OK') {
  return new Promise((resolve) => {
    const inputs = fields.map((f) => el(f.multiline ? 'textarea' : 'input', { className: 'field', placeholder: f.label, ...(f.multiline ? { rows: 5 } : { type: f.type || 'text' }), value: f.value || '', style: 'width:100%' + (f.multiline ? ';height:140px;padding:10px 12px;resize:vertical' : '') }));
    const submit = () => { const v = {}; fields.forEach((f, i) => (v[f.key] = inputs[i].value.trim())); pendingAsk = null; closeModal(); resolve(v); };
    pendingAsk = resolve;
    inputs.forEach((i) => (i.onkeydown = (e) => { if (e.key === 'Enter' && i.tagName !== 'TEXTAREA') submit(); }));
    openOverlay(el('div', { className: 'modal focus settings' }, el('div', { className: 'side' }, el('h2', {}, title),
      ...fields.map((f, i) => el('div', {}, el('p', { className: 'meta', style: 'margin:0 0 4px' }, f.label), inputs[i], f.hint ? el('p', { className: 'meta' }, f.hint) : '')),
      el('div', { className: 'row' }, el('button', { className: 'pill', onclick: submit }, ok), el('button', { className: 'pill ghost', onclick: closeModal }, 'Cancel')))));
    setTimeout(() => inputs[0].focus(), 30);
  });
}

/* ---------- multi-select + bulk actions ---------- */
function addTag(it, t) { if (it.type === 'note' || it.type === 'quote' || it.type === 'capsule') { (it.manualTags ||= []).push(t); retag(it); } else it.tags = [...new Set([...(it.tags || []), t])]; }
function setSelectMode(on) { state.select = on ? new Set() : null; render(); }
function toggleSelect(it, card) { const s = state.select; s.has(it.id) ? s.delete(it.id) : s.add(it.id); card.classList.toggle('sel'); renderBulk(); }
function renderBulk() {
  document.body.classList.toggle('selecting', !!state.select); $('#selectBtn').classList.toggle('on', !!state.select);
  $('#bulk')?.remove(); if (!state.select) return;
  const picked = () => db.items.filter((i) => state.select.has(i.id));
  const b = (t, fn) => el('button', { onclick: fn }, t);
  const actions = state.view === 'trash'
    ? [b('Restore', () => { picked().forEach(restoreItem); state.select.clear(); render(); toast('Restored'); }),
       b('Delete forever', async () => { const n = picked().length; if (!n || !(await ask(`Delete ${n} item${n === 1 ? '' : 's'} forever? This cannot be undone.`, [], 'Delete'))) return; picked().forEach(removeItem); state.select.clear(); render(); })]
    : [b('★ Pin', () => { const ps = picked(); const pin = ps.some((i) => !i.pinned); ps.forEach((i) => (i.pinned = pin)); persist(); render(); }),
       b('# Tag', async () => { const v = await ask('Add a tag to the selected items', [{ key: 't', label: 'Tag' }], 'Add'); if (v?.t) { picked().forEach((i) => addTag(i, v.t.toLowerCase())); persist(); toast('Tag added'); } render(); }),
       b('Section', async () => { const id = await pickSection(); if (id) { picked().forEach((i) => setSection(i, id)); toast(`Moved to ${sectionById(id).name}`); } render(); }),
       b('Trash', () => { picked().forEach(trashItem); state.select.clear(); render(); toast('Moved to Trash'); })];
  document.body.append(el('div', { id: 'bulk' }, el('b', {}, `${state.select.size} selected`),
    b('All', () => { visible().forEach((i) => state.select.add(i.id)); render(); }), ...actions, b('Done', () => setSelectMode(false))));
}

/* ---------- command palette (Ctrl/Cmd + K) ---------- */
function openPalette() {
  const input = el('input', { className: 'pal-in', placeholder: 'Type a command, tag, space or item…' });
  const list = el('div', { className: 'pal-list' });
  let rows = [], sel = 0;
  const to = (patch) => () => { state = { ...state, tag: null, space: null, type: null, select: null, ...patch }; };
  const base = () => [
    ...[['all', 'Everything'], ['top', 'Pinned'], ['serendipity', 'Rediscover'], ['moodboard', 'Moodboards'], ['spaces', 'Collections'], ['tags', 'Tags'], ['trash', 'Trash']]
      .map(([v, l]) => ({ label: l, hint: 'go to', run: to({ view: v }) })),
    { label: 'New note', hint: 'N', run: newNote }, { label: 'Select items', hint: 'S', run: () => setSelectMode(true) },
    { label: 'Toggle dark mode', hint: 'theme', run: () => $('#themeBtn').click() }, { label: 'New Smart Collection', hint: 'space', run: newSpace },
    { label: 'Constellation', hint: 'explore', run: to({ view: 'graph' }) }, { label: 'Rhythm', hint: 'explore', run: to({ view: 'insights' }) },
    { label: 'Seal a time capsule', hint: 'new', run: newCapsule }, { label: 'Focus Room', hint: 'write', run: () => openFocusRoom(saveNote('', '')) },
    { label: 'Export view as a web page', hint: 'share', run: exportPage },
    { label: 'Pick a color from the screen', hint: 'detect', run: pickScreenColor }, { label: 'Add video files…', hint: 'video', run: addVideoFiles }, { label: 'Add music…', hint: 'music', run: addSongFiles }, { label: 'Add music from YouTube, Spotify or Apple Music…', hint: 'music', run: addYouTubeSong }, { label: 'Add PDF files…', hint: 'pdf', run: addPdfFiles },
    { label: 'Find quotes in my notes', hint: 'detect', run: findQuotesInNotes }, { label: 'Re-scan images and text (colors, kinds, OCR)', hint: 'detect', run: rescanAll },
    { label: 'Sections', hint: 'go to', run: to({ view: 'sections', section: null }) },
    ...sectionList().map((s) => ({ label: `Section: ${s.name}`, hint: s.icon, run: to({ view: 'sections', section: s.id }) })),
    { label: 'Edit sections', hint: 'sections', run: openManageSections }, { label: 'Re-sort everything into sections', hint: 'sections', run: resortAll },
    { label: 'Tasks', hint: 'all your to-dos', run: to({ view: 'tasks' }) }, { label: "Today's note", hint: 'Ctrl+D', run: dailyNote },
    { label: 'Import bookmarks, notes or images…', hint: 'import', run: () => runImport('files') }, { label: 'Import a folder…', hint: 'import', run: () => runImport('folder') },
    { label: 'Check saved links for pages that are gone', hint: 'clean up', run: checkSavedLinks }, { label: 'Show links whose page is gone', hint: 'clean up', run: () => { const i = $('#search'); i.value = 'gone'; i.dispatchEvent(new Event('input', { bubbles: true })); } },
    { label: 'Remove duplicate links', hint: 'clean up', run: () => { const n = cleanDuplicates(); toast(n ? `${n} duplicate${n === 1 ? '' : 's'} moved to Trash` : 'No duplicates found'); } },
    { label: 'Settings', hint: 'app', run: openSettings }];
  const compute = () => {
    const q = input.value.trim().toLowerCase(); const words = q.split(/\s+/).filter(Boolean);
    const hit = (s) => words.every((w) => s.toLowerCase().includes(w));
    const out = base().filter((c) => hit(`${c.label} ${c.hint || ''}`)); // also match the small hint, e.g. "detect", "import", "share"
    db.spaces.filter((s) => hit(`space ${s.name}`)).forEach((s) => out.push({ label: s.name, hint: 'space', run: to({ view: 'spaces', space: s.id }) }));
    if (q) {
      const tags = new Set(); live().forEach((i) => i.tags?.forEach((t) => tags.add(t)));
      [...tags].filter((t) => hit(`tag ${t}`)).slice(0, 5).forEach((t) => out.push({ label: `#${t}`, hint: 'tag', run: to({ view: 'tags', tag: t }) }));
      live().filter((i) => matches(i, q)).slice(0, 6).forEach((i) => out.push({ label: (i.title || i.text || i.type).slice(0, 60), hint: i.type, run: () => openItem(i) }));
    }
    return out.slice(0, 12);
  };
  const choose = (i) => { const r = rows[i]; if (!r) return; closeModal(); r.run(); render(); };
  const paint = () => {
    rows = compute(); sel = Math.min(sel, Math.max(rows.length - 1, 0));
    list.replaceChildren(...rows.map((r, i) => el('div', { className: `pal-row${i === sel ? ' on' : ''}`, onclick: () => choose(i) }, el('span', {}, r.label), el('small', {}, r.hint))));
  };
  input.oninput = () => { sel = 0; paint(); };
  input.onkeydown = (e) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); sel = Math.min(sel + 1, rows.length - 1); paint(); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); sel = Math.max(sel - 1, 0); paint(); }
    else if (e.key === 'Enter') choose(sel);
  };
  openOverlay(el('div', { className: 'modal pal' }, input, list)); paint(); setTimeout(() => input.focus(), 30);
}

/* ---------- rendering ---------- */
// Card previews show checklists as boxes instead of raw "- [ ]" markup.
const previewText = (t) => String(t).replace(/^(\s*)[-*] \[ \]/gm, '$1\u2610').replace(/^(\s*)[-*] \[[xX]\]/gm, '$1\u2611');
const clip = (s, n) => { s = String(s); return s.length > n ? `${s.slice(0, n)}…` : s; }; // a card only shows a preview: a huge note must never become a huge card
// The tags worth showing on a card: not the ones that only repeat the kind of thing it is, its shape, or a chip already shown.
const FILLER_TAGS = new Set(['image', 'photo', 'link']), SHAPE_TAGS = new Set(['panorama', 'landscape', 'portrait', 'square', 'dark', 'low-res', 'high-res']);
function quietTags(it) {
  const seen = new Set([it.type, it.kind, it.imageKind, ...FILLER_TAGS, ...((it.objects || []).slice(0, 3).map((o) => o.label))]);
  if (it.people || it.person) ['person', 'people'].forEach((t) => seen.add(t));
  if (it.person) seen.add(it.person); // the name has its own chip
  if (it.type === 'image') SHAPE_TAGS.forEach((t) => seen.add(t));
  return (it.tags || []).filter((t) => !seen.has(t));
}
// Naming the person in a picture. Capsa never guesses who someone is from their face: you say it once, and it is kept with the picture.
function setPerson(it, raw) {
  delete it.personAuto; // a name you set yourself
  const name = String(raw || '').replace(/\s+/g, ' ').trim().slice(0, 80), old = it.person;
  if (old) it.tags = (it.tags || []).filter((t) => t !== old);
  if (name) { it.person = name; it.tags = [...new Set([...(it.tags || []), 'person', name])]; } else delete it.person;
  autoSection(it); persist(); render();
  if (typeof faceMatchOn === 'function' && faceMatchOn()) { if (needsFaces(it)) detectQueue(); suggestFaces(); } // learn this face, then look for it in the other pictures
}
function whoEl(it) {
  const names = [...new Set(db.items.map((i) => i.person).filter(Boolean))].sort();
  const input = el('input', { className: 'taginput who', placeholder: 'Who is this? Type a name', value: it.person || '', maxLength: 80,
    onkeydown(e) { if (e.key === 'Enter') { e.preventDefault(); this.blur(); } },
    onchange() { setPerson(it, this.value); openItem(it); } }); // opened again so the section and tags shown are the new ones
  input.setAttribute('aria-label', 'Name of the person in this picture'); input.setAttribute('list', 'people-names'); // "list" is read-only as a property: it can only be set as an attribute
  const wrap = el('div', {}, el('div', { className: 'row who-row' }, el('span', { className: 'meta' }, 'Person'), input, el('datalist', { id: 'people-names' }, names.map((n) => el('option', { value: n })))));
  if (it.person && it.personAuto) { // named by Capsa itself: say so, and make it easy to undo
    wrap.append(el('div', { className: 'row ask-row' }, el('span', { className: 'meta' }, 'Named automatically, because the face is a very close match.'),
      el('button', { className: 'pill ghost', type: 'button', onclick: () => { const n = it.person; (it.noName ||= []).push(n); setPerson(it, ''); openItem(it); } }, 'Wrong'))); // the refusal is saved first, or the same match would name it again at once
  }
  if (!it.person && it.suggest && faceMatchOn()) { // the face looks like one you named: a suggestion, never applied by itself
    const n = it.suggest.name;
    wrap.append(el('div', { className: 'row ask-row' }, el('span', { className: 'meta' }, it.suggest.by === 'text' ? `The text in the picture mentions ${n}.` : `The face looks like ${n}.`),
      el('button', { className: 'pill', type: 'button', onclick: () => { setPerson(it, n); openItem(it); } }, 'Yes, it is'),
      el('button', { className: 'pill ghost', type: 'button', onclick: () => { (it.noName ||= []).push(n); delete it.suggest; persist(); suggestFaces(); render(); openItem(it); } }, 'No')));
  }
  return wrap;
}
// Tags on a picture or link: see them, take one away (a wrong guess), add your own.
function tagEditorEl(it) {
  const row = el('div', { className: 'row tag-edit' });
  const input = el('input', { className: 'taginput', placeholder: '+ tag', maxLength: 80, onkeydown(e) {
    const t = this.value.trim().toLowerCase(); if (e.key !== 'Enter' || !t) return; e.preventDefault();
    it.tags = [...new Set([...(it.tags || []), t])]; persist(); render(); paint(); row.querySelector('.taginput').focus();
  } });
  input.setAttribute('aria-label', 'Add a tag');
  const paint = () => row.replaceChildren(...(it.tags || []).map((t) => {
    const x = el('button', { className: 'x', type: 'button', title: `Remove “${t}”`, onclick: () => { it.tags = it.tags.filter((o) => o !== t); if (t === it.person) delete it.person; persist(); render(); paint(); } }, '\u00d7');
    x.setAttribute('aria-label', `Remove tag ${t}`); return el('span', { className: 'chip' }, t, x);
  }), input);
  paint(); return row;
}
function cardEl(it) {
  if (isSealed(it)) return sealedCardEl(it);
  const c = el('div', { className: `card ${it.type}${it.pinned ? ' pinned' : ''}${it.kind === 'highlight' ? ' highlight' : ''}${it.kind === 'palette' ? ' palette' : ''}${it.gone ? ' gone' : ''}` });
  if (it.swatch && it.color) c.append(el('div', { className: 'swatch', style: `background:${it.color}` }));
  if (it.audio) c.append(songCoverEl(it)); else if (it.image) c.append(coverEl(it));
  const pad = el('div', { className: 'pad' });
  if (it.type === 'image' && it.title && !/\.(png|jpe?g|webp|gif|heic|avif|bmp)$|^(img|dsc|screenshot|image)[ _-]?\d*$/i.test(it.title.trim())) pad.append(el('div', { className: 'cap' }, clip(it.title, 70))); // a picture's name shows when you hover it, never a file name
  if (sectionOf(it) !== 'inbox') pad.append(secChipEl(it));
  if (it.type !== 'image' && it.type !== 'quote' && it.title) pad.append(el('h3', {}, clip(it.title, 300)));
  const body = it.type === 'note' || it.type === 'quote' ? it.text : it.summary || it.text;
  const strip = it.kind === 'palette' && swatchStripEl(it);
  if (strip) pad.append(strip); else if (body) pad.append(codeBlockEl(it) || el('p', {}, previewText(clip(body, 1200))));
  const facts = entityFacts(it); if (facts) pad.append(el('div', { className: 'facts-line' }, facts));
  const src = [it.site || (it.url && new URL(it.url).hostname), it.kind === 'palette' ? '' : it.kind, it.fetching ? (it.fetchFailed ? 'could not load yet, will retry' : 'fetching details…') : it.fetchFailed ? 'could not load this page' : ''].filter(Boolean).join(' · ');
  if (src) pad.append(el('div', { className: 'src' }, src));
  const dc = detectChipsEl(it); if (dc) pad.append(dc);
  const quiet = quietTags(it); if (quiet.length) pad.append(el('div', { className: 'tags' }, quiet.slice(0, 4).map((t) => el('span', {}, t))));
  c.append(pad);
  c.append(el('button', { className: 'pin', title: 'Pin to the top', onclick: (e) => { e.stopPropagation(); it.pinned = !it.pinned; persist(); render(); } }, '★'));
  const pb = it.kind !== 'palette' && paletteBarEl(it); if (pb) c.append(pb);
  if (state.select?.has(it.id)) c.classList.add('sel');
  c.dataset.id = it.id;
  c.onclick = (e) => { if (e.shiftKey && !state.select) { state.select = new Set(); renderBulk(); } if (state.select) { toggleSelect(it, c); renderBulk(); } else openWithMorph(it, c); }; // Shift+click starts selecting
  return c;
}

let introPlayed = false;
function render() {
  cancelAnimationFrame(graphRaf); moreObs?.disconnect();
  renderKeepY = scrollY; // read before the grid is emptied: re-drawing the same view keeps the reading position
  const grid = $('#grid'); grid.replaceChildren(); grid.style.columns = '';
  if (!introPlayed && live().length) { introPlayed = true; grid.classList.add('entering'); setTimeout(() => grid.classList.remove('entering'), 1400); } // the very first paint only, never on every search
  document.querySelectorAll('#nav button').forEach((b) => b.classList.toggle('on', b.dataset.view === state.view));
  const f = $('#filters'); f.replaceChildren();
  $('#trashBtn').classList.toggle('on', state.view === 'trash'); renderBulk();
  $('#empty').hidden = live().length > 0 || state.view !== 'all';

  if (state.view === 'sections' && !state.section) { renderSections(grid); return; }
  if (state.view === 'tasks') { renderTasks(grid); return; }
  if (state.view === 'graph') { renderGraph(grid); return; }
  if (state.view === 'insights') { renderInsights(grid); return; }
  if (state.view === 'serendipity') { grid.style.columns = '1'; renderDeck(grid); return; } // deep.js: one forgotten thing at a time
  if (state.view === 'spaces') {
    f.append(el('button', { className: 'pill', onclick: newSpace }, '+ Smart Collection'));
    if (typeof suggestButton === 'function') f.append(suggestButton());
    db.spaces.forEach((s) => f.append(el('span', { className: `chip space-chip${state.space === s.id ? ' on' : ''}`, style: s.color ? `--sc:${s.color}` : '', onclick: () => { state.space = state.space === s.id ? null : s.id; render(); }, oncontextmenu: async (e) => { e.preventDefault(); if (!(await ask(`Delete the collection "${s.name}"?`, [], 'Delete'))) return; /* its items are not touched */ db.spaces = db.spaces.filter((x) => x !== s); db.deleted['space:' + s.id] = Date.now(); state.space = null; persist(); render(); } }, `${s.name}  ·  ${s.rule}`)));
    if (!state.space) { grid.append(el('p', { className: 'meta', style: 'padding:20px' }, 'Collections auto-collect everything matching their rule (keywords, tags, or dates like "last month"). With smart search on, they also gather things by meaning, and "Suggest collections" finds themes in your library. Click to open, right-click to delete.')); return; }
  }
  if (state.view === 'tags') {
    const counts = {}; live().forEach((i) => i.tags?.forEach((t) => (counts[t] = (counts[t] || 0) + 1)));
    Object.entries(counts).sort((a, b) => b[1] - a[1]).forEach(([t, n]) => f.append(el('span', { className: `chip${state.tag === t ? ' on' : ''}`, onclick: () => { state.tag = state.tag === t ? null : t; render(); } }, `${t} ${n}`)));
  }
  if (state.view === 'sections' && state.section) sectionBar(f);
  if (state.view === 'trash') f.append(el('span', { className: 'meta', style: 'align-self:center' }, 'Items here are deleted for good after 30 days.'), el('button', { className: 'pill ghost', onclick: emptyTrash }, 'Empty trash'));
  if (state.view === 'all') ['note', 'link', 'image', 'quote', 'capsule'].forEach((t) => f.append(el('span', { className: `chip${state.type === t ? ' on' : ''}`, onclick: () => { state.type = state.type === t ? null : t; render(); } }, t + 's')));
  if (state.view === 'moodboard') {
    f.append(el('span', { className: 'meta', style: 'align-self:center' }, state.color ? 'Closest to your color first' : 'Sorted by color. Pick a color to build a board:'));
    PALETTE.forEach((c) => f.append(el('i', { className: `dot${state.color === c ? ' on' : ''}`, style: `background:${c}`, onclick: () => { state.color = state.color === c ? null : c; syncSwatches(); render(); } })));
  }
  const shown = visible();
  if (state.space || (state.view === 'sections' && state.section === 'music')) { // a collection of songs plays like a playlist
    const songs = shown.filter((i) => i.kind === 'music' && i.audio);
    if (state.view === 'sections') musicBar(f, live().filter((i) => i.kind === 'music' && i.audio));
    if (songs.length) f.append(el('button', { className: 'pill play-all', onclick: () => playAll(songs) }, `▶ Play ${songs.length === 1 ? '1 song' : `${songs.length} songs`}`));
  }
  const emptyNote = !shown.length && (state.view === 'top' ? 'Nothing pinned yet. Press ★ on a card to keep it here.' : state.view === 'trash' ? 'The Trash is empty.' : state.view === 'all' && live().length ? 'Nothing matches that. Try fewer words, or check the spelling.' : '');
  if (emptyNote) grid.append(el('p', { className: 'view-empty' }, emptyNote));
  paginate(shown, grid); // cards load a page at a time, so a library of any size stays fast
}
function highlight(root, q) {
  const words = dateRange(q).rest.split(/\s+/).filter((w) => w.length > 1).map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  if (!words.length) return; const re = new RegExp(`(${words.join('|')})`, 'gi');
  root.querySelectorAll('.card h3,.card p').forEach((n) => { if (!n.querySelector('a.ext-link') && re.test(n.textContent)) n.innerHTML = n.textContent.replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c])).replace(re, '<mark>$1</mark>'); re.lastIndex = 0; });
}
const SPACE_COLORS = ['#c8202c', '#e07a1f', '#d4a72c', '#4f9a52', '#1f8f8a', '#2f6fd6', '#7b4fc9', '#c2456e', '#6b6f76'];
async function newSpace() {
  const v = await ask('New Smart Collection', [{ key: 'name', label: 'Name' }, { key: 'rule', label: 'Auto-collect items matching…', hint: 'Keywords, tags, or a date like "this month". Leave empty to use the name.' }], 'Create');
  if (!v || !v.name) return;
  const name = v.name, rule = v.rule || v.name.toLowerCase();
  db.spaces.push({ id: uid(), name, rule, color: SPACE_COLORS[db.spaces.length % SPACE_COLORS.length] }); persist(); render();
}

/* ---------- detail / focus modal ---------- */
function closeModal() {
  if (pendingAsk) { pendingAsk(null); pendingAsk = null; }
  if (blankNote) { // a new note closed without anything written in it leaves no empty card behind
    const it = blankNote; blankNote = null;
    if (it.type === 'note' && !String(it.title || '').trim() && !String(it.text || '').trim() && !it.image && !(it.manualTags || []).length && db.items.includes(it)) {
      db.items = db.items.filter((i) => i !== it); snap.delete(it.id); dirty.delete(it.id); gone.add(it.id); persist();
    }
  }
  const shut = () => { $('#overlay').hidden = true; $('#overlay').replaceChildren(); render(); };
  const id = morphId; morphId = null;
  const modal = $('#overlay').firstElementChild;
  if (!id || !modal || !canMorph()) return shut();
  modal.style.viewTransitionName = 'capsa-card';
  document.startViewTransition(() => { shut(); const c = $(`#grid>.card[data-id="${CSS.escape(id)}"]`); if (c) c.style.viewTransitionName = 'capsa-card'; })
    .finished.catch(() => {}).finally(() => { const c = $(`#grid>.card[data-id="${CSS.escape(id)}"]`); if (c) c.style.viewTransitionName = ''; });
}
// Opening a card grows it into the detail view (and closing shrinks it back) with a spring, using the browser's own
// View Transitions. Without them, or with reduced motion switched on, cards simply open.
let morphId = null;
const canMorph = () => typeof document.startViewTransition === 'function' && !matchMedia('(prefers-reduced-motion: reduce)').matches;
function openWithMorph(it, card) {
  if (!canMorph() || !card || !card.isConnected) return openItem(it);
  card.style.viewTransitionName = 'capsa-card';
  document.startViewTransition(() => {
    card.style.viewTransitionName = '';
    openItem(it);
    const m = $('#overlay').firstElementChild; if (m && !$('#overlay').hidden) { m.style.viewTransitionName = 'capsa-card'; morphId = it.id; }
  }).finished.catch(() => {}).finally(() => { const m = $('#overlay').firstElementChild; if (m) m.style.viewTransitionName = ''; }); // a second transition starting skips the first: that is fine, not an error
}
function openOverlay(modal) {
  const ov = $('#overlay'); ov.hidden = false; ov.replaceChildren(modal, el('button', { className: 'ov-close', type: 'button', title: 'Close (Esc)', 'aria-label': 'Close', onclick: () => closeModal() }, '\u00d7'));
  ov.onclick = (e) => { if (e.target === ov) closeModal(); };
}
function openItem(it) {
  if (it.trashed) return openTrashed(it);
  if (isSealed(it)) return openSealed(it);
  const editable = it.type === 'note' || it.type === 'quote' || it.type === 'capsule';
  const modal = el('div', { className: `modal${editable ? ' focus' : ''}` });
  const side = el('div', { className: 'side' });

  if (!editable) {
    if (it.audio) modal.append(el('div', { className: 'media' }, songCoverEl(it, true)));
    else if (it.image) modal.append(el('div', { className: 'media' }, imageWithBoxes(it)));
    side.append(el('h2', {}, it.title), el('div', { className: 'meta' }, [it.site, it.kind, new Date(it.created).toLocaleDateString()].filter(Boolean).join(' · ')));
    if (it.summary) side.append(el('div', { className: 'summary' }, el('b', {}, 'SUMMARY '), it.summary));
    if (it.text) side.append(el('p', {}, it.text));
    { const en = entityEl(it); if (en) side.append(en); }
    { const dp = detectedPanel(it); if (dp) side.append(dp); }
    if (it.type === 'image') side.append(whoEl(it));
    side.append(sectionPicker(it), tagEditorEl(it));
    if (typeof collectionsEl === 'function') { const cs = collectionsEl(it); if (cs) side.append(cs); }
    const rel = relatedEl(it); if (rel) side.append(rel);
    if (it.gone) side.append(el('p', { className: 'gonenote' }, `This page is gone (the site answered ${it.gone.status} on ${new Date(it.gone.at).toLocaleDateString()}). `, it.article ? 'Capsa kept a readable copy. Press Read.' : 'No readable copy was saved.'));
    const row = el('div', { className: 'row' });
    if (it.url) row.append(el('button', { className: 'pill', onclick: () => window.mind.openExternal(it.url) }, 'Open'));
    if (it.localPath) row.append(el('button', { className: 'pill', onclick: async () => { const err = await window.mind.openPath(it.localPath); if (err) toast(err); } }, '▶ Play'));
    if (it.audio) side.append(moodEl(it));
    musicButtons(it).forEach((b) => row.append(b));
    if (it.pdf && it.pdf.file) pdfButtons(it).forEach((b) => row.append(b));
    if (it.article) row.append(el('button', { className: 'pill ghost', onclick: () => readerView(it, side) }, 'Read'));
    if (it.type === 'link') row.append(el('button', { className: 'pill ghost', onclick: () => changePicture(it) }, it.image ? 'Change picture' : 'Add picture'));
    if (it.color) row.append(el('button', { className: 'pill ghost', onclick: () => { state.color = it.color; state.view = 'moodboard'; closeModal(); syncSwatches(); } }, 'Moodboard'));
    if (settings.hasKey) row.append(el('button', { className: 'pill ghost', onclick: async () => { toast('Enhancing…'); await enhance(it); openItem(it); } }, '✨ Enhance'));
    row.append(el('button', { className: 'pill ghost danger', title: 'Move to Trash (you can restore it)', onclick: () => { trashItem(it); closeModal(); } }, 'Delete'));
    side.append(row);
  } else {
    const title = el('input', { className: 't', placeholder: 'Title', value: it.title || '' });
    const area = el('textarea', { placeholder: 'Write… link notes with [[Title]]', value: it.text });
    const bl = el('div', { className: 'backlinks' });
    const refreshLinks = () => {
      bl.replaceChildren(); const out = [...it.text.matchAll(/\[\[(.+?)\]\]/g)].map((m) => m[1]);
      const targets = out.map((t) => live().find((o) => o.title === t)).filter(Boolean);
      const back = backlinks(it);
      if (targets.length) bl.append(el('span', { className: 'meta' }, 'Links → '), ...targets.map((t) => el('a', { onclick: () => openItem(t) }, t.title)));
      if (back.length) bl.append(el('br'), el('span', { className: 'meta' }, 'Linked from ← '), ...back.map((t) => el('a', { onclick: () => openItem(t) }, t.title || 'Untitled')));
    };
    const tagrow = el('div', { className: 'row' });
    const paintTags = () => { tagrow.replaceChildren(...(it.tags || []).map((t) => el('span', { className: 'chip' }, t)), el('input', { className: 'taginput', placeholder: '+ tag', onkeydown(e) { if (e.key === 'Enter' && this.value.trim()) { (it.manualTags ||= []).push(this.value.trim().toLowerCase()); retag(it); persist(); paintTags(); } } })); };
    const sync = () => {
      it.title = title.value; it.text = area.value; retag(it); refreshTextDetection(it); autoSection(it); persist(); refreshLinks();
      const sp = side.querySelector('.sec-pick'); if (sp && it.sectionAuto !== false) sp.value = sectionOf(it); // keep the picker honest while you type
      area.classList.toggle('mono', itemCode(it).isCode);
    };
    title.oninput = area.oninput = sync;
    area.classList.toggle('mono', itemCode(it).isCode);
    const row = el('div', { className: 'row' }, el('button', { className: 'pill', onclick: closeModal }, 'Done'));
    if (settings.hasKey) row.append(el('button', { className: 'pill ghost', onclick: async () => { toast('Enhancing…'); await enhance(it); paintTags(); } }, '✨ Suggest tags'));
    row.append(el('button', { className: 'pill ghost danger', title: 'Move to Trash (you can restore it)', onclick: () => { trashItem(it); closeModal(); } }, 'Delete'));
    const pv = el('div', { className: 'md' }); pv.hidden = true;
    pv.onclick = (e) => {
      const cb = e.target.closest('input[data-line]');
      if (cb) { // tick a task right in the preview: rewrite that line of the note
        const lines = area.value.split('\n'), i = +cb.dataset.line;
        lines[i] = lines[i].replace(/\[( |x|X)\]/, cb.checked ? '[x]' : '[ ]'); area.value = lines.join('\n'); sync(); pv.innerHTML = mdToHtml(area.value); return;
      }
      const a = e.target.closest('a'); if (!a) return;
      if (a.dataset.url) window.mind.openExternal(a.dataset.url);
      else { const t = live().find((o) => o.title === a.dataset.note); t ? openItem(t) : toast(`No note titled "${a.dataset.note}"`); }
    };
    const pvBtn = el('button', { className: 'pill ghost' }, 'Preview');
    pvBtn.onclick = () => { const show = pv.hidden; if (show) pv.innerHTML = mdToHtml(area.value); pv.hidden = !show; area.hidden = show; pvBtn.textContent = show ? 'Edit' : 'Preview'; };
    row.insertBefore(pvBtn, row.children[1] || null);
    row.insertBefore(el('button', { className: 'pill ghost', onclick: () => openFocusRoom(it) }, 'Focus'), row.children[1] || null);
    side.append(title, area, pv, bl, detectedPanel(it) || '', sectionPicker(it), tagrow, (typeof collectionsEl === 'function' && collectionsEl(it)) || '', relatedEl(it) || '', row);
    refreshLinks(); paintTags(); setTimeout(() => area.focus(), 30);
  }
  modal.append(side); openOverlay(modal);
}

/* ---------- settings: sync, AI key, browser, backup ---------- */
const NOTE_FONTS = [['book', 'Book', 'var(--read)'], ['clean', 'Clean', 'var(--body)'], ['soft', 'Soft', 'var(--head)'], ['hand', 'Handwritten', 'var(--hand)']];
const noteFont = () => { try { return localStorage.getItem('noteFont') || 'book'; } catch { return 'book'; } };
function setNoteFont(k) { try { localStorage.setItem('noteFont', k); } catch { /* storage unavailable */ } document.documentElement.dataset.notefont = k; render(); }
document.documentElement.dataset.notefont = noteFont();
async function openSettings() {
  const aiSt = await window.mind.aiStatus().catch(() => null);
  const AI_OPTS = [['auto', 'Automatic (local first)'], ['ollama', 'Local model (Ollama)'], ['anthropic', 'Claude (my API key)'], ['off', 'Off']];
  const aiRow = el('div', { className: 'row' },
    el('select', { className: 'field', style: 'width:auto', onchange: async function () { await window.mind.aiSetProvider({ provider: this.value }); toast('Saved'); } },
      AI_OPTS.map(([k, label]) => el('option', { value: k, selected: (aiSt?.provider || 'auto') === k }, label))),
    el('span', { className: 'meta' }, !aiSt ? '' : aiSt.ollama ? `Ollama is running${aiSt.model ? `: using ${aiSt.model}` : ', but has no text model yet'}.` : 'Ollama is not running on this computer.'));
  settings = await window.mind.getSettings();
  const st = await window.mind.getStats();
  const statText = `${st.total.toLocaleString()} items (${Object.entries(st.byType).map(([t, n]) => `${n.toLocaleString()} ${t}${n === 1 ? '' : 's'}`).join(', ') || 'none yet'}), ${st.media.files.toLocaleString()} image files, ${fmtBytes(st.dbBytes + st.media.bytes)} on disk`;
  const objBox = el('input', { type: 'checkbox', checked: objectsEnabled(), onchange() { try { localStorage.setItem('objects', this.checked ? 'on' : 'off'); } catch { /* storage unavailable */ } if (this.checked) detectQueue(); } });
  const faceBox = el('input', { type: 'checkbox', checked: faceMatchOn(), onchange() { try { localStorage.setItem('faces', this.checked ? 'on' : 'off'); } catch { /* storage unavailable */ } humanP = null; if (this.checked) { detectQueue(); } else render(); } });
  const faceAutoBox = el('input', { type: 'checkbox', checked: faceAutoOn(), onchange() { try { localStorage.setItem('facesAuto', this.checked ? 'on' : 'off'); } catch { /* storage unavailable */ } if (this.checked && !faceMatchOn()) { this.checked = false; try { localStorage.setItem('facesAuto', 'off'); } catch { /* storage unavailable */ } toast('Switch on name suggestions first'); return; } suggestFaces(); } });
  let sure = 0;
  const forgetBtn = el('button', { className: 'pill ghost danger', type: 'button', onclick() {
    if (!sure) { this.textContent = 'Click again to delete'; sure = setTimeout(() => { sure = 0; this.textContent = 'Forget all face data'; }, 4000); return; }
    clearTimeout(sure); sure = 0; const n = forgetFaces(); faceBox.checked = false; faceAutoBox.checked = false; this.textContent = 'Forget all face data'; toast(n ? `Face data deleted from ${n} picture${n === 1 ? '' : 's'}` : 'There was no face data');
  } }, 'Forget all face data');
  const ocrBox = el('input', { type: 'checkbox', checked: ocrEnabled(), onchange() { try { localStorage.setItem('ocr', this.checked ? 'on' : 'off'); } catch { /* storage unavailable */ } if (this.checked) detectQueue(); } });
  const smartBox = el('input', { type: 'checkbox', checked: smartEnabled(), onchange() { try { localStorage.setItem('smart', this.checked ? 'on' : 'off'); } catch { /* storage unavailable */ } if (this.checked) { smartQueue(); } else { aiBroken['worker.js'] = false; for (const f of Object.keys(aiWorkers)) aiWorkers[f].stop(); } } });
  const keyIn = el('input', { className: 'field', type: 'password', placeholder: settings.hasKey ? 'Key saved. Paste a new one to replace it' : 'Anthropic API key (optional)' });
  const sec = (h, ...kids) => el('section', { className: 'sec' }, el('h4', {}, h), ...kids);
  const btn = (t, fn, ghost = true) => el('button', { className: `pill${ghost ? ' ghost' : ''}`, onclick: fn }, t);
  const reopen = () => openSettings();
  const modal = el('div', { className: 'modal focus settings' }, el('div', { className: 'side' },
    el('h2', {}, 'Settings'),
    sec('Sync across devices', el('p', { className: 'meta' }, settings.syncDir ? `Syncing through ${settings.syncDir}` : 'Pick a folder that your cloud drive (OneDrive, Dropbox, iCloud…) keeps in sync. Everything stays between your own devices.'),
      el('div', { className: 'row' }, btn(settings.syncDir ? 'Change folder' : 'Choose folder', async () => { const d = await window.mind.chooseSync(); if (d) { settings = await window.mind.getSettings(); await syncNow(); toast('Sync enabled'); reopen(); } }),
        settings.syncDir ? btn('Stop syncing', async () => { await window.mind.stopSync(); settings = await window.mind.getSettings(); reopen(); }) : '')),
    sec('AI summaries & tags', el('p', { className: 'meta' }, 'Optional. Capsa always makes its own summaries and tags on this computer. A language model can do better: a free local one through Ollama (nothing leaves this computer), or Claude with your own Anthropic API key (the text of saved items is sent to Anthropic; the key is encrypted here).'),
      aiRow,
      el('div', { className: 'row' }, keyIn, btn('Save key', async () => { const r = await window.mind.setKey(keyIn.value); if (!r.ok) return toast(r.error); settings = await window.mind.getSettings(); toast('Key saved'); reopen(); }, false),
        settings.hasKey ? btn('Remove', async () => { await window.mind.setKey(''); settings = await window.mind.getSettings(); reopen(); }) : '')),
    sec('Open links with', el('p', { className: 'meta' }, 'Every web link in Capsa opens in this browser.'),
      el('div', { className: 'row' },
        el('select', { className: 'field', style: 'width:auto', onchange: async function () { if (this.value === 'choose') { if (await window.mind.chooseBrowser()) toast('Browser saved'); } else { await window.mind.setBrowser(this.value); toast('Browser saved'); } settings = await window.mind.getSettings(); reopen(); } },
          el('option', { value: 'system', selected: settings.browser.mode === 'system' }, 'My default browser'),
          el('option', { value: 'choose', selected: settings.browser.mode === 'custom' }, settings.browser.mode === 'custom' ? `Another browser: ${settings.browser.exe.split(/[\\/]/).pop()}` : 'Another browser…')),
        el('span', { className: 'meta' }, settings.browser.exe ? `Using ${settings.browser.exe}` : 'Using the system default'))),
    sec('Note typeface', el('p', { className: 'meta' }, 'The font your notes are written and shown in.'),
      el('div', { className: 'row' }, ...NOTE_FONTS.map(([k, label, fam]) => el('button', { className: `pill${noteFont() === k ? '' : ' ghost'}`, style: `font-family:${fam}`, onclick() { setNoteFont(k); reopen(); } }, label)))),
    sec('Image detection', el('p', { className: 'meta' }, 'Capsa works out what kind of picture each image is, pulls out its colors, finds similar images, and can read any text inside. All of it happens on this computer; nothing is uploaded.'),
      el('div', { className: 'row' }, el('label', { className: 'row' }, faceBox, ' Suggest names for faces and captions you have already named')),
      el('p', { className: 'meta' }, 'Capsa never decides who someone is. Name a person on a picture once, and it can suggest that name on other pictures with the same face, or where the picture\'s own words mention it, which you confirm or reject. It runs only on this computer. Each face is saved as a list of numbers (not a picture) with your library, so it is also in backups and sync. Needs the option below.'),
      el('div', { className: 'row' }, el('label', { className: 'row' }, faceAutoBox, ' Name a picture by itself when the face is a very close match')),
      el('p', { className: 'meta' }, 'A picture named this way says so and has a Wrong button. It never teaches Capsa a name, so one mistake cannot spread. Wrong matches are possible, so this is off unless you turn it on.'),
      el('div', { className: 'row' }, forgetBtn),
      el('div', { className: 'row' }, el('label', { className: 'row' }, objBox, ' Find people, faces and objects in images (counts only, nobody is identified)'),
        el('label', { className: 'row' }, ocrBox, ' Read text inside images (uses some CPU in the background)'), el('label', { className: 'row' }, smartBox, ' Smart search: find photos by what is in them, and forgive typos (learns your library in the background; needs about 300 MB of memory while it works)'), el('div', { className: 'hint' }, `Learned ${db.items.filter((i) => !i.trashed && vecOk(i)).length.toLocaleString()} of ${db.items.filter((i) => !i.trashed).length.toLocaleString()} items. Everything stays on this computer.`), btn('Re-scan everything', () => { closeModal(); rescanAll(); }))),
    sec('Quick save',el('p', { className: 'meta' }, 'Press Ctrl/⌘ + Shift + M anywhere to save whatever is on your clipboard (text, link or image).')),
    sec('Your data', el('p', { className: 'meta' }, `Everything is stored on this computer with no limit on how much you save except your free disk space. Right now: ${statText}. Database: ${settings.dbPath}. Backups are kept in the "backups" folder next to it: a new one at least every hour while you work, and one just before any large delete.`),
      el('div', { className: 'row' }, btn('Show in folder', () => window.mind.revealDb()),
        btn('Import…', () => { closeModal(); runImport('files'); }), btn('Import a folder…', () => { closeModal(); runImport('folder'); }),
        btn('Remove duplicate links', () => { const n = cleanDuplicates(); closeModal(); toast(n ? `${n} duplicate${n === 1 ? '' : 's'} moved to Trash` : 'No duplicates found'); }),
        btn('Free up space', async () => { const c = await window.mind.cleanupMedia('count'); if (!c.files) return toast('No unused pictures or PDFs'); const r = await window.mind.cleanupMedia('remove'); if (!r.cancelled) toast(`Removed ${r.files} unused file${r.files === 1 ? '' : 's'} (${fmtBytes(r.bytes)})`); }))),
    sec('Backup', el('div', { className: 'row' },
      btn('Export…', async () => { const r = await window.mind.exportBackup(db); if (r) toast(r.folder ? `Backup saved. Keep the folder "${r.folder}" next to the file: it holds your pictures and PDFs` : 'Backup saved'); }),
      btn('Import…', async () => { const d = await window.mind.importBackup(); if (d && mergeRemote(d)) { persist(); closeModal(); toast('Imported'); } else toast('Nothing to import'); }))),
    el('div', { className: 'row' }, btn('Done', closeModal, false))));
  openOverlay(modal);
}

/* ---------- input handling ---------- */
const isUrl = (s) => /^https?:\/\/\S+$/i.test(s.trim());
document.addEventListener('paste', (e) => {
  if (e.target.closest?.('input,textarea')) return;
  const files = [...(e.clipboardData?.files || [])].filter((f) => f.type.startsWith('image/'));
  if (files.length) return files.forEach(saveImage);
  const t = e.clipboardData?.getData('text') || '';
  const urls = [...new Set(t.split(/\s+/).filter(Boolean))];
  if (urls.length > 1 && urls.every(isUrl)) { urls.forEach(saveUrl); toast(`Saving ${urls.length} links…`); }
  else if (isUrl(t)) saveUrl(t.trim()); else if (t.trim()) captureText(t.trim());
});
let dragN = 0;
addEventListener('dragenter', () => { dragN++; $('#dropzone').hidden = false; });
addEventListener('dragleave', () => { if (--dragN <= 0) $('#dropzone').hidden = true; });
addEventListener('dragover', (e) => e.preventDefault());
addEventListener('drop', (e) => {
  e.preventDefault(); dragN = 0; $('#dropzone').hidden = true;
  [...e.dataTransfer.files].filter((f) => f.type.startsWith('image/')).forEach(saveImage);
  [...e.dataTransfer.files].filter((f) => f.type.startsWith('video/') || /\.(mp4|webm|mov|m4v|mkv|avi)$/i.test(f.name)).forEach((f) => addLocalVideo(window.mind.pathForFile(f)));
  [...e.dataTransfer.files].filter((f) => /\.(mp3|m4a|aac|ogg|oga|opus|flac|wav)$/i.test(f.name)).forEach((f) => addSongPath(window.mind.pathForFile(f)));
  [...e.dataTransfer.files].filter((f) => f.type === 'application/pdf' || /\.pdf$/i.test(f.name)).forEach((f) => addPdfPath(window.mind.pathForFile(f)));
  const t = e.dataTransfer.getData('text/uri-list') || e.dataTransfer.getData('text');
  if (t && isUrl(t.split('\n')[0])) saveUrl(t.split('\n')[0]);
});
window.mind.onQuickSave((p) => {
  if (p.image) saveImageData(p.image, 'Clipboard image');
  else if (isUrl(p.text)) saveUrl(p.text); else captureText(p.text);
});
const search = $('#search');
search.oninput = () => { state.query = search.value; render(); };
search.onkeydown = (e) => { if (e.key === 'Enter' && isUrl(search.value)) { saveUrl(search.value.trim()); search.value = ''; state.query = ''; } };
addEventListener('keydown', (e) => {
  const typing = e.target.closest?.('input,textarea');
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); openPalette(); return; }
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'd') { e.preventDefault(); dailyNote(); return; }
  if (e.key === 'Escape') { if (!$('#overlay').hidden) closeModal(); else if (state.select) setSelectMode(false); else search.blur(); }
  if (typing) return;
  if (e.key.toLowerCase() === 's') { e.preventDefault(); setSelectMode(!state.select); }
  if (e.key === '/') { e.preventDefault(); search.focus(); }
  if (e.key.toLowerCase() === 'n') { e.preventDefault(); newNote(); }
});
let blankNote = null;
function newNote() { const it = saveNote('', ''); openItem(it); blankNote = it; }
$('#newNote').onclick = newNote;
$('#emptyNote').onclick = newNote;
$('#emptyPics').onclick = () => { const inp = el('input', { type: 'file', accept: 'image/*', multiple: true }); inp.onchange = async () => { for (const f of inp.files) await saveImage(f); }; inp.click(); };
$('#settingsBtn').onclick = openSettings;
$('#selectBtn').onclick = () => setSelectMode(!state.select);
$('#trashBtn').onclick = () => { state = { ...state, view: state.view === 'trash' ? 'all' : 'trash', tag: null, space: null, type: null, select: null }; render(); };
document.querySelectorAll('#nav button').forEach((b) => (b.onclick = () => { state = { ...state, view: b.dataset.view, tag: null, space: null, type: null, select: null, section: null, color: b.dataset.view === 'moodboard' ? state.color : state.color }; render(); }));
function syncSwatches() { document.querySelectorAll('#swatches i').forEach((s) => s.classList.toggle('on', s.dataset.c === state.color)); }
PALETTE.forEach((c) => { const i = el('i', { style: `background:${c}`, title: 'Search by color', onclick() { state.color = state.color === c ? null : c; syncSwatches(); render(); } }); i.dataset.c = c; $('#swatches').append(i); });
// Until you pick a theme yourself, the app follows the operating system's light or dark setting.
const themeMode = () => db.theme || (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
function applyTheme() { document.documentElement.dataset.theme = themeMode(); window.mind.setTheme(themeMode()); }
$('#themeBtn').onclick = () => { db.theme = themeMode() === 'dark' ? 'light' : 'dark'; applyTheme(); persist(); };
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => { if (!db.theme) applyTheme(); });

(async () => {
  // Start only once every script has been defined; the database can answer before later scripts finish loading.
  if (document.readyState === 'loading') await new Promise((r) => document.addEventListener('DOMContentLoaded', r));
  const saved = await window.mind.load(); if (saved) db = { ...db, ...saved, deleted: saved.deleted || {} };
  db.items.forEach((it) => { normalizeItem(it); if (!it.updated) it.updated = it.created; snap.set(it.id, sigOf(it)); });
  settings = await window.mind.getSettings();
  const cutoff = Date.now() - 30 * 864e5; // empty items that sat in Trash for 30 days
  db.items.filter((i) => i.trashed && i.trashed < cutoff).forEach(removeItem);
  ensureSections();
  applyTheme(); render(); syncNow(); checkCapsules(); enrichQueue();
  sortItems(db.items.filter((i) => !i.section)); // sort anything saved before sections existed
  detectTextAll(); detectQueue(); // colors, kinds and text for anything saved before detection existed
  setTimeout(() => sortSavedSongs(), 4000); // songs saved as videos move to Music (music.js)
  runJobs(); // work left over from last time (a page saved while offline, the app closed mid-fetch)
  setTimeout(queueVision, 20000); // pictures for a local vision model, if one is installed
  tagVideosByUrl(db.items.filter((i) => i.type === 'link' && !i.trashed)).then(() => persist());
  pdfQueue(); // finish reading any PDFs that were added but not yet processed
})();
