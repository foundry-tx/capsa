const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { load } = require('./helpers/extract');
const SmartCore = require('../renderer/smart-core');
const eq = (a, b, m) => assert.strictEqual(JSON.stringify(a), JSON.stringify(b), m); // values made inside the test sandbox are compared by content

const addDetectTag = (it, t) => { t = String(t || '').toLowerCase(); if (!t) return false; if ((it.tags ||= []).includes(t)) return false; it.tags.push(t); return true; };
const p = load('renderer/people.js', {
  consts: ['mk', 'group', 'OBJ_INFO', 'OBJ_KEEP_RANK', 'OBJ_TOP_MIN', 'r3'],
  functions: ['dropObjectTags', 'applyObjects'],
  globals: { addDetectTag },
});
const raw = load('renderer/people.js', { consts: ['r3', 'packRaw', 'unpackRaw', 'unpackBoxes'], globals: {} });
const app = load('renderer/app.js', { consts: ['FILLER_TAGS'], functions: ['quietTags'], globals: {} });

// What SigLIP says a picture is of: names in order, best first, with the closeness of the best and the gap to the runner-up.
const verdict = (names, s = 0.1, margin = 0.03) => ({ rank: new Map(names.map((n, k) => [n, k])), top: { label: names[0], s, margin } });
const box = [0.1, 0.1, 0.5, 0.5];
const catPhoto = () => ({ id: 'c', type: 'image', tags: ['image', 'photo', 'square'], objects: [], imageKind: 'photo' });
// The finder is sure and wrong on a close-up of a cat: a "banana" at 61%, a "person" at 55%, a face at 66%.
const wrongFindings = () => ({ objects: [{ label: 'banana', score: 0.61, box }, { label: 'person', score: 0.55, box }], faces: [{ score: 0.66, box }] });
const catVerdict = () => verdict(['cat', 'bear', 'dog', 'sheep', 'person', 'banana']);

test('a cat is not a banana or a person: findings SigLIP does not agree with are dropped, and the cat is named', () => {
  const it = catPhoto(); p.applyObjects(it, wrongFindings(), catVerdict());
  assert.strictEqual(it.people, 0); assert.strictEqual(it.faces, 0);
  eq(it.objects.map((o) => o.label), ['cat']);
  for (const t of ['banana', 'food', 'person', 'face', 'people']) assert.ok(!it.tags.includes(t), t);
  assert.ok(it.tags.includes('cat') && it.tags.includes('animal'));
  assert.strictEqual(it.objChecked, 1); eq(it.boxes, []);
});
test('without SigLIP only very sure findings are used, and a face alone must be 80% sure', () => {
  const it = catPhoto(); p.applyObjects(it, wrongFindings(), null);
  assert.strictEqual(it.people, 0); eq(it.objects, []); assert.strictEqual(it.objChecked, 0);
  const it2 = catPhoto(); p.applyObjects(it2, { objects: [{ label: 'banana', score: 0.8, box }], faces: [{ score: 0.85, box }] }, null);
  eq(it2.objects.map((o) => o.label), ['banana']); assert.strictEqual(it2.people, 1);
});
test('a real person is kept when SigLIP agrees, even if "painting" ranks higher', () => {
  const it = { id: 'w', type: 'image', tags: ['image', 'photo'], objects: [] };
  p.applyObjects(it, { objects: [{ label: 'person', score: 0.79, box }], faces: [{ score: 0.88, box }] }, verdict(['painting', 'drawing', 'person', 'room']));
  assert.strictEqual(it.people, 1); assert.ok(it.tags.includes('person') && it.tags.includes('face'));
});
test('a very sure finding may be a little further down, an unsure one may not', () => {
  const v = () => verdict(['painting', 'toy', 'drawing', 'bowl', 'cup', 'vase', 'bed', 'sky', 'sea', 'map', 'tree', 'street', 'room', 'person']); // person is 14th
  const sure = catPhoto(); p.applyObjects(sure, { objects: [], faces: [{ score: 0.95, box }] }, v());
  const maybe = catPhoto(); p.applyObjects(maybe, { objects: [], faces: [{ score: 0.85, box }] }, v());
  assert.strictEqual(sure.people, 1); assert.strictEqual(maybe.people, 0);
});
test('a closest name is only added when it clearly stands out', () => {
  const a = catPhoto(); p.applyObjects(a, { objects: [], faces: [] }, verdict(['dog', 'cat'], 0.1, 0.03));
  const b = catPhoto(); p.applyObjects(b, { objects: [], faces: [] }, verdict(['dog', 'cat'], 0.1, 0.004));  // too close to call
  const c = catPhoto(); p.applyObjects(c, { objects: [], faces: [] }, verdict(['dog', 'cat'], 0.03, 0.03));  // not close enough
  const d = catPhoto(); p.applyObjects(d, { objects: [], faces: [] }, verdict(['painting', 'dog'], 0.1, 0.03)); // a scene, not an object
  eq(a.objects.map((o) => o.label), ['dog']); assert.ok(a.tags.includes('animal'));
  for (const x of [b, c, d]) eq(x.objects, []);
});
test('going over a picture again removes what the last pass added, but never a tag the person typed', () => {
  const it = catPhoto(); it.manualTags = ['banana'];
  p.applyObjects(it, { objects: [{ label: 'banana', score: 0.8, box }], faces: [] }, null);
  assert.ok(it.tags.includes('banana') && it.tags.includes('food') && it.objTags.includes('food'));
  p.applyObjects(it, wrongFindings(), catVerdict());
  assert.ok(it.tags.includes('banana'), 'typed by the person: kept'); assert.ok(!it.tags.includes('food') && it.tags.includes('cat'));
});
test('pictures labelled by the old version are cleaned up too (no record of what was added)', () => {
  const it = { id: 'old', type: 'image', tags: ['image', 'photo', 'square', 'person', 'people', 'face', 'banana', 'food', 'cat'], objects: [{ label: 'banana', count: 1 }], people: 1 };
  p.applyObjects(it, wrongFindings(), catVerdict());
  for (const t of ['person', 'people', 'face', 'banana', 'food']) assert.ok(!it.tags.includes(t), t);
  assert.ok(it.tags.includes('photo') && it.tags.includes('square') && it.tags.includes('cat'), 'other tags stay; "cat" comes back from the new pass');
});
test('findings are kept whole so they can be double-checked later, in a small form', () => {
  const d = { objects: [{ label: 'person', score: 0.789, box: [0.1234, 0.2, 0.3, 0.4] }, { label: 'cup', score: 0.3, box }], faces: [{ score: 0.61, box }, { score: 0.2, box }] };
  const r = raw.packRaw(d);
  assert.strictEqual(r.o.length, 1, 'weak findings are not kept'); assert.strictEqual(r.f.length, 1);
  const u = raw.unpackRaw(r); assert.strictEqual(u.objects[0].label, 'person'); assert.strictEqual(u.objects[0].score, 0.79); eq(u.objects[0].box, [0.123, 0.2, 0.3, 0.4]);
  const legacy = raw.unpackBoxes([{ label: 'cup', score: 70, box }, { label: 'face', score: 66, box }]);
  assert.strictEqual(legacy.objects.length, 1); assert.strictEqual(legacy.faces.length, 1); assert.strictEqual(legacy.faces[0].score, 0.66);
});
test('SigLIP ranking puts the closest name first', () => {
  const r = SmartCore.rankNames([1, 0, 0], [[0, 1, 0], [0.9, 0.1, 0], [0.2, 0.9, 0], [1, 0, 0]]);
  eq(r.map((x) => x.i), [3, 1, 2, 0]); assert.ok(r[0].s >= r[1].s && r[1].s >= r[2].s);
});

test('cards do not show filler tags: kind, shape, or something a chip already says', () => {
  const it = { type: 'image', imageKind: 'photo', people: 0, objects: [{ label: 'cat', count: 1 }], tags: ['image', 'photo', 'square', 'dark', 'cat', 'animal', 'sunset'] };
  eq(app.quietTags(it), ['animal', 'sunset']);
  const portrait = { type: 'image', imageKind: 'screenshot', people: 1, objects: [], tags: ['image', 'screenshot', 'portrait', 'person', 'people', 'face'] };
  eq(app.quietTags(portrait), ['face']);
  eq(app.quietTags({ type: 'link', kind: 'recipe', tags: ['link', 'recipe', 'pasta', 'landscape'] }), ['pasta', 'landscape'], 'shape words only count as filler on pictures');
});
test('the picture-kind chip does not say "photo", and double-checking is wired into the learning and detection queues', () => {
  const r = (f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8').replace(/\r\n/g, '\n');
  assert.ok(/it\.imageKind && it\.imageKind !== 'photo'\) chip\(it\.imageKind\)/.test(r('renderer/detect.js')));
  const smart = r('renderer/smart.js');
  assert.strictEqual((smart.match(/settleAll\(\)/g) || []).length, 3, 'after detection, every 8 learned pictures, and when learning ends');
  assert.ok(/delete it\.objChecked; autoSection\(it\);/.test(r('renderer/people.js')), 'a stopgap result stays open for the proper check');
});

test('people and face counts survive a restart; list-shaped or nonsense values are dropped', () => {
  const { sanitizeItem } = require('../sanitize');
  const run = (x) => { const o = sanitizeItem({ id: 'a', type: 'image', title: 't', ...x }); return JSON.stringify({ people: o.people, faces: o.faces, checked: o.objChecked }); };
  assert.strictEqual(run({ people: 2, faces: 1, objChecked: 1 }), '{"people":2,"faces":1,"checked":1}');
  assert.strictEqual(run({ people: 0, faces: 0 }), '{"people":0,"faces":0}');
  for (const bad of [{ people: ['a'], faces: [{}] }, { people: 99999, faces: -3 }, { people: 1.5, faces: 'x' }]) assert.strictEqual(run(bad), '{}', JSON.stringify(bad));
  const kept = sanitizeItem({ id: 'b', type: 'image', title: 't', raw: { o: [['cat', 80, 0, 0, 1, 1]], f: [] }, objTags: ['cat', 'animal'] });
  assert.ok(kept.raw && kept.objTags.length === 2, 'the saved findings and the list of tags they added are kept');
});

// ---- naming the person in a picture, and black-and-white photos ----
const calls = [];
const named = load('renderer/app.js', { consts: ['FILLER_TAGS'], functions: ['setPerson', 'quietTags'], globals: { autoSection: () => calls.push('section'), persist: () => calls.push('persist'), render: () => calls.push('render') } });
test('naming a person keeps the name with the picture as a tag, once, and a new name replaces the old one', () => {
  const it = { id: 'k', type: 'image', tags: ['image', 'photo'] };
  named.setPerson(it, '  Kobe   Bryant ');
  assert.strictEqual(it.person, 'Kobe Bryant'); eq(it.tags, ['image', 'photo', 'person', 'Kobe Bryant']);
  named.setPerson(it, 'Kobe Bryant'); eq(it.tags, ['image', 'photo', 'person', 'Kobe Bryant'], 'saving the same name twice changes nothing');
  named.setPerson(it, 'Michael Jordan'); assert.strictEqual(it.person, 'Michael Jordan'); assert.ok(!it.tags.includes('Kobe Bryant') && it.tags.includes('Michael Jordan'));
  named.setPerson(it, '   '); assert.ok(!('person' in it) && !it.tags.includes('Michael Jordan'), 'an empty name removes it');
  assert.ok(calls.includes('section') && calls.includes('persist') && calls.includes('render'));
});
test('a name is limited to 80 characters and treated as plain text', () => {
  const it = { id: 'k', type: 'image', tags: [] }; named.setPerson(it, '<b>x</b>'.repeat(30));
  assert.strictEqual(it.person.length, 80); assert.ok(!/[\n\r]/.test(it.person));
});
test('a named picture shows the name once: the person tag and the name tag are not repeated under the chip', () => {
  const it = { type: 'image', imageKind: 'photo', person: 'Kobe Bryant', objects: [], tags: ['image', 'photo', 'person', 'Kobe Bryant', 'sunset'] };
  eq(named.quietTags(it), ['sunset']);
});
test('naming a person puts the picture in People, and the name is a chip with a way to type it in the picture view', () => {
  const r = (f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8').replace(/\r\n/g, '\n');
  assert.ok(/if \(it\.person\) add\('people', 5\);/.test(r('renderer/sections.js')));
  assert.ok(/if \(it\.person\) \{ chip\(it\.person, 'who'\);/.test(r('renderer/detect.js')));
  const app = r('renderer/app.js');
  assert.ok(/if \(it\.type === 'image'\) side\.append\(whoEl\(it\)\);\n    side\.append\(sectionPicker\(it\), tagEditorEl\(it\)\);/.test(app), 'pictures and links get the name field and a tag box (they had none)' && /placeholder: 'Who is this\? Type a name'/.test(app) && /input\.setAttribute\('aria-label', 'Name of the person in this picture'\); input\.setAttribute\('list', 'people-names'\);/.test(app));
  assert.ok(/onchange\(\) \{ setPerson\(it, this\.value\); openItem\(it\); \}/.test(app) && /className: 'meta' \}, 'Person'\)/.test(app), 'the view is refreshed after naming and the field has a visible label');
  assert.ok(!/ list: 'people-names'/.test(app), '"list" is read-only on an input: assigning it throws and the picture view would not open');
  assert.ok(!/recogni[sz]e|identify/i.test(app.slice(app.indexOf('function setPerson'), app.indexOf('function cardEl'))) || /never guesses/.test(app), 'the code says it never guesses who someone is');
});

const kindApp = (photo, drawing, trash = {}) => {
  const added = [];
  const k = load('renderer/people.js', { consts: ['KIND_MARGIN', 'needsKind'], functions: ['checkKind'], globals: {
    decodedVec: () => ({ c: [127, 0] }), kindVecs: async () => [photo, drawing, drawing, drawing], SmartCore,
    addDetectTag: (it, t) => { added.push(t); if (!it.tags.includes(t)) it.tags.push(t); return true; }, autoSection: () => {}, dirty: new Set(), ...trash } });
  return { k, added };
};
test('a black-and-white photo the quick check called an illustration becomes a photo, and a real illustration stays one', async () => {
  const { k } = kindApp([114, 13], [25, 114]);            // vectors are the app's 8-bit numbers (127 = 1.0): this picture is closer to "a photograph"
  const bw = { id: 'b', type: 'image', imageKind: 'illustration', tags: ['image', 'illustration', 'dark'] };
  assert.ok(k.needsKind(bw)); assert.strictEqual(await k.checkKind(bw), true);
  assert.strictEqual(bw.imageKind, 'photo'); eq(bw.tags, ['image', 'dark', 'photo']); assert.ok(!k.needsKind(bw), 'asked only once');
  const { k: k2 } = kindApp([25, 114], [114, 13]);        // closer to a drawing
  const art = { id: 'a', type: 'image', imageKind: 'illustration', tags: ['image', 'illustration'] };
  await k2.checkKind(art); assert.strictEqual(art.imageKind, 'illustration'); assert.ok(art.tags.includes('illustration')); assert.ok(!k2.needsKind(art));
});
test('the second look only applies to illustrations and waits until SigLIP has the picture', async () => {
  const { k } = kindApp([127, 0], [0, 127]);
  for (const it of [{ type: 'image', imageKind: 'photo' }, { type: 'image', imageKind: 'screenshot' }, { type: 'link', imageKind: 'illustration' }, { type: 'image', imageKind: 'illustration', trashed: true }, { type: 'image', imageKind: 'illustration', kindChecked: 1 }]) assert.ok(!k.needsKind(it), JSON.stringify(it));
  const { k: none } = kindApp([127, 0], [0, 127], { decodedVec: () => null });
  const waiting = { id: 'w', type: 'image', imageKind: 'illustration', tags: ['illustration'] };
  assert.strictEqual(await none.checkKind(waiting), false); assert.ok(none.needsKind(waiting), 'still waiting, asked again later');
});

/* ---------- names you gave, matched to faces ---------- */
const fm = load('renderer/people.js', {
  consts: ['r3', 'FACE_DIM', 'FACE_SAME', 'faceQuant', 'faceVecsOf', 'faceDecoded', 'faceOf'],
  functions: ['knownFaces', 'bestFaceName'],
  globals: { SmartCore },
});
const unit = (seed) => { let s = seed; const rnd = () => (s = (s * 1664525 + 1013904223) % 4294967296) / 4294967296; return Float32Array.from({ length: 1024 }, () => rnd() - 0.5); };
const near = (v, amount, seed) => { const n = unit(seed); return Float32Array.from(v, (x, i) => x + n[i] * amount); }; // the same face, a little different (another photo)
const faceItem = (id, emb, extra = {}) => ({ id, type: 'image', tags: [], faces: 1, faceVecs: fm.faceVecsOf({ faces: [{ score: 0.9, box: [0.1, 0.1, 0.4, 0.4], emb: Array.from(emb) }] }), ...extra });
const A = unit(1), B = unit(2);

test('a picture of the same face as one you named gets that name as a suggestion', () => {
  const named = faceItem('1', A, { person: 'Ada' });
  const other = faceItem('2', near(A, 0.5, 9));
  const r = fm.bestFaceName(other, fm.knownFaces([named, other]));
  assert.strictEqual(r && r.name, 'Ada');
});
test('a different face gets no suggestion', () => {
  const named = faceItem('1', A, { person: 'Ada' });
  assert.strictEqual(fm.bestFaceName(faceItem('2', B), fm.knownFaces([named])), null);
});
test('only a picture with exactly one face teaches a name (with several faces nobody knows which one it is)', () => {
  const two = faceItem('1', A, { person: 'Ada' }); two.faceVecs = [two.faceVecs[0], two.faceVecs[0]];
  assert.strictEqual(fm.knownFaces([two]).size, 0);
  assert.strictEqual(fm.knownFaces([faceItem('1', A, { person: 'Ada', trashed: Date.now() })]).size, 0);
});
test('a name the person said no to for this picture is not suggested again', () => {
  const named = faceItem('1', A, { person: 'Ada' });
  assert.strictEqual(fm.bestFaceName(faceItem('2', near(A, 0.5, 9), { noName: ['Ada'] }), fm.knownFaces([named])), null);
});
test('when two names fit about equally, nothing is suggested', () => {
  const x = faceItem('1', A, { person: 'Ada' }), y = faceItem('2', near(A, 0.05, 4), { person: 'Bea' });
  assert.strictEqual(fm.bestFaceName(faceItem('3', near(A, 0.3, 5)), fm.knownFaces([x, y])), null);
});
test('a face is stored as exactly 1,024 int8 numbers, and a list of the wrong size is ignored', () => {
  const it = faceItem('1', A); assert.strictEqual(it.faceVecs[0].e.length, 1368); assert.strictEqual(fm.faceOf(it.faceVecs[0]).length, 1024);
  assert.strictEqual(fm.faceVecsOf({ faces: [{ score: 0.9, box: [0, 0, 1, 1], emb: [1, 2, 3] }] }).length, 0);
  assert.strictEqual(fm.faceVecsOf({ faces: [{ score: 0.3, box: [0, 0, 1, 1], emb: Array.from(A) }] }).length, 0, 'a doubtful face is ignored');
});
test('the library loader keeps well-formed face data and drops anything else', () => {
  const { sanitizeItem } = require('../sanitize');
  const good = faceItem('1', A, { person: 'Ada', suggest: { name: ' Bea ', s: 0.8 }, noName: ['Cy', 5, ''], faceDone: 1 });
  const out = sanitizeItem(JSON.parse(JSON.stringify(good)));
  assert.strictEqual(out.faceVecs.length, 1); assert.strictEqual(out.suggest.name, 'Bea'); eq(out.noName, ['Cy']); assert.strictEqual(out.faceDone, 1);
  const bad = sanitizeItem({ id: '2', type: 'image', faceVecs: [{ b: [0, 0, 1, 1], e: 'short' }, { b: 'x', e: good.faceVecs[0].e }, 7, null, { e: good.faceVecs[0].e }], suggest: { name: 5, s: 'x' }, noName: 'Ada', faceDone: 'yes' });
  eq(bad.faceVecs, []); assert.ok(!('suggest' in bad)); assert.ok(!('noName' in bad)); assert.ok(!('faceDone' in bad));
  assert.strictEqual(sanitizeItem({ id: '3', type: 'image', faceVecs: 'not a list', suggest: { name: 'x'.repeat(500), s: 9 } }).suggest.name.length, 80);
});
test('face matching is off unless switched on, and nothing runs for it then', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'renderer', 'people.js'), 'utf8');
  assert.match(src, /localStorage\.getItem\('faces'\) === 'on'/);
  assert.match(src, /description: \{ enabled: faceMatchOn\(\)/);
  assert.match(src, /const needsFaces = \(it\) => faceMatchOn\(\)/);
  assert.match(src, /async function suggestFaces\(\) \{\n  if \(!faceMatchOn\(\)/);
});
test('the suggestion is only ever a question: Yes applies it, nothing else does', () => {
  const det = fs.readFileSync(path.join(__dirname, '..', 'renderer', 'detect.js'), 'utf8');
  const app2 = fs.readFileSync(path.join(__dirname, '..', 'renderer', 'app.js'), 'utf8');
  assert.match(det, /className: 'dchip ask'[\s\S]{0,200}onclick: \(e\) => \{ e\.stopPropagation\(\); setPerson\(it, n\)/);
  assert.match(app2, /'Yes, it is'/); assert.match(app2, /\(it\.noName \|\|= \[\]\)\.push\(n\)/);
  const people = fs.readFileSync(path.join(__dirname, '..', 'renderer', 'people.js'), 'utf8');
  const sets = people.match(/it\.person\s*=[^=]/g) || [];
  assert.strictEqual(sets.length, 1, 'the only place matching code sets a name is nameByItself');
  assert.match(people, /function nameByItself\(it, name\) \{[^}]*it\.person = name; it\.personAuto = 1/);
  assert.match(people, /if \(r && faceAutoOn\(\) && r\.s >= FACE_AUTO\) \{ nameByItself\(it, r\.name\)/);
  assert.match(people, /const faceAutoOn = \(\) => \{ try \{ return faceMatchOn\(\) && localStorage\.getItem\('facesAuto'\) === 'on'/, 'off unless both switches are on');
});

/* ---------- a name found in the picture's own words, and naming by itself ---------- */
const tn = load('renderer/people.js', { functions: ['textName'], globals: {} });
test('a name you gave is suggested when the picture\'s own words mention it', () => {
  const names = ['Kobe Bryant', 'Ada Lovelace'];
  assert.strictEqual(tn.textName({ ocr: 'Kobe doubted himself, too.' }, names), 'Kobe Bryant');
  assert.strictEqual(tn.textName({ ocr: 'LOVELACE wrote the first program' }, names), null, 'a name in capitals is not matched: too easy to be a headline word');
  assert.strictEqual(tn.textName({ ocr: 'a lovely Sunday' }, names), null);
  assert.strictEqual(tn.textName({ ocr: 'Kobe and Lovelace met' }, names), null, 'two different names fit, so none is suggested');
  assert.strictEqual(tn.textName({ ocr: 'Kobe doubted himself' }, names.concat([])), 'Kobe Bryant');
  assert.strictEqual(tn.textName({ ocr: 'Kobe doubted himself', noName: ['Kobe Bryant'] }, names), null, 'a refused name is not suggested again');
  assert.strictEqual(tn.textName({ ocr: 'Bryantsville' }, names), null, 'whole words only');
  assert.strictEqual(tn.textName({ ocr: '' }, names), null);
  assert.strictEqual(tn.textName({}, names), null);
});
test('a name made only of short words is never matched in text', () => {
  assert.strictEqual(tn.textName({ ocr: 'Ed met Al and Jo' }, ['Ed Al Jo']), null);
});
test('a name Capsa put on by itself never teaches it another one, and Forget all removes it', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'renderer', 'people.js'), 'utf8');
  assert.match(src, /if \(it\.personAuto\) continue; \/\/ a name Capsa put on by itself never teaches/);
  assert.match(src, /if \(it\.personAuto\) \{ it\.tags = \(it\.tags \|\| \[\]\)\.filter\(\(t\) => t !== it\.person\); delete it\.person; delete it\.personAuto;/);
  const app3 = fs.readFileSync(path.join(__dirname, '..', 'renderer', 'app.js'), 'utf8');
  assert.match(app3, /function setPerson\(it, raw\) \{\n  delete it\.personAuto;/, 'naming it yourself clears the automatic mark');
  assert.match(app3, /'Wrong'/); assert.match(app3, /Named automatically/);
  assert.match(app3, /const n = it\.person; \(it\.noName \|\|= \[\]\)\.push\(n\); setPerson\(it, ''\)/, 'Wrong saves the refusal before clearing the name');
});
test('the loader drops an automatic mark that does not belong to a name', () => {
  const { sanitizeItem } = require('../sanitize');
  assert.strictEqual(sanitizeItem({ id: '1', type: 'image', person: 'Ada', personAuto: 1 }).personAuto, 1);
  assert.ok(!('personAuto' in sanitizeItem({ id: '2', type: 'image', personAuto: 1 })));
  assert.ok(!('personAuto' in sanitizeItem({ id: '3', type: 'image', person: 'Ada', personAuto: true })));
  assert.strictEqual(sanitizeItem({ id: '4', type: 'image', suggest: { name: 'Ada', s: 0, by: 'text' } }).suggest.by, 'text');
  assert.ok(!('by' in sanitizeItem({ id: '5', type: 'image', suggest: { name: 'Ada', s: 0, by: 'x' } }).suggest));
});

test('the PDF reader bar is three blocks that wrap whole, so no two buttons can overlap', () => {
  const pdf = fs.readFileSync(path.join(__dirname, '..', 'renderer', 'pdf.js'), 'utf8'), css = fs.readFileSync(path.join(__dirname, '..', 'renderer', 'style.css'), 'utf8');
  for (const g of ['pv-grp pv-nav', 'pv-grp pv-tools', 'pv-grp pv-search']) assert.ok(pdf.includes(`className: '${g}'`), g);
  assert.match(css, /#pdfview \.pv-bar\{flex-wrap:wrap;/);
  assert.match(css, /\.pv-grp>\*\{flex-shrink:0\}/, 'buttons keep their size');
});
