'use strict';
// Sections: everything you save is sorted automatically (Code, Design, Reading…), and you can override or edit them.
// Loaded after app.js; shares its globals.

const DEFAULT_SECTIONS = [
  { id: 'code', name: 'Code', icon: '💻',
    keywords: ['javascript', 'typescript', 'python', 'java', 'rust', 'golang', 'kotlin', 'swift', 'react', 'vue', 'angular', 'node', 'nodejs', 'npm', 'api', 'sql', 'database', 'css', 'html', 'git', 'github', 'docker', 'kubernetes', 'linux', 'bash', 'algorithm', 'programming', 'developer', 'code', 'coding', 'compiler', 'debug', 'bug', 'framework', 'backend', 'frontend', 'regex', 'json', 'stack trace', 'terminal', 'cli', 'repository', 'commit'],
    domains: ['github.com', 'gitlab.com', 'stackoverflow.com', 'stackexchange.com', 'dev.to', 'developer.mozilla.org', 'npmjs.com', 'pypi.org', 'docs.python.org', 'readthedocs.io', 'codepen.io', 'replit.com', 'hashnode.com', 'css-tricks.com', 'w3schools.com', 'geeksforgeeks.org', 'huggingface.co', 'crates.io', 'pkg.go.dev', 'learn.microsoft.com'] },
  { id: 'design', name: 'Design', icon: '🎨',
    keywords: ['design', 'typography', 'font', 'palette', 'ui', 'ux', 'logo', 'branding', 'figma', 'illustration', 'layout', 'wireframe', 'mockup', 'poster', 'aesthetic', 'icon', 'graphic', 'colour', 'color'],
    domains: ['dribbble.com', 'behance.net', 'figma.com', 'pinterest.com', 'awwwards.com', 'fonts.google.com', 'canva.com', 'are.na', 'siteinspire.com'] },
  { id: 'reading', name: 'Reading', icon: '📖',
    keywords: ['essay', 'article', 'book', 'review', 'news', 'opinion', 'story', 'journal', 'newsletter', 'interview', 'novel'],
    domains: ['medium.com', 'substack.com', 'nytimes.com', 'theguardian.com', 'newyorker.com', 'wikipedia.org', 'theatlantic.com', 'bbc.com', 'goodreads.com'] },
  { id: 'learning', name: 'Learning', icon: '🎓',
    keywords: ['course', 'tutorial', 'learn', 'lesson', 'study', 'guide', 'how to', 'lecture', 'university', 'exam', 'research', 'paper', 'syllabus'],
    domains: ['coursera.org', 'udemy.com', 'khanacademy.org', 'edx.org', 'arxiv.org', 'scholar.google.com'] },
  { id: 'video', name: 'Videos', icon: '🎬', keywords: ['video', 'watch', 'film', 'movie', 'trailer', 'episode', 'documentary'],
    domains: ['youtube.com', 'youtu.be', 'vimeo.com', 'twitch.tv', 'netflix.com'] },
  { id: 'shopping', name: 'Shopping', icon: '🛍️', keywords: ['price', 'buy', 'sale', 'order', 'product', 'cart', 'deal', 'discount', 'wishlist'],
    domains: ['amazon.com', 'amazon.in', 'amazon.co.uk', 'etsy.com', 'ebay.com', 'aliexpress.com', 'flipkart.com', 'shopify.com'] },
  { id: 'food', name: 'Food', icon: '🍳', keywords: ['recipe', 'cook', 'ingredients', 'bake', 'baking', 'dinner', 'restaurant', 'meal', 'kitchen', 'food', 'lunch', 'breakfast', 'dessert', 'cake', 'chocolate', 'cookie', 'cookies', 'pastry', 'tart', 'pie', 'soup', 'salad', 'pasta', 'pizza', 'sauce', 'snack', 'flour', 'sugar', 'vegan', 'spice', 'coffee', 'tea'],
    domains: ['allrecipes.com', 'seriouseats.com', 'bonappetit.com', 'cooking.nytimes.com', 'epicurious.com'] },
  { id: 'travel', name: 'Travel', icon: '✈️', keywords: ['travel', 'trip', 'hotel', 'flight', 'itinerary', 'visa', 'beach', 'hike', 'tour', 'airport', 'hostel'],
    domains: ['booking.com', 'airbnb.com', 'tripadvisor.com', 'lonelyplanet.com', 'skyscanner.com'] },
  { id: 'finance', name: 'Money', icon: '💰', keywords: ['money', 'invest', 'stock', 'crypto', 'budget', 'tax', 'bank', 'savings', 'loan', 'invoice', 'salary', 'finance'],
    domains: ['bloomberg.com', 'investopedia.com', 'wsj.com', 'coindesk.com'] },
  { id: 'music', name: 'Music', icon: '🎧', keywords: ['music', 'song', 'album', 'playlist', 'guitar', 'piano', 'band', 'concert', 'chords'],
    domains: ['spotify.com', 'bandcamp.com', 'soundcloud.com', 'music.apple.com'] },
  { id: 'health', name: 'Health', icon: '🌿', keywords: ['health', 'workout', 'fitness', 'sleep', 'diet', 'meditation', 'exercise', 'doctor', 'yoga', 'wellness'], domains: ['healthline.com'] },
  { id: 'work', name: 'Work', icon: '💼', keywords: ['meeting', 'project', 'client', 'deadline', 'roadmap', 'strategy', 'proposal', 'report', 'agenda', 'standup', 'okr'], domains: ['notion.so', 'linear.app', 'atlassian.net', 'slack.com'] },
  { id: 'ideas', name: 'Ideas & quotes', icon: '💡', keywords: ['idea', 'thought', 'brainstorm', 'concept', 'someday', 'what if', 'dream', 'vision', 'quote'], domains: [] },
  { id: 'visuals', name: 'Visuals', icon: '🖼️', keywords: ['screenshot', 'screen shot', 'photo', 'wallpaper', 'sketch', 'artwork', 'meme', 'diagram'], domains: [] },
  { id: 'people', name: 'People', icon: '👥', keywords: ['family', 'friends', 'birthday', 'wedding', 'portrait', 'selfie', 'party'], domains: [] },
  { id: 'nature', name: 'Nature & animals', icon: '🌿', keywords: ['nature', 'forest', 'mountain', 'ocean', 'wildlife', 'flowers', 'pet', 'puppy', 'kitten', 'garden', 'gardening', 'plant', 'plants', 'seeds', 'compost', 'soil', 'tomatoes', 'herbs', 'vegetables', 'lawn'], domains: [] },
  { id: 'inbox', name: 'Unsorted', icon: '📥', keywords: [], domains: [] },
];

const SECTIONS_REV = 2; // raise when built-in keyword lists grow, so existing libraries receive the new words
const clone = (o) => JSON.parse(JSON.stringify(o));
function ensureSections() {
  if (!Array.isArray(db.sections) || !db.sections.length) { db.sections = clone(DEFAULT_SECTIONS); return; }
  const have = new Set(db.sections.map((s) => s.id)); // pick up built-in sections added in newer versions
  DEFAULT_SECTIONS.filter((s) => !have.has(s.id)).forEach((s) => db.sections.push(clone(s)));
  db.sections.forEach((s) => { // add newer built-in keywords to a built-in section once, keeping anything you changed
    const def = DEFAULT_SECTIONS.find((d) => d.id === s.id);
    if (!def || (s.rev || 1) >= SECTIONS_REV) return;
    s.keywords = [...new Set([...(s.keywords || []), ...def.keywords])]; s.domains = [...new Set([...(s.domains || []), ...def.domains])]; s.rev = SECTIONS_REV;
  });
}
const sectionList = () => (Array.isArray(db.sections) && db.sections.length ? db.sections : DEFAULT_SECTIONS);
const sectionById = (id) => sectionList().find((s) => s.id === id) || sectionList().find((s) => s.id === 'inbox') || DEFAULT_SECTIONS[DEFAULT_SECTIONS.length - 1];
const sectionOf = (it) => (sectionList().some((s) => s.id === it.section) ? it.section : 'inbox');

/* ---------------- recognising pasted code ---------------- */
function detectLang(t) {
  const x = t.trim();
  if (/^[{[]/.test(x)) { try { JSON.parse(x); return 'json'; } catch { /* not JSON */ } }
  if (/<(!doctype|html|head|body|div|span|script|style|p|ul|a)\b/i.test(x)) return 'html';
  if (/\b(SELECT|INSERT INTO|UPDATE|DELETE FROM|CREATE TABLE)\b/i.test(x) && /\b(FROM|INTO|SET|TABLE|WHERE)\b/i.test(x)) return 'sql';
  if (/^FROM\s+\S+/m.test(x) && /^(RUN|COPY|ADD|WORKDIR|CMD|ENTRYPOINT)\s+\S+/m.test(x)) return 'dockerfile';
  if (/^\s*(\$ |#!\/bin\/(ba)?sh)|\b(sudo|apt|brew|chmod|curl|npm|yarn|pip|git|docker)\s+\w+/m.test(x) && !/[{};]\s*$/m.test(x)) return 'bash';
  if (/\bpackage main\b|\bfunc\s+\w+\(|:=/.test(x)) return 'go';
  if (/\bfn\s+\w+|let\s+mut\b|println!\(/.test(x)) return 'rust';
  if (/#include\s*[<"]/.test(x)) return 'c++';
  if (/\bpublic\s+(static\s+)?(class|void)|System\.out\.print/.test(x)) return 'java';
  if (/\busing\s+System|Console\.Write/.test(x)) return 'c#';
  if (/\binterface\s+\w+|:\s*(string|number|boolean)\b/.test(x)) return 'typescript';
  if (/\bimport\s+.*\bfrom\s+['"]|require\(/.test(x)) return 'javascript';
  if (/\bdef\s+\w+\(.*\):|^\s*(import|from)\s+\w+|print\(|\belif\b|\bself\b/m.test(x) && !/;\s*$/m.test(x)) return 'python';
  if (/[.#][\w-]+\s*\{[^}]*:[^}]*\}/.test(x)) return 'css';
  if (/\b(const|let|var|function|console\.log)\b|=>/.test(x)) return 'javascript';
  return '';
}
const LANG_ALIAS = { js: 'javascript', ts: 'typescript', py: 'python', sh: 'bash', shell: 'bash', zsh: 'bash', cpp: 'c++', cs: 'c#', yml: 'yaml', jsx: 'javascript', tsx: 'typescript' };
const normLang = (l) => LANG_ALIAS[l] || l;

const PROSE_WORDS = new Set('the a an of is are to and in that we from what with for it this on as be by or you your was were has have will would can could should not but if so than then there their they them these those which who'.split(' '));
function codeScore(t) {
  if (!t || t.length < 6) return 0;
  let s = 0; const n = t.split('\n').length;
  if (n > 2 && /^(\t| {2,})\S/m.test(t)) s += 1;
  const kw = /\b(function|const|let|var|return|import|export|class|def|elif|lambda|public|private|static|void|int|async|await|println|printf|console\.log|SELECT\s.+\sFROM|INSERT INTO|CREATE TABLE|#include|package main)\b|=>|<\/?[a-z][a-z0-9]*[^>]*>|print\(/gi;
  s += Math.min(6, (t.match(kw) || []).length);
  const sym = (t.match(/[{}();=<>[\]]/g) || []).length / t.length;
  if (sym > 0.06) s += 2; if (sym > 0.1) s += 1;
  // An ordinary English sentence that happens to contain words like "function" and "return" is not code.
  const ws = t.toLowerCase().match(/[a-z']+/g) || [];
  if (ws.length >= 6 && sym < 0.04 && ws.filter((w) => PROSE_WORDS.has(w)).length / ws.length > 0.3) s -= 4;
  if (/^\s*#!\s*\/\S+/.test(t)) s += 6; // a script starting with #!/bin/bash or #!/usr/bin/env
  if (/^\s*[{[]/.test(t) && t.length >= 8 && /[:,]/.test(t)) { try { JSON.parse(t); s += 6; } catch { /* not JSON */ } } // plain JSON
  if (/^\s*(\$ |>>> |#!)/m.test(t) || /\b(npm|pip|git|docker|sudo|apt|brew|cargo|yarn)\s+\w+/.test(t)) s += 3;
  // SQL statements: uppercase keywords, or a strict lowercase shape (so "select a topic from the list" stays prose)
  if (/\bSELECT\s+[\s\S]+?\s+FROM\s+\w+|\bINSERT\s+INTO\s+\w+|\bUPDATE\s+\w+\s+SET\s+\w+\s*=|\bDELETE\s+FROM\s+\w+|\bCREATE\s+TABLE\s+\w+/.test(t)
    || /\bselect\s+(\*|[\w.]+(\s*,\s*[\w.]+)*)\s+from\s+[\w.]+/i.test(t)) s += 5;
  if ((t.match(/^(FROM|RUN|COPY|ADD|WORKDIR|CMD|ENTRYPOINT|EXPOSE|ENV|ARG)\s+\S+/gm) || []).length >= 2 && /^FROM\s+\S+/m.test(t)) s += 5; // Dockerfile
  // shell sessions: lines that start with a well-known command
  const cmds = (t.match(/^\s*(\$ )?(git|npm|npx|pip3?|cd|ls|mkdir|rm|cp|mv|curl|wget|docker|sudo|apt|brew|yarn|cargo|chmod)\s+\S+/gm) || []).length;
  if (cmds) s += cmds > 1 ? 4 : 2;
  if (/\w+\(.*\)\s*[{:;]?\s*$/m.test(t)) s += 1;
  if (/;\s*$/m.test(t)) s += 1;
  return s;
}
function codeInfo(text) {
  if (!text || text.length < 6) return { isCode: false, lang: '', body: text || '' };
  const fences = [...text.matchAll(/```([\w+#-]*)\n?([\s\S]*?)```/g)];
  let body = text, lang = '';
  if (fences.length) { body = fences.map((m) => m[2]).join('\n').trim() || text; lang = fences[0][1].toLowerCase(); }
  const isCode = codeScore(body) + (fences.length ? 6 : 0) >= 5;
  return { isCode, lang: isCode ? normLang(lang) || detectLang(body) : '', body };
}
const codeCache = new WeakMap();
function itemCode(it) {
  const t = isSealed(it) ? '' : it.text || '';
  const hit = codeCache.get(it); if (hit && hit.t === t) return hit.c;
  const c = codeInfo(t); codeCache.set(it, { t, c }); return c;
}
const isTextItem = (it) => it.type === 'note' || it.type === 'quote' || it.type === 'capsule';

/* ---------------- choosing a section ---------------- */
const tokens = (s) => new Set(s.toLowerCase().match(/[a-z0-9]+/g) || []);
function classify(it) {
  const secs = sectionList(), scores = new Map(), add = (id, n) => scores.set(id, (scores.get(id) || 0) + n);
  const text = isSealed(it) ? '' : it.text || it.ocr || (it.pdfText ? it.pdfText.slice(0, 3000) : '');
  const title = (it.title || '').toLowerCase(), body = `${title} ${it.summary || ''} ${text.slice(0, 2500)}`.toLowerCase();
  const bodyTok = tokens(body), titleTok = tokens(title), tagTok = tokens((it.tags || []).join(' '));
  let host = ''; try { host = new URL(it.url).hostname.replace(/^www\./, '').toLowerCase(); } catch { /* no url */ }

  if (isTextItem(it) && text && itemCode(it).isCode) add('code', 10);
  if (it.type === 'image' && it.ocr && codeInfo(it.ocr).isCode) add('code', 10);   // a screenshot of code
  if (it.detected && it.detected.quote) add('ideas', 6);                             // a picture of a quote
  if (it.textColors && it.textColors.length) add('design', 4);                       // notes holding color codes
  if (it.imageKind === 'logo' || it.imageKind === 'illustration') add('design', 3);
  if (it.imageKind === 'document') add('work', 2);
  if (it.people) add('people', 4);                                                    // pictures with people in them
  if (it.person) add('people', 5);                                                    // a picture you named a person in
  (it.objects || []).forEach((o) => { const inf = OBJ_INFO[o.label]; if (inf && inf.section) add(inf.section, inf.weight); }); // books, food, animals, vehicles…
  if (it.isbn) add('reading', 4);                                                     // anything carrying a book number
  if (it.detected && it.detected.video) add('video', 4);                             // screenshots of a video player
  if (it.pdfKind === 'invoice') add('finance', 4);                                    // PDFs: what the document turned out to be
  if (it.pdfKind === 'paper') add('learning', 4);
  if (it.pdfKind === 'book') add('reading', 4);
  if (it.pdfKind === 'resume') add('work', 3);
  if (host) secs.forEach((s) => (s.domains || []).forEach((d) => { if (host === d || host.endsWith(`.${d}`)) add(s.id, 6); }));
  if (it.kind === 'product') add('shopping', 5);
  if (it.kind === 'video') add('video', 5);
  if (it.kind === 'music') add('music', 12);                                        // a song stays in Music, whatever its cover shows
  if (it.kind === 'recipe') add('food', 5);
  if (it.kind === 'book') add('reading', 4);
  secs.forEach((s) => (s.keywords || []).forEach((k) => {
    const kw = k.toLowerCase().trim(); if (!kw) return;
    const one = !kw.includes(' ');
    if (one ? bodyTok.has(kw) : body.includes(kw)) add(s.id, 1);
    if (one ? titleTok.has(kw) : title.includes(kw)) add(s.id, 1);
    if (one ? tagTok.has(kw) : false) add(s.id, 1.5);
  }));
  let best = null, top = 0;
  scores.forEach((v, id) => { if (v > top && secs.some((s) => s.id === id)) { top = v; best = id; } });
  if (best && top >= 2) return best;
  return it.type === 'image' ? 'visuals' : it.type === 'quote' ? 'ideas' : it.pdf ? 'reading' : 'inbox';
}
function autoSection(it) {
  if (it.sectionAuto === false) return false;
  const id = classify(it); let changed = false;
  if (it.section !== id) { it.section = id; changed = true; }
  if (id === 'code' && (it.type === 'note' || it.type === 'quote')) { // tag pasted code with its language
    const c = itemCode(it);
    if (c.isCode && c.lang && !(it.manualTags || []).includes(c.lang)) { (it.manualTags ||= []).push(c.lang); retag(it); changed = true; }
  }
  return changed;
}
const withSection = (it) => { autoSection(it); return it; };
function setSection(it, id) {
  if (id === '__auto') { delete it.sectionAuto; autoSection(it); } else { it.section = id; it.sectionAuto = false; }
  persist();
}
async function sortItems(list, announce) {
  let changed = 0;
  for (let i = 0; i < list.length; i += 250) {
    list.slice(i, i + 250).forEach((it) => { if (autoSection(it)) changed++; });
    if (list.length > 500) setStatus(`Sorting into sections… ${Math.min(i + 250, list.length)} / ${list.length}`);
    await new Promise((r) => setTimeout(r, 0)); // let the window breathe
  }
  if (list.length > 500) setStatus('');
  if (changed || announce) { persist(); render(); }
  if (announce) toast(changed ? `${changed} item${changed === 1 ? '' : 's'} moved to a better section` : 'Everything is already in the right section');
}
const resortAll = () => sortItems(db.items.filter((i) => i.sectionAuto !== false), true);

/* ---------------- how sections look ---------------- */
function codeBlockEl(it) {
  if ((it.type !== 'note' && it.type !== 'quote') || sectionOf(it) !== 'code' || isSealed(it)) return null;
  const c = itemCode(it); if (!c.isCode) return null;
  const lines = c.body.slice(0, 6000).split('\n'), shown = lines.slice(0, 14).join('\n') + (lines.length > 14 ? '\n…' : '');
  return el('div', { className: 'codewrap' },
    el('div', { className: 'codebar' }, el('span', {}, c.lang || 'code'),
      el('button', { className: 'copy', onclick: (e) => { e.stopPropagation(); navigator.clipboard.writeText(c.body).then(() => toast('Code copied'), () => toast('Could not copy')); } }, 'Copy')),
    el('pre', { className: 'codeblock' }, shown));
}
function secChipEl(it) {
  const s = sectionById(sectionOf(it));
  return el('div', { className: 'sec-chip', title: 'Open this section', onclick: (e) => { e.stopPropagation(); state = { ...state, view: 'sections', section: s.id, type: null, tag: null, select: null }; render(); } }, `${s.icon} ${s.name}`);
}
function sectionPicker(it) {
  const sel = el('select', { className: 'sec-pick' }, ...sectionList().map((s) => el('option', { value: s.id }, `${s.icon} ${s.name}`)), el('option', { value: '__auto' }, '↻ Sort automatically'));
  sel.value = sectionOf(it);
  const note = el('span', { className: 'meta' }, it.sectionAuto === false ? 'set by you' : 'sorted automatically');
  sel.onchange = () => { setSection(it, sel.value); sel.value = sectionOf(it); note.textContent = it.sectionAuto === false ? 'set by you' : 'sorted automatically'; };
  return el('div', { className: 'row' }, el('span', { className: 'meta' }, 'Section'), sel, note);
}
function pickSection() {
  return new Promise((resolve) => {
    pendingAsk = resolve;
    openOverlay(el('div', { className: 'modal pal' }, el('div', { className: 'pal-list' },
      ...sectionList().map((s) => el('div', { className: 'pal-row', onclick: () => { pendingAsk = null; closeModal(); resolve(s.id); } }, el('span', {}, `${s.icon} ${s.name}`), el('small', {}, `${live().filter((i) => sectionOf(i) === s.id).length}`))))));
  });
}

function sectionBar(f) {
  const s = sectionById(state.section);
  f.append(el('button', { className: 'pill ghost', onclick: () => { state.section = null; state.type = null; render(); } }, '← All sections'),
    el('span', { className: 'sec-title' }, `${s.icon} ${s.name}`));
  ['note', 'link', 'image', 'quote', 'capsule'].forEach((t) => f.append(el('span', { className: `chip${state.type === t ? ' on' : ''}`, onclick: () => { state.type = state.type === t ? null : t; render(); } }, `${t}s`)));
  f.append(el('button', { className: 'pill ghost', onclick: openManageSections }, 'Edit sections'));
}

function renderSections(grid) {
  grid.style.columns = '1';
  const secs = sectionList(), data = new Map(secs.map((s) => [s.id, { n: 0, by: {}, recent: [], thumbs: [] }]));
  live().forEach((i) => {
    const d = data.get(sectionOf(i)); d.n++; d.by[i.type] = (d.by[i.type] || 0) + 1;
    if (d.recent.length < 3 && !isSealed(i)) d.recent.push((i.title || i.text || i.type).replace(/\s+/g, ' ').slice(0, 44));
    if (d.thumbs.length < 4 && i.image) d.thumbs.push(i.image);
  });
  const tiles = el('div', { className: 'sec-grid' });
  secs.slice().sort((a, b) => data.get(b.id).n - data.get(a.id).n).forEach((s) => {
    const d = data.get(s.id);
    tiles.append(el('div', { className: `sec-tile${d.n ? '' : ' empty'}`, onclick: () => { state = { ...state, section: s.id, type: null, tag: null }; render(); } },
      el('div', { className: 'sec-top' }, el('span', { className: 'sec-ico' }, s.icon), el('span', { className: 'sec-count' }, d.n.toLocaleString())),
      el('h3', {}, s.name),
      el('p', { className: 'meta' }, Object.entries(d.by).map(([t, n]) => `${n} ${t}${n === 1 ? '' : 's'}`).join(' · ') || 'Nothing here yet'),
      d.thumbs.length ? el('div', { className: 'sec-thumbs' }, d.thumbs.map((u) => el('img', { src: u, loading: 'lazy' }))) : '',
      el('ul', { className: 'sec-recent' }, d.recent.map((r) => el('li', {}, r)))));
  });
  grid.append(el('div', { className: 'sec-head' }, el('h2', {}, 'Sections'),
    el('span', { className: 'meta' }, 'Everything you save is sorted for you. Open a section, or move things yourself.'),
    el('button', { className: 'pill ghost', onclick: openManageSections }, 'Edit sections'), el('button', { className: 'pill ghost', onclick: resortAll }, 'Re-sort everything')), tiles);
}

function openManageSections() {
  const rows = clone(sectionList()), body = el('div', { className: 'sec-edit' });
  const list = (v) => v.split(',').map((x) => x.trim()).filter(Boolean);
  const paint = () => body.replaceChildren(...rows.map((s, idx) => el('div', { className: 'sec-row' },
    el('input', { className: 'field sec-icon', value: s.icon || '📁', maxLength: 4, oninput() { s.icon = this.value; } }),
    el('input', { className: 'field', value: s.name, placeholder: 'Name', oninput() { s.name = this.value; } }),
    el('input', { className: 'field', value: (s.keywords || []).join(', '), placeholder: 'keywords, comma separated', oninput() { s.keywords = list(this.value); } }),
    el('input', { className: 'field', value: (s.domains || []).join(', '), placeholder: 'websites, e.g. github.com', oninput() { s.domains = list(this.value); } }),
    s.id === 'inbox' ? el('span') : el('button', { className: 'pill ghost', title: 'Delete section', onclick: () => { rows.splice(idx, 1); paint(); } }, '✕'))));
  paint();
  const save = (resort) => {
    db.sections = rows.filter((s) => s.name.trim()).map((s) => ({ ...s, name: s.name.trim() }));
    ensureSections(); persist(); closeModal(); if (resort) resortAll();
  };
  openOverlay(el('div', { className: 'modal focus settings wide' }, el('div', { className: 'side' },
    el('h2', {}, 'Sections'),
    el('p', { className: 'meta' }, 'Each section collects what matches its keywords or websites. Words in titles and tags count most. Pasted code always goes to Code.'),
    body,
    el('div', { className: 'row' },
      el('button', { className: 'pill ghost', onclick: () => { rows.push({ id: `c_${uid()}`, name: '', icon: '📁', keywords: [], domains: [] }); paint(); } }, '+ Add section'),
      el('button', { className: 'pill', onclick: () => save(true) }, 'Save & re-sort'), el('button', { className: 'pill ghost', onclick: () => save(false) }, 'Save'),
      el('button', { className: 'pill ghost', onclick: closeModal }, 'Cancel')))));
}
