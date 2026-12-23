const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const root = path.join(__dirname, '..');

test('every module the main process requires exists next to it', () => {
  const files = fs.readdirSync(root).filter((f) => f.endsWith('.js'));
  for (const f of files) {
    const src = fs.readFileSync(path.join(root, f), 'utf8');
    for (const m of src.matchAll(/require\('\.\/([\w.-]+)'\)/g)) {
      const want = m[1].endsWith('.js') || m[1].endsWith('.json') ? m[1] : `${m[1]}.js`;
      assert.ok(fs.existsSync(path.join(root, want)), `${f} requires ./${m[1]} but ${want} is missing`);
    }
  }
});
test('the Linux install script copies every top-level module, so a new file cannot be left out of the app', () => {
  const sh = fs.readFileSync(path.join(root, 'scripts', 'install-linux.sh'), 'utf8');
  assert.match(sh, /cp \.\/\*\.js /, 'it must copy ./*.js, not a hand-written list');
});
test('the release packager keeps top-level modules and only skips tooling folders', () => {
  const pk = fs.readFileSync(path.join(root, 'scripts', 'package.js'), 'utf8');
  const ignore = /ignore:\s*\[(.*)\]/.exec(pk)[1];
  for (const f of fs.readdirSync(root).filter((x) => x.endsWith('.js'))) assert.ok(!new RegExp(ignore.slice(1, ignore.lastIndexOf('/'))).test('/' + f), `${f} would be left out of the release`);
});
