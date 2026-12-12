'use strict';
// Scale and time-saving features: paging, bulk import, duplicate guard, tasks hub, daily note.
// Loaded after app.js and extras.js; shares their globals.

const fmtBytes = (n) => (n < 1024 ? `${n} B` : n < 1048576 ? `${(n / 1024).toFixed(1)} KB` : n < 1073741824 ? `${(n / 1048576).toFixed(1)} MB` : `${(n / 1073741824).toFixed(2)} GB`);

/* =====================================================================
   Paging: render a screenful at a time so any number of items stays fast
   ===================================================================== */
function paginate(list, grid) {
  const PAGE = 120, sentinel = $('#sentinel'); let shown = 0;
  const next = () => { list.slice(shown, shown + PAGE).forEach((it) => { try { grid.append(cardEl(it)); } catch (e) { console.warn('Skipped a damaged item', it && it.id, e); } }); shown += PAGE; if (state.query) highlight(grid, state.query); };
  next();
  if (shown >= list.length) return;
  // Two triggers, so loading never depends on just one of them: the browser's visibility observer and the scroll event.
  const nearEnd = () => sentinel.getBoundingClientRect().top < innerHeight + 900;
  const stop = () => { io.disconnect(); removeEventListener('scroll', fill); };
  const fill = () => { while (shown < list.length && nearEnd()) next(); if (shown >= list.length) stop(); };
  const io = new IntersectionObserver((entries) => { if (entries.some((e) => e.isIntersecting)) fill(); }, { rootMargin: '900px' });
  moreObs = { disconnect: stop };
  io.observe(sentinel); addEventListener('scroll', fill, { passive: true });
  fill();
}

/* =====================================================================
   Duplicate guard: the same link is only ever saved once
   ===================================================================== */
function normUrl(u) {
  try {
    const x = new URL(u); x.hash = '';
    ['utm_source', 'utm_medium', 'utm_campaign', 'utm_term', 'utm_content', 'fbclid', 'gclid', 'ref'].forEach((k) => x.searchParams.delete(k));
    const q = x.searchParams.toString();
    return x.hostname.replace(/^www\./, '').toLowerCase() + x.pathname.replace(/\/+$/, '') + (q ? `?${q}` : '');
  } catch { return String(u); }
}
const nuCache = new WeakMap();
const itemNu = (it) => { let v = nuCache.get(it); if (v === undefined) { v = normUrl(it.url || ''); nuCache.set(it, v); } return v; };
function findByUrl(url) { const k = normUrl(url); return db.items.find((i) => i.url && i.type === 'link' && itemNu(i) === k); }

// Keeps the oldest copy of each link, merges tags and pins into it, and moves the rest to Trash (recoverable).
function cleanDuplicates() {
  const groups = new Map();
  live().filter((i) => i.type === 'link' && i.url).forEach((i) => { const k = itemNu(i); if (!groups.has(k)) groups.set(k, []); groups.get(k).push(i); });
  let removed = 0;
  groups.forEach((g) => {
    if (g.length < 2) return;
    g.sort((a, b) => a.created - b.created); const keep = g[0];
    g.slice(1).forEach((d) => { keep.tags = [...new Set([...(keep.tags || []), ...(d.tags || [])])]; keep.pinned = keep.pinned || d.pinned; trashItem(d); removed++; });
  });
  persist(); render(); return removed;
}

/* =====================================================================
   Bulk import (bookmarks, notes, images) + background enrichment
   ===================================================================== */
const setStatus = (t) => { const s = $('#status'); s.textContent = t; s.hidden = !t; };

async function runImport(mode) {
  const r = await window.mind.importPick(mode);
  if (r) await applyImport(r);
}
async function applyImport(r) {
  const have = new Set(db.items.filter((i) => i.url).map(itemNu));
  let notes = 0, images = 0, links = 0, skipped = 0, pdfs = 0;
  setStatus('Importing…');
  r.notes.forEach((f) => { saveNote(f.text, f.title, 'note', { created: f.created }); notes++; });
  (r.pdfs || []).forEach((f) => { addPdfItem(f, { quiet: true, created: f.created }); pdfs++; });
  for (let i = 0; i < r.images.length; i += 8) {
    await Promise.all(r.images.slice(i, i + 8).map(async (f) => {
      const color = await dominantColor(f.image);
      db.items.push(withSection({ id: uid(), type: 'image', title: f.title, image: f.image, color, tags: ['image'], created: f.created, pinned: false, text: '' })); images++;
    }));
    setStatus(`Importing images… ${Math.min(i + 8, r.images.length)} / ${r.images.length}`);
  }
  for (const b of r.bookmarks) {
    const k = normUrl(b.url); if (have.has(k)) { skipped++; continue; } have.add(k);
    let host = ''; try { host = new URL(b.url).hostname.replace(/^www\./, ''); } catch { /* keep empty */ }
    db.items.push(withSection({ id: uid(), type: 'link', url: b.url, title: b.title || b.url, text: '', site: host, color: null, pinned: false, pending: true,
      tags: [...new Set(['link', host.split('.')[0], ...b.folders.slice(-2).map((s) => s.toLowerCase())].filter(Boolean))], created: b.created }));
    links++;
  }
  db.items.sort((a, b) => b.created - a.created);
  persist(); setStatus(''); render();
  toast([notes && `${notes} notes`, pdfs && `${pdfs} PDFs`, images && `${images} images`, links && `${links} links`].filter(Boolean).join(', ') + ' imported' + [skipped && `${skipped} duplicates skipped`, (r.skipped || []).length && `${r.skipped.length} file${r.skipped.length === 1 ? '' : 's'} too large to import`].filter(Boolean).map((x, i, a) => (i === 0 ? ' (' : '') + x + (i === a.length - 1 ? ')' : ', ')).join(''));
  enrichQueue(); detectQueue();
  tagVideosByUrl(db.items.filter((i) => i.type === 'link' && !i.trashed)).then(() => { persist(); render(); });
}

// Fills in thumbnails, summaries and tags for imported links a few at a time. Resumes on next launch if interrupted.
let enriching = false;
async function enrichPending(it) {
  const m = await window.mind.fetchPage(it.url);
  delete it.pending;
  if (m.ok) {
    if (!it.title || it.title === it.url) it.title = m.title || it.title;
    it.text = m.description || ''; it.image = m.image; it.site = m.site || it.site; it.article = m.article;
    it.summary = summarize(m.article || m.description);
    it.tags = [...new Set([...(it.tags || []), m.product ? 'product' : null, ...keywords(`${m.title} ${m.description}`, 3)].filter(Boolean))];
    if (m.image) it.color = await dominantColor(m.image);
  }
}
async function enrichQueue() {
  if (enriching) return; enriching = true;
  try {
    let round = 0;
    for (;;) {
      const todo = db.items.filter((i) => i.pending && !i.trashed), batch = todo.slice(0, 3);
      if (!batch.length) break;
      setStatus(`Enriching ${todo.length} link${todo.length === 1 ? '' : 's'}…`);
      await Promise.all(batch.map((it) => enrichPending(it).catch(() => delete it.pending)));
      batch.forEach(autoSection); persist(); if (++round % 6 === 0 && $('#overlay').hidden) render();
    }
  } finally { enriching = false; setStatus(''); if ($('#overlay').hidden) render(); }
}

/* =====================================================================
   Tasks hub: every "- [ ]" checkbox from every note, in one list
   ===================================================================== */
const TASK_RE = /^\s*[-*] \[( |x|X)\] (.*)$/;
const textual = (i) => (i.type === 'note' || i.type === 'quote' || i.type === 'capsule') && !isSealed(i) && i.text;
function collectTasks() {
  const out = [];
  live().filter(textual).forEach((it) => it.text.split('\n').forEach((ln, idx) => { const m = TASK_RE.exec(ln); if (m) out.push({ it, idx, done: m[1] !== ' ', text: m[2] }); }));
  return out;
}
function setTask(t, done) {
  const lines = t.it.text.split('\n'); lines[t.idx] = lines[t.idx].replace(/\[( |x|X)\]/, done ? '[x]' : '[ ]');
  t.it.text = lines.join('\n'); retag(t.it); persist();
}
function addTask(text) {
  let n = live().find((i) => i.type === 'note' && i.title === 'Tasks');
  if (!n) n = saveNote('', 'Tasks');
  n.text = `${n.text ? n.text.replace(/\s*$/, '\n') : ''}- [ ] ${text}`; retag(n); persist();
}
let showDoneTasks = false;
function renderTasks(grid) {
  grid.style.columns = '1';
  const wrap = el('div', { className: 'tasks' }); grid.append(wrap);
  const all = collectTasks(), open = all.filter((t) => !t.done), done = all.length - open.length;
  const input = el('input', { className: 'task-in', placeholder: 'Add a task and press Enter…' });
  input.onkeydown = (e) => { if (e.key === 'Enter' && input.value.trim()) { addTask(input.value.trim()); render(); $('.task-in')?.focus(); } };
  wrap.append(el('div', { className: 'task-head' }, el('h2', {}, `${open.length} open task${open.length === 1 ? '' : 's'}`),
    el('button', { className: 'pill ghost', onclick: () => { showDoneTasks = !showDoneTasks; render(); } }, showDoneTasks ? 'Hide done' : `Show ${done} done`)), input);
  const groups = new Map();
  (showDoneTasks ? all : open).forEach((t) => { if (!groups.has(t.it)) groups.set(t.it, []); groups.get(t.it).push(t); });
  groups.forEach((list, it) => wrap.append(el('div', { className: 'task-group' },
    el('h4', { onclick: () => openItem(it) }, it.title || 'Untitled'),
    ...list.map((t) => { const cb = el('input', { type: 'checkbox', checked: t.done }); cb.onchange = () => { setTask(t, cb.checked); render(); }; return el('label', { className: `task${t.done ? ' done' : ''}` }, cb, el('span', {}, t.text)); }))));
  if (!groups.size) wrap.append(el('p', { className: 'meta', style: 'font-size:22px' }, 'Nothing to do. Write "- [ ] something" in any note, or add a task above.'));
  setTimeout(() => input.focus(), 30);
}

/* =====================================================================
   Today's note: one keystroke (Ctrl+D) to a fresh daily page
   ===================================================================== */
function dailyNote() {
  const title = new Date().toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' });
  let it = live().find((i) => i.type === 'note' && i.title === title);
  if (!it) it = saveNote('## Today\n- [ ] \n\n## Notes\n\n## Worth remembering\n', title, 'note', { manualTags: ['daily'] });
  render(); openItem(it);
}
