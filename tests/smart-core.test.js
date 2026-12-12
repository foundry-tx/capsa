const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path');
const C = require('../renderer/smart-core.js');
const { sanitizeItem } = require('../sanitize');

// the same dictionary the app builds from the bundled CLIP vocabulary
const vocabFile = path.join(__dirname, '..', 'renderer', 'vendor', 'ai', 'clip', 'vocab.json');
const spell = C.buildSpell(Object.entries(JSON.parse(fs.readFileSync(vocabFile, 'utf8'))).filter(([k]) => k.endsWith('</w>')).sort((a, b) => a[1] - b[1]).map(([k]) => k.slice(0, -4)));

test('vectors survive being stored as text, and keep their direction', () => {
  const a = Int8Array.from({ length: 512 }, (_, i) => Math.round(Math.sin(i) * 100)), b = C.fromB64(C.toB64(a));
  assert.deepEqual([...b], [...a]);
  const unit = new Int8Array(512); unit[7] = 127;                   // real vectors have length 1 (x127), so a vector against itself scores 1
  assert.equal(C.cosine(unit, unit), 1);
  assert.equal(C.cosine(unit, Int8Array.from(unit, (v) => -v)), -1);
  const other = new Int8Array(512); other[9] = 127; assert.equal(C.cosine(unit, other), 0);
});
test('only well-formed stored vectors are trusted', () => {
  const ok = C.toB64(new Int8Array(512)), small = C.toB64(new Int8Array(384));
  assert.ok(C.goodVec(ok, 512)); assert.ok(C.goodVec(small, 384));
  for (const bad of [ok, '', null, 5, '<script>', 'AAAA'.repeat(200)]) assert.ok(!C.goodVec(bad, 384) || bad === small);
  assert.ok(!C.goodVec(ok, 384)); assert.ok(!C.goodVec('!'.repeat(684), 512));
});
test('spelling help fixes common slips, including swapped letters', () => {
  const fix = (w) => C.fixQuery(w, spell)[0];
  assert.equal(fix('dgo'), 'dog');                 // two letters swapped
  assert.equal(fix('pancackes'), 'pancakes');      // an extra letter
  assert.equal(fix('sunflwer'), 'sunflower');      // a missing letter
  assert.equal(fix('astronat'), 'astronaut');
  assert.equal(fix('recieve'), 'receive');
  assert.equal(fix('definately'), 'definitely');
  assert.equal(fix('chocolte cake'), 'chocolate cake'); // only the broken word changes
});
test('spelling help leaves correct words, numbers and odd input alone', () => {
  for (const q of ['dog', 'cat photos', 'blue sky', '2024', 'C++', 'a', '']) assert.deepEqual(C.fixQuery(q, spell), [], q);
  assert.deepEqual(C.fixQuery('x '.repeat(40), spell), []); // absurdly long: skipped
  assert.equal(C.suggest(spell, 'zzzzzzzzzz').length, 0);  // nothing close: no wild guess
});
test('a swap is cheaper than two separate slips', () => { assert.equal(C.cost('dgo', 'dog', 2), 0.5); assert.equal(C.cost('cat', 'cut', 2), 1); assert.equal(C.cost('abc', 'xyz', 2), Infinity); });
test('picking matches: weak or unremarkable scores find nothing', () => {
  const lib = Array.from({ length: 30 }, (_, i) => [`i${i}`, 0.2 + (i % 5) * 0.004]);
  assert.equal(C.pick(lib, { floor: 0.245, margin: 0.05, z: 2.8 }).size, 0);            // nothing clears the bar
  lib[3][1] = 0.30;                                                                     // one item clearly stands out
  const hit = C.pick(lib, { floor: 0.245, margin: 0.05, z: 2.8 }); assert.deepEqual([...hit.keys()], ['i3']);
  const flat = Array.from({ length: 30 }, (_, i) => [`i${i}`, 0.246 + (i % 3) * 0.002]);  // all high: nothing special about the best one
  assert.equal(C.pick(flat, { floor: 0.245, margin: 0.05, z: 2.8 }).size, 0);
  assert.equal(C.pick(flat, { floor: 0.245, margin: 0.05 }).size, 30);                  // (without the standout check they would all match)
  assert.equal(C.pick([], { floor: 0.2, margin: 0.1 }).size, 0);
});
test('stored vectors pass the item sanitizer, and junk does not blow up', () => {
  const v = { v: 1, c: C.toB64(new Int8Array(512)), t: C.toB64(new Int8Array(384)), h: 123456 };
  const it = sanitizeItem({ id: 'a', type: 'image', created: 1, updated: 1, vec: v, ocrV: 2 }, {});
  assert.deepEqual(it.vec, v); assert.equal(it.ocrV, 2);
  const huge = sanitizeItem({ id: 'b', type: 'note', created: 1, updated: 1, vec: { v: 1, c: 'A'.repeat(200000) } }, {});
  assert.equal(huge.vec, undefined); // far too big to be a real vector: dropped
});
test('the text hash is stable and tells texts apart', () => { assert.equal(C.hash('hello'), C.hash('hello')); assert.notEqual(C.hash('hello'), C.hash('hellp')); assert.ok(C.hash('') >= 0); });
