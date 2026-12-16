// Runs in a background worker so the window never freezes. Everything here runs on this computer; nothing is uploaded.
//   - SigLIP (Apache-2.0, Google): turns a picture, or a few words, into a list of numbers where "similar" means "about the same thing".
//     That is how a photo of a dog is found by typing "puppy" (or "pupy"). It replaced CLIP: on 400 real photo searches it put the
//     right photo first 81% of the time, against 59% for CLIP.
//   - MiniLM (Apache-2.0): the same for sentences and notes, so a note about "dentist appointment" is found by "teeth checkup".
// The model files ship inside the app; the web runtime is transformers.js (Apache-2.0) on ONNX Runtime Web (MIT).
let base = '', lib = null;
const cache = {};

async function tf() {
  if (!lib) {
    lib = await import(base + 'transformers.min.js');
    const { env } = lib;
    // The model files are read as "local models" from the app's own bundled folder (base). Remote loading stays off: the
    // library only allows http(s) for remote files, so pointing its "remote host" at mind-ai:// made the tokenizer look missing.
    // base is always this app's local address (never a website), so nothing can leave the computer.
    if (/^https?:/.test(base)) { env.allowLocalModels = false; env.allowRemoteModels = true; env.remoteHost = base; env.remotePathTemplate = '{model}/'; } // a plain web server (tests)
    else { env.allowLocalModels = true; env.localModelPath = base; env.allowRemoteModels = false; } // the app: mind-ai://
    env.useBrowserCache = false; env.useFS = false; env.useFSCache = false;
    env.backends.onnx.wasm.wasmPaths = { mjs: base + 'ort/ort-wasm-simd-threaded.mjs', wasm: base + 'ort/ort-wasm-simd-threaded.wasm' };
    env.backends.onnx.wasm.numThreads = 1;
  }
  return lib;
}
const unit = (a) => { let n = 0; for (let i = 0; i < a.length; i++) n += a[i] * a[i]; n = Math.sqrt(n) || 1; return Array.from(a, (v) => v / n); };
const quant = (a) => Int8Array.from(unit(a), (v) => Math.max(-127, Math.min(127, Math.round(v * 127))));

const ops = {
  init(b) { base = b; return true; },

  async warm() { // load the text-side models ahead of the first search, so typing feels instant
    const T = await tf();
    cache.tok ??= await T.AutoTokenizer.from_pretrained('siglip');
    cache.txt ??= await T.SiglipTextModel.from_pretrained('siglip', { dtype: 'q8' });
    cache.mini ??= await T.pipeline('feature-extraction', 'minilm', { dtype: 'q8' });
    return true;
  },

  async picImage(blob) {
    const T = await tf();
    cache.proc ??= await T.AutoProcessor.from_pretrained('siglip');
    cache.vis ??= await T.SiglipVisionModel.from_pretrained('siglip', { dtype: 'q8' });
    const img = await T.RawImage.fromBlob(blob);
    const { pooler_output } = await cache.vis(await cache.proc(img));
    return quant(pooler_output.data); // 768 bytes per picture
  },

  async picText(texts) {
    const T = await tf();
    cache.tok ??= await T.AutoTokenizer.from_pretrained('siglip');
    cache.txt ??= await T.SiglipTextModel.from_pretrained('siglip', { dtype: 'q8' });
    const out = [];
    for (const t of texts) {
      const q = String(t).toLowerCase().slice(0, 300); // SigLIP was trained on lower-case text padded to 64 tokens
      const { pooler_output } = await cache.txt(cache.tok([q], { padding: 'max_length', max_length: 64, truncation: true }));
      out.push(quant(pooler_output.data));
    }
    return out;
  },

  async sentence(texts) {
    const T = await tf();
    cache.mini ??= await T.pipeline('feature-extraction', 'minilm', { dtype: 'q8' });
    const out = [];
    for (const t of texts) { const r = await cache.mini(String(t).slice(0, 1500), { pooling: 'mean', normalize: true }); out.push(quant(r.data)); }
    return out;
  },
};

onmessage = async (e) => {
  const { id, op, args } = e.data;
  try { postMessage({ id, ok: true, data: await ops[op](...args) }); }
  catch (err) { postMessage({ id, ok: false, error: String((err && err.message) || err) }); }
};
