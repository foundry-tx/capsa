'use strict';
/* Smart cards (Track 3): typed details from a page's own structured data, shown on the card and in the detail view;
   colour-palette notes; highlights kept apart from quotes; a calmer reading view; screenshots for links with no picture;
   and a "change picture" override. Everything here is drawn with text nodes only (no HTML from the web). */

const fmtNum = (n) => (n >= 1e6 ? (n / 1e6).toFixed(n >= 1e7 ? 0 : 1) + 'M' : n >= 1e3 ? (n / 1e3).toFixed(n >= 1e4 ? 0 : 1) + 'k' : String(n));
const fmtMin = (m) => (m >= 60 ? `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} min` : ''}` : `${m} min`);
const fmtMoney = (amount, cur) => { try { return cur ? new Intl.NumberFormat(undefined, { style: 'currency', currency: cur, maximumFractionDigits: amount % 1 ? 2 : 0 }).format(amount) : String(amount); } catch { return `${amount} ${cur || ''}`.trim(); } };
const fmtRating = (r) => (r && r.value ? `★ ${r.value}${r.best && r.best !== 5 ? `/${r.best}` : ''}${r.count ? ` (${fmtNum(r.count)})` : ''}` : '');
const E = (it) => (it.entity && typeof it.entity === 'object' ? it.entity : null);

const ENTITY_KIND = { Recipe: 'recipe', Book: 'book', Product: 'product', Movie: 'movie', TVEpisode: 'tv', VideoGame: 'game', Property: 'home', Repository: 'repo', Paper: 'paper' };

// One short line of facts for the card ("35 min · serves 4", "★ 12k · Rust").
function entityFacts(it) {
  const e = E(it); if (!e) return '';
  const f = [];
  switch (e['@type']) {
    case 'Recipe': if (e.total || e.prep || e.cook) f.push(fmtMin(e.total || (e.prep || 0) + (e.cook || 0))); if (e.yield) f.push(/^\d+$/.test(e.yield) ? `serves ${e.yield}` : e.yield); break;
    case 'Book': if (e.author) f.push(e.author); if (e.pages) f.push(`${e.pages} pages`); break;
    case 'Movie': if (e.year) f.push(e.year); if (e.minutes) f.push(fmtMin(e.minutes)); break;
    case 'TVEpisode': if (e.series) f.push(e.series); if (e.season || e.episode) f.push(`S${e.season || '?'} E${e.episode || '?'}`); break;
    case 'VideoGame': if (e.platforms) f.push(e.platforms); break;
    case 'Property': if (e.price) f.push(fmtMoney(e.price, e.currency)); if (e.beds != null) f.push(`${e.beds} bd`); if (e.baths != null) f.push(`${e.baths} ba`); break;
    case 'Product': if (e.brand) f.push(e.brand); break;
    case 'Repository': if (e.stars != null) f.push(`★ ${fmtNum(e.stars)}`); if (e.language) f.push(e.language); if (e.archived) f.push('archived'); break;
    case 'Paper': f.push(`arXiv ${e.arxiv}`); if (e.year) f.push(e.year); break;
  }
  const r = fmtRating(e.rating); if (r && e['@type'] !== 'Repository') f.push(r);
  return f.join(' · ');
}

// The detail panel for typed items. Recipes get checkable ingredients and numbered steps.
function entityEl(it) {
  const e = E(it); if (!e) return null;
  const box = el('div', { className: `entity ent-${String(e['@type']).toLowerCase()}` });
  const facts = (pairs) => { const dl = el('dl', { className: 'facts' }); for (const [k, v] of pairs) if (v != null && v !== '') dl.append(el('dt', {}, k), el('dd', {}, String(v))); return dl.children.length ? dl : null; };
  const add = (n) => n && box.append(n);
  switch (e['@type']) {
    case 'Recipe': {
      const badges = [e.prep && `Prep ${fmtMin(e.prep)}`, e.cook && `Cook ${fmtMin(e.cook)}`, e.total && `Total ${fmtMin(e.total)}`, e.yield && `Makes ${e.yield}`, e.calories, fmtRating(e.rating)].filter(Boolean);
      if (badges.length) box.append(el('div', { className: 'badges' }, badges.map((b) => el('span', {}, b))));
      const cols = el('div', { className: 'recipe' });
      if (e.ingredients?.length) cols.append(el('div', {}, el('h4', {}, 'Ingredients'),
        el('ul', { className: 'ingr' }, e.ingredients.map((t) => el('li', {}, el('label', {}, el('input', { type: 'checkbox', onchange() { this.closest('li').classList.toggle('done', this.checked); } }), ' ', t))))));
      if (e.steps?.length) cols.append(el('div', {}, el('h4', {}, 'Steps'), el('ol', { className: 'steps' }, e.steps.map((t) => el('li', {}, t)))));
      if (cols.children.length) box.append(cols);
      break;
    }
    case 'Book': add(facts([['Author', e.author], ['Publisher', e.publisher], ['Published', e.year], ['Pages', e.pages], ['ISBN', e.isbn], ['Rating', fmtRating(e.rating)], ['Price', e.price && fmtMoney(e.price, e.currency)]]));
      if (e.description) box.append(el('p', { className: 'about' }, e.description)); break;
    case 'Movie': add(facts([['Director', e.director], ['Cast', e.cast], ['Year', e.year], ['Length', e.minutes && fmtMin(e.minutes)], ['Genre', e.genre], ['Rating', fmtRating(e.rating)]]));
      if (e.description) box.append(el('p', { className: 'about' }, e.description)); break;
    case 'TVEpisode': add(facts([['Series', e.series], ['Season', e.season], ['Episode', e.episode], ['Year', e.year], ['Rating', fmtRating(e.rating)]]));
      if (e.description) box.append(el('p', { className: 'about' }, e.description)); break;
    case 'VideoGame': add(facts([['Developer', e.developer], ['Platforms', e.platforms], ['Genre', e.genre], ['Released', e.year], ['Rating', fmtRating(e.rating)], ['Price', e.price && fmtMoney(e.price, e.currency)]])); break;
    case 'Property': add(facts([['Price', e.price && fmtMoney(e.price, e.currency)], ['Bedrooms', e.beds], ['Bathrooms', e.baths], ['Size', e.area], ['Address', e.address]])); break;
    case 'Product': add(facts([['Brand', e.brand], ['Price', e.price && fmtMoney(e.price, e.currency)], ['Availability', e.availability && e.availability.replace(/([a-z])([A-Z])/g, '$1 $2')], ['Rating', fmtRating(e.rating)], ['Code', e.sku]])); break;
    case 'Repository': add(facts([['Repository', `${e.owner}/${e.name}`], ['Stars', e.stars != null && e.stars.toLocaleString()], ['Forks', e.forks != null && e.forks.toLocaleString()], ['Language', e.language], ['Licence', e.license], ['Last change', e.updatedAt && new Date(e.updatedAt).toLocaleDateString()], ['Status', e.archived && 'Archived']]));
      if (e.about) box.append(el('p', { className: 'about' }, e.about)); break;
    case 'Paper': add(facts([['arXiv', e.arxiv], ['Authors', e.authors], ['Year', e.year], ['PDF', it.pdf && it.pdf.file ? 'kept on this computer' : 'not downloaded']])); break;
    default: return null;
  }
  return box.children.length ? box : null;
}

/* ---------- colour-palette notes ----------
   Pasting or typing only hex colours ("#E07A5F #3D405B #81B29A") makes a palette card. */
function hexList(text) {
  const t = String(text || '').trim();
  if (!/^(#?[0-9a-f]{6}\b[\s,;]*){2,16}$/i.test(t)) return null;
  return t.match(/#?[0-9a-f]{6}\b/gi).map((h) => '#' + h.replace('#', '').toUpperCase());
}
function savePalette(hexes) {
  const pct = Math.round(100 / hexes.length);
  const it = saveNote(hexes.join(' '), 'Palette', 'note', { kind: 'palette', swatches: hexes, palette: hexes.map((hex) => ({ hex, pct })), color: hexes[0] });
  addDetectTag?.(it, 'palette'); persist(); render(); toast('Palette saved'); return it;
}
function swatchStripEl(it, big) {
  const hs = Array.isArray(it.swatches) ? it.swatches.filter((h) => /^#[0-9a-f]{6}$/i.test(h)) : [];
  if (!hs.length) return null;
  return el('div', { className: `strip${big ? ' big' : ''}` }, hs.map((h) => el('button', { className: 'chip-h', style: `background:${h}`, title: `Copy ${h}`,
    onclick: (ev) => { ev.stopPropagation(); navigator.clipboard.writeText(h).then(() => toast(`Copied ${h}`), () => toast(h)); } }, el('span', {}, h))));
}

/* ---------- the reading view ---------- */
const READER_DEFAULT = { font: 'serif', width: 'normal', tone: 'paper', size: 18 };
const readerPrefs = () => { try { return { ...READER_DEFAULT, ...JSON.parse(localStorage.getItem('reader') || '{}') }; } catch { return { ...READER_DEFAULT }; } };
function readerView(it, side) {
  let p = readerPrefs();
  const body = el('div', { className: 'reader' }, it.article);
  const apply = () => { body.dataset.font = p.font; body.dataset.width = p.width; body.dataset.tone = p.tone; body.style.fontSize = `${p.size}px`; try { localStorage.setItem('reader', JSON.stringify(p)); } catch { /* private mode */ } };
  const opt = (key, val, label) => { const b = el('button', { className: `pill ghost tiny${p[key] === val ? ' on' : ''}`, onclick() { p = { ...p, [key]: val }; apply(); this.parentNode.querySelectorAll(`[data-k="${key}"]`).forEach((x) => x.classList.toggle('on', x === this)); } }, label); b.dataset.k = key; return b; };
  const bar = el('div', { className: 'reader-bar' },
    opt('font', 'serif', 'Serif'), opt('font', 'sans', 'Sans'), el('i', {}),
    opt('width', 'narrow', 'Narrow'), opt('width', 'normal', 'Normal'), opt('width', 'wide', 'Wide'), el('i', {}),
    opt('tone', 'paper', 'Light'), opt('tone', 'sepia', 'Sepia'), opt('tone', 'night', 'Dark'), el('i', {}),
    el('button', { className: 'pill ghost tiny', title: 'Smaller text', onclick() { p = { ...p, size: Math.max(14, p.size - 1) }; apply(); } }, 'A−'),
    el('button', { className: 'pill ghost tiny', title: 'Larger text', onclick() { p = { ...p, size: Math.min(26, p.size + 1) }; apply(); } }, 'A+'));
  apply();
  side.replaceChildren(el('h2', {}, it.title), bar, body,
    el('div', { className: 'row' },
      el('button', { className: 'pill', onclick: () => { const s = getSelection().toString().trim(); s ? saveHighlight(it, s) : toast('Select text in the article first'); } }, 'Save highlight'),
      el('button', { className: 'pill ghost', onclick: () => openItem(it) }, '← Back')));
}

/* ---------- pictures for links ---------- */
// Stage "shot": a picture of the page itself, for links whose page names no picture. Throws to retry later.
JOB_STAGES.shot = async (item) => {
  if (item.image || item.video || item.pdf || item.noShot) return; // a picture arrived meanwhile, or the user picked one
  const r = await window.mind.screenshot(item.url);
  if (!r.ok) { if (/cannot be captured|blank|nothing/.test(r.error || '')) return; throw new Error(r.error || 'screenshot failed'); }
  if (r.title && item.title === item.url) item.title = r.title; // the page refused a plain fetch but showed its name in a real browser
  if (item.image) return;
  item.image = r.image; item.w = r.w; item.h = r.h; item.shot = true; dirty.add(item.id); detectQueue();
};
// "Change picture": the user's own image replaces the link's picture (and stops automatic screenshots for it).
function changePicture(it) {
  const inp = el('input', { type: 'file', accept: 'image/*' });
  inp.onchange = () => {
    const f = inp.files && inp.files[0]; if (!f) return;
    if (f.size > 40e6) return toast('That picture is too large (40 MB at most)');
    const rd = new FileReader();
    rd.onload = async () => {
      const url = await window.mind.storeImage(rd.result); // a file on disk, never inside the database
      if (!url) return toast('That picture could not be read');
      it.image = url; it.noShot = true; delete it.shot;
      for (const k of ['analyzed', 'thV', 'th', 'w', 'h', 'palette', 'objects', 'ocr']) delete it[k];
      shownRatio.delete(it.id); heightMemo.delete(it.id);
      persist(); detectQueue(); openItem(it); render(); toast('Picture changed');
    };
    rd.readAsDataURL(f);
  };
  inp.click();
}
