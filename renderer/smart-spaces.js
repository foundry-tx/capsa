/* =====================================================================
   Collections that fill themselves by meaning, suggested collections, and "looks like" matches.
   Built on the picture and note vectors that smart.js learns (CLIP and MiniLM, running on this computer).

   1. A collection's rule ("puppy", "brutalist buildings") also gathers items by meaning, and keeps filling as you save things.
   2. "Suggest collections" finds themes in your own library: groups of pictures that look alike (named with CLIP, which picks the
      closest of ~150 everyday subjects) and groups of notes about the same thing (named from their most telling words).
   3. Related items blend meaning and appearance, not only shared words.
   Nothing here changes your items; collections only ever point at them.
   ===================================================================== */

/* ---------- 1. collections fill by meaning ---------- */
const ruleHits = new Map();   // rule text -> { sig, map, range }
const _ruleAsked = new Set();
let _rulesBusy = false, _rulesTimer = 0;
const ruleQuery = (rule) => { const r = dateRange(String(rule || '')); return { q: r.rest.trim(), range: r.range }; };
const learnedSig = () => `${db.items.reduce((n, i) => n + (vecOk(i) ? 1 : 0), 0)}:${db.items.length}`;

async function refreshRules() {
  if (_rulesBusy || !smartEnabled() || aiBroken['worker.js']) return;
  _rulesBusy = true;
  try {
    const sig = learnedSig(); let changed = false;
    for (const sp of db.spaces) {
      const { q, range } = ruleQuery(sp.rule);
      if (q.length < 2 || String(sp.rule).includes('"')) { ruleHits.delete(sp.rule); continue; } // "quoted words" and pure date rules stay exact
      const have = ruleHits.get(sp.rule); if (have && have.sig === sig) continue;
      if (!db.items.some((it) => !it.trashed && vecOk(it))) continue; // nothing learned yet
      ruleHits.set(sp.rule, { sig, map: await smartMatch(q), range }); changed = true;
    }
    if (changed && state.view === 'spaces') render();
  } catch { /* the collection still works with keywords alone */ } finally { _rulesBusy = false; }
}
const askRules = () => { clearTimeout(_rulesTimer); _rulesTimer = setTimeout(refreshRules, 250); };

const _matchesRules = matches;
matches = function (it, q) {
  if (_matchesRules(it, q)) return true;
  const h = ruleHits.get(q);
  if (h) return h.map.has(it.id) && !(h.range && !(it.created >= h.range[0] && it.created < h.range[1])); // a date in the rule still limits it
  if (smartEnabled() && !_ruleAsked.has(q) && db.spaces.some((s) => s.rule === q)) { _ruleAsked.add(q); askRules(); }
  return false;
};
{ const _sq = smartQueue; smartQueue = async function () { try { await _sq(); } finally { askRules(); } }; } // new items were learned: refill collections
{ const _ns = newSpace; newSpace = async function () { const before = db.spaces.length; await _ns(); if (db.spaces.length > before) { _ruleAsked.clear(); askRules(); } }; }
setTimeout(askRules, 6000);

/* ---------- 2. suggested collections ---------- */
const SUBJECTS = ['architecture', 'interior design', 'furniture', 'building', 'city street', 'skyscraper', 'bridge', 'landscape', 'mountains', 'beach', 'ocean', 'forest', 'flowers', 'garden', 'sunset', 'sky', 'snow', 'desert', 'waterfall',
  'animals', 'dog', 'cat', 'bird', 'horse', 'fish', 'insects', 'wildlife', 'portrait', 'people', 'crowd', 'child', 'wedding', 'fashion', 'clothing', 'shoes', 'jewelry', 'makeup', 'food', 'dessert', 'coffee', 'drinks', 'cooking',
  'restaurant', 'fruit', 'vegetables', 'car', 'motorcycle', 'bicycle', 'airplane', 'train', 'boat', 'space', 'planet', 'robot', 'technology', 'computer', 'phone', 'gadget', 'user interface', 'website design', 'app screenshot',
  'dashboard', 'chart', 'infographic', 'diagram', 'map', 'typography', 'logo', 'poster', 'packaging', 'book cover', 'magazine', 'illustration', 'painting', 'drawing', 'sketch', 'cartoon', 'anime', 'comic', '3d render', 'pixel art',
  'abstract art', 'pattern', 'texture', 'gradient', 'minimal design', 'black and white photography', 'film still', 'album cover', 'concert', 'musical instrument', 'sports', 'football', 'gym', 'yoga', 'travel', 'hotel', 'tools',
  'woodworking', 'pottery', 'sculpture', 'museum', 'vintage', 'retro', 'medieval', 'temple', 'church', 'handwriting', 'document', 'receipt', 'code', 'screenshot', 'meme', 'whiteboard', 'product', 'shopping', 'toy', 'video game',
  'board game', 'sushi', 'japanese food', 'pizza', 'burger', 'salad', 'camera', 'headphones', 'watch', 'sneakers', 'science', 'medicine', 'plant', 'tree', 'rain', 'night city', 'neon', 'cyberpunk', 'fantasy', 'horror'];
let _concepts = null;
const conceptVecs = () => _concepts ??= aiCall('worker.js', 'picText', SUBJECTS.map((s) => `a photo of ${s}`)).catch((e) => { _concepts = null; throw e; });
const cap = (w) => w.charAt(0).toUpperCase() + w.slice(1);

function distinctiveWords(members) { // the words that most of the group share and the rest of the library does not
  const idx = _index(), count = new Map();
  for (const it of members) {
    const seen = new Set();
    for (const w of _tok(`${it.title || ''} ${(it.tags || []).filter((t) => !KINDS.includes(t)).join(' ')} ${it.summary || ''} ${String(it.text || '').slice(0, 600)}`)) { if (STOP.has(w) || w.length < 3 || seen.has(w)) continue; seen.add(w); count.set(w, (count.get(w) || 0) + 1); }
  }
  const need = Math.max(2, Math.ceil(members.length * 0.25));
  return [...count].filter(([, c]) => c >= need)
    .map(([w, c]) => [w, (c / members.length) * Math.log(1 + idx.n / (idx.df.get(_stem(w)) || 1))]).sort((a, b) => b[1] - a[1]).slice(0, 2).map((x) => x[0]);
}
async function findThemes() {
  const themes = [];
  const imgs = live().filter((i) => i.type === 'image' && decodedVec(i)?.c).slice(0, 3000);
  if (imgs.length >= 4) {
    const groups = SmartCore.cluster(imgs.map((i) => decodedVec(i).c), { thr: 0.86, minSize: 4 }) // SigLIP: near-identical shots 0.94+, different photos up to ~0.8;
    if (groups.length) {
      const nv = await conceptVecs();
      for (const g of groups.slice(0, 14)) {
        const lab = SmartCore.nearestNames(g.centroid, nv, SUBJECTS, 1, 0.04)[0]; if (!lab) continue;
        themes.push({ kind: 'pictures', name: cap(lab[0]), rule: lab[0], items: g.ids.map((i) => imgs[i]) });
      }
    }
  }
  const txt = live().filter((i) => i.type !== 'image' && decodedVec(i)?.t).slice(0, 3000);
  if (txt.length >= 4) {
    for (const g of SmartCore.cluster(txt.map((i) => decodedVec(i).t), { thr: 0.25, minSize: 4 }).slice(0, 14)) {
      const members = g.ids.map((i) => txt[i]), words = distinctiveWords(members); if (!words.length) continue;
      themes.push({ kind: 'notes', name: words.map(cap).join(' & '), rule: words.join(' '), items: members });
    }
  }
  const have = db.spaces.map((s) => ({ rule: s.rule, name: s.name.toLowerCase() }));
  return themes.filter((t) => { // not one you already have: same rule, or an existing collection already holds most of it
    if (have.some((h) => h.rule.toLowerCase() === t.rule || h.name === t.name.toLowerCase())) return false;
    const covered = t.items.filter((it) => db.spaces.some((s) => matches(it, s.rule))).length;
    return covered / t.items.length < 0.7;
  }).sort((a, b) => b.items.length - a.items.length).slice(0, 10);
}
async function suggestCollections() {
  if (!smartEnabled() || aiBroken['worker.js']) { toast('Smart search is off or unavailable. Turn it on in Settings first'); return; }
  const learned = live().filter(vecOk).length;
  if (learned < 8) { toast(`Smart search is still learning your library (${learned} items so far). Try again in a little while`); return; }
  toast('Looking for themes in your library…'); await _sleep(40);
  let themes; try { themes = await findThemes(); } catch { toast('Could not look for themes right now'); return; }
  const row = (t) => {
    const add = el('button', { className: 'pill', onclick() { db.spaces.push({ id: uid(), name: t.name, rule: t.rule }); persist(); _ruleAsked.clear(); askRules(); add.textContent = 'Added'; add.disabled = true; add.className = 'pill ghost'; } }, 'Add');
    const peek = t.kind === 'pictures'
      ? el('span', { style: 'display:flex;gap:4px' }, ...t.items.slice(0, 5).map((it) => el('img', { src: it.image, alt: '', style: 'width:42px;height:42px;object-fit:cover;border-radius:6px' })))
      : el('span', { className: 'meta' }, t.items.slice(0, 3).map((it) => (it.title || it.text || it.type).slice(0, 26)).join(' · '));
    return el('div', { style: 'display:flex;align-items:center;gap:12px;justify-content:space-between;padding:10px 0;border-top:1px solid var(--line, #8883)' },
      el('div', { style: 'min-width:0' }, el('div', {}, el('b', {}, t.name), el('span', { className: 'meta' }, `  ${t.items.length} ${t.kind}`)), peek), add);
  };
  openOverlay(el('div', { className: 'modal focus settings' }, el('div', { className: 'side' },
    el('h2', {}, 'Suggested collections'),
    el('p', { className: 'meta' }, themes.length ? 'Capsa compared what your pictures show and what your notes are about. Nothing is created until you press Add; a collection only points at your items.' : 'No clear themes yet. Themes appear once you have several similar pictures or notes (at least four).'),
    ...themes.map(row), el('div', { className: 'row' }, el('button', { className: 'pill ghost', onclick: closeModal }, 'Close')))));
}
const suggestButton = () => el('button', { className: 'pill ghost', title: 'Find themes in your library and offer them as collections', onclick: suggestCollections }, '✦ Suggest collections');

/* ---------- 3. related items blend meaning and appearance ---------- */
const _similarBase = similarItems;
similarItems = function (it, n = 6) {
  const base = _similarBase(it, n * 3), d = decodedVec(it);
  if (!d || (!d.c && !d.t)) return base.slice(0, n);
  const score = new Map(base.map((x) => [x.o.id, x]));
  for (const o of live()) {
    if (o.id === it.id) continue;
    const od = decodedVec(o); if (!od) continue;
    let boost = 0;
    if (d.c && od.c) boost = Math.max(boost, (SmartCore.cosine(d.c, od.c) - 0.8) * 5);    // looks alike: 0.8 and under means nothing, 0.95 is a near-twin
    if (d.t && od.t) boost = Math.max(boost, (SmartCore.cosine(d.t, od.t) - 0.45) * 2);   // about the same thing
    if (boost <= 0) continue;
    const have = score.get(o.id); if (have) have.s += boost; else score.set(o.id, { o, s: 0.1 + boost });
  }
  return [...score.values()].sort((a, b) => b.s - a.s).slice(0, n);
};
