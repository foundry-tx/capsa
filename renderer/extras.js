'use strict';
// Five signature features: Constellation, Rhythm, Time capsules, Focus Room, Page export.
// Loaded after app.js and shares its globals (state, db, el, live, render, openItem, ...).

const fmtDate = (t) => new Date(t).toLocaleDateString(undefined, { year: 'numeric', month: 'long', day: 'numeric' });
const daysUntil = (t) => Math.max(1, Math.ceil((t - Date.now()) / 864e5));

/* =====================================================================
   1. Constellation: a force-directed map of how your items connect
   ===================================================================== */
const TYPE_COLOR = { note: '#8e4ec6', link: '#3e63dd', image: '#f5b72f', quote: '#46a758', capsule: '#e5484d' };

function graphLinks(nodes) {
  const byTitle = new Map(); nodes.forEach((n) => n.it.title && byTitle.set(n.it.title, n));
  const near = nodes.map(() => []);
  for (let i = 0; i < nodes.length; i++) {
    const a = nodes[i].it, ta = new Set((a.tags || []).filter((t) => !KINDS.includes(t)));
    for (let j = i + 1; j < nodes.length; j++) {
      const b = nodes[j].it; let s = 0;
      (b.tags || []).forEach((t) => ta.has(t) && (s += 1));
      if (a.text && !isSealed(a) && b.title && a.text.includes(`[[${b.title}]]`)) s += 3;
      if (b.text && !isSealed(b) && a.title && b.text.includes(`[[${a.title}]]`)) s += 3;
      if (a.color && b.color && colorDist(a.color, b.color) < 35) s += 0.6;
      if (s >= 0.6) { near[i].push([j, s]); near[j].push([i, s]); }
    }
  }
  const seen = new Set(), edges = [];
  near.forEach((list, i) => list.sort((x, y) => y[1] - x[1]).slice(0, 3).forEach(([j, w]) => {
    const k = i < j ? `${i}-${j}` : `${j}-${i}`; if (!seen.has(k)) { seen.add(k); edges.push({ a: nodes[i], b: nodes[j], w: Math.min(w, 4) }); }
  }));
  return edges;
}

function renderGraph(grid) {
  const items = live().slice(0, 250);
  grid.style.columns = '1';
  const wrap = el('div', { className: 'graphwrap' }); grid.append(wrap);
  if (items.length < 2) { wrap.append(el('p', { className: 'meta', style: 'padding:60px;text-align:center;font-size:26px' }, 'Save a few more things and your constellation will appear.')); return; }
  const cv = el('canvas'), tip = el('div', { className: 'gtip' }); wrap.append(cv, tip);
  const dpr = devicePixelRatio || 1, W = wrap.clientWidth, H = wrap.clientHeight;
  cv.width = W * dpr; cv.height = H * dpr;
  const g = cv.getContext('2d'); g.scale(dpr, dpr);
  const css = getComputedStyle(document.documentElement);
  const ink = css.getPropertyValue('--text').trim() || '#000', muted = css.getPropertyValue('--muted').trim() || '#888', accent = css.getPropertyValue('--accent').trim() || '#FF5924';

  const nodes = items.map((it, i) => ({ it, x: W / 2 + Math.cos(i * 2.4) * (60 + i * 2.5), y: H / 2 + Math.sin(i * 2.4) * (60 + i * 2.5), vx: 0, vy: 0, deg: 0 }));
  const edges = graphLinks(nodes); edges.forEach((e) => { e.a.deg++; e.b.deg++; });
  nodes.forEach((n) => { n.r = 4 + Math.sqrt(n.deg) * 2.4; n.col = n.it.color || TYPE_COLOR[n.it.type] || accent; });
  const adj = new Map(nodes.map((n) => [n, new Set()])); edges.forEach((e) => { adj.get(e.a).add(e.b); adj.get(e.b).add(e.a); });

  let alpha = 1, hover = null, drag = null, moved = false, running = false;
  const step = () => {
    for (let i = 0; i < nodes.length; i++) for (let j = i + 1; j < nodes.length; j++) {
      const a = nodes[i], b = nodes[j]; let dx = a.x - b.x, dy = a.y - b.y; const d2 = dx * dx + dy * dy + 0.5, f = (1400 / d2) * alpha;
      const d = Math.sqrt(d2); dx /= d; dy /= d; a.vx += dx * f; a.vy += dy * f; b.vx -= dx * f; b.vy -= dy * f;
    }
    edges.forEach((e) => {
      const dx = e.b.x - e.a.x, dy = e.b.y - e.a.y, d = Math.sqrt(dx * dx + dy * dy) || 1, f = (d - 80) * 0.02 * alpha * Math.min(e.w, 2);
      e.a.vx += (dx / d) * f; e.a.vy += (dy / d) * f; e.b.vx -= (dx / d) * f; e.b.vy -= (dy / d) * f;
    });
    nodes.forEach((n) => {
      n.vx += (W / 2 - n.x) * 0.004 * alpha; n.vy += (H / 2 - n.y) * 0.004 * alpha;
      if (n === drag) { n.vx = n.vy = 0; return; }
      n.vx *= 0.82; n.vy *= 0.82; n.x = Math.max(14, Math.min(W - 14, n.x + n.vx)); n.y = Math.max(14, Math.min(H - 14, n.y + n.vy));
    });
    alpha *= 0.985;
  };
  const draw = () => {
    g.clearRect(0, 0, W, H);
    edges.forEach((e) => {
      const hot = hover && (e.a === hover || e.b === hover);
      g.strokeStyle = hot ? accent : muted; g.globalAlpha = hot ? 0.9 : 0.16 + e.w * 0.05; g.lineWidth = hot ? 1.6 : 1;
      g.beginPath(); g.moveTo(e.a.x, e.a.y); g.lineTo(e.b.x, e.b.y); g.stroke();
    });
    nodes.forEach((n) => {
      const dim = hover && n !== hover && !adj.get(hover).has(n);
      g.globalAlpha = dim ? 0.2 : 1;
      g.fillStyle = n.col; g.globalAlpha *= 0.18; g.beginPath(); g.arc(n.x, n.y, n.r * 2.2, 0, 7); g.fill(); // soft halo
      g.globalAlpha = dim ? 0.25 : 1; g.beginPath(); g.arc(n.x, n.y, n.r, 0, 7); g.fill();
      if (n === hover) { g.strokeStyle = ink; g.lineWidth = 2; g.stroke(); }
    });
    g.globalAlpha = 1;
  };
  const loop = () => { if (alpha > 0.004) step(); draw(); running = alpha > 0.004 || !!drag; if (running) graphRaf = requestAnimationFrame(loop); };
  const kick = () => { if (!running) { running = true; graphRaf = requestAnimationFrame(loop); } };
  const pick = (x, y) => nodes.slice().reverse().find((n) => (n.x - x) ** 2 + (n.y - y) ** 2 < (n.r + 5) ** 2);
  cv.onpointermove = (e) => {
    const x = e.offsetX, y = e.offsetY;
    if (drag) { drag.x = x; drag.y = y; moved = true; alpha = Math.max(alpha, 0.25); kick(); return; }
    const h = pick(x, y) || null; if (h !== hover) { hover = h; kick(); draw(); }
    cv.style.cursor = h ? 'pointer' : 'grab'; tip.style.opacity = h ? 1 : 0;
    if (h) { tip.textContent = (h.it.title || h.it.text || h.it.type).slice(0, 50); tip.style.left = x + 'px'; tip.style.top = y + 'px'; }
  };
  cv.onpointerdown = (e) => { const n = pick(e.offsetX, e.offsetY); if (n) { drag = n; moved = false; cv.setPointerCapture(e.pointerId); kick(); } };
  cv.onpointerup = () => { const n = drag; drag = null; if (n && !moved) openItem(n.it); alpha = Math.max(alpha, 0.1); kick(); };
  cv.onpointerleave = () => { hover = null; tip.style.opacity = 0; kick(); };
  wrap.append(el('div', { className: 'glegend' }, ...Object.entries(TYPE_COLOR).map(([t, c]) => el('span', {}, el('i', { style: `background:${c}` }), t))));
  kick();
}

/* =====================================================================
   2. Rhythm: habits, streaks, themes
   ===================================================================== */
function renderInsights(grid) {
  grid.style.columns = '1';
  const items = live(), wrap = el('div', { className: 'insights' }); grid.append(wrap);
  if (!items.length) { wrap.append(el('p', { className: 'meta', style: 'text-align:center;font-size:26px' }, 'Nothing to read yet. Save a few things first.')); return; }
  const day = 864e5, idx = (t) => Math.floor((t - new Date(t).getTimezoneOffset() * 60000) / day);
  const today = idx(Date.now()), byDay = new Map();
  items.forEach((i) => byDay.set(idx(i.created), (byDay.get(idx(i.created)) || 0) + 1));

  const week = items.filter((i) => Date.now() - i.created < 7 * day);
  const themes = (list) => { const c = {}; list.forEach((i) => (i.tags || []).filter((t) => !KINDS.includes(t)).forEach((t) => (c[t] = (c[t] || 0) + 1))); return Object.entries(c).sort((a, b) => b[1] - a[1]); };
  const topWeek = themes(week)[0];
  const [icon, word] = week.length === 0 ? ['🌙', 'still'] : week.length <= 3 ? ['☀️', 'calm'] : week.length <= 10 ? ['🌤️', 'breezy'] : ['⛈️', 'stormy'];

  let streak = 0; { let d = byDay.has(today) ? today : today - 1; while (byDay.has(d)) { streak++; d--; } }
  let longest = 0; { const days = [...byDay.keys()].sort((a, b) => a - b); let run = 0, prev = null; days.forEach((d) => { run = prev !== null && d === prev + 1 ? run + 1 : 1; longest = Math.max(longest, run); prev = d; }); }
  const wd = [0, 0, 0, 0, 0, 0, 0]; items.forEach((i) => wd[(new Date(i.created).getDay() + 6) % 7]++);
  const WD = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
  const first = items.reduce((m, i) => Math.min(m, i.created), Infinity);

  wrap.append(el('div', { className: 'weather' },
    el('span', {}, `${icon} Your mind is ${word}. `),
    topWeek ? el('span', {}, 'Mostly about ', el('em', {}, topWeek[0]), '.') : el('span', {}, week.length ? 'A little of everything.' : 'Nothing new this week.'),
    el('small', {}, `${week.length} saved in the last 7 days`)));

  const tile = (n, label) => el('div', { className: 'tile' }, el('b', {}, String(n)), el('span', {}, label));
  wrap.append(el('div', { className: 'tiles' }, tile(items.length, 'things in your mind'), tile(streak, `day streak${streak === 1 ? '' : 's'}`), tile(longest, 'longest streak'),
    tile(WD[wd.indexOf(Math.max(...wd))].slice(0, 3), 'your busiest day'), tile(Math.max(1, Math.round((Date.now() - first) / day)), 'days since you began')));

  // 26-week activity heatmap, Monday-first columns
  const heat = el('div', { className: 'heat' }); const lead = (new Date().getDay() + 6) % 7;
  for (let c = 0; c < 26; c++) for (let r = 0; r < 7; r++) {
    const d = today - lead + (c - 25) * 7 + r; if (d > today) { heat.append(el('i', { style: 'visibility:hidden' })); continue; }
    const n = byDay.get(d) || 0; const cell = el('i', { title: `${n} saved · ${fmtDate((d * day) + new Date().getTimezoneOffset() * 60000 + day / 2)}` });
    if (n) cell.style.background = `color-mix(in srgb, var(--accent) ${Math.min(100, 30 + n * 25)}%, transparent)`; heat.append(cell);
  }
  wrap.append(el('div', { className: 'panel' }, el('h4', {}, 'The last six months'), heat));

  const bars = (rows) => { const max = Math.max(1, ...rows.map((r) => r[1])); return el('div', { className: 'bars' }, rows.map(([l, n]) => el('div', { className: 'bar-row' }, el('span', {}, l), el('div', { className: 'track' }, el('i', { style: `width:${(n / max) * 100}%` })), el('span', {}, String(n))))); };
  const types = {}; items.forEach((i) => (types[i.type] = (types[i.type] || 0) + 1));
  wrap.append(el('div', { className: 'two' }, el('div', { className: 'panel' }, el('h4', {}, 'What fills your mind'), bars(themes(items).slice(0, 8))),
    el('div', { className: 'panel' }, el('h4', {}, 'How you save'), bars(Object.entries(types).sort((a, b) => b[1] - a[1])))));
}

/* =====================================================================
   3a. Time capsules: write now, open on a future date
   ===================================================================== */
const isSealed = (it) => it.type === 'capsule' && it.unlockAt > Date.now();

function sealedCardEl(it) {
  const c = el('div', { className: 'card capsule sealed' },
    el('div', { className: 'pad' }, el('div', { className: 'seal' }, '🔒'), el('h3', {}, it.title || 'Time capsule'),
      el('p', {}, `Sealed until ${fmtDate(it.unlockAt)}`), el('div', { className: 'src' }, `opens in ${daysUntil(it.unlockAt)} day${daysUntil(it.unlockAt) === 1 ? '' : 's'}`)));
  if (state.select?.has(it.id)) c.classList.add('sel');
  c.onclick = () => (state.select ? toggleSelect(it, c) : openSealed(it));
  return c;
}
function openSealed(it) {
  openOverlay(el('div', { className: 'modal focus settings' }, el('div', { className: 'side', style: 'text-align:center;align-items:center' },
    el('div', { className: 'seal big' }, '🔒'), el('h2', {}, it.title || 'Time capsule'),
    el('p', { className: 'meta' }, `Sealed ${fmtDate(it.created)} · opens ${fmtDate(it.unlockAt)} (in ${daysUntil(it.unlockAt)} days). Its words stay hidden in the app until then.`),
    el('div', { className: 'row' }, el('button', { className: 'pill', onclick: closeModal }, 'Close'), el('button', { className: 'pill ghost', onclick: () => { trashItem(it); closeModal(); } }, 'Delete')))));
}
async function newCapsule() {
  const tomorrow = new Date(Date.now() + 864e5).toISOString().slice(0, 10);
  const v = await ask('Seal a time capsule', [
    { key: 'title', label: 'Title (stays visible while sealed)' },
    { key: 'text', label: 'Write to your future self', multiline: true },
    { key: 'date', label: 'Opens on', type: 'date', value: tomorrow, hint: 'Until that day the contents are hidden. This is a promise to yourself, not encryption.' }], 'Seal it');
  if (!v || !v.text || !v.date) return;
  const at = new Date(`${v.date}T00:00:00`).getTime();
  if (!(at > Date.now())) return toast('Pick a date in the future');
  saveNote(v.text, v.title || 'Time capsule', 'capsule', { unlockAt: at }); render(); toast(`Sealed until ${fmtDate(at)}`);
}
function checkCapsules() {
  const fresh = live().filter((i) => i.type === 'capsule' && !isSealed(i) && !i.opened);
  if (!fresh.length) return;
  fresh.forEach((i) => (i.opened = true)); persist();
  toast(`A time capsule from ${fmtDate(fresh[0].created)} just opened`); setTimeout(() => openItem(fresh[0]), 700);
}

/* =====================================================================
   3b. Focus Room: full-screen writing with generated ambient sound
   ===================================================================== */
let amb = null;
function stopAmbient() { if (amb) { try { amb.ctx.close(); } catch { /* already closed */ } amb = null; } }
function startAmbient(kind, vol) {
  stopAmbient(); if (kind === 'off') return;
  const ctx = new AudioContext(), len = ctx.sampleRate * 6, buf = ctx.createBuffer(1, len, ctx.sampleRate), d = buf.getChannelData(0);
  if (kind === 'rain') for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
  else { let last = 0; for (let i = 0; i < len; i++) { last = (last + 0.02 * (Math.random() * 2 - 1)) / 1.02; d[i] = last * 3.5; } }
  const src = ctx.createBufferSource(); src.buffer = buf; src.loop = true;
  const f = ctx.createBiquadFilter(), gain = ctx.createGain(), scale = kind === 'rain' ? 0.35 : 0.9; gain.gain.value = vol * scale;
  if (kind === 'rain') { f.type = 'bandpass'; f.frequency.value = 2800; f.Q.value = 0.4; }
  else if (kind === 'waves') {
    f.type = 'lowpass'; f.frequency.value = 600;
    const lfo = ctx.createOscillator(), lg = ctx.createGain(); lfo.frequency.value = 0.11; lg.gain.value = gain.gain.value * 0.7; lfo.connect(lg); lg.connect(gain.gain); lfo.start();
  } else { f.type = 'lowpass'; f.frequency.value = 900; }
  src.connect(f); f.connect(gain); gain.connect(ctx.destination); src.start();
  amb = { ctx, gain, kind, scale };
}
function openFocusRoom(it) {
  if (it.type === 'note' && !String(it.title || '').trim() && !String(it.text || '').trim() && !it.image) blankNote = it; // a note left empty is removed when you close it, like any new note
  const ov = $('#overlay'); ov.hidden = true; ov.replaceChildren();
  const title = el('input', { className: 'fr-title fr-ui', value: it.title || '', placeholder: 'Untitled' });
  const area = el('textarea', { className: 'fr-text', placeholder: 'Just write…', value: it.text });
  const goal = el('input', { className: 'fr-goal', type: 'number', value: 300, min: 50, step: 50 });
  const fill = el('i'), count = el('span'), timer = el('span', {}, '0:00');
  const vol = el('input', { type: 'range', min: 0, max: 1, step: 0.05, value: 0.5, oninput() { if (amb) amb.gain.gain.value = +this.value * amb.scale; } });
  const words = () => (area.value.trim().match(/\S+/g) || []).length;
  const update = () => { const w = words(); count.textContent = `${w} word${w === 1 ? '' : 's'}`; fill.style.width = `${Math.min(100, (w / Math.max(1, +goal.value || 300)) * 100)}%`; };
  const sync = () => { it.title = title.value; it.text = area.value; retag(it); persist(); update(); };
  title.oninput = area.oninput = sync; goal.oninput = update;
  const t0 = Date.now(), tick = setInterval(() => { const s = Math.floor((Date.now() - t0) / 1000); timer.textContent = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; }, 1000);
  const kinds = [['off', 'silence'], ['rain', 'rain'], ['waves', 'waves'], ['brown', 'deep hum']];
  const btns = kinds.map(([k, label]) => el('button', { className: `fr-btn${k === 'off' ? ' on' : ''}`, onclick() { startAmbient(k, +vol.value); btns.forEach((b) => b.classList.toggle('on', b === this)); } }, label));
  const room = el('div', { id: 'focusroom' }, title, area,
    el('div', { className: 'fr-bottom fr-ui' }, count, el('span', {}, 'goal'), goal, el('div', { className: 'fr-bar' }, fill), timer, ...btns, vol,
      el('button', { className: 'fr-btn', onclick: () => leave() }, 'Leave  (Esc)')));
  const onKey = (e) => { if (e.key === 'Escape') { e.stopPropagation(); leave(); } else room.classList.add('typing'); };
  room.onmousemove = () => room.classList.remove('typing');
  function leave() { clearInterval(tick); stopAmbient(); document.removeEventListener('keydown', onKey, true); room.remove(); render(); openItem(it); }
  document.addEventListener('keydown', onKey, true);
  document.body.append(room); update(); area.focus(); area.setSelectionRange(area.value.length, area.value.length);
}

/* =====================================================================
   4. Export any view as a standalone web page
   ===================================================================== */
const viewTitle = () => (state.space ? db.spaces.find((s) => s.id === state.space)?.name : state.tag ? `#${state.tag}` : state.query || 'My Capsa');
function buildPage(list, title) {
  const safeUrl = (u) => (/^https?:\/\//i.test(u || '') ? esc(u) : '');
  const cards = list.map((i) => {
    const text = i.type === 'link' ? i.summary || i.text : i.text;
    const link = safeUrl(i.url);
    return `<article class="c ${esc(i.type)}">${i.image ? `<img src="${esc(i.image)}" alt="">` : ''}<div class="p">`
      + (i.title && i.type !== 'quote' ? `<h2>${link ? `<a href="${link}" target="_blank" rel="noopener">${esc(i.title)}</a>` : esc(i.title)}</h2>` : '')
      + (text ? `<p>${esc(text)}</p>` : '') + (i.site ? `<small>${esc(i.site)}</small>` : '')
      + ((i.tags || []).length ? `<div class="t">${i.tags.slice(0, 4).map((t) => `<span>${esc(t)}</span>`).join('')}</div>` : '') + '</div></article>';
  }).join('');
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(title)}</title><style>
:root{--bg:#F9FAFC;--card:#fff;--ink:#111;--mute:#7c7f86;--acc:#B01726}
@media(prefers-color-scheme:dark){:root{--bg:#111214;--card:#1a1b1e;--ink:#f3f3f4;--mute:#8d9097}}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--ink);font:16px/1.55 system-ui,sans-serif}
header{padding:9vh 6vw 4vh}h1{margin:0;font:400 clamp(44px,8vw,110px)/.95 "Instrument Serif",Georgia,serif;letter-spacing:-.025em}
header p{color:var(--mute);margin:14px 0 0}main{columns:4 260px;column-gap:20px;padding:0 6vw 8vh}
.c{break-inside:avoid;margin:0 0 20px;background:var(--card);border-radius:20px;overflow:hidden;box-shadow:0 6px 24px rgba(0,0,0,.06)}
.c img{display:block;width:100%}.p{padding:16px 18px 18px}h2{font:400 24px/1.12 "Instrument Serif",Georgia,serif;margin:0 0 6px}
h2 a{color:inherit;text-decoration:none}h2 a:hover{color:var(--acc)}.p p{margin:0;color:var(--mute);white-space:pre-wrap}
.quote p{font:italic 22px/1.3 Georgia,serif;color:var(--ink)}.quote{border-left:4px solid var(--acc)}small{display:block;margin-top:10px;color:var(--acc)}
.t{display:flex;gap:4px;flex-wrap:wrap;margin-top:10px}.t span{font-size:11px;background:var(--bg);color:var(--mute);padding:1px 8px;border-radius:99px}
footer{padding:0 6vw 6vh;color:var(--mute);font-size:13px}</style></head><body>
<header><h1>${esc(title)}</h1><p>${list.length} thing${list.length === 1 ? '' : 's'} · ${esc(fmtDate(Date.now()))}</p></header><main>${cards}</main>
<footer><svg style="width:18px;height:18px;vertical-align:-4px;margin-right:6px" viewBox="0 0 512 512" aria-hidden="true"><defs> <linearGradient id="lbg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#C8202C"/><stop offset=".45" stop-color="#9C1220"/><stop offset="1" stop-color="#5F0814"/></linearGradient> <radialGradient id="lhi" cx=".28" cy=".12" r=".7"><stop offset="0" stop-color="#fff" stop-opacity=".22"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></radialGradient> </defs> <rect width="512" height="512" rx="116" fill="url(#lbg)"/> <rect width="512" height="512" rx="116" fill="url(#lhi)"/> <path transform="translate(141.20 400.20) scale(0.4 -0.4)" d="M256 -9 Q150 -9 102.5 58.0 Q55 125 55 252 Q55 313 70.0 379.0 Q85 445 113.5 507.5 Q142 570 182.0 620.0 Q222 670 272.5 700.0 Q323 730 382 730 Q452 730 509 683 Q519 675 516 661 L486 510 Q483 494 471 494 Q459 494 459 510 L458 549 Q456 632 434.0 667.0 Q412 702 371 702 Q332 702 296.0 670.5 Q260 639 229.0 586.5 Q198 534 174.5 470.5 Q151 407 138.0 343.0 Q125 279 125 224 Q125 134 152.5 77.0 Q180 20 244 20 Q282 20 311.5 47.5 Q341 75 372 142 L394 189 Q399 201 409 201 Q425 201 420 182 L380 26 Q376 11 364 8 Q347 2 315.0 -3.5 Q283 -9 256 -9 Z" fill="#fff"/></svg>Made with Capsa</footer></body></html>`;
}
async function exportPage() {
  const list = visible().filter((i) => !isSealed(i));
  if (!list.length) return toast('Nothing to export in this view');
  const v = await ask('Export as a web page', [{ key: 'title', label: 'Page title', value: viewTitle() }], 'Export');
  if (!v) return;
  const saved = await window.mind.exportHtml({ html: buildPage(list, v.title || viewTitle()), name: (v.title || 'capsa').replace(/[^\w -]+/g, '').trim() || 'capsa' });
  if (saved) toast('Page exported');
}

/* =====================================================================
   Explore menu (the ✦ button) ties them together
   ===================================================================== */
function openExplore(btn) {
  $('#more')?.remove();
  const go = (patch) => () => { state = { ...state, tag: null, space: null, type: null, select: null, ...patch }; render(); };
  const rows = [
    ['✦', 'Constellation', 'See how everything connects', go({ view: 'graph' })],
    ['☀', 'Rhythm', 'Your streaks, rhythm and themes', go({ view: 'insights' })],
    ['✧', 'Rediscover', 'Rediscover things you forgot', go({ view: 'serendipity' })],
    ['◐', 'Moodboards', 'Your images, sorted by color', go({ view: 'moodboard' })],
    ['⌖', 'Pick a color from the screen', 'Save any color you see, with its name and codes', pickScreenColor],
    ['▶', 'Add video files…', 'Keep local videos with a thumbnail and length', addVideoFiles],
    ['▤', 'Add PDF files…', 'Keep PDFs with searchable text and an in-app reader', addPdfFiles],
    ['📖', 'Reading list', 'Things to read later, with reading time', go({ view: 'later', laterFilter: null })],
    ['⏰', 'Reminders', 'Items you asked to be reminded about', go({ view: 'reminders' })],
    ['▣', 'Archive', 'Out of sight, never deleted', go({ view: 'archive' })],
    ['#', 'Manage tags', 'Rename, merge or remove tags everywhere', openTagManager],
    ['⏳', 'Seal a time capsule', 'Write to your future self', newCapsule],
    ['✎', 'Focus Room', 'Distraction-free writing with ambient sound', () => openFocusRoom(saveNote('', ''))],
    ['☑', 'Tasks', 'Every checkbox from every note, in one list', go({ view: 'tasks' })],
    ['☼', "Today's note", 'A fresh daily page with a to-do list (Ctrl+D)', dailyNote],
    ['⇩', 'Import…', 'Browser bookmarks, notes and image folders', () => runImport('files')],
    ['⇪', 'Export view as a web page', 'Share a Collection, tag or search', exportPage]];
  const m = el('div', { id: 'more' }, rows.map(([ic, l, d, fn]) => el('div', { className: 'more-row', onclick: () => { m.remove(); fn(); } }, el('span', { className: 'ic' }, ic), el('div', {}, el('b', {}, l), el('small', {}, d)))));
  const r = btn.getBoundingClientRect(); m.style.top = `${r.bottom + 8}px`; m.style.right = `${Math.max(12, innerWidth - r.right)}px`;
  document.body.append(m);
  setTimeout(() => document.addEventListener('click', function off(e) { if (!m.contains(e.target)) { m.remove(); document.removeEventListener('click', off); } }), 0);
}
$('#exploreBtn').onclick = (e) => openExplore(e.currentTarget);
