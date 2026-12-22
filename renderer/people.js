'use strict';
// People, faces and objects in images (offline, inside this window), plus books (ISBN), QR codes and video-player screenshots.
// Privacy: this only finds WHETHER and WHERE people appear. It never identifies anyone and keeps no face data,
// only counts and outline boxes. Nothing is uploaded. Loaded after detect.js; shares app globals.

// Matching faces to names you gave is off until you switch it on in Settings (it needs one more model, and keeps a list of numbers per face).
const faceMatchOn = () => { try { return localStorage.getItem('faces') === 'on'; } catch { return false; } };
// A very close face match can also name a picture by itself, but only when this second switch is on. Wrong matches are possible, so it is off by default.
const faceAutoOn = () => { try { return faceMatchOn() && localStorage.getItem('facesAuto') === 'on'; } catch { return false; } };
const objectsEnabled = () => { try { return localStorage.getItem('objects') !== 'off'; } catch { return true; } };

/* =====================================================================
   The detection engine (loaded the first time it is needed)
   ===================================================================== */
const loadScript = (src) => new Promise((res, rej) => { const s = document.createElement('script'); s.src = src; s.onload = res; s.onerror = () => rej(new Error(`missing ${src}`)); document.head.append(s); });
let humanP = null, objectsBroken = false;
function humanConfig(backend) {
  return {
    backend, modelBasePath: 'mind-model://m/', cacheModels: false, debug: false, async: true, warmup: 'none', softwareKernels: true, filter: { enabled: false },
    face: { enabled: true, detector: { modelPath: 'blazeface.json', maxDetected: 12, minConfidence: 0.5, rotation: false },
      mesh: { enabled: false }, iris: { enabled: false }, description: { enabled: faceMatchOn(), modelPath: 'faceres.json' }, emotion: { enabled: false }, antispoof: { enabled: false }, liveness: { enabled: false } },
    body: { enabled: false }, hand: { enabled: false }, gesture: { enabled: false }, segmentation: { enabled: false },
    object: { enabled: true, modelPath: 'centernet.json', minConfidence: 0.45, maxDetected: 20, iouThreshold: 0.4 },
  };
}
function loadHuman() {
  if (humanP) return humanP;
  humanP = (async () => {
    await loadScript('vendor/human/human.js');
    const H = window.Human;
    let human = new H.Human(humanConfig('webgl'));
    try { await human.init(); await human.load(); } catch { human = new H.Human(humanConfig('cpu')); await human.init(); await human.load(); } // no usable GPU: slower but works
    return human;
  })();
  humanP.catch(() => { humanP = null; }); // allow a retry next time
  return humanP;
}
async function detectObjects(src) {
  const human = await loadHuman(), img = await loadImg(src), W = img.naturalWidth, H = img.naturalHeight;
  const sc = Math.min(1, 640 / Math.max(W, H)), c = document.createElement('canvas'); // big photos are shrunk first: faster, less memory
  c.width = Math.max(1, Math.round(W * sc)); c.height = Math.max(1, Math.round(H * sc));
  c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
  const r = await human.detect(c);
  return {
    objects: (r.object || []).map((o) => ({ label: String(o.label || o.class || '').toLowerCase(), score: o.score, box: o.boxRaw })),
    faces: (r.face || []).map((f) => ({ score: f.boxScore || f.score || 0, box: f.boxRaw, emb: faceMatchOn() && Array.isArray(f.embedding) ? f.embedding : null })),
  };
}

/* =====================================================================
   What the findings mean: tags and sections
   ===================================================================== */
const mk = (tag, section, weight) => ({ tag, section, weight });
const group = (labels, info) => Object.fromEntries(labels.map((l) => [l, info]));
const OBJ_INFO = {
  person: mk('person', 'people', 4), book: mk('book', 'reading', 3.5), laptop: mk('laptop', 'work', 1.5), keyboard: mk('computer', 'work', 1), mouse: mk('computer', 'work', 1),
  tv: mk('screen', '', 0), 'cell phone': mk('phone', '', 0), 'potted plant': mk('plant', 'nature', 2.5), suitcase: mk('luggage', 'travel', 3), backpack: mk('bag', 'travel', 1),
  ...group(['banana', 'apple', 'sandwich', 'orange', 'broccoli', 'carrot', 'hot dog', 'pizza', 'donut', 'cake'], mk('food', 'food', 3)),
  ...group(['cup', 'bottle', 'wine glass', 'bowl', 'fork', 'knife', 'spoon'], mk('tableware', 'food', 1.2)),
  ...group(['bird', 'cat', 'dog', 'horse', 'sheep', 'cow', 'elephant', 'bear', 'zebra', 'giraffe'], mk('animal', 'nature', 3)),
  ...group(['bicycle', 'car', 'motorcycle', 'airplane', 'bus', 'train', 'truck', 'boat'], mk('vehicle', 'travel', 2)),
  ...group(['sports ball', 'frisbee', 'skis', 'snowboard', 'kite', 'baseball bat', 'baseball glove', 'skateboard', 'surfboard', 'tennis racket'], mk('sports', 'health', 2)),
  ...group(['chair', 'couch', 'bed', 'dining table', 'toilet'], mk('furniture', '', 0)),
};
const needsObjects = (it) => !it.trashed && it.type === 'image' && it.objDone !== 1 && localImg(it) && !/\.svg$/i.test(it.image);

/* ---------- double-checking what was found ----------
   The object finder (80 everyday classes) is fast but often sure and wrong: a cat's face becomes a "person", the yellow blur
   under it a "banana", and "banana" then files the picture under Food. SigLIP, which already understands every picture here for
   search, is asked which of the same names (plus a few scenes) fits the whole picture best. A finding is kept only if its name
   is among the 3 closest. When SigLIP has not seen the picture yet, only very sure findings are used for the time being. */
const COCO = ['person', 'bicycle', 'car', 'motorcycle', 'airplane', 'bus', 'train', 'truck', 'boat', 'traffic light', 'fire hydrant', 'stop sign', 'parking meter', 'bench', 'bird', 'cat', 'dog', 'horse', 'sheep', 'cow', 'elephant', 'bear', 'zebra', 'giraffe', 'backpack', 'umbrella', 'handbag', 'tie', 'suitcase', 'frisbee', 'skis', 'snowboard', 'sports ball', 'kite', 'baseball bat', 'baseball glove', 'skateboard', 'surfboard', 'tennis racket', 'bottle', 'wine glass', 'cup', 'fork', 'knife', 'spoon', 'bowl', 'banana', 'apple', 'sandwich', 'orange', 'broccoli', 'carrot', 'hot dog', 'pizza', 'donut', 'cake', 'chair', 'couch', 'potted plant', 'bed', 'dining table', 'toilet', 'tv', 'laptop', 'mouse', 'remote', 'keyboard', 'cell phone', 'microwave', 'oven', 'toaster', 'sink', 'refrigerator', 'book', 'clock', 'vase', 'scissors', 'teddy bear', 'hair drier', 'toothbrush'];
const SCENES = ['landscape', 'building', 'document', 'screenshot', 'drawing', 'painting', 'room', 'flower', 'tree', 'street', 'sky', 'sea', 'mountain', 'statue', 'map', 'toy']; // other things a picture may be of: they take probability away from a wrong object
const OBJ_LABELS = [...new Set([...COCO, ...Object.keys(OBJ_INFO), ...SCENES])];
const OBJ_KEEP_RANK = 3, OBJ_SURE = 0.9, OBJ_SURE_RANK = 16;   // a finding must be among the 3 closest names; one the finder is 90% sure of is allowed to be among the 16 closest
let _objLabelVecs = null;
const objLabelVecs = () => (_objLabelVecs ||= aiCall('worker.js', 'picText', OBJ_LABELS.map((l) => `a photo of ${/^[aeiou]/.test(l) ? 'an' : 'a'} ${l}`)).catch((e) => { _objLabelVecs = null; throw e; }));
// null when SigLIP has no numbers for this picture yet (or is off).
async function objectVerdict(it) {
  if (typeof smartEnabled !== 'function' || !smartEnabled() || aiBroken['worker.js']) return null;
  const d = decodedVec(it); if (!d || !d.c) return null;
  const ranked = SmartCore.rankNames(d.c, await objLabelVecs());
  return { rank: new Map(ranked.map((r, k) => [OBJ_LABELS[r.i], k])), top: { label: OBJ_LABELS[ranked[0].i], s: ranked[0].s, margin: ranked[0].s - ranked[1].s } };
}
const r3 = (n) => Math.round(n * 1000) / 1000;
const packRaw = (d) => ({ o: d.objects.filter((o) => o.score >= 0.5).slice(0, 24).map((o) => [o.label, Math.round(o.score * 100), ...o.box.map(r3)]), f: d.faces.filter((f) => f.score >= 0.5).slice(0, 12).map((f) => [Math.round(f.score * 100), ...f.box.map(r3)]) });
const unpackRaw = (r) => ({ objects: (r.o || []).map(([label, s, ...box]) => ({ label, score: s / 100, box })), faces: (r.f || []).map(([s, ...box]) => ({ score: s / 100, box })) });
const unpackBoxes = (boxes) => ({ objects: boxes.filter((b) => b.label !== 'face').map((b) => ({ label: b.label, score: b.score / 100, box: b.box })), faces: boxes.filter((b) => b.label === 'face').map((b) => ({ score: b.score / 100, box: b.box })) }); // pictures read before findings were kept whole

// Remove what an earlier pass added (never a tag the person typed themselves).
function dropObjectTags(it) {
  const mine = new Set(it.objTags || ['person', 'people', 'group', 'face', 'portrait-photo', ...(it.objects || []).flatMap((o) => [o.label, OBJ_INFO[o.label] && OBJ_INFO[o.label].tag])].filter(Boolean));
  const manual = new Set(it.manualTags || []);
  it.tags = (it.tags || []).filter((t) => !mine.has(t) || manual.has(t)); it.objTags = [];
}
function applyObjects(it, d, verdict) {
  it.objDone = 1; it.objChecked = verdict ? 1 : 0;
  dropObjectTags(it);
  const ok = (label, score) => { if (!verdict) return true; const r = verdict.rank.has(label) ? verdict.rank.get(label) : 99; return r < OBJ_KEEP_RANK || (score >= OBJ_SURE && r < OBJ_SURE_RANK); };
  const minObj = verdict ? 0.5 : 0.7, minFace = verdict ? 0.5 : 0.8;
  const strong = d.objects.filter((o) => o.score >= minObj && ok(o.label, o.score)), faces = d.faces.filter((f) => f.score >= minFace && ok('person', f.score)), counts = {};
  strong.forEach((o) => { const c = (counts[o.label] ||= { label: o.label, count: 0 }); c.count++; });
  const people = Math.max(counts.person ? counts.person.count : 0, faces.length);
  it.people = people; it.faces = faces.length;
  it.objects = Object.values(counts).filter((c) => c.label !== 'person').sort((a, b) => b.count - a.count).slice(0, 8);
  // The closest name is added even if the finder missed it (it knows "cat" for a close-up the finder calls a banana), when it clearly stands out.
  if (verdict) { const t = verdict.top; if (OBJ_INFO[t.label] && t.label !== 'person' && t.s >= OBJ_TOP_MIN && t.margin >= OBJ_TOP_MARGIN && !it.objects.some((o) => o.label === t.label)) it.objects.unshift({ label: t.label, count: 1 }); }
  it.boxes = [...strong.map((o) => ({ label: o.label, score: Math.round(o.score * 100), box: o.box.map(r3) })), ...faces.map((f) => ({ label: 'face', score: Math.round(f.score * 100), box: f.box.map(r3) }))].slice(0, 16);
  const add = (t) => { if (addDetectTag(it, t)) (it.objTags ||= []).push(String(t).toLowerCase()); };
  if (people) { add('person'); if (people >= 2) add('people'); if (people >= 3) add('group'); }
  if (faces.length) add('face');
  if (people === 1 && faces.length === 1 && faces[0].box[2] * faces[0].box[3] >= 0.04) add('portrait-photo');
  it.objects.slice(0, 6).forEach((o) => { const inf = OBJ_INFO[o.label]; add(o.label); if (inf && inf.tag !== o.label) add(inf.tag); });
}
const OBJ_TOP_MIN = 0.06, OBJ_TOP_MARGIN = 0.012;   // how close, and how far ahead of the runner-up, the closest name must be to be added
// Few colours and big flat areas also describe a black-and-white photo with a dark, blurred background, so a picture the quick check
// called an illustration is asked once more: is it closer to "a photograph" or to a drawing?
const KIND_MARGIN = 0.01; // tested: a black-and-white photo scored +0.017 and a real illustration -0.042
let _kindVecs = null;
const kindVecs = () => (_kindVecs ||= aiCall('worker.js', 'picText', ['a photograph', 'an illustration', 'a drawing or cartoon', 'a painting']).catch((e) => { _kindVecs = null; throw e; }));
const needsKind = (it) => !it.trashed && it.type === 'image' && it.imageKind === 'illustration' && !it.kindChecked;
async function checkKind(it) {
  let d; try { d = decodedVec(it); } catch { return false; } if (!d || !d.c) return false;
  const [ph, il, dr, pa] = await kindVecs(), cs = SmartCore.cosine, sp = cs(ph, d.c), si = Math.max(cs(il, d.c), cs(dr, d.c), cs(pa, d.c));
  it.kindChecked = 1; it.kindScore = [Math.round(sp * 1000) / 1000, Math.round(si * 1000) / 1000];
  if (sp - si >= KIND_MARGIN) { it.imageKind = 'photo'; it.tags = (it.tags || []).filter((t) => t !== 'illustration'); addDetectTag(it, 'photo'); autoSection(it); dirty.add(it.id); } else dirty.add(it.id);
  return true;
}
const needsSettle = (it) => !it.trashed && it.type === 'image' && it.objDone === 1 && it.objChecked == null; // found before, never double-checked
// Double-check one picture. Returns false while it is still waiting for SigLIP to see the picture.
async function settleObjects(it, raw) {
  let verdict = null; try { verdict = await objectVerdict(it); } catch { /* models unavailable */ }
  const gone = typeof smartEnabled === 'function' && (!smartEnabled() || aiBroken['worker.js'] || (vecOk(it) && it.vec.s === '')); // no numbers will ever come
  if (!verdict && !gone) return false;
  applyObjects(it, raw || (it.raw ? unpackRaw(it.raw) : unpackBoxes(it.boxes || [])), verdict); autoSection(it); dirty.add(it.id); return true;
}
let settling = false;
async function settleAll() {
  if (settling) return; settling = true;
  try { let n = 0; for (const it of db.items.filter((i) => needsSettle(i) || needsKind(i))) { if ((needsKind(it) ? await checkKind(it).catch(() => false) : await settleObjects(it)) && ++n % 20 === 0) { persist(); await _sleep(50); } } if (n) { persist(); if ($('#overlay').hidden) render(); } }
  finally { settling = false; }
}
/* ---------- names you gave, matched to faces ----------
   Capsa never decides who a person is. When you name a picture that shows one face, that face becomes an example of that name.
   Other pictures whose face looks the same get the name as a suggestion that you confirm or reject. Each face is kept as a list of
   1,024 numbers (no picture of the face) in the library, so it goes into backups and sync too; Settings can delete them all. */
const FACE_DIM = 1024, FACE_AUTO = 0.85; // FACE_AUTO: how alike two faces must be before Capsa names a picture without asking (only if switched on)
const FACE_SAME = 0.62, FACE_GAP = 0.06; // how alike two faces must be (1 = identical), and how far ahead of the next name. Measured: one face under flips, crops, darkening scored 0.83 to 0.98 (0.41 when shrunk to a blur); different faces 0.22 to 0.48.
const faceQuant = (emb) => { let n = 0; for (const v of emb) n += v * v; n = Math.sqrt(n) || 1; return Int8Array.from(emb, (v) => Math.round(v / n * 127)); };
const faceVecsOf = (d) => d.faces.filter((f) => f.emb && f.emb.length === FACE_DIM && f.score >= 0.5).sort((a, b) => b.box[2] * b.box[3] - a.box[2] * a.box[3]).slice(0, 12).map((f) => ({ b: f.box.map(r3), e: SmartCore.toB64(faceQuant(f.emb)) }));
const faceDecoded = new WeakMap();
const faceOf = (v) => { let a = faceDecoded.get(v); if (a === undefined) { a = v && SmartCore.goodVec(v.e, FACE_DIM) ? SmartCore.fromB64(v.e) : null; faceDecoded.set(v, a); } return a; };
function knownFaces(items) { // name -> examples: only pictures you named that show exactly one face (with several faces, nobody knows which one is them)
  const m = new Map();
  for (const it of items) {
    if (it.trashed || !it.person || !Array.isArray(it.faceVecs) || it.faceVecs.length !== 1) continue;
    const a = faceOf(it.faceVecs[0]); if (!a) continue;
    if (it.personAuto) continue; // a name Capsa put on by itself never teaches it more, so one wrong guess cannot spread
    if (!m.has(it.person)) m.set(it.person, []); m.get(it.person).push(a);
  }
  return m;
}
function bestFaceName(it, known) { // { name, s } when one name clearly fits one of this picture's faces, else null
  const best = new Map();
  for (const v of it.faceVecs || []) {
    const a = faceOf(v); if (!a) continue;
    for (const [name, list] of known) {
      if ((it.noName || []).includes(name)) continue; // you said "no" to this name for this picture
      let s = -1; for (const k of list) s = Math.max(s, SmartCore.cosine(a, k));
      if (s > (best.has(name) ? best.get(name) : -1)) best.set(name, s);
    }
  }
  const ranked = [...best.entries()].sort((x, y) => y[1] - x[1]); if (!ranked.length) return null;
  const [name, s] = ranked[0];
  if (s < FACE_SAME || (ranked[1] && s - ranked[1][1] < FACE_GAP)) return null;
  return { name, s: Math.round(s * 100) / 100 };
}
function textName(it, names) { // a name you gave before, found in the picture's own words ("Kobe doubted himself, too."): exactly one name must fit
  const text = String(it.ocr || ''); if (text.length < 4) return null;
  const hits = new Set();
  for (const name of names) {
    if ((it.noName || []).includes(name)) continue;
    for (const w of name.split(/[^\p{L}\p{N}]+/u).filter((x) => x.length >= 4)) {
      const cap = w[0].toUpperCase() + w.slice(1); // as typed, or capitalised: a name in a caption starts with a capital
      if (new RegExp(`(^|[^\\p{L}\\p{N}])(${w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}|${cap.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')})($|[^\\p{L}\\p{N}])`, 'u').test(text)) { hits.add(name); break; }
    }
  }
  return hits.size === 1 ? [...hits][0] : null;
}
function nameByItself(it, name) { // the one place Capsa sets a name on its own: a very close face match, with the second switch on
  it.person = name; it.personAuto = 1; it.tags = [...new Set([...(it.tags || []), 'person', name])]; delete it.suggest; autoSection(it); dirty.add(it.id);
}
const needsFaces = (it) => faceMatchOn() && objectsEnabled() && !it.trashed && it.type === 'image' && it.objDone === 1 && !it.faceDone && (it.faces > 0 || !!it.person || !!(it.raw && it.raw.f && it.raw.f.length)) && localImg(it) && !/\.svg$/i.test(it.image);
async function runFaces(it) { try { it.faceVecs = faceVecsOf(await detectObjects(it.image)); } catch { it.faceVecs = []; } it.faceDone = 1; dirty.add(it.id); }
let suggesting = false;
async function suggestFaces() {
  if (!faceMatchOn() || suggesting) return; suggesting = true;
  try {
    const known = knownFaces(db.items), names = [...new Set(db.items.filter((i) => i.person && !i.trashed).map((i) => i.person))]; let changed = 0, k = 0;
    for (const it of db.items) {
      if (it.type !== 'image' || it.trashed || it.person) { if (it.suggest) { delete it.suggest; dirty.add(it.id); changed++; } continue; }
      let r = it.faceVecs && it.faceVecs.length ? bestFaceName(it, known) : null; // a face that looks like one you named is evidence enough, even where the object finder was unsure there was a person
      if (r && faceAutoOn() && r.s >= FACE_AUTO) { nameByItself(it, r.name); changed++; continue; }
      if (!r) { const n = textName(it, names); if (n) r = { name: n, s: 0, by: 'text' }; }
      const was = it.suggest && it.suggest.name + (it.suggest.by || '');
      if ((r && r.name + (r.by || '')) !== was) { if (r) it.suggest = r; else delete it.suggest; dirty.add(it.id); changed++; }
      if (++k % 200 === 0) await _sleep(0);
    }
    if (changed) { persist(); if ($('#overlay').hidden) render(); }
  } finally { suggesting = false; }
}
function forgetFaces() { // delete every face list and suggestion, and switch matching off. The names you typed stay.
  try { localStorage.setItem('faces', 'off'); } catch { /* storage unavailable */ } humanP = null;
  try { localStorage.setItem('facesAuto', 'off'); } catch { /* storage unavailable */ }
  let n = 0; for (const it of db.items) { let had = false; if (it.personAuto) { it.tags = (it.tags || []).filter((t) => t !== it.person); delete it.person; delete it.personAuto; autoSection(it); had = true; } for (const k of ['faceVecs', 'suggest', 'noName', 'faceDone']) if (k in it) { delete it[k]; had = true; } if (had) { n++; dirty.add(it.id); } }
  persist(); render(); return n;
}
async function runObjects(it) {
  try { const d = await detectObjects(it.image); it.raw = packRaw(d); if (faceMatchOn()) { it.faceVecs = faceVecsOf(d); it.faceDone = 1; } delete it.objChecked; if (!(await settleObjects(it, d))) { applyObjects(it, d, null); delete it.objChecked; autoSection(it); } } // not seen by SigLIP yet: only very sure findings for now, checked properly once it has
  catch (e) {
    if (!humanP) { objectsBroken = true; toast('Finding people and objects is not available on this computer'); } // engine could not start
    else it.objDone = 1;                                                                                   // just this picture failed
  }
}

function imageWithBoxes(it) {
  const wrap = el('div', { className: 'imgwrap' }, el('img', { src: it.image }));
  (it.boxes || []).forEach((b) => wrap.append(el('div', { className: `box${b.label === 'face' ? ' face' : ''}`, style: `left:${b.box[0] * 100}%;top:${b.box[1] * 100}%;width:${b.box[2] * 100}%;height:${b.box[3] * 100}%` }, el('span', {}, `${b.label} ${b.score}%`))));
  return wrap;
}

/* =====================================================================
   Books (ISBN), video-player screenshots, QR codes
   ===================================================================== */
function isbnOk(d) {
  if (d.length === 13) { if (!/^97[89]/.test(d)) return false; let s = 0; for (let i = 0; i < 12; i++) s += +d[i] * (i % 2 ? 3 : 1); return (10 - (s % 10)) % 10 === +d[12]; }
  if (d.length === 10) { let s = 0; for (let i = 0; i < 9; i++) s += +d[i] * (10 - i); return (s + (d[9] === 'X' ? 10 : +d[9])) % 11 === 0; }
  return false;
}
function findIsbn(text) {
  for (const m of String(text).matchAll(/(ISBN(?:-1[03])?\s*:?\s*)?(?<![\d-])((?:97[89][- ]?)?(?:\d[- ]?){8,9}[\dXx])\b/gi)) {
    const digits = m[2].replace(/[- ]/g, '').toUpperCase();
    if (digits.length === 13 && isbnOk(digits)) return digits;
    if (digits.length === 10 && m[1] && isbnOk(digits)) return digits; // a bare 10-digit number needs the word ISBN, or phone numbers would match
  }
  return '';
}
const VIDEO_PLAYER = /\b\d{1,2}:\d{2}(?::\d{2})?\s*\/\s*\d{1,2}:\d{2}(?::\d{2})?\b/; // "1:23 / 4:56", the progress readout of a video player
function applyOcrExtras(it, text) {
  if (VIDEO_PLAYER.test(text)) { addDetectTag(it, 'video-player'); it.detected = { ...(it.detected || {}), video: true }; }
  const isbn = findIsbn(text); if (isbn) { it.isbn = isbn; addDetectTag(it, 'book'); }
}

let qrP = null;
async function scanQr(src) {
  await (qrP ||= loadScript('vendor/jsQR.js'));
  const img = await loadImg(src), sc = Math.min(1, 900 / Math.max(img.naturalWidth, img.naturalHeight));
  const w = Math.max(40, Math.round(img.naturalWidth * sc)), h = Math.max(40, Math.round(img.naturalHeight * sc));
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(img, 0, 0, w, h);
  const d = g.getImageData(0, 0, w, h), r = window.jsQR(d.data, w, h, { inversionAttempts: 'attemptBoth' });
  return r && r.data ? r.data.slice(0, 600) : '';
}
