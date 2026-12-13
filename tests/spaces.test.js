const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs'), os = require('os'), path = require('path');
const { Store } = require('../store');
const { DatabaseSync } = require('node:sqlite');
const { sanitizeData: cleanData } = require('../sanitize');

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'capsa-spaces-'));

test('a collection keeps its colour and hand-picked items; junk is dropped', () => {
  const d = tmp(); let s = new Store(d, null, null);
  s.write({ spaces: [{ id: 'a', name: 'A', rule: 'x', color: '#AB12cd', include: ['i1', 'i1', 7], exclude: ['i2'], evil: 1 }, { id: 'b', name: 'B', rule: 'y', color: 'red' }] });
  s.close(); s = new Store(d, null, null);
  assert.deepStrictEqual(s.load().spaces, [{ id: 'a', name: 'A', rule: 'x', color: '#AB12cd', include: ['i1'], exclude: ['i2'] }, { id: 'b', name: 'B', rule: 'y' }]);
  s.close();
});

test('a library from before collections had colours opens, gains the column once, and keeps its collections', () => {
  const d = tmp(); let s = new Store(d, null, null); s.write({ spaces: [{ id: 'a', name: 'Old', rule: 'cats' }] }); s.close();
  const f = fs.readdirSync(d).find((n) => n.endsWith('.db')), db = new DatabaseSync(path.join(d, f));
  db.exec('CREATE TABLE s2 AS SELECT id,name,rule,pos FROM spaces; DROP TABLE spaces; ALTER TABLE s2 RENAME TO spaces;'); db.close(); // the old layout
  for (let n = 0; n < 2; n++) { s = new Store(d, null, null); assert.deepStrictEqual(s.load().spaces, [{ id: 'a', name: 'Old', rule: 'cats' }]); s.close(); }
  const cols = new DatabaseSync(path.join(d, f)).prepare('PRAGMA table_info(spaces)').all().map((c) => c.name);
  assert.deepStrictEqual(cols.filter((c) => c === 'extra'), ['extra']);
});

test('a damaged extra value never breaks loading', () => {
  const d = tmp(); let s = new Store(d, null, null); s.write({ spaces: [{ id: 'a', name: 'A', rule: 'x', color: '#000000' }] }); s.close();
  const f = fs.readdirSync(d).find((n) => n.endsWith('.db')), db = new DatabaseSync(path.join(d, f)); db.exec("UPDATE spaces SET extra='{not json'"); db.close();
  s = new Store(d, null, null); assert.deepStrictEqual(s.load().spaces, [{ id: 'a', name: 'A', rule: 'x' }]); s.close();
});

test('sync and import cleaning keeps a collection colour and valid ids only', () => {
  const out = cleanData({ items: [], spaces: [{ id: 's', name: 'S', rule: 'r', color: '#123456', include: ['ok', 'has space', '../x'], exclude: 5 }] });
  assert.deepStrictEqual(out.spaces, [{ id: 's', name: 'S', rule: 'r', color: '#123456', include: ['ok'] }]);
});
