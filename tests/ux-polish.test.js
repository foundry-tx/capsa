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

const pro = read('renderer/pro.js');
test('art direction: warm tones, atmosphere and print-like cards are in place', () => {
  assert.ok(/--bg:oklch\(97\.4% 0\.011 85\)/.test(css) && /--bg:oklch\(17\.4% 0\.007 25\)/.test(css), 'warm paper and ink');
  assert.ok(/body::before\{[^}]*radial-gradient/.test(css), 'a faint red glow');
  assert.ok(/body::after\{[^}]*pointer-events:none/.test(css), 'the grain never takes a click');
  assert.ok(/\.card:hover\{transform:translateY\(-5px\)/.test(css));
});
test('the first paint plays once and never again on search', () => {
  assert.ok(/let introPlayed = false;/.test(app));
  assert.ok(/!introPlayed && live\(\)\.length\) \{ introPlayed = true; grid\.classList\.add\('entering'\)/.test(app));
  assert.ok(/classList\.remove\('entering'\), 1400/.test(app));
  assert.ok(/classList\.contains\('entering'\)\) c\.style\.setProperty\('--i', Math\.min\(i, 14\)\)/.test(pro));
});
test('picture captions skip file names and camera names', () => {
  const m = /!\/(\\\.\(png[^/]*)\/i\.test\(it\.title\.trim\(\)\)/.exec(app);
  assert.ok(m, 'the filter exists');
  const re = new RegExp(m[1].replace(/\\\\/g, '\\'), 'i');
  for (const bad of ['IMG_5281.png', 'photo.JPG', 'IMG_0042', 'Screenshot 2026', 'DSC 1234', 'image']) assert.ok(re.test(bad), bad + ' is not a caption');
  for (const good of ['The burning of the library', 'Sappho', 'Screenshot of my desk']) assert.ok(!re.test(good), good + ' is a caption');
});
test('all the new motion stops for people who ask for reduced motion', () => {
  const m = /@media \(prefers-reduced-motion:reduce\)\{\s*#grid\.entering>\.card,\.empty-art i\{animation:none\}[\s\S]*?\n\}/.exec(css);
  assert.ok(m, 'the reduced-motion block exists');
  assert.ok(/transform:none;transition:none/.test(m[0]));
});
test('the empty library has ghost cards that are hidden from screen readers', () => {
  assert.ok(/<div class="empty-art" aria-hidden="true"><i><\/i><i><\/i><i><\/i><\/div>/.test(html));
});

test('a picture stands alone: its details rise over it on hover, and the height guess knows it', () => {
  assert.ok(/pad\.append\(el\('div', \{ className: 'cap' \}, clip\(it\.title, 70\)\)\)/.test(app));
  assert.ok(/\.card\.image \.pad\{position:absolute;[^}]*opacity:0/.test(css));
  assert.ok(/\.card\.image:hover \.pad,\.card\.image:focus-visible \.pad,\.card\.image:focus-within \.pad\{opacity:1/.test(css), 'keyboard focus reveals it too');
  assert.ok(/it\.type === 'image' \? 4 : it\.image \? 64 : 132/.test(pro));
});
test('the ghost cards sit at the sides, clear of the words', () => {
  assert.ok(/\.empty-art i:nth-child\(1\)\{left:7%/.test(css) && /\.empty-art i:nth-child\(2\)\{right:8%/.test(css) && /\.empty-art i:nth-child\(3\)\{right:6%;bottom:9%/.test(css));
});
