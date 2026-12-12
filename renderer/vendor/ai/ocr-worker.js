// Reads text in pictures with PaddleOCR (PP-OCRv4, Apache-2.0) on ONNX Runtime Web (MIT). Runs on this computer in a background worker.
// Two small models: one finds where the lines of text are, the other reads each line. It handles photos, screenshots, signs, receipts,
// mixed English and Chinese, and copes with slightly crooked or blurry text far better than the older engine.
let base = '', ort = null;
const S = { det: null, rec: null, keys: null };

async function runtime() {
  if (!ort) {
    ort = await import(base + 'ort/ort.wasm.min.mjs');
    ort.env.wasm.wasmPaths = { mjs: base + 'ort/ort-wasm-simd-threaded.mjs', wasm: base + 'ort/ort-wasm-simd-threaded.wasm' };
    ort.env.wasm.numThreads = 1;
  }
  return ort;
}
async function session(name) {
  const o = await runtime();
  return o.InferenceSession.create(new Uint8Array(await (await fetch(base + 'ocr/' + name)).arrayBuffer()), { executionProviders: ['wasm'], graphOptimizationLevel: 'all' });
}
async function load() {
  S.det ??= await session('det.onnx');
  S.rec ??= await session('rec.onnx');
  if (!S.keys) { const t = await (await fetch(base + 'ocr/keys.txt')).text(); S.keys = ['', ...t.split('\n').map((l) => l.replace(/\r$/, '')).filter((l, i, a) => i < a.length - 1 || l !== ''), ' ']; } // 0 = "nothing", last = space
}

const canvasOf = (bmp, w, h) => { const c = new OffscreenCanvas(w, h); const x = c.getContext('2d', { willReadFrequently: true }); x.fillStyle = '#fff'; x.fillRect(0, 0, w, h); x.drawImage(bmp, 0, 0, w, h); return x.getImageData(0, 0, w, h); };

// Where are the lines of text? The model draws a "probability of text" map; connected blobs above a threshold become boxes, grown a little
// (the model draws text regions slightly too small).
async function findLines(bmp) {
  const o = await runtime(), W0 = bmp.width, H0 = bmp.height, limit = 960;
  const scale = Math.min(1, limit / Math.max(W0, H0));
  const w = Math.max(32, Math.round(W0 * scale / 32) * 32), h = Math.max(32, Math.round(H0 * scale / 32) * 32);
  const px = canvasOf(bmp, w, h).data, t = new Float32Array(3 * w * h), mean = [0.485, 0.456, 0.406], std = [0.229, 0.224, 0.225];
  for (let i = 0; i < w * h; i++) for (let c = 0; c < 3; c++) t[c * w * h + i] = (px[i * 4 + c] / 255 - mean[c]) / std[c];
  const out = await S.det.run({ [S.det.inputNames[0]]: new o.Tensor('float32', t, [1, 3, h, w]) });
  const prob = out[S.det.outputNames[0]].data, seen = new Uint8Array(w * h), boxes = [];
  const stack = new Int32Array(w * h);
  for (let s = 0; s < w * h; s++) {
    if (seen[s] || prob[s] <= 0.3) continue;
    let sp = 0, x0 = w, y0 = h, x1 = 0, y1 = 0, sum = 0, n = 0; stack[sp++] = s; seen[s] = 1;
    while (sp) {
      const p = stack[--sp], x = p % w, y = (p / w) | 0; sum += prob[p]; n++;
      if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
      for (const q of [p - 1, p + 1, p - w, p + w]) { if (q < 0 || q >= w * h || seen[q] || prob[q] <= 0.3) continue; if ((q === p - 1 && x === 0) || (q === p + 1 && x === w - 1)) continue; seen[q] = 1; stack[sp++] = q; }
    }
    const bw = x1 - x0 + 1, bh = y1 - y0 + 1;
    if (n < 12 || Math.min(bw, bh) < 3 || sum / n < 0.5) continue;
    const grow = (bw * bh * 1.6) / (2 * (bw + bh)); // PaddleOCR's "unclip" step for a rectangle
    boxes.push({ x: Math.max(0, (x0 - grow) / scale), y: Math.max(0, (y0 - grow) / scale), w: Math.min(W0, (bw + 2 * grow) / scale), h: Math.min(H0, (bh + 2 * grow) / scale) });
  }
  return boxes;
}
function sortLines(boxes) { // top to bottom, then left to right, treating boxes at about the same height as one row
  boxes.sort((a, b) => a.y - b.y);
  const rows = [];
  for (const b of boxes) { const r = rows.find((r) => Math.abs(r.cy - (b.y + b.h / 2)) < Math.max(r.h, b.h) * 0.5); if (r) { r.items.push(b); r.cy = (r.cy * (r.items.length - 1) + b.y + b.h / 2) / r.items.length; r.h = Math.max(r.h, b.h); } else rows.push({ cy: b.y + b.h / 2, h: b.h, items: [b] }); }
  return rows.flatMap((r) => r.items.sort((a, b) => a.x - b.x));
}
// Read one line: scale it to 48 pixels tall, then pick the most likely character at every step and collapse repeats (CTC).
async function readLine(bmp, b) {
  const o = await runtime();
  const sw = Math.max(1, Math.round(b.w)), sh = Math.max(1, Math.round(b.h)); let cw = Math.min(1600, Math.max(16, Math.ceil(48 * sw / sh)));
  const c = new OffscreenCanvas(cw, 48), x = c.getContext('2d', { willReadFrequently: true }); x.fillStyle = '#fff'; x.fillRect(0, 0, cw, 48);
  x.drawImage(bmp, b.x, b.y, sw, sh, 0, 0, cw, 48);
  const px = x.getImageData(0, 0, cw, 48).data, t = new Float32Array(3 * 48 * cw);
  for (let i = 0; i < 48 * cw; i++) for (let k = 0; k < 3; k++) t[k * 48 * cw + i] = (px[i * 4 + k] / 255 - 0.5) / 0.5;
  const out = await S.rec.run({ [S.rec.inputNames[0]]: new o.Tensor('float32', t, [1, 3, 48, cw]) });
  const r = out[S.rec.outputNames[0]], steps = r.dims[1], classes = r.dims[2], d = r.data; let text = '', last = -1, conf = 0, kept = 0;
  for (let s = 0; s < steps; s++) {
    let best = 0, bv = -Infinity; for (let k = 0; k < classes; k++) { const v = d[s * classes + k]; if (v > bv) { bv = v; best = k; } }
    if (best !== 0 && best !== last) { text += S.keys[best] ?? ''; conf += bv; kept++; }
    last = best;
  }
  return { text: text.trim(), conf: kept ? conf / kept : 0 };
}

const ops = {
  init(b) { base = b; return true; },
  async read(blob) {
    await load();
    const bmp = await createImageBitmap(blob);
    try {
      const lines = [];
      for (const b of sortLines(await findLines(bmp)).slice(0, 120)) { const r = await readLine(bmp, b); if (r.text && r.conf > 0.5) lines.push({ text: r.text, conf: r.conf, box: b }); }
      const text = lines.map((l) => l.text).join('\n');
      return { text, confidence: lines.length ? Math.round(100 * lines.reduce((a, l) => a + l.conf, 0) / lines.length) : 0, lines: lines.length };
    } finally { bmp.close(); }
  },
};
onmessage = async (e) => {
  const { id, op, args } = e.data;
  try { postMessage({ id, ok: true, data: await ops[op](...args) }); }
  catch (err) { postMessage({ id, ok: false, error: String((err && err.message) || err) }); }
};
