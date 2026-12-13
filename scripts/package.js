// Builds the desktop app for one system:  node scripts/package.js win | linux | mac  [--arch=x64,arm64]
// Output goes to dist/Capsa-<system>-<arch>/, then the app is sealed by harden.js.
const path = require('path');
const cp = require('child_process');
const pk = require('@electron/packager');
const packager = pk.packager || pk.default || pk;
const { harden } = require('./harden');

const TARGETS = {
  win: { platform: 'win32', arch: ['x64'], icon: 'build/icon.ico' },
  linux: { platform: 'linux', arch: ['x64'], icon: 'build/icon.png' },
  mac: { platform: 'darwin', arch: ['arm64', 'x64'], icon: 'build/icon.icns' }, // Apple-chip Macs and older Intel Macs
};
const which = process.argv[2];
const t = TARGETS[which];
if (!t) { console.error('Usage: node scripts/package.js win|linux|mac [--arch=x64,arm64]'); process.exit(1); }
const archArg = process.argv.find((a) => a.startsWith('--arch='));
const arch = archArg ? archArg.slice(7).split(',') : t.arch;
const root = path.join(__dirname, '..');
// The big smart-search and text-reading models are not in git: warn loudly if this build would ship without them.
for (const f of ['siglip/onnx/vision_model_quantized.onnx', 'siglip/onnx/text_model_quantized.onnx', 'minilm/onnx/model_quantized.onnx', 'ocr/det.onnx', 'ocr/rec.onnx', 'ort/ort-wasm-simd-threaded.wasm']) {
  if (!require('fs').existsSync(path.join(root, 'renderer', 'vendor', 'ai', f))) { console.warn(`WARNING: ${f} is missing. Run "npm run models" first, or this build will have smart search and the better text reader switched off.`); }
}

(async () => {
  const out = await packager({
    dir: root, name: 'Capsa', platform: t.platform, arch, out: path.join(root, 'dist'), overwrite: true,
    icon: path.join(root, t.icon), appCopyright: 'Capsa', asar: true,
    // Kept out of the app: build output, tooling, the Mac/Windows-only icon files, the extension's signing key, git and editor folders.
    ignore: [/^\/(dist|tests|scripts|build\/icon[.](ico|icns)|docs|[.]git|[.]github|[.]claude|[.]specify)(\/|$)/],
    appBundleId: 'app.capsa.desktop', appCategoryType: 'public.app-category.productivity',
  });
  for (const dir of out) {
    const app = t.platform === 'win32' ? path.join(dir, 'Capsa.exe')
      : t.platform === 'darwin' ? path.join(dir, 'Capsa.app')
      : path.join(dir, 'Capsa');
    await harden(app, t.platform);
    // A Mac app whose files were changed must be signed again or macOS refuses to open it. Ad-hoc signing ("-")
    // needs no Apple account; it can only run on a Mac.
    if (t.platform === 'darwin' && process.platform === 'darwin') cp.execFileSync('codesign', ['--force', '--deep', '--sign', '-', app], { stdio: 'inherit' });
    console.log('built', path.relative(root, dir));
  }
})().catch((e) => { console.error(e.message || e); process.exit(1); });
