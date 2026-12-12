/* ---------- seven more everyday tools ----------
   1 Your own note on any card   2 Archive   3 Reading list   4 Tag manager
   5 Find similar                6 Reminders  7 Sort and card size
   Everything is stored with the item itself, so it saves, syncs and exports like the rest. */

const NOTE_TYPES = ['note', 'quote', 'capsule'];
const when = (t) => new Date(t).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
const readMinutes = (it) => it.readMin || Math.max(1, Math.round(String(it.article || it.text || it.pdfText || '').length / 1100));
const touch = () => { persist(); };

/* ---------- 6 reminders: "tomorrow 9am", "friday 3pm", "in 2 hours", "dec 3", "2026-12-01 18:00" ---------- */
const DAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
function parseWhen(input) {
  const s = String(input || '').toLowerCase().trim();
  if (!s) return null;
  const now = new Date();
  let m = s.match(/^in\s+(\d+)\s*(minute|min|hour|hr|day|week|month)s?$/);
  if (m) {
    const n = +m[1], d = new Date(now);
    if (!(n > 0)) return null; // "in 0 minutes" is now, not a reminder
    if (/^min/.test(m[2])) d.setMinutes(d.getMinutes() + n); else if (/^h/.test(m[2])) d.setHours(d.getHours() + n);
    else if (m[2] === 'day') d.setDate(d.getDate() + n); else if (m[2] === 'week') d.setDate(d.getDate() + 7 * n); else d.setMonth(d.getMonth() + n);
    return d.getTime();
  }
  let h = null, mi = 0;
  const tm = s.match(/\b(\d{1,2})(?::(\d{2}))?\s*(am|pm)\b/) || s.match(/\b(\d{1,2}):(\d{2})\b/);
  if (tm) {
    h = +tm[1]; mi = +(tm[2] || 0);
    if (tm[3] && (h < 1 || h > 12)) return null; // "13pm" and "0am" are not times
    if (tm[3] === 'pm' && h < 12) h += 12; if (tm[3] === 'am' && h === 12) h = 0;
    if (h > 23 || mi > 59) return null;
  }
  if (h === null) { // words for a time of day: "tomorrow noon", "friday evening", "end of day"
    const w = s.match(/\b(noon|midday|midnight|eod|end of (?:the )?day|morning|afternoon|evening)\b/);
    if (w) h = /^(noon|midday)$/.test(w[1]) ? 12 : w[1] === 'midnight' ? 0 : /^(eod|end)/.test(w[1]) ? 17 : w[1] === 'morning' ? 9 : w[1] === 'afternoon' ? 15 : 19;
  }
  const d = new Date(now); d.setSeconds(0, 0);
  const iso = s.match(/(\d{4})-(\d{2})-(\d{2})/);
  const MON3 = MONTHS.map((x) => x.slice(0, 3)).join('|');
  let md = s.match(new RegExp(`\\b(${MON3})[a-z]*\\.?\\s+(\\d{1,2})(?:st|nd|rd|th)?\\b`));
  if (!md) { const dm = s.match(new RegExp(`\\b(\\d{1,2})(?:st|nd|rd|th)?\\s+(?:of\\s+)?(${MON3})[a-z]*\\b`)); if (dm) md = [dm[0], dm[2], dm[1]]; }
  if (!md) { // 12/25 reads as month/day, 25/12 as day/month
    const sl = s.match(/\b(\d{1,2})\/(\d{1,2})\b/);
    if (sl) { let a = +sl[1], b = +sl[2]; if (a > 12) [a, b] = [b, a]; if (a >= 1 && a <= 12 && b >= 1 && b <= 31) md = [sl[0], MONTHS[a - 1].slice(0, 3), String(b)]; else return null; }
  }
  let dateSet = true;
  if (iso) { d.setFullYear(+iso[1], +iso[2] - 1, +iso[3]); if (d.getMonth() !== +iso[2] - 1 || d.getDate() !== +iso[3]) return null; } // 2026-02-30 is not a date
  else if (md) {
    const mo = MONTHS.findIndex((x) => x.startsWith(md[1])), day = +md[2];
    d.setMonth(mo, day); if (d.getMonth() !== mo) return null; // "feb 30" would roll over into March
    if (d < now) { d.setFullYear(d.getFullYear() + 1); if (d.getMonth() !== mo) return null; }
  }
  else if (/\btomorrow\b/.test(s)) d.setDate(d.getDate() + 1);
  else if (/\bnext week\b/.test(s)) d.setDate(d.getDate() + 7);
  else if (/\b(today|tonight)\b/.test(s)) { if (/tonight/.test(s) && h === null) h = 20; }
  else {
    const wd = DAYS.findIndex((x) => new RegExp(`\\b${x.slice(0, 3)}[a-z]*\\b`).test(s));
    if (wd >= 0) d.setDate(d.getDate() + (((wd - d.getDay() + 7) % 7) || 7)); else dateSet = false;
  }
  if (!dateSet && h === null) return null;
  if (h === null) h = 9;
  d.setHours(h, mi, 0, 0);
  if (d.getTime() <= now.getTime()) { if (!dateSet) d.setDate(d.getDate() + 1); else return null; } // a bare time like "5pm" means the next 5pm
  return d.getTime();
}
function checkReminders() {
  if (!db || !db.items) return;
  const due = db.items.filter((i) => i.remindAt && !i.reminded && !i.trashed && !isSealed(i) && i.remindAt <= Date.now()); // a sealed capsule stays quiet until it opens
  if (!due.length) return;
  due.forEach((it) => {
    it.reminded = true;
    const title = it.title || it.text?.slice(0, 60) || 'A saved item';
    toast(`⏰ ${title}`);
    try { const n = new Notification('Capsa reminder', { body: title }); n.onclick = () => { window.focus(); openItem(it); }; } catch { /* notifications unavailable: the in-app toast still shows */ }
  });
  persist(); render();
}
setTimeout(checkReminders, 4000); setInterval(checkReminders, 30000);

/* ---------- 4 tag manager: rename, merge or delete a tag everywhere ---------- */
const _retagBase = retag;
retag = function (it) { // a renamed or deleted tag must not come back when a note re-tags itself
  _retagBase(it);
  if (it.tagMap) {
    const fix = (t) => { for (let i = 0; i < 6 && t in it.tagMap; i++) t = it.tagMap[t]; return t; };
    it.tags = [...new Set((it.tags || []).map(fix).filter(Boolean))];
  }
};
function tagCounts() { const c = new Map(); live().forEach((i) => (i.tags || []).forEach((t) => c.set(t, (c.get(t) || 0) + 1))); return c; }
function changeTag(oldName, newName) {
  let n = 0;
  const map = (arr) => [...new Set((arr || []).map((t) => (t === oldName ? newName : t)).filter(Boolean))];
  db.items.forEach((it) => {
    if (!(it.tags || []).includes(oldName) && !(it.manualTags || []).includes(oldName)) return;
    it.tags = map(it.tags); if (it.manualTags) it.manualTags = map(it.manualTags);
    const tm = (it.tagMap ||= {});
    delete tm[newName]; // the new name is a real tag again, so it must not be re-mapped
    Object.keys(tm).forEach((k) => { if (tm[k] === oldName) tm[k] = newName; });
    tm[oldName] = newName; n++;
  });
  if (n) { if (state.tag === oldName) state.tag = newName || null; persist(); }
  return n;
}
function openTagManager() {
  const q = el('input', { className: 'field', placeholder: 'Filter tags…', style: 'width:100%' });
  const list = el('div', { className: 'tm-list' });
  const paint = () => {
    const rows = [...tagCounts()].filter(([t]) => t.includes(q.value.trim().toLowerCase())).sort((a, b) => b[1] - a[1]).slice(0, 300);
    list.replaceChildren(...(rows.length ? rows.map(([t, n]) => {
      const del = el('button', { className: 'pill ghost' }, 'Delete');
      del.onclick = () => { if (del.dataset.sure) { const c = changeTag(t, ''); toast(`Removed “${t}” from ${c} item${c === 1 ? '' : 's'}`); paint(); } else { del.dataset.sure = '1'; del.textContent = 'Sure?'; setTimeout(() => { delete del.dataset.sure; del.textContent = 'Delete'; }, 3000); } };
      return el('div', { className: 'tm-row' }, el('span', { className: 'tm-name' }, t), el('small', {}, `${n}`),
        el('button', { className: 'pill ghost', onclick: async () => {
          const v = await ask(`Rename “${t}”`, [{ key: 'n', label: 'New name', value: t, hint: 'Type the name of another tag to merge the two.' }], 'Rename');
          const nn = v && v.n ? v.n.toLowerCase().trim() : '';
          if (nn && nn !== t) { const merged = tagCounts().has(nn), c = changeTag(t, nn); toast(merged ? `Merged into “${nn}” (${c} items)` : `Renamed (${c} items)`); }
          openTagManager();
        } }, 'Rename / merge'), del);
    }) : [el('p', { className: 'meta' }, 'No tags yet.')]));
  };
  q.oninput = paint; paint();
  openOverlay(el('div', { className: 'modal focus settings' }, el('div', { className: 'side' }, el('h2', {}, 'Manage tags'),
    el('p', { className: 'meta' }, 'Rename a tag, merge two into one, or remove it from everything.'), q, list,
    el('div', { className: 'row' }, el('button', { className: 'pill', onclick: closeModal }, 'Done')))));
  setTimeout(() => q.focus(), 30);
}

/* ---------- 1, 2, 3, 5, 6 the panel under every item ---------- */
const _openItemBase = openItem;
openItem = function (it) {
  _openItemBase(it);
  if (it.trashed || isSealed(it)) return;
  const side = document.querySelector('#overlay .side'); if (!side) return;
  it.seen = Date.now(); dirty.add(it.id); persist(); // remembers when you last opened it (for "Recently opened")
  const editable = NOTE_TYPES.includes(it.type), box = el('div', { className: 'pm-box' });
  if (!editable) {
    const memo = el('textarea', { className: 'field pm-memo', placeholder: 'Add your own note about this…', rows: 2, value: it.memo || '', style: 'width:100%' });
    memo.oninput = () => { it.memo = memo.value; if (!it.memo.trim()) delete it.memo; touch(); };
    box.append(memo);
  }
  const row = el('div', { className: 'row pm-row' });
  const later = el('button', { className: 'pill ghost' });
  const paintLater = () => { later.textContent = !it.later ? '📖 Read later' : it.readDone ? '✓ Read · remove' : '📖 In reading list · mark read'; };
  later.onclick = () => { if (!it.later) it.later = Date.now(); else if (!it.readDone) it.readDone = Date.now(); else { delete it.later; delete it.readDone; } touch(); paintLater(); };
  paintLater();
  const remind = el('button', { className: 'pill ghost' });
  const paintRemind = () => { remind.textContent = it.remindAt ? `⏰ ${when(it.remindAt)} · clear` : '⏰ Remind me'; };
  remind.onclick = async () => {
    if (it.remindAt) { delete it.remindAt; delete it.reminded; touch(); paintRemind(); return; }
    const v = await ask('Remind me about this', [{ key: 'w', label: 'When?', hint: 'Try: tomorrow 9am · friday 3pm · in 2 hours · dec 3 · 2026-12-01 18:00' }], 'Set reminder');
    if (v && v.w) { const t = parseWhen(v.w); if (t) { it.remindAt = t; delete it.reminded; touch(); toast(`Reminder set for ${when(t)}`); } else toast('Could not read that time. Try “tomorrow 9am”.'); }
    openItem(it);
  };
  paintRemind();
  const arch = el('button', { className: 'pill ghost', onclick: () => { if (it.archived) delete it.archived; else it.archived = Date.now(); touch(); closeModal(); toast(it.archived ? 'Archived' : 'Back in your mind'); } }, it.archived ? 'Unarchive' : 'Archive');
  const sim = el('button', { className: 'pill ghost', onclick: () => { state = { ...state, view: 'similar', similarId: it.id, tag: null, space: null, type: null, select: null, query: '' }; const s = $('#search'); if (s) s.value = ''; closeModal(); } }, '≈ Find similar');
  row.append(later, remind, sim, arch); box.append(row);
  side.insertBefore(box, side.lastElementChild);
};

/* what shows on a card: your note, reading time, reminder */
const _cardBase = cardEl;
cardEl = function (it) {
  const c = _cardBase(it), pad = c.querySelector('.pad'); if (!pad) return c;
  if (it.memo) pad.append(el('div', { className: 'memo-line' }, `✎ ${it.memo.slice(0, 140)}`));
  const chips = [];
  if (it.later) chips.push(it.readDone ? '✓ read' : `📖 ${readMinutes(it)} min`);
  if (it.remindAt) chips.push(`⏰ ${when(it.remindAt)}`);
  if (it.archived) chips.push('archived');
  if (chips.length) pad.append(el('div', { className: 'tags pm-chips' }, chips.map((t) => el('span', {}, t))));
  return c;
};

/* ---------- which items each view shows, and in what order ---------- */
const SORTS = {
  old: (a, b) => a.created - b.created,
  az: (a, b) => String(a.title || a.text || '').localeCompare(String(b.title || b.text || ''), undefined, { sensitivity: 'base' }),
  opened: (a, b) => (b.seen || b.created) - (a.seen || a.created),
};
try { state.sort = localStorage.getItem('sort') || 'new'; state.size = localStorage.getItem('size') || 'm'; } catch { state.sort = 'new'; state.size = 'm'; }
const _visibleSearch = visible;
visible = function () {
  const v = state.view, find = (list) => (state.query ? list.filter((i) => matches(i, state.query)) : list);
  if (v === 'archive') return find(liveAll().filter((i) => i.archived)).sort((a, b) => b.archived - a.archived);
  if (v === 'later') {
    const f = state.laterFilter, list = find(live().filter((i) => i.later && !i.archived && (f === 'done' ? i.readDone : f === 'unread' ? !i.readDone : true)));
    return list.sort((a, b) => (a.readDone ? 1 : 0) - (b.readDone ? 1 : 0) || (b.later - a.later));
  }
  if (v === 'reminders') return find(live().filter((i) => i.remindAt && !i.archived)).sort((a, b) => a.remindAt - b.remindAt);
  if (v === 'similar') {
    const src = liveAll().find((i) => i.id === state.similarId); if (!src) return [];
    const seen = new Set([src.id]), out = [];
    const add = (o) => { if (o && !seen.has(o.id) && !o.archived) { seen.add(o.id); out.push(o); } };
    if (typeof similarTo === 'function') similarTo(src).forEach(add); // pictures that look alike first
    similarItems(src, 60).forEach(({ o }) => add(o));
    return out;
  }
  let list = _visibleSearch();
  if (v !== 'trash') list = list.filter((i) => !i.archived);
  const cmp = SORTS[state.sort];
  if (cmp && !state.query && !state.color && v !== 'moodboard') list = list.slice().sort(cmp);
  return list;
};

/* ---------- bars and controls ---------- */
const _renderBase = render;
render = function () {
  _renderBase();
  const v = state.view, f = $('#filters'), grid = $('#grid');
  if (!f || !grid) return;
  const note = (t) => f.append(el('span', { className: 'meta', style: 'align-self:center' }, t));
  const back = () => el('button', { className: 'pill ghost', onclick: () => { state = { ...state, view: 'all' }; render(); } }, '← Everything');
  if (v === 'archive') { f.append(back()); note('Archived items are hidden from Everything and search. Open one and press Unarchive to bring it back.'); }
  if (v === 'reminders') { f.append(back()); note('Items with a reminder, soonest first.'); }
  if (v === 'similar') {
    const src = liveAll().find((i) => i.id === state.similarId);
    f.append(back()); note(src ? `Similar to “${(src.title || src.text || src.type).slice(0, 50)}”` : 'That item is gone.');
  }
  if (v === 'later') {
    f.append(back());
    const all = live().filter((i) => i.later && !i.archived), left = all.filter((i) => !i.readDone);
    [['all', 'All'], ['unread', 'Unread'], ['done', 'Read']].forEach(([k, label]) => f.append(el('span', { className: `chip${(state.laterFilter || 'all') === k ? ' on' : ''}`, onclick: () => { state.laterFilter = k === 'all' ? null : k; render(); } }, label)));
    note(`${left.length} to read · about ${left.reduce((a, i) => a + readMinutes(i), 0)} min`);
  }
  if (!['all', 'sections', 'tags', 'spaces', 'later', 'archive', 'similar'].includes(v) || (v === 'sections' && !state.section)) return;
  if (grid.style.columns === '1') return;
  const sel = (opts, cur, key) => el('select', { className: 'field mini', onchange() { state[key] = this.value; try { localStorage.setItem(key, this.value); } catch { /* storage unavailable */ } render(); } },
    opts.map(([k, label]) => el('option', { value: k, selected: k === cur }, label)));
  f.append(el('span', { className: 'viewopts' },
    sel([['new', 'Newest'], ['old', 'Oldest'], ['az', 'A to Z'], ['opened', 'Recently opened']], state.sort, 'sort'),
    sel([['s', 'Small cards'], ['m', 'Medium cards'], ['l', 'Large cards']], state.size, 'size')));
  grid.style.columns = { s: '7 170px', m: '', l: '4 330px' }[state.size] || '';
  if (!grid.children.length && ['archive', 'later', 'similar'].includes(v)) grid.append(el('p', { className: 'meta', style: 'padding:20px' }, v === 'later' ? 'Nothing in your reading list. Open any item and press “Read later”.' : v === 'archive' ? 'Nothing archived.' : 'No similar items found.'));
};

/* archive and reading list for a whole selection */
const _renderBulkBase = renderBulk;
renderBulk = function () {
  _renderBulkBase();
  const bar = $('#bulk'); if (!bar || state.view === 'trash' || !state.select) return;
  const done = bar.lastElementChild, picked = () => db.items.filter((i) => state.select.has(i.id));
  const mk = (t, fn) => el('button', { onclick: fn }, t);
  bar.insertBefore(mk(state.view === 'archive' ? 'Unarchive' : 'Archive', () => { const un = state.view === 'archive'; picked().forEach((i) => (un ? delete i.archived : (i.archived = Date.now()))); persist(); state.select.clear(); render(); toast(un ? 'Unarchived' : 'Archived'); }), done);
  bar.insertBefore(mk('📖 Read later', () => { picked().forEach((i) => { if (!i.later) i.later = Date.now(); }); persist(); state.select.clear(); render(); toast('Added to your reading list'); }), done);
};
