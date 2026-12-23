const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { parseCsv, fromCsv, fromJson, toTime, splitList } = require('../import-tables');
const { scan } = require('../importers');
const tmp = require('./helpers/tmp');

test('csv: quotes, commas, doubled quotes and line breaks inside a field survive', () => {
  const r = parseCsv('a,b,c\r\n"x, y","say ""hi""","line1\nline2"\r\n');
  assert.deepStrictEqual(r, [['a', 'b', 'c'], ['x, y', 'say "hi"', 'line1\nline2']]);
});
test('csv: a leading BOM, semicolons and tabs are understood', () => {
  assert.deepStrictEqual(parseCsv('﻿a;b\n1;2'), [['a', 'b'], ['1', '2']]);
  assert.deepStrictEqual(parseCsv('a\tb\n1\t2'), [['a', 'b'], ['1', '2']]);
});
test('csv: Raindrop columns become links with tags, folder, note and date', () => {
  const csv = 'id,title,note,excerpt,url,folder,tags,created,cover,highlights,favorite\n'
    + '1,A page,my note,ex,https://a.example/p,Reading,"design, ux",2023-05-01T10:00:00Z,,,false\n';
  const r = fromCsv(csv);
  assert.strictEqual(r.bookmarks.length, 1);
  const b = r.bookmarks[0];
  assert.strictEqual(b.url, 'https://a.example/p'); assert.strictEqual(b.title, 'A page'); assert.strictEqual(b.note, 'my note');
  assert.deepStrictEqual(b.tags, ['design', 'ux']); assert.deepStrictEqual(b.folders, ['Reading']); assert.strictEqual(b.created, Date.parse('2023-05-01T10:00:00Z'));
});
test('csv: a row without a web address but with text becomes a note, and an empty row is dropped', () => {
  const r = fromCsv('title,content,tags,created\nIdea,Build a lamp,"craft;wood",1700000000\n,,,\n');
  assert.strictEqual(r.bookmarks.length, 0); assert.strictEqual(r.notes.length, 1);
  assert.strictEqual(r.notes[0].title, 'Idea'); assert.strictEqual(r.notes[0].text, 'Build a lamp');
  assert.deepStrictEqual(r.notes[0].tags, ['craft', 'wood']); assert.strictEqual(r.notes[0].created, 1700000000000);
});
test('csv: a table with no known columns imports nothing', () => {
  assert.deepStrictEqual(fromCsv('foo,bar\n1,2\n'), { bookmarks: [], notes: [] });
  assert.deepStrictEqual(fromCsv(''), { bookmarks: [], notes: [] });
});
test('csv: javascript:, file: and data: addresses are never imported', () => {
  const r = fromCsv('url,title\njavascript:alert(1),x\nfile:///etc/passwd,y\ndata:text/html;base64,AAAA,z\nhttps://ok.example/,fine\n');
  assert.deepStrictEqual(r.bookmarks.map((b) => b.url), ['https://ok.example/']);
});
test('csv: time stamps in seconds, milliseconds, ISO text and nonsense', () => {
  assert.strictEqual(toTime(1700000000), 1700000000000); assert.strictEqual(toTime('1700000000000'), 1700000000000);
  assert.strictEqual(toTime('2024-01-02'), Date.parse('2024-01-02')); assert.strictEqual(toTime('not a date'), null); assert.strictEqual(toTime(-5), null);
});
test('csv: tag lists are split, cleaned and capped', () => {
  assert.deepStrictEqual(splitList('#a, "b" ;c|d'), ['a', 'b', 'c', 'd']);
  assert.strictEqual(splitList(Array.from({ length: 100 }, (_, i) => `t${i}`).join(',')).length, 20);
  assert.deepStrictEqual(splitList([{ name: 'x' }, 'y', null]), ['x', 'y']);
});
test('csv: 100,000 rows read in about a second, and a 5 MB field does not blow up', () => {
  const rows = ['url,title']; for (let i = 0; i < 100000; i++) rows.push(`https://e.example/${i},n${i}`);
  const t = Date.now(); assert.strictEqual(fromCsv(rows.join('\n')).bookmarks.length, 100000); assert.ok(Date.now() - t < 4000);
  const big = fromCsv('url,title,note\nhttps://e.example/,t,"' + 'x'.repeat(5e6) + '"\n');
  assert.strictEqual(big.bookmarks.length, 1); assert.ok(big.bookmarks[0].note.length <= 50000);
});
test('csv: an unclosed quote and junk bytes finish quickly without a crash', () => {
  for (const junk of ['url,title\n"' + 'a,'.repeat(300000), '"'.repeat(500000), '\r'.repeat(500000), ','.repeat(500000)]) {
    const t = Date.now(); fromCsv(junk); assert.ok(Date.now() - t < 3000);
  }
});

test('json: Karakeep style export with nested content, tag objects and a note', () => {
  const j = JSON.stringify({ bookmarks: [
    { createdAt: 1700000000, title: 'T', tags: ['a', { name: 'b' }], note: 'n', content: { type: 'link', url: 'https://k.example/1' } },
    { createdAt: '2024-02-03T00:00:00Z', content: { type: 'text', text: 'Remember the milk' }, tags: [] },
  ] });
  const r = fromJson(j);
  assert.strictEqual(r.bookmarks.length, 1); assert.strictEqual(r.bookmarks[0].url, 'https://k.example/1');
  assert.deepStrictEqual(r.bookmarks[0].tags, ['a', 'b']); assert.strictEqual(r.bookmarks[0].note, 'n'); assert.strictEqual(r.bookmarks[0].created, 1700000000000);
  assert.strictEqual(r.notes.length, 1); assert.strictEqual(r.notes[0].text, 'Remember the milk');
});
test('json: a plain array, and Pocket style list objects', () => {
  assert.strictEqual(fromJson('[{"url":"https://p.example/","title":"P"}]').bookmarks.length, 1);
  const pocket = { list: { 1: { resolved_url: 'x', given_url: 'https://g.example/a', given_title: 'G', time_added: '1700000000', tags: { design: {} } } } };
  const r = fromJson(JSON.stringify(pocket)); assert.strictEqual(r.bookmarks.length, 1); assert.strictEqual(r.bookmarks[0].url, 'https://g.example/a');
});
test('json: broken, empty and hostile files import nothing and never change Object.prototype', () => {
  for (const bad of ['', '{', 'null', '42', '"x"', '[1,2,null,"s"]', '{"__proto__":{"polluted":1},"bookmarks":[{"__proto__":{"polluted":2},"url":"https://ok.example/"}]}']) fromJson(bad);
  assert.strictEqual({}.polluted, undefined);
  assert.strictEqual(fromJson('{"bookmarks":[{"url":"javascript:alert(1)"}]}').bookmarks.length, 0);
  const deep = '['.repeat(100000) + ']'.repeat(100000); assert.doesNotThrow(() => fromJson(deep));
});
test('json: a Capsa backup is not read as an import list', () => {
  const r = fromJson(JSON.stringify({ items: [{ url: 'https://c.example/', title: 'c' }], spaces: [] }));
  assert.strictEqual(r.bookmarks.length, 0); assert.match(r.skipped, /backup/);
});

test('scan: .csv and .json files in a folder are imported with their tags, notes and dates', () => {
  const dir = tmp();
  fs.writeFileSync(path.join(dir, 'raindrop.csv'), 'title,url,tags,folder\nA,https://a.example/,"x,y",Work\n');
  fs.writeFileSync(path.join(dir, 'export.json'), JSON.stringify([{ url: 'https://b.example/', title: 'B', note: 'why' }, { title: 'Just text', text: 'hello' }]));
  const r = scan([dir], { put: () => 'mind-media://f/x.png' });
  assert.deepStrictEqual(r.bookmarks.map((b) => b.url).sort(), ['https://a.example/', 'https://b.example/']);
  assert.deepStrictEqual(r.bookmarks.find((b) => b.url === 'https://a.example/').tags, ['x', 'y']);
  assert.strictEqual(r.bookmarks.find((b) => b.url === 'https://b.example/').note, 'why');
  assert.strictEqual(r.notes.length, 1); assert.strictEqual(r.notes[0].text, 'hello');
});
test('scan: a Capsa backup file in the folder is skipped with a reason', () => {
  const dir = tmp(); fs.writeFileSync(path.join(dir, 'backup.json'), JSON.stringify({ items: [], spaces: [] }));
  const r = scan([dir], { put: () => 'x' }); assert.strictEqual(r.bookmarks.length, 0); assert.strictEqual(r.skipped.length, 1);
});
