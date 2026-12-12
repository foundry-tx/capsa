#!/usr/bin/env node
// Downloads the large model files that smart search and text reading need into renderer/vendor/ai/, and checks every file's SHA-256.
// They are kept out of git (about 245 MB); run `npm run models` once after cloning, and before `npm run package`.
// Capsa still works without them: smart search turns itself off and text reading falls back to Tesseract.
const fs = require('fs'), path = require('path'), crypto = require('crypto');
const root = path.join(__dirname, '..', 'renderer', 'vendor', 'ai');
const HF = (repo, rev, file) => `https://huggingface.co/${repo}/resolve/${rev}/${file}`;
const FILES = [
  { to: 'siglip/onnx/vision_model_quantized.onnx', url: HF('Xenova/siglip-base-patch16-224', '4649052661e53c7000355844105f8a1792088239', 'onnx/vision_model_quantized.onnx'), sha256: 'ef14a954f3d57e1806666432bd9785004c1dc27100aa260eee0cb0f10a5de058', size: 99499129 },
  { to: 'siglip/onnx/text_model_quantized.onnx', url: HF('Xenova/siglip-base-patch16-224', '4649052661e53c7000355844105f8a1792088239', 'onnx/text_model_quantized.onnx'), sha256: 'ad0329b1f35acc66d8953ff2559ce358da8eb0a7011794cf951523d63a4dbce2', size: 111475220 },
  { to: 'minilm/onnx/model_quantized.onnx', url: HF('Xenova/all-MiniLM-L6-v2', '751bff37182d3f1213fa05d7196b954e230abad9', 'onnx/model_quantized.onnx'), sha256: 'afdb6f1a0e45b715d0bb9b11772f032c399babd23bfc31fed1c170afc848bdb1', size: 22972370 },
  { to: 'ocr/det.onnx', url: 'https://cdn.jsdelivr.net/npm/@gutenye/ocr-models@1.4.2/assets/ch_PP-OCRv4_det_infer.onnx', sha256: '30a86f5731181461d08021402766601e4302a9b9b9666be8aff402696339cdff', size: 4745517 },
  { to: 'ocr/rec.onnx', url: 'https://cdn.jsdelivr.net/npm/@gutenye/ocr-models@1.4.2/assets/ch_PP-OCRv4_rec_infer.onnx', sha256: '06b3e6af6c59a1ba5d53790ed8c2e4b2de389870b6cf5a97f349f3412cb269c0', size: 10822323 },
  { to: 'ort/ort-wasm-simd-threaded.wasm', url: 'https://cdn.jsdelivr.net/npm/onnxruntime-web@1.31.0-dev.20260914-8d85527a0/dist/ort-wasm-simd-threaded.wasm', sha256: '06ba057753da3847e4c24f02d91ab133455b0817c69a44993a9a53a2146df9e3', size: 14264838 },
];
const sha = (f) => new Promise((res, rej) => { const h = crypto.createHash('sha256'); fs.createReadStream(f).on('data', (d) => h.update(d)).on('end', () => res(h.digest('hex'))).on('error', rej); });
(async () => {
  let bad = 0;
  for (const f of FILES) {
    const file = path.join(root, f.to);
    if (fs.existsSync(file) && (await sha(file)) === f.sha256) { console.log(`ok       ${f.to}`); continue; }
    console.log(`fetching ${f.to} (${(f.size / 1e6).toFixed(1)} MB)`);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    try {
      const res = await fetch(f.url, { redirect: 'follow' });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const buf = Buffer.from(await res.arrayBuffer());
      const got = crypto.createHash('sha256').update(buf).digest('hex');
      if (got !== f.sha256) throw new Error(`checksum mismatch (got ${got.slice(0, 12)}…, wanted ${f.sha256.slice(0, 12)}…): the file at the source has changed, so it was NOT saved`);
      fs.writeFileSync(file + '.part', buf); fs.renameSync(file + '.part', file);
    } catch (e) { bad++; console.error(`FAILED   ${f.to}: ${e.message}`); }
  }
  if (bad) { console.error(`\n${bad} file(s) could not be fetched. Capsa will still run; smart features stay off until they are in place.`); process.exit(1); }
  console.log('\nAll model files are in place and verified.');
})();
