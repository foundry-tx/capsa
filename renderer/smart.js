/* =====================================================================
   Smart search, photo understanding and better text reading

   Three open-source models, all running in background workers on this computer (the files ship inside the app; nothing is uploaded):
     SigLIP (Apache)  turns a picture, or a few words, into numbers that mean "what this is about". "puppy" finds a dog photo.
     MiniLM (Apache)  does the same for sentences, so a note about a "dentist appointment" is found by "teeth checkup".
     PaddleOCR (Apache) reads text in photos and screenshots far better than the older Tesseract engine.
   Each saved picture or note is turned into numbers once ("learned"), stored with the item, and searches compare against them.
   If the models are missing or fail, everything quietly falls back to the older keyword search and Tesseract.
   ===================================================================== */
const SMART_V = 1;
const AI_BASE = 'mind-ai://f/';
const smartEnabled = () => { try { return localStorage.getItem('smart') !== 'off'; } catch { return true; } };
const _sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const aiBroken = {};          // file -> true once a worker could not start (models missing, blocked): do not retry this session
const aiWorkers = {};

/* ---------- workers ---------- */
function aiWorker(file) {
  if (aiWorkers[file]) return aiWorkers[file];
  let w = null, n = 0, busy = 0, idle = 0; const pend = new Map();
  const fail = (err) => { for (const p of pend.values()) p.rej(err); pend.clear(); };
  const post = (op, args) => new Promise((res, rej) => { const id = ++n; pend.set(id, { res, rej }); w.postMessage({ id, op, args }); });
  const api = {
    async call(op, ...args) {
      clearTimeout(idle); busy++;
      try { await api.ready; return await post(op, args); }
      finally { if (--busy === 0) idle = setTimeout(api.stop, 120000); } // models use a few hundred MB: let go of them when idle
    },
    stop() { clearTimeout(idle); if (w) { w.terminate(); w = null; } fail(new Error('stopped')); if (aiWorkers[file] === api) delete aiWorkers[file]; },
  };
  api.ready = (async () => {
    const got = await fetch(AI_BASE + file); if (!got.ok) throw new Error(`${file} is missing`);
    const code = await got.text(); // a worker may only start from a blob: here, not from a file path
    w = new Worker(URL.createObjectURL(new Blob([code], { type: 'text/javascript' })), { type: 'module' });
    w.onmessage = (e) => { const p = pend.get(e.data.id); if (!p) return; pend.delete(e.data.id); e.data.ok ? p.res(e.data.data) : p.rej(new Error(e.data.error)); };
    w.onerror = (e) => fail(new Error(e.message || 'worker error'));
    await post('init', [AI_BASE]);
  })();
  api.ready.catch(() => { aiBroken[file] = true; api.stop(); });
  return (aiWorkers[file] = api);
}
async function aiCall(file, op, ...args) {
  if (aiBroken[file]) throw new Error('smart features are unavailable');
  return aiWorker(file).call(op, ...args);
}
const dataUrlToBlob = (u) => { const m = /^data:([^;,]*)(;base64)?,(.*)$/s.exec(u); if (!m) throw new Error('bad data url'); const bin = m[2] ? atob(m[3]) : decodeURIComponent(m[3]); const a = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) a[i] = bin.charCodeAt(i); return new Blob([a], { type: m[1] || 'image/png' }); };
const blobOf = async (src) => (src.startsWith('data:') ? dataUrlToBlob(src) : (await fetch(src)).blob());

/* ---------- learning the library (background) ---------- */
const isSvgSrc = (s) => /\.svg$/i.test(s || '');
const vecOk = (it) => !!it.vec && typeof it.vec === 'object' && it.vec.v === SMART_V;
// Pictures are learned with SigLIP into vec.s (768 numbers). Older libraries have CLIP numbers in vec.c: those are dropped and relearned.
const needsClip = (it) => !it.trashed && it.type === 'image' && localImg(it) && !isSvgSrc(it.image) && !(vecOk(it) && typeof it.vec.s === 'string');
const textOf = (it) => {
  if (it.type === 'image' && !(it.ocr || it.summary || it.text)) return ''; // a picture with no words is understood by SigLIP alone
  const cut = (v) => (typeof v === 'string' ? v.slice(0, 800) : ''); // trim each part first: joining whole articles and books made this scan take seconds
  return [cut(it.title), cut(it.summary), (it.tags || []).slice(0, 20).join(' '), isSealed(it) ? '' : cut(it.text), cut(it.ocr), cut(it.article)].filter(Boolean).join('. ').replace(/\s+/g, ' ').slice(0, 800);
};
const needsMini = (it) => {
  if (it.trashed) return false;
  const t = textOf(it); if (t.length < 12) return false;
  return !(vecOk(it) && typeof it.vec.t === 'string' && it.vec.h === SmartCore.hash(t));
};
const needsLearning = (it) => needsClip(it) || needsMini(it);

let smartRunning = false, smartDone = 0, smartTotal = 0;
async function smartQueue() {
  if (smartRunning || !smartEnabled() || aiBroken['worker.js']) return;
  smartRunning = true; let todo = [], sinceSave = 0, fails = 0, failed = [], waited = 0;
  try {
    for (;;) {
      if (!smartEnabled()) break;
      if (typeof detecting !== 'undefined' && detecting && waited < 10) { waited++; await _sleep(2000); continue; } // the older background jobs go first, but never wait on them for more than ~20 seconds
      if (!todo.length) { todo = db.items.filter(needsLearning); smartTotal = todo.length; smartDone = 0; if (!todo.length) break; }
      const it = todo.shift(); smartDone++;
      if (it.trashed || !needsLearning(it)) continue;
      setStatus(`Learning your library… ${todo.length + 1} left`);
      const began = performance.now();
      try {
        if (needsClip(it)) { const v = await aiCall('worker.js', 'picImage', await blobOf(it.image)); const o = vecOk(it) ? it.vec : (it.vec = { v: SMART_V }); o.s = SmartCore.toB64(v); delete o.c; }
        if (needsMini(it)) { const t = textOf(it); const [v] = await aiCall('worker.js', 'sentence', [t]); const o = vecOk(it) ? it.vec : (it.vec = { v: SMART_V }); o.t = SmartCore.toB64(v); o.h = SmartCore.hash(t); }
        for (const f of failed) markFailed(f); failed = []; fails = 0; // the models work, so those earlier failures are really bad files: stop retrying them
      } catch {
        // Is it this picture, or the setup? A tiny test sentence tells them apart: if the models answer, only this item is bad,
        // so it is set aside and smart search carries on. (A corrupt photo, an empty file or an image bomb must never turn it off.)
        let healthy = false; try { await aiCall('worker.js', 'sentence', ['ok']); healthy = true; } catch { /* the models really are down */ }
        if (healthy) { markFailed(it); failed = []; fails = 0; continue; }
        failed.push(it);
        if (++fails >= 3) { aiBroken['worker.js'] = true; toast('Smart search could not start, so Capsa will keep using plain search'); break; } // never mark items on a broken setup
        continue;
      }
      await _sleep(Math.min(500, (performance.now() - began) * (document.hasFocus() ? 1.5 : 0.1))); // while you use Capsa it works about 40% of the time, so scrolling and typing stay smooth; when you are away it hurries up and finishes sooner
      if (++sinceSave >= 8) { persist(); sinceSave = 0; settleAll(); await _sleep(30); } // pictures just learned get their detections double-checked
    }
  } finally { smartRunning = false; if (sinceSave) persist(); setStatus(''); settleAll(); }
}
function markFailed(it) { const o = vecOk(it) ? it.vec : (it.vec = { v: SMART_V }); if (needsClip(it)) { o.s = ''; delete o.c; } if (needsMini(it)) { o.t = ''; o.h = SmartCore.hash(textOf(it)); } }
const _detectQueueBase = detectQueue;
detectQueue = async function () { try { await _detectQueueBase(); } finally { settleAll(); suggestFaces(); setTimeout(smartQueue, 500); } };
setTimeout(smartQueue, 4000);
setInterval(() => { if (smartEnabled() && !smartRunning) smartQueue(); }, 120000); // pick up newly saved things

/* ---------- searching ---------- */
const _decoded = new WeakMap();
function decodedVec(it) {
  const v = it.vec; if (!v || v.v !== SMART_V) return null;
  let d = _decoded.get(v);
  if (!d) { d = { c: SmartCore.goodVec(v.s, 768) ? SmartCore.fromB64(v.s) : null, t: SmartCore.goodVec(v.t, 384) ? SmartCore.fromB64(v.t) : null }; _decoded.set(v, d); }
  return d;
}
let _spell = null;
const spellbook = () => _spell ??= fetch(AI_BASE + 'clip/vocab.json').then((r) => r.json())
  .then((v) => SmartCore.buildSpell(Object.entries(v).filter(([k]) => k.endsWith('</w>')).sort((a, b) => a[1] - b[1]).map(([k]) => k.slice(0, -4)))).catch(() => null);
const _qCache = new Map();
async function queryVecs(q) {
  if (_qCache.has(q)) return _qCache.get(q);
  const sp = await spellbook(), variants = sp ? SmartCore.fixQuery(q, sp) : []; // "pancackes" is also searched as "pancakes"
  const clip = await aiCall('worker.js', 'picText', [q, ...variants]);
  const mini = await aiCall('worker.js', 'sentence', [q, ...variants.slice(0, 1)]);
  const out = { clip, mini, variants };
  _qCache.set(q, out); if (_qCache.size > 30) _qCache.delete(_qCache.keys().next().value);
  return out;
}
let smartHits = { q: '', map: new Map(), seq: 0 }, _smartTimer = 0, _seq = 0;
async function smartMatch(q) { // id -> how good a match (about 1 = clear), for the picture and note vectors learned so far
  const qv = await queryVecs(q);
  const clipScored = [], miniScored = [];
  for (const it of db.items) {
    if (it.trashed) continue; const d = decodedVec(it); if (!d) continue;
    if (d.c) { let s = -1; for (const v of qv.clip) s = Math.max(s, SmartCore.cosine(v, d.c)); clipScored.push([it.id, s]); }
    if (d.t) { let s = -1; for (const v of qv.mini) s = Math.max(s, SmartCore.cosine(v, d.t)); miniScored.push([it.id, s]); }
  }
  const map = new Map(); // picture and note matches share one scale so they can be ranked together
  // SigLIP scores are small numbers: on test photos real matches scored 0.05 to 0.14 and nonsense searches at most about 0.05.
  // A match needs 0.05 and must stand out from the library, unless it reaches 0.07, which only real matches did.
  for (const [id, s] of SmartCore.pick(clipScored, { floor: 0.05, margin: 0.03, z: 4.2, sure: 0.07 })) map.set(id, Math.min(1.6, s / 0.08));
  for (const [id, s] of SmartCore.pick(miniScored, { floor: 0.4, margin: 0.14 })) map.set(id, Math.max(map.get(id) || 0, s / 0.7));
  return map;
}
async function runSmart(q) {
  const mine = ++_seq;
  try {
    if (!db.items.some((it) => !it.trashed && vecOk(it))) return;
    const map = await smartMatch(q);
    if (mine !== _seq) return; // the search box changed while we were thinking
    smartHits = { q, map, seq: mine };
    if (state.query === q) render();
  } catch { /* smart search is a bonus: keyword search already answered */ }
}
function scheduleSmart(q) {
  clearTimeout(_smartTimer);
  q = String(q || '').trim();
  if (!smartEnabled() || aiBroken['worker.js'] || q.length < 2 || q.includes('"')) { _seq++; if (smartHits.map.size) { smartHits = { q: '', map: new Map(), seq: 0 }; } return; } // "quoted words" mean exactly that
  _smartTimer = setTimeout(() => runSmart(state.query.trim()), 280);
}
{
  const prev = search.oninput;
  search.oninput = (e) => { prev(e); scheduleSmart(search.value); };
  search.addEventListener('focus', () => { if (smartEnabled() && !aiBroken['worker.js'] && db.items.some(vecOk)) aiCall('worker.js', 'warm').catch(() => {}); }); // load the text models while you are about to type
}
const _matchesBase = matches;
matches = function (it, q) { return _matchesBase(it, q) || (q === state.query && smartHits.q === q.trim() && smartHits.map.has(it.id)); };
const _visibleSmart = visible;
visible = function () {
  const list = _visibleSmart();
  if (state.query && smartHits.q === state.query.trim() && smartHits.map.size && !state.color && state.view !== 'moodboard') {
    const sc = searchScores(state.query), strict = sc.strict;
    const words = _fold(state.query).split(/\s+/).filter(Boolean), literal = new Set();
    for (const it of list) { // does the item really contain the words you typed, or only related / near-spelled ones?
      if (!strict.has(it.id)) continue;
      const t = _fold(`${it.title} ${isSealed(it) ? '' : it.text} ${(it.tags || []).join(' ')} ${it.summary || ''} ${it.ocr || ''} ${it.site || ''}`);
      if (words.every((w) => t.includes(w))) literal.add(it.id);
    }
    // your exact words first, then smart matches, then looser keyword matches (related words, near spellings), then partial-word matches
    const rank = (it) => (literal.has(it.id) ? 1e6 + strict.get(it.id) : smartHits.map.has(it.id) ? 5e5 + smartHits.map.get(it.id) : strict.has(it.id) ? 4e5 + strict.get(it.id) : sc.map.get(it.id) || 0);
    list.sort((a, b) => rank(b) - rank(a));
  }
  return list;
};

/* ---------- reading text in pictures ---------- */
let ocrFails = 0;
const smartOcrReady = () => smartEnabled() && !aiBroken['ocr-worker.js'] && ocrFails < 3;
const wordChars = (t) => (String(t || '').match(/[\p{L}\p{N}]/gu) || []).length;
async function readWithBest(blob, fallback) {
  if (!smartOcrReady()) return fallback();
  let paddle = null;
  try { paddle = await aiCall('ocr-worker.js', 'read', blob); ocrFails = 0; } catch { ocrFails++; return fallback(); }
  if (paddle && wordChars(paddle.text) >= 8) return { ok: true, text: paddle.text, confidence: paddle.confidence, engine: 'paddle' };
  // little or nothing found: the older engine knows accented European languages and long plain pages, so give it a go as a second opinion
  const old = await fallback().catch(() => null);
  if (old && old.ok && wordChars(old.text) > wordChars(paddle && paddle.text)) return { ...old, engine: 'paddle' }; // 'paddle' = the new engine did run on this picture
  return { ok: true, text: (paddle && paddle.text) || '', confidence: paddle ? paddle.confidence : 0, engine: 'paddle' };
}
const smartOcr = async (src) => readWithBest(await blobOf(src), () => window.mind.ocr(src));
const smartOcrData = async (dataUrl) => readWithBest(dataUrlToBlob(dataUrl), () => window.mind.ocrData(dataUrl));
