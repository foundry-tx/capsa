const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { Store } = require('../store');
const { Media } = require('../media');
const { DatabaseSync } = require('node:sqlite');

const tmp = require('./helpers/tmp');
const item = (i, extra = {}) => ({ id: 'i' + i, type: 'note', created: 1700000000000 + i, updated: 1700000000000 + i, title: 't' + i, text: 'x', tags: [], ...extra });

test('a new library is capsa.db', () => {
  const dir = tmp(); const s = new Store(dir, null, null); s.write({ upsert: [item(1)] }); s.close();
  assert.ok(fs.existsSync(path.join(dir, 'capsa.db'))); assert.ok(!fs.existsSync(path.join(dir, 'mindspace.db')));
});
test('an old mindspace.db library keeps its name and data', () => {
  const dir = tmp(); let s = new Store(dir, null, null); s.close();
  fs.renameSync(path.join(dir, 'capsa.db'), path.join(dir, 'mindspace.db'));
  for (const f of fs.readdirSync(path.join(dir, 'backups'))) fs.rmSync(path.join(dir, 'backups', f));
  for (const x of ['-wal', '-shm']) fs.rmSync(path.join(dir, 'capsa.db' + x), { force: true });
  s = new Store(dir, null, null); s.write({ upsert: [item(1)] });
  assert.strictEqual(s.file, path.join(dir, 'mindspace.db')); assert.strictEqual(s.load().items.length, 1); s.close();
});
test('the database records a layout version, and refuses a newer one', () => {
  const dir = tmp(); let s = new Store(dir, null, null); s.close();
  const d = new DatabaseSync(path.join(dir, 'capsa.db')); assert.strictEqual(d.prepare('PRAGMA user_version').get().user_version, 1);
  d.exec('PRAGMA user_version = 99'); d.close();
  for (const f of fs.readdirSync(path.join(dir, 'backups'))) fs.rmSync(path.join(dir, 'backups', f));
  assert.throws(() => new Store(dir, null, null), /newer version/);
  assert.ok(fs.existsSync(path.join(dir, 'capsa.db')), 'the newer library is left exactly where it was');
  assert.ok(!fs.readdirSync(dir).some((f) => f.includes('damaged')), 'and is never treated as damaged');
});
test('items with no id or a text timestamp are never stored', () => {
  const s = new Store(tmp(), null, null);
  s.write({ upsert: [item(1), { type: 'note', created: 1 }, { id: 'x', type: 'note', created: '1' }, { id: '__proto__', type: 'note', created: 1 }] });
  assert.deepStrictEqual(s.load().items.map((i) => i.id), ['i1']); s.close();
});
test('one unreadable row does not hide the rest', () => {
  const dir = tmp(); const s = new Store(dir, null, null); s.write({ upsert: [item(1), item(2)] });
  s.db.prepare("UPDATE items SET data='{not json' WHERE id='i1'").run();
  assert.deepStrictEqual(s.load().items.map((i) => i.id), ['i2']); s.close();
});
test('the theme is unset until chosen', () => {
  const s = new Store(tmp(), null, null); assert.strictEqual(s.load().theme, null); assert.strictEqual(s.theme(), '');
  s.write({ theme: 'dark' }); assert.strictEqual(s.load().theme, 'dark'); s.close();
});
test('a snapshot is made before a bulk delete and holds the library as it was', () => {
  const dir = tmp(); const s = new Store(dir, null, null);
  s.write({ upsert: Array.from({ length: 30 }, (_, i) => item(i)) });
  assert.strictEqual(s.backups().length, 0);
  s.write({ remove: Array.from({ length: 20 }, (_, i) => 'i' + i) }); // a bulk delete
  assert.strictEqual(s.backups().length, 1, 'one snapshot was taken first');
  const d = new DatabaseSync(path.join(dir, 'backups', s.backups()[0])); const n = d.prepare('SELECT COUNT(*) n FROM items').get().n; d.close();
  assert.strictEqual(n, 30, 'and it still has all 30 items'); s.close();
});
test('a long clean-up (many bulk deletes) keeps the snapshot from before it started', () => {
  const dir = tmp(); const s = new Store(dir, null, null);
  s.write({ upsert: Array.from({ length: 200 }, (_, i) => item(i)) });
  for (let k = 0; k < 15; k++) s.write({ remove: Array.from({ length: 10 }, (_, j) => 'i' + (k * 10 + j)) });
  assert.strictEqual(s.backups().length, 1, 'ten-minute spacing: the first (pre-clean-up) snapshot is the one kept, not 15 copies');
  const d = new DatabaseSync(path.join(dir, 'backups', s.backups()[0])); assert.strictEqual(d.prepare('SELECT COUNT(*) n FROM items').get().n, 200); d.close(); s.close();
});
test('snapshots are limited to one an hour unless forced', () => {
  const dir = tmp(); const s = new Store(dir, null, null); s.write({ upsert: [item(1)] });
  s.backup({ force: true }); const n = s.backups().length; s.backup(); s.backup(); assert.strictEqual(s.backups().length, n); s.close();
});
test('a corrupted database is restored from the newest snapshot', () => {
  const dir = tmp(); let s = new Store(dir, null, null); s.write({ upsert: [item(1), item(2)] }); s.backup({ force: true }); s.close();
  fs.writeFileSync(path.join(dir, 'capsa.db'), Buffer.from('garbage'.repeat(500)));
  for (const x of ['-wal', '-shm']) fs.rmSync(path.join(dir, 'capsa.db' + x), { force: true });
  s = new Store(dir, null, null); assert.strictEqual(s.load().items.length, 2); s.close();
});
test('referencedMedia lists every picture some item uses, trash included', () => {
  const s = new Store(tmp(), null, null);
  s.write({ upsert: [item(1, { image: 'mind-media://f/aaa.png' }), item(2, { trashed: 5, pdf: { file: 'mind-media://f/bbb.pdf' } })] });
  assert.deepStrictEqual([...s.referencedMedia()].sort(), ['aaa.png', 'bbb.pdf']); s.close();
});

test('media: "." and ".." are not file names', () => {
  const m = new Media(tmp());
  for (const n of ['.', '..', '../x', '', null]) assert.strictEqual(m.path(n) === null || path.basename(m.path(n)) !== '..' && m.path(n) !== path.dirname(m.dir) , true, String(n));
  assert.strictEqual(m.path('..'), null); assert.strictEqual(m.path('.'), null);
  assert.ok(m.path('abc123.png').endsWith('abc123.png'));
});
test('media cleanup finds only old, unused files', () => {
  const dir = tmp(); const m = new Media(dir);
  const keep = m.put(Buffer.from('keep'), 'png').split('/').pop(), old = m.put(Buffer.from('old'), 'png').split('/').pop(), fresh = m.put(Buffer.from('fresh'), 'png').split('/').pop();
  const past = new Date(Date.now() - 30 * 864e5); fs.utimesSync(path.join(dir, keep), past, past); fs.utimesSync(path.join(dir, old), past, past);
  const list = m.unused(new Set([keep]), 7);
  assert.deepStrictEqual(list.map((f) => f.name), [old], 'the referenced file and the recent file stay');
  assert.strictEqual(m.remove(list).files, 1); assert.ok(fs.existsSync(path.join(dir, keep)) && fs.existsSync(path.join(dir, fresh)) && !fs.existsSync(path.join(dir, old)));
});
