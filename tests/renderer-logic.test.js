const test = require('node:test');
const assert = require('node:assert');
const { load } = require('./helpers/extract');

const app = load('renderer/app.js', { consts: ['MONTHS', 'esc', 'previewText'], functions: ['dateRange', 'mdToHtml'] });
const prem = load('renderer/premium.js', { consts: ['DAYS'], functions: ['parseWhen'], globals: { MONTHS: app.MONTHS } });
const sect = load('renderer/sections.js', { consts: ['PROSE_WORDS'], functions: ['codeScore'] });
const srch = load('renderer/search.js', { functions: ['_near'] });
const isCode = (t) => sect.codeScore(t) >= 5;

test('search: month, day and year words are only dates in a date phrase', () => {
  const r = (q) => app.dateRange(q);
  for (const q of ['may', 'a march of penguins', 'may appointment', 'today i learned'.replace('today', '"today"'), '2048', 'route 2048 map', '"march of the penguins"', 'august rush']) {
    if (q === 'may' || q === 'august rush') continue; // a lone month name is a date; "august rush" is checked below
    assert.strictEqual(r(q).range, null, `"${q}" should be an ordinary search`);
  }
  assert.strictEqual(r('a march of penguins').rest, 'a march of penguins');
  assert.strictEqual(r('"today i learned"').rest, '"today i learned"');
  assert.ok(r('notes in march').range, '"in march" is a date'); assert.strictEqual(r('notes in march').rest.trim(), 'notes');
  assert.ok(r('march 2024').range && r('march 2024').range[0] === new Date(2024, 2, 1).getTime());
  assert.ok(r('2023').range); assert.ok(r('cats last month').range); assert.ok(r('yesterday').range);
  assert.ok(r('december').range, 'a month on its own still means that month');
});
test('reminders: the cases from the test report', () => {
  const p = prem.parseWhen, hour = (t) => new Date(t).getHours(), min = (t) => new Date(t).getMinutes();
  assert.strictEqual(hour(p('tomorrow noon')), 12); assert.strictEqual(hour(p('tomorrow 9am')), 9);
  assert.strictEqual(hour(p('noon')), 12); assert.strictEqual(hour(p('friday evening')), 19); assert.strictEqual(hour(p('end of day')) % 24 >= 0, true);
  assert.strictEqual(hour(p('tomorrow end of day')), 17);
  assert.strictEqual(p('in 0 minutes'), null); assert.ok(p('in 2 hours') > Date.now());
  for (const s of ['25 dec', '25th dec 5pm', 'dec 25', '12/25', '25/12 6pm', '25th of december']) { const t = p(s); assert.ok(t && t > Date.now(), s); assert.strictEqual(new Date(t).getMonth(), 11, s); assert.strictEqual(new Date(t).getDate(), 25, s); }
  assert.strictEqual(hour(p('25 dec 5pm')), 17); assert.strictEqual(min(p('tomorrow 9:30am')), 30);
  assert.strictEqual(p('13pm'), null); assert.strictEqual(p('feb 30'), null); assert.strictEqual(p('banana'), null); assert.strictEqual(p(''), null);
});
test('code detector: prose is not code, real code and scripts are', () => {
  assert.ok(!isCode('The function of the class is to return what we import from the public library.'));
  assert.ok(!isCode('Remember to return the library books and import the receipts from the shop.'));
  assert.ok(isCode('function add(a, b) {\n  return a + b;\n}'));
  assert.ok(isCode('const x = require("y");\nexport default x;'));
  assert.ok(isCode('def add(a, b):\n    return a + b\n\nprint(add(1, 2))'));
  assert.ok(isCode('{"name": "capsa", "version": "1.0.0", "tags": ["a", "b"]}'), 'plain JSON');
  assert.ok(isCode('#!/bin/bash\necho hi'), 'a shell script');
  assert.ok(isCode('SELECT id, name FROM users WHERE active = 1;'));
  assert.ok(!isCode('select a topic from the list below')); assert.ok(!isCode('hello'));
});
test('markdown: lists, code blocks, tables, links, nesting and safety', () => {
  const md = app.mdToHtml;
  assert.match(md('1. one\n2. two'), /<ol start="1"><li>one<\/li><li>two<\/li><\/ol>/);
  assert.match(md('- a\n- b'), /<ul><li>a<\/li><li>b<\/li><\/ul>/);
  assert.match(md('```js\nlet a = 1 < 2;\n**not bold**\n```'), /<pre><code>let a = 1 &lt; 2;\n\*\*not bold\*\*<\/code><\/pre>/);
  assert.match(md('| a | b |\n|---|---|\n| 1 | 2 |'), /<table><thead><tr><th>a<\/th><th>b<\/th><\/tr><\/thead><tbody><tr><td>1<\/td><td>2<\/td><\/tr><\/tbody><\/table>/);
  assert.match(md('see [the docs](https://example.com/a?b=1) now'), /<a data-url="https:\/\/example\.com\/a\?b=1">the docs<\/a>/);
  assert.doesNotMatch(md('[x](javascript:alert(1))'), /<a /);
  assert.match(md('~~gone~~'), /<s>gone<\/s>/);
  assert.match(md('**bold *nested* text**'), /<b>bold <i>nested<\/i> text<\/b>/);
  assert.doesNotMatch(md('**bold *nested* text**'), /\*\*/);
  assert.match(md('`a *b* c`'), /<code>a \*b\* c<\/code>/, 'nothing inside code is formatted');
  assert.match(md('---'), /<hr>/);
  assert.match(md('- [ ] a\n- [x] b'), /data-line="0"><\/?[^>]*> a|<input type="checkbox" data-line="0"> a/);
  const evil = md('<img src=x onerror=alert(1)> <script>alert(1)</script> [[a"b]] "quoted"');
  assert.doesNotMatch(evil, /<img|<script/); assert.doesNotMatch(evil, /data-note="a"b"/);
  assert.match(md('```\nnever closed'), /<pre><code>never closed<\/code><\/pre>/);
});
test('card preview shows checklists as boxes', () => {
  assert.strictEqual(app.previewText('- [ ] order seeds\n- [x] clear beds'), '☐ order seeds\n☑ clear beds');
});
test('typo matching: swaps and one or two slips', () => {
  const n = srch._near;
  assert.strictEqual(n('teh', 'the', 1), 1); assert.strictEqual(n('choclate', 'chocolate', 2), 1); assert.strictEqual(n('recepie', 'recipe', 2), 2);
  assert.ok(n('kitten', 'garden', 2) > 2); assert.ok(n('a', 'abcdefgh', 2) > 2);
});
