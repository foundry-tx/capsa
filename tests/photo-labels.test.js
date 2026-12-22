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
