const test = require('node:test');
const assert = require('node:assert');
const { Store } = require('../store');
const { DatabaseSync } = require('node:sqlite');
const ai = require('../ai');
const tmp = require('./helpers/tmp');

const item = (i, extra = {}) => ({ id: 'i' + i, type: 'link', created: 1700000000000 + i, updated: 1700000000000 + i, title: 'https://e.com/' + i, url: 'https://e.com/' + i, text: '', tags: [], ...extra });

/* ---------- background jobs ---------- */
test('an item and its job are saved together, and asking twice gives one job', () => {
  const s = new Store(tmp(), null, null);
  s.write({ upsert: [item(1)], jobs: [{ item: 'i1', stage: 'fetch', op: 'add' }] });
  s.write({ jobs: [{ item: 'i1', stage: 'fetch', op: 'add' }] });
  const { due } = s.dueJobs(); s.close();
  assert.deepEqual(due.map((j) => [j.item, j.stage]), [['i1', 'fetch']]);
});

test('if the item cannot be saved, its job is not saved either (one transaction)', () => {
  const s = new Store(tmp(), null, null);
  const orig = s.applyJobs; s.applyJobs = () => { throw new Error('disk full'); };
  assert.throws(() => s.write({ upsert: [item(2)], jobs: [{ item: 'i2', stage: 'fetch', op: 'add' }] }));
  s.applyJobs = orig;
  assert.equal(s.load().items.length, 0); assert.equal(s.dueJobs().due.length, 0); s.close();
});

test('a failed job waits (30 s, then longer) and is marked failed after the last try; done removes it', () => {
  const s = new Store(tmp(), null, null);
  s.write({ upsert: [item(3), item(4)], jobs: [{ item: 'i3', stage: 'fetch', op: 'add' }, { item: 'i4', stage: 'fetch', op: 'add' }] });
  s.write({ jobs: [{ item: 'i3', stage: 'fetch', op: 'fail', error: 'offline' }] });
  let r = s.dueJobs();
  assert.deepEqual(r.due.map((j) => j.item), ['i4']);
  assert.ok(r.next > Date.now() + 25000 && r.next < Date.now() + 35000, 'first retry about 30 s later');
  for (let k = 1; k < Store.MAX_TRIES; k++) s.write({ jobs: [{ item: 'i3', stage: 'fetch', op: 'fail', error: 'offline' }] });
  const stats = s.jobStats();
  assert.deepEqual(stats.find((x) => x.status === 'failed'), { stage: 'fetch', status: 'failed', n: 1 });
  s.write({ jobs: [{ item: 'i4', stage: 'fetch', op: 'done' }] });
  assert.equal(s.dueJobs().due.length, 0); s.close();
});

test('waking makes waiting jobs due at once (back online); deleting an item deletes its jobs', () => {
  const s = new Store(tmp(), null, null);
  s.write({ upsert: [item(5)], jobs: [{ item: 'i5', stage: 'fetch', op: 'add' }] });
  s.write({ jobs: [{ item: 'i5', stage: 'fetch', op: 'fail', error: 'offline' }] });
  assert.equal(s.dueJobs().due.length, 0);
  s.wakeJobs(); assert.equal(s.dueJobs().due.length, 1);
  s.write({ remove: ['i5'] }); assert.equal(s.dueJobs().due.length, 0); assert.equal(s.jobStats().length, 0); s.close();
});

test('malformed job entries are ignored, and the library layout version is unchanged (older Capsa still opens it)', () => {
  const dir = tmp(), s = new Store(dir, null, null);
  s.write({ upsert: [item(6)], jobs: [null, { item: 5, stage: 'x', op: 'add' }, { item: 'i6', stage: 'bad stage!', op: 'add' }, { item: 'i6', stage: 'fetch', op: 'explode' }] });
  assert.equal(s.dueJobs().due.length, 0); const file = s.file; s.close();
  const db = new DatabaseSync(file, { readOnly: true }); assert.equal(db.prepare('PRAGMA user_version').get().user_version, 1); db.close();
});

/* ---------- AI providers ---------- */
// A fake network: Ollama on/off, with given models, and a canned reply. Records every request.
function fakeNet({ ollama = false, models = [], reply = '{"summary":"A short summary.","tags":["Recipes","bread"]}', claude = reply } = {}) {
  const calls = [];
  const fetch = async (url, opts = {}) => {
    calls.push({ url, body: opts.body ? JSON.parse(opts.body) : null });
    const ok = (j) => ({ ok: true, status: 200, json: async () => j });
    if (url.startsWith(ai.OLLAMA)) {
      if (!ollama) throw new Error('connect ECONNREFUSED');
      if (url.endsWith('/api/tags')) return ok({ models: models.map((name) => ({ name })) });
      return ok({ response: reply });
    }
    if (url.startsWith('https://api.anthropic.com')) return ok({ content: [{ text: claude }] });
    throw new Error('unexpected request ' + url);
  };
  return { fetch, calls };
}
const env = (net, o = {}) => ({ fetch: net.fetch, provider: 'auto', hasKey: false, key: () => 'k', ollamaModel: '', ...o });

test('off: nothing is sent anywhere', async () => {
  const net = fakeNet({ ollama: true, models: ['qwen2.5:3b'] });
  const r = await ai.enrich(env(net, { provider: 'off', hasKey: true }), { title: 't', text: 'x' });
  assert.equal(r.ok, false); assert.equal(r.off, true); assert.equal(net.calls.length, 0);
});

test('auto with no Ollama and no key falls back to off, after only a local check', async () => {
  const net = fakeNet();
  const r = await ai.enrich(env(net), { title: 't', text: 'x' });
  assert.equal(r.off, true); assert.ok(net.calls.every((c) => c.url.startsWith(ai.OLLAMA)));
});

test('auto prefers the local model over the paid one, and skips embedding models', async () => {
  const net = fakeNet({ ollama: true, models: ['nomic-embed-text', 'qwen2.5:3b'] });
  const r = await ai.enrich(env(net, { hasKey: true }), { title: 'Bread', text: 'flour water salt' });
  assert.equal(r.ok, true); assert.equal(r.provider, 'ollama'); assert.equal(r.model, 'qwen2.5:3b');
  assert.deepEqual(r.tags, ['recipes', 'bread']);
  assert.ok(!net.calls.some((c) => c.url.includes('anthropic')), 'nothing sent to Anthropic');
});

test('auto uses Claude only when Ollama is not running and a key was saved', async () => {
  const net = fakeNet();
  const r = await ai.enrich(env(net, { hasKey: true }), { title: 't', text: 'x' });
  assert.equal(r.provider, 'anthropic'); assert.equal(r.summary, 'A short summary.');
});

test('a bad reply is an error, never a crash', async () => {
  const net = fakeNet({ ollama: true, models: ['llama3.2'], reply: 'sorry, no JSON here' });
  const r = await ai.enrich(env(net, { provider: 'ollama' }), { title: 't', text: 'x' });
  assert.equal(r.ok, false); assert.match(r.error, /format/);
});

test('the chosen local model is used when installed; otherwise a general one is picked', () => {
  assert.equal(ai.pickModel(['gemma3:4b', 'qwen2.5:7b'], 'qwen2.5:7b'), 'qwen2.5:7b');
  assert.equal(ai.pickModel(['bge-m3', 'phi4-mini'], 'missing'), 'phi4-mini');
  assert.equal(ai.pickModel(['nomic-embed-text'], ''), null);
});

/* ---------- local picture descriptions ---------- */
test('pictures are described only by a local vision model, never sent to Anthropic', async () => {
  const net = fakeNet({ ollama: true, models: ['qwen2.5:3b', 'gemma3:4b'], reply: '{"summary":"A dog on a beach.","tags":["Dog","beach"],"objects":["dog","ball"],"text":""}' });
  const r = await ai.describeImage(env(net, { hasKey: true }), { image: 'aGVsbG8=' });
  assert.equal(r.ok, true); assert.equal(r.model, 'gemma3:4b'); assert.deepEqual(r.objects, ['dog', 'ball']); assert.deepEqual(r.tags, ['dog', 'beach']);
  const sent = net.calls.find((c) => c.url.endsWith('/api/generate')); assert.deepEqual(sent.body.images, ['aGVsbG8=']);
  assert.ok(!net.calls.some((c) => c.url.includes('anthropic')));
  const off = await ai.describeImage(env(net, { provider: 'anthropic', hasKey: true }), { image: 'aGVsbG8=' });
  assert.equal(off.off, true);
});

test('no vision model or no Ollama: nothing happens; a non-picture is refused', async () => {
  assert.equal((await ai.describeImage(env(fakeNet({ ollama: true, models: ['qwen2.5:3b'] })), { image: 'aGVsbG8=' })).off, true);
  assert.equal((await ai.describeImage(env(fakeNet()), { image: 'aGVsbG8=' })).off, true);
  assert.equal((await ai.describeImage(env(fakeNet({ ollama: true, models: ['llava'] })), { image: '<script>' })).ok, false);
  const st = await ai.status(env(fakeNet({ ollama: true, models: ['llava:7b', 'llama3.2'] })));
  assert.equal(st.vision, 'llava:7b');
});
