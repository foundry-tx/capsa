// The renderer files are plain browser scripts (no exports). To test their pure logic without a browser, this pulls named
// top-level functions and constants out of a file and evaluates just those in an isolated context.
const fs = require('fs');
const vm = require('vm');
const path = require('path');

// These files keep every top-level function and constant at column 0, with the closing line also at column 0,
// so a block ends at the first line that is back at column 0 (a closing brace or the end of the statement).
function block(src, start, isFunction) {
  const lines = src.slice(start).split('\n');
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i], nextIndented = /^\s/.test(lines[i + 1] || '');
    if (isFunction ? i > 0 && line === '}' : /;\s*(\/\/.*)?$/.test(line) && !nextIndented) return lines.slice(0, i + 1).join('\n');
  }
  throw new Error('block not closed');
}

function load(file, { functions = [], consts = [], globals = {} } = {}) {
  const src = fs.readFileSync(path.join(__dirname, '..', '..', file), 'utf8').replace(/\r\n/g, '\n'); // Windows checkouts may use CRLF
  const parts = [];
  for (const name of consts) {
    const m = new RegExp(`^const ${name} =`, 'm').exec(src);
    if (!m) throw new Error(`const ${name} not found in ${file}`);
    parts.push(block(src, m.index, false));
  }
  for (const name of functions) {
    const m = new RegExp(`^(async )?function ${name}\\b`, 'm').exec(src);
    if (!m) throw new Error(`function ${name} not found in ${file}`);
    parts.push(block(src, m.index, true));
  }
  const ctx = vm.createContext({ console, Date, Math, JSON, ...globals });
  vm.runInContext(parts.join('\n') + `\nthis.__out = { ${[...consts, ...functions].join(', ')} };`, ctx);
  return ctx.__out;
}

module.exports = { load };
