const test = require('node:test');
const assert = require('node:assert');
const Q = require('../renderer/query');

// Stand-ins for what the app provides: literal text match, a word match (here also literal) and colour matching.
const hay = (it) => Q.fold(`${it.title || ''} ${it.text || ''} ${(it.tags || []).join(' ')}`);
const H = { literal: (it, w) => hay(it).includes(w), wordMatch: (it, w) => hay(it).includes(w), colorMatches: (it, w) => (it.colors || []).includes(w.replace(/^color:/, '')) };
const pass = (it, q) => { const a = Q.parse(q); return Q.filtersPass(it, a, H) && (!a.plain || a.plain.split(' ').every((w) => hay(it).includes(w.replace(/"/g, '')))); };

const shoeRed = { title: 'Running shoe', tags: ['shoe'], colors: ['red'], type: 'image' };
const shoeBlue = { title: 'Trail shoe', tags: ['shoe'], colors: ['blue'], type: 'image' };
const cat = { title: 'My cat', type: 'image', aiObjects: ['cat', 'sofa'] };
const dog = { title: 'Dog park', type: 'link', url: 'https://www.dogs.example.com/park', kind: 'article' };

test('plain words stay plain (ranked search); operators become filters', () => {
  const a = Q.parse('shoes blue'); assert.equal(a.plain, 'shoes blue'); assert.equal(a.special, false);
  const b = Q.parse('shoe tag:Travel #road-trip site:github.com'); assert.equal(b.plain, 'shoe'); assert.equal(b.clauses.length, 3); assert.equal(b.special, true);
});

test('OR, negation, phrases', () => {
  assert.ok(pass(cat, 'cat || dog')); assert.ok(pass(dog, 'cat || dog')); assert.ok(!pass(shoeRed, 'cat || dog'));
  assert.ok(pass(shoeBlue, 'shoe -red')); assert.ok(!pass(shoeRed, 'shoe -red'), 'a colour word also excludes that colour');
  assert.ok(pass(shoeRed, '"running shoe"')); assert.ok(!pass(shoeBlue, '"running shoe"'));
  assert.ok(!pass(shoeRed, '-"running shoe"'));
  assert.ok(pass(cat, 'cats||dogs') === false && pass(cat, 'cat||dog'), 'no spaces around || works too');
});

test('scoped operators: tag, site, type keywords, object, text, format, colour, pinned', () => {
  assert.ok(pass(shoeRed, '#shoe')); assert.ok(!pass(cat, 'tag:shoe'));
  assert.ok(pass(dog, 'site:example.com')); assert.ok(pass(dog, 'site:dogs.example.com')); assert.ok(!pass(dog, 'site:github.com'));
  assert.ok(pass(dog, 'articles')); assert.ok(pass(cat, 'images')); assert.ok(!pass(dog, 'images')); assert.ok(pass(dog, 'websites'));
  assert.ok(pass(cat, 'type:image')); assert.ok(pass({ type: 'link', kind: 'recipe' }, 'type:recipe'));
  assert.ok(pass({ type: 'quote', kind: 'highlight' }, 'highlights')); assert.ok(!pass({ type: 'quote', kind: 'highlight' }, 'quotes'));
  assert.ok(pass(cat, 'object:cat')); assert.ok(pass(cat, 'object:cats')); assert.ok(!pass(cat, 'object:dog'));
  assert.ok(pass({ ocr: 'Invoice #42 total' }, 'text:invoice')); assert.ok(!pass({ title: 'invoice' }, 'text:receipt'));
  assert.ok(pass({ image: 'mind-media://f/ab.png' }, 'format:png')); assert.ok(pass({ pdf: { file: 'x' } }, 'format:pdf'));
  assert.ok(pass(shoeBlue, 'color:blue')); assert.ok(!pass(shoeRed, 'color:blue'));
  assert.ok(pass({ pinned: true }, 'pinned')); assert.ok(!pass({}, 'pinned'));
  assert.ok(pass({ type: 'note', text: 'Shopping\n- [ ] milk' }, 'todos')); assert.ok(!pass({ type: 'note', text: '- [x] done' }, 'todos'));
  assert.equal(Q.parse('trash shoe').trash, true);
});

test('ISO dates, ranges, before/after, and natural days of a month', () => {
  const may = new Date(2024, 4, 19, 10).getTime();
  assert.ok(pass({ created: may }, 'created:2024-05')); assert.ok(pass({ created: may }, 'created:2024-05-01..2024-05-31'));
  assert.ok(!pass({ created: may }, 'created:2024-06')); assert.ok(pass({ created: may }, 'before:2024-06')); assert.ok(pass({ created: may }, 'after:2024-04'));
  assert.ok(pass({ published: '2023-03-02T10:00:00Z' }, 'published:2023'));
  assert.ok(!pass({ created: may }, 'created:banana'));
  const now = new Date(2024, 6, 1);
  const d = Q.dayOfMonth('shoes may 19th', now); assert.deepEqual(d.range, [new Date(2024, 4, 19).getTime(), new Date(2024, 4, 20).getTime()]); assert.equal(d.rest, 'shoes');
  assert.deepEqual(Q.dayOfMonth('19 may', now).range, d.range);
  assert.equal(Q.dayOfMonth('may 2024', now), null, 'a month and a year is not a day');
  assert.equal(new Date(Q.dayOfMonth('dec 25', now).range[0]).getFullYear(), 2023, 'a day still to come this year means last year');
});

test('hostile or odd input never throws', () => {
  for (const q of ['', '-', '||', '"', 'tag:', '-"', 'a || || b', ':::', '#', 'created:..', '"unterminated phrase', 'x'.repeat(5000)]) assert.doesNotThrow(() => Q.filtersPass({}, Q.parse(q), H), q);
});
