// Runs in a background worker so the window never freezes. Everything here runs on this computer; nothing is uploaded.
//   - CLIP (MIT): turns a picture, or a few words, into a list of numbers where "similar" means "about the same thing".
//     That is how a photo of a dog is found by typing "puppy" (or "pupy").
//   - MiniLM (Apache-2.0): the same for sentences and notes, so a note about "dentist appointment" is found by "teeth checkup".
// The model files ship inside the app; the web runtime is transformers.js (Apache-2.0) on ONNX Runtime Web (MIT).
let base = '', lib = null;
const cache = {};

async function tf() {
  if (!lib) {
    lib = await import(base + 'transformers.min.js');
    const { env } = lib;
    // The library only checks for tokenizer files on a disk path, so we point its "remote host" at the app's own bundled folder.
    // base is always this app's local address (never a website), so nothing can leave the computer.
    env.allowLocalModels = false; env.allowRemoteModels = true; env.remoteHost = base; env.remotePathTemplate = '{model}/'; env.useBrowserCache = false;
    env.backends.onnx.wasm.wasmPaths = { mjs: base + 'ort/ort-wasm-simd-threaded.mjs', wasm: base + 'ort/ort-wasm-simd-threaded.wasm' };
    env.backends.onnx.wasm.numThreads = 1;
  }
  return lib;
}
const unit = (a) => { let n = 0; for (let i = 0; i < a.length; i++) n += a[i] * a[i]; n = Math.sqrt(n) || 1; return Array.from(a, (v) => v / n); };
const quant = (a) => Int8Array.from(unit(a), (v) => Math.max(-127, Math.min(127, Math.round(v * 127)))); // 512 bytes per picture

const ops = {
  init(b) { base = b; return true; },

  async warm() { // load the text-side models ahead of the first search, so typing feels instant
    const T = await tf();
    cache.tok ??= await T.AutoTokenizer.from_pretrained('clip');
    cache.txt ??= await T.CLIPTextModelWithProjection.from_pretrained('clip', { dtype: 'q8' });
    cache.mini ??= await T.pipeline('feature-extraction', 'minilm', { dtype: 'q8' });
    return true;
  },

  async clipImage(blob) {
    const T = await tf();
    cache.proc ??= await T.AutoProcessor.from_pretrained('clip');
    cache.vis ??= await T.CLIPVisionModelWithProjection.from_pretrained('clip', { dtype: 'q8' });
    const img = await T.RawImage.fromBlob(blob);
    const { image_embeds } = await cache.vis(await cache.proc(img));
    return quant(image_embeds.data);
  },

  async clipText(texts) {
    const T = await tf();
    cache.tok ??= await T.AutoTokenizer.from_pretrained('clip');
    cache.txt ??= await T.CLIPTextModelWithProjection.from_pretrained('clip', { dtype: 'q8' });
    const out = [];
    for (const t of texts) { const { text_embeds } = await cache.txt(cache.tok([String(t).slice(0, 300)], { padding: true, truncation: true })); out.push(quant(text_embeds.data)); }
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
