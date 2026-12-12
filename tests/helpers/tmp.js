// Temporary folders for tests, all removed when the test run ends (an earlier version of the tests left hundreds behind).
const fs = require('fs');
const os = require('os');
const path = require('path');
const made = [];
process.on('exit', () => { for (const d of made) { try { fs.rmSync(d, { recursive: true, force: true }); } catch { /* already gone */ } } });
module.exports = (prefix = 'capsa-test-') => { const d = fs.mkdtempSync(path.join(os.tmpdir(), prefix)); made.push(d); return d; };
