'use strict';
/* Track 5: search syntax in the app, search pills, collections from a search, the pinned dock, Rediscover, keyboard,
   and [[ link suggestions. Loaded last: it wraps search, matching and the list without changing their behaviour for
   plain words. */

/* ---------- search syntax (renderer/query.js) ---------- */
const _deepFoldCache = new WeakMap();
const deepRaw = (it) => { // every searchable text of an item, folded; cached until the item changes
  const c = _deepFoldCache.get(it); if (c && c.u === it.updated) return c.t;
  const t = Query.fold(`${it.title || ''} ${isSealed(it) ? '' : it.text || ''} ${it.url || ''} ${it.site || ''} ${(it.tags || []).join(' ')} ${it.summary || ''} ${it.ocr || ''} ${it.pdfText || ''} ${it.article || ''}`);
  _deepFoldCache.set(it, { u: it.updated, t }); return t;
};
// The ranked search keeps one query in its cache; words inside "||" are asked for item after item, so keep each word's
// matches here (cleared when the library changes).
// Fingerprinting the library walks every item, so it is checked at most every 200 ms, not once per item.
let _wordSets = { key: null, at: 0, m: new Map() };
const wordSet = (w) => {
  const now = performance.now();
  if (now - _wordSets.at > 200) { const key = _index().key; if (_wordSets.key !== key) _wordSets = { key, at: now, m: new Map() }; else _wordSets.at = now; }
  let s = _wordSets.m.get(w); if (!s) { s = new Set(searchScores(w).strict.keys()); _wordSets.m.set(w, s); if (_wordSets.m.size > 200) _wordSets.m.clear(); }
  return s;
};
const deepH = { colorMatches: (it, w) => colorMatches(it, w), wordMatch: (it, w) => wordSet(w).has(it.id), literal: (it, w) => deepRaw(it).includes(w) };
{
  const base = searchScores; searchScores = (q) => base(Query.parse(q).plain); // ranking uses only the plain words
  const baseMatch = matches;
  matches = function (it, q) {
    const a = Query.parse(q); if (!a.special) return baseMatch(it, q);
    if (!Query.filtersPass(it, a, deepH)) return false;
    if (!a.plain.trim()) return true;
    if (it.trashed) { // the ranked search leaves the Trash out, so there the words are matched as written
      const words = a.plain.match(/"[^"]*"|\S+/g).map((w) => w.replace(/"/g, '')).filter(Boolean);
      return words.every((w) => deepRaw(it).includes(w));
    }
    return baseMatch(it, q);
  };
  const baseHi = highlight; highlight = (root, q) => baseHi(root, Query.parse(q).plain.replace(/"/g, ''));
  const baseVisible = visible;
  visible = function () {
    const a = state.query ? Query.parse(state.query) : null, sp = state.space && db.spaces.find((s) => s.id === state.space);
    const manual = sp && ((sp.include || []).length || (sp.exclude || []).length);
    if (!(a && a.trash) && !manual) return baseVisible();
    const saved = { view: state.view, space: state.space };
    if (a && a.trash) state.view = 'trash'; // "trash" in a search looks in the Trash
    if (manual) state.space = null;
    try {
      let list = baseVisible();
      if (manual) { const inc = new Set(sp.include || []), exc = new Set(sp.exclude || []); list = list.filter((i) => !exc.has(i.id) && (inc.has(i.id) || matches(i, sp.rule))); }
      return list;
    } finally { Object.assign(state, saved); }
  };
}

/* ---------- search pills: Enter turns what you typed into a filter, and the next words narrow it ---------- */
state.chips = [];
const chipsBox = el('span', { id: 'chips' });
search.before(chipsBox);
const composeQuery = () => [...state.chips, search.value.trim()].filter(Boolean).join(' ');
function drawChips() {
  chipsBox.replaceChildren(...state.chips.map((c, i) => el('button', { className: 'qchip', title: 'Remove this filter',
    onclick: (e) => { e.stopPropagation(); state.chips.splice(i, 1); applySearch(); search.focus(); } }, c, el('i', {}, ' ×'))));
  search.placeholder = state.chips.length ? 'Narrow it down…' : 'Search…  ( / )';
  search.style.paddingLeft = state.chips.length ? `${Math.min(chipsBox.offsetWidth, search.offsetWidth * 0.6) + 24}px` : ''; // the pills sit inside the bar
}
function applySearch() { state.query = composeQuery(); drawChips(); render(); if (typeof scheduleSmart === 'function') scheduleSmart(state.query); }
search.oninput = applySearch;
search.onkeydown = (e) => {
  const v = search.value.trim();
  if (e.key === 'Enter' && isUrl(v)) { saveUrl(v); search.value = ''; applySearch(); return; }
  if (e.key === 'Enter' && v) { e.preventDefault(); state.chips.push(v); search.value = ''; applySearch(); return; }
  if (e.key === 'Backspace' && !search.value && state.chips.length) { e.preventDefault(); state.chips.pop(); applySearch(); return; }
  if (e.key === 'Escape' && (state.chips.length || search.value)) { e.preventDefault(); e.stopPropagation(); state.chips = []; search.value = ''; applySearch(); }
};

// "Save as collection": any search becomes a collection that keeps filling itself.
async function saveSearchAsCollection() {
  const rule = composeQuery(); if (!rule) return;
  const v = await ask('Save this search as a collection', [{ key: 'name', label: 'Name', value: state.chips[0] || rule.slice(0, 40) }], 'Save');
  if (!v || !v.name) return;
  const s = { id: uid(), name: v.name, rule, color: SPACE_COLORS[db.spaces.length % SPACE_COLORS.length] };
  db.spaces.push(s); persist(); toast(`Collection “${s.name}” saved`);
  state = { ...state, view: 'spaces', space: s.id, query: '', chips: [] }; search.value = ''; drawChips(); render();
}
// Hand-picked changes to a collection: keep an item in it, or keep one out, whatever the rule says.
function setInCollection(sp, it, on) {
  const inc = new Set(sp.include || []), exc = new Set(sp.exclude || []);
  if (on) { exc.delete(it.id); if (!matches(it, sp.rule)) inc.add(it.id); } else { inc.delete(it.id); exc.add(it.id); }
  sp.include = [...inc]; sp.exclude = [...exc]; persist();
}
const inCollection = (sp, it) => !(sp.exclude || []).includes(it.id) && ((sp.include || []).includes(it.id) || matches(it, sp.rule));
function collectionsEl(it) {
  if (!db.spaces.length || it.trashed) return null;
  return el('div', { className: 'drow colls' }, el('span', { className: 'meta' }, 'Collections'),
    el('span', { className: 'coll-list' }, db.spaces.map((sp) => {
      const on = inCollection(sp, it);
      return el('button', { className: `coll${on ? ' on' : ''}`, style: sp.color ? `--sc:${sp.color}` : '', title: on ? 'In this collection. Click to keep it out' : 'Click to add it',
        onclick() { setInCollection(sp, it, !inCollection(sp, it)); this.classList.toggle('on', inCollection(sp, it)); this.title = inCollection(sp, it) ? 'In this collection. Click to keep it out' : 'Click to add it'; } }, sp.name);
    })));
}

/* ---------- the pinned dock: what you are working on, under the search bar; drag to reorder, drop a card to pin it ---------- */
const pinnedList = () => live().filter((i) => i.pinned).sort((a, b) => (a.pinOrder ?? 1e9) - (b.pinOrder ?? 1e9) || b.created - a.created);
let dockOpen = localStorage.getItem('dock') !== 'closed';
function dockEl() {
  const items = pinnedList();
  const box = el('div', { id: 'dock', className: `${dockOpen ? '' : 'closed'}${items.length ? '' : ' none'}`.trim() });
  box.hidden = !live().length; // nothing saved yet, so nothing to pin
  const head = el('button', { className: 'dock-head', title: dockOpen ? 'Hide pinned' : 'Show pinned', onclick: () => { dockOpen = !dockOpen; localStorage.setItem('dock', dockOpen ? 'open' : 'closed'); render(); } },
    `★ Pinned${items.length ? ` · ${items.length}` : ''}`, el('i', {}, dockOpen ? ' ▾' : ' ▸'));
  box.append(head);
  if (!dockOpen) return box;
  const row = el('div', { className: 'dock-row' });
  if (!items.length) row.append(el('span', { className: 'meta' }, 'Drag a card here, or press ★ on it, to keep it at hand.'));
  items.forEach((it) => {
    const tile = el('button', { className: 'dock-item', draggable: true, title: it.title || it.text?.slice(0, 80) || 'Untitled', onclick: () => openItem(it) },
      it.image ? el('img', { src: it.image, alt: '', loading: 'lazy' }) : el('i', { style: it.color ? `background:${it.color}` : '' }),
      el('span', {}, (it.title || it.text || 'Untitled').slice(0, 40)));
    tile.ondragstart = (e) => { e.dataTransfer.setData('text/x-capsa-id', it.id); e.dataTransfer.effectAllowed = 'move'; };
    tile.ondragover = (e) => { e.preventDefault(); tile.classList.add('over'); };
    tile.ondragleave = () => tile.classList.remove('over');
    tile.ondrop = (e) => { e.preventDefault(); e.stopPropagation(); tile.classList.remove('over'); dropOnDock(e.dataTransfer.getData('text/x-capsa-id'), it.id); };
    row.append(tile);
  });
  box.ondragover = (e) => { if ([...e.dataTransfer.types].includes('text/x-capsa-id')) { e.preventDefault(); box.classList.add('drop'); } };
  box.ondragleave = (e) => { if (!box.contains(e.relatedTarget)) box.classList.remove('drop'); };
  box.ondrop = (e) => { box.classList.remove('drop'); const id = e.dataTransfer.getData('text/x-capsa-id'); if (id) { e.preventDefault(); dropOnDock(id, null); } };
  box.append(row);
  return box;
}
function dropOnDock(id, beforeId) { // pin (if needed) and place before another pinned item, or at the end
  const it = db.items.find((i) => i.id === id); if (!it) return;
  it.pinned = true;
  const order = pinnedList().filter((i) => i !== it), at = beforeId ? order.findIndex((i) => i.id === beforeId) : -1;
  order.splice(at < 0 ? order.length : at, 0, it);
  order.forEach((i, n) => { i.pinOrder = n; });
  persist(); render();
}

/* ---------- Rediscover: one forgotten thing at a time. ← forget (to Trash), → keep ---------- */
let deckItem = null;
function nextForgotten() {
  const pool = live().sort((a, b) => (a.seen || a.created) - (b.seen || b.created)).slice(0, 12);
  return pool.length ? pool[Math.floor(Math.random() * pool.length)] : null;
}
function renderDeck(grid) {
  const wrap = el('div', { className: 'serendipity deck' });
  if (!deckItem || deckItem.trashed) deckItem = nextForgotten();
  if (!deckItem) { wrap.append(el('p', {}, 'Nothing to rediscover yet.')); grid.append(wrap); return; }
  const it = deckItem, card = cardEl(it);
  card.onclick = () => openItem(it);
  wrap.append(el('p', { className: 'meta' }, `Saved ${new Date(it.created).toLocaleDateString()}. Still worth keeping?`), card,
    el('div', { className: 'row', style: 'justify-content:center' },
      el('button', { className: 'pill ghost', onclick: () => deckForget() }, '← Forget'),
      el('button', { className: 'pill', onclick: () => deckKeep() }, 'Keep →')),
    el('p', { className: 'meta' }, 'Use ← and → on your keyboard. Forgotten things go to the Trash for 30 days.'));
  grid.append(wrap);
}
function deckKeep() { if (!deckItem) return; deckItem.seen = Date.now(); deckItem.keep = (deckItem.keep || 0) + 1; dirty.add(deckItem.id); persist(); deckItem = null; render(); }
function deckForget() { if (!deckItem) return; const it = deckItem; trashItem(it); deckItem = null; render(); toast('Moved to Trash'); }

/* ---------- the list: pills bar, dock, Rediscover, "save as collection" ---------- */
{
  const base = render;
  render = function () {
    base();
    const f = $('#filters');
    if (state.query && state.view !== 'trash') f.append(el('button', { className: 'pill ghost save-coll', onclick: saveSearchAsCollection }, '＋ Save as collection'));
    document.getElementById('dock')?.remove();
    if (state.view === 'all' && !state.query && !state.color && !state.type) f.after(dockEl());
    if (!localStorage.getItem('rediscoverReady') && live().length >= 20) { localStorage.setItem('rediscoverReady', '1'); setTimeout(() => toast('Rediscover is ready: meet the things you saved and forgot'), 800); }
  };
}

/* ---------- keyboard ---------- */
let openNow = null;
{ const base = openItem; openItem = function (it) { openNow = it; return base(it); }; }
{ const base = closeModal; closeModal = function () { openNow = null; return base(); }; }
function openAdjacent(step) {
  const list = visible(), i = list.indexOf(openNow); if (i < 0) return;
  const next = list[i + step]; if (next) { morphId = null; openItem(next); }
}
addEventListener('keydown', (e) => {
  const typing = e.target.closest?.('input,textarea,[contenteditable="true"]'), ov = !$('#overlay').hidden, mod = e.ctrlKey || e.metaKey;
  if (mod && e.key === 'Enter' && ov && typing && openNow) { e.preventDefault(); closeModal(); toast('Saved'); return; } // Ctrl/⌘+Enter: done writing
  if (mod && e.shiftKey && e.key.toLowerCase() === 'f') { e.preventDefault(); const it = openNow && ['note', 'quote', 'capsule'].includes(openNow.type) ? openNow : saveNote('', ''); closeModal(); openFocusRoom(it); return; }
  if (typing) return;
  if (state.view === 'serendipity' && !ov) { if (e.key === 'ArrowLeft') { e.preventDefault(); deckForget(); } else if (e.key === 'ArrowRight') { e.preventDefault(); deckKeep(); } return; }
  if (ov && openNow && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) { e.preventDefault(); openAdjacent(e.key === 'ArrowRight' ? 1 : -1); return; }
  if (!ov && e.key === 'Enter' && (document.activeElement === document.body || !document.activeElement)) { e.preventDefault(); search.focus(); }
});

/* ---------- [[ link suggestions while writing ---------- */
let linkPop = null;
function closeLinkPop() { linkPop?.remove(); linkPop = null; }
function linkQuery(ta) { // the text after an unclosed "[[" right before the caret, or null
  const before = ta.value.slice(0, ta.selectionStart), at = before.lastIndexOf('[[');
  if (at < 0 || before.indexOf(']]', at) !== -1) return null;
  const q = before.slice(at + 2); return /\n/.test(q) || q.length > 80 ? null : { at, q };
}
function insertLink(ta, at, title) {
  const after = ta.value.slice(ta.selectionStart).replace(/^[^\]\n]*\]\]/, '');
  ta.value = `${ta.value.slice(0, at)}[[${title}]]${after}`;
  const pos = at + title.length + 4; ta.setSelectionRange(pos, pos); ta.dispatchEvent(new Event('input', { bubbles: true })); closeLinkPop();
}
document.addEventListener('input', (e) => {
  const ta = e.target; if (!(ta instanceof HTMLTextAreaElement) || !ta.closest('#overlay, #focusroom')) return;
  const m = linkQuery(ta); if (!m) return closeLinkPop();
  const q = Query.fold(m.q.trim()), self = openNow;
  const hits = live().filter((i) => i !== self && i.title && (!q || Query.fold(i.title).includes(q))).sort((a, b) => (Query.fold(a.title).startsWith(q) ? 0 : 1) - (Query.fold(b.title).startsWith(q) ? 0 : 1) || b.created - a.created).slice(0, 7);
  const exact = hits.some((h) => Query.fold(h.title) === q);
  closeLinkPop();
  const opts = hits.map((h) => ({ label: h.title, pick: () => insertLink(ta, m.at, h.title) }));
  if (m.q.trim() && !exact) opts.push({ label: `Create note “${m.q.trim()}”`, create: true, pick: () => { saveNote('', m.q.trim()); insertLink(ta, m.at, m.q.trim()); toast('Linked note created'); } });
  if (!opts.length) return;
  linkPop = el('div', { className: 'linkpop', role: 'listbox' }, opts.map((o, i) => el('div', { className: `lp${i === 0 ? ' on' : ''}${o.create ? ' new' : ''}`, role: 'option', onmousedown: (ev) => { ev.preventDefault(); o.pick(); } }, o.label)));
  linkPop._opts = opts; linkPop._i = 0; linkPop._ta = ta;
  const r = ta.getBoundingClientRect(); linkPop.style.left = `${r.left + 12}px`; linkPop.style.top = `${Math.min(innerHeight - 260, r.top + 40)}px`;
  document.body.append(linkPop);
});
document.addEventListener('keydown', (e) => {
  if (!linkPop || e.target !== linkPop._ta) return;
  const n = linkPop._opts.length, mv = (d) => { linkPop._i = (linkPop._i + d + n) % n; [...linkPop.children].forEach((c, i) => c.classList.toggle('on', i === linkPop._i)); };
  if (e.key === 'ArrowDown') { e.preventDefault(); mv(1); } else if (e.key === 'ArrowUp') { e.preventDefault(); mv(-1); }
  else if (e.key === 'Enter' || e.key === 'Tab') { e.preventDefault(); e.stopPropagation(); linkPop._opts[linkPop._i].pick(); }
  else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); closeLinkPop(); }
}, true);
document.addEventListener('focusout', (e) => { if (linkPop && e.target === linkPop._ta) setTimeout(closeLinkPop, 150); });
