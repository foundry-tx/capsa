// Run after packaging: switches off Electron features an attacker could abuse and makes the app refuse to start
// if its code archive was tampered with. (These switches are baked into the app's program file.)
// Used by package.js; can also be run alone on the Windows build:  node scripts/harden.js [--no-integrity]
const path = require('path');
const { flipFuses, FuseVersion, FuseV1Options } = require('@electron/fuses');

// The tamper check on the code archive exists on Windows and Mac only; Linux Electron has no support for it.
function harden(app, platform, integrity = true) {
  const check = integrity && platform !== 'linux';
  return flipFuses(app, {
    version: FuseVersion.V1,
    [FuseV1Options.RunAsNode]: false,                        // the app can no longer be used as a general Node.js interpreter
    [FuseV1Options.EnableNodeOptionsEnvironmentVariable]: false,
    [FuseV1Options.EnableNodeCliInspectArguments]: false,    // no --inspect backdoor
    [FuseV1Options.EnableCookieEncryption]: true,
    [FuseV1Options.OnlyLoadAppFromAsar]: true,               // only the sealed archive is ever loaded, never loose files
    [FuseV1Options.EnableEmbeddedAsarIntegrityValidation]: check,
    [FuseV1Options.GrantFileProtocolExtraPrivileges]: true,  // must stay on: the app's own page is loaded from the sealed archive through file://
  }).then(() => console.log('fuses set' + (check ? ' (with archive integrity check)' : '')));
}
module.exports = { harden };

if (require.main === module) {
  const exe = path.join(__dirname, '..', 'dist', 'Capsa-win32-x64', 'Capsa.exe');
  harden(exe, 'win32', !process.argv.includes('--no-integrity')).catch((e) => { console.error('fuses failed:', e.message); process.exit(1); });
}
