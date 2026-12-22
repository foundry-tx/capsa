const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

const read = (f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8').replace(/\r\n/g, '\n');
const app = read('renderer/app.js'), css = read('renderer/style.css'), html = read('renderer/index.html'), deep = read('renderer/deep.js');

test('every dialog has a visible Close button that closes it', () => {
  const m = /function openOverlay\(modal\) \{[\s\S]*?\n\}/.exec(app);
  assert.ok(m, 'openOverlay exists');
  assert.ok(/className: 'ov-close'/.test(m[0]) && /'aria-label': 'Close'/.test(m[0]) && /onclick: \(\) => closeModal\(\)/.test(m[0]));
  assert.ok(/replaceChildren\(modal, el\('button'/.test(m[0]), 'the dialog stays the first child, because other code reads it that way');
  assert.ok(/\.ov-close\{[^}]*position:fixed/.test(css));
});
test('Delete is set apart from the everyday actions and says it can be undone', () => {
  const rows = app.match(/className: 'pill ghost danger', title: 'Move to Trash \(you can restore it\)'/g) || [];
  assert.strictEqual(rows.length, 2, 'both the note and the link view');
  assert.ok(/\.pill\.danger\{[^}]*margin-left:auto/.test(css));
});
test('the AI choice label fits its box', () => {
  assert.ok(/\['auto', 'Automatic \(local first\)'\]/.test(app));
  assert.ok(!/Automatic: local if available/.test(app));
});
test('an empty library shows first steps that work', () => {
  assert.ok(/id="emptyNote"/.test(html) && /id="emptyPics"/.test(html));
  assert.ok(/\$\('#emptyNote'\)\.onclick = newNote;/.test(app));
  assert.ok(/\$\('#emptyPics'\)\.onclick = .*type: 'file', accept: 'image\/\*', multiple: true.*saveImage\(f\)/.test(app));
});
test('the Pinned dock is hidden in an empty library and slim when nothing is pinned', () => {
  assert.ok(/box\.hidden = !live\(\)\.length;/.test(deep));
  assert.ok(/items\.length \? '' : ' none'/.test(deep));
  assert.ok(/#dock\[hidden\]\{display:none!important\}/.test(css) && /#dock\.none\{[^}]*display:flex/.test(css));
});
test('native scrollbars and dropdowns follow the theme', () => {
  assert.ok(/:root\{color-scheme:light\}/.test(css));
  assert.ok(/:root\[data-theme=dark\]\{color-scheme:dark\}/.test(css));
});
