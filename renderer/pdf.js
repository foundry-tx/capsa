'use strict';
// PDFs: keep our own copy, show a first-page thumbnail, read the text (scanned pages through OCR), and read them in the app.
// Everything happens on this computer. Loaded after people.js; shares app globals.

const PDF_TEXT_CAP = 60000;   // characters of text kept per PDF for searching and sorting (the reader's Find covers the whole file)
const PDF_OCR_PAGES = 8;      // pages read with OCR when a PDF is just pictures of pages

/* =====================================================================
   The PDF engine (pdf.js), loaded the first time a PDF is touched
   ===================================================================== */
let pdfjsP = null, workerUrl = '';
function loadPdfjs() {
  if (pdfjsP) return pdfjsP;
  pdfjsP = (async () => {
    const lib = await import('mind-pdf://p/pdf.min.mjs');
    const code = await (await fetch('mind-pdf://p/pdf.worker.min.mjs')).text(); // the worker runs from a blob: allowed here, a file path is not
    workerUrl = URL.createObjectURL(new Blob([code], { type: 'text/javascript' }));
    return lib;
  })();
  pdfjsP.catch(() => { pdfjsP = null; });
  return pdfjsP;
}
// Each open document gets its own worker, which closePdf() shuts down, so nothing lingers in memory.
async function openPdfDoc(url) {
  const lib = await loadPdfjs(), port = new Worker(workerUrl, { type: 'module' });
  const task = lib.getDocument({ url, worker: new lib.PDFWorker({ port }), isEvalSupported: false, enableScripting: false, cMapUrl: 'mind-pdf://p/cmaps/', cMapPacked: true,
    standardFontDataUrl: 'mind-pdf://p/standard_fonts/', wasmUrl: 'mind-pdf://p/wasm/', iccUrl: 'mind-pdf://p/iccs/' });
  try {
    const doc = await task.promise;
    doc.closeAll = () => { try { task.destroy(); } catch { /* already closed */ } try { port.terminate(); } catch { /* already gone */ } };
    return doc;
  } catch (e) { try { port.terminate(); } catch { /* ignore */ } throw e; }
}
const closePdf = (doc) => { try { doc.closeAll(); } catch { /* ignore */ } };
// Metadata titles are often junk: web addresses, file paths, "Microsoft Word - report.docx", "Untitled". Only keep real-looking ones.
function goodPdfTitle(t) {
  t = String(t || '').trim();
  if (t.length < 3 || t.length > 160) return '';
  if (/^(https?|file|data|blob):/i.test(t) || /[\\/]/.test(t) || /\.(docx?|pdf|indd|tex|pptx?|xlsx?|rtf|odt)$/i.test(t)) return '';
  if (/^(microsoft (word|powerpoint|excel)|untitled|document\d*|slide \d+|presentation\d*|new document)/i.test(t) || /^[\d\W_]+$/.test(t)) return '';
  return t;
}

/* =====================================================================
   Adding PDFs
   ===================================================================== */
function addPdfItem(r, opts = {}) {
  const dupe = db.items.find((i) => i.pdf && i.pdf.file === r.url);
  if (dupe) { if (dupe.trashed) restoreItem(dupe); if (!opts.quiet) { render(); toast('That PDF is already saved'); openItem(dupe); } return dupe; }
  const name = String(r.name || 'document.pdf');
  const it = withSection({ id: uid(), type: 'link', kind: 'pdf', title: name.replace(/\.pdf$/i, '').replace(/[_]+/g, ' '), text: '', url: '', tags: ['link', 'pdf'],
    created: opts.created || Date.now(), pinned: false, color: null, pdf: { file: r.url, name, size: r.size || 0, pages: 0, done: false, autoTitle: true } });
  db.items.unshift(it);
  if (!opts.quiet) { persist(); render(); toast('PDF saved. Reading it now…'); }
  pdfQueue();
  return it;
}
async function addPdfPath(p, opts = {}) {
  const r = await window.mind.pdfAdd(p);
  if (!r.ok) { if (!opts.quiet) toast(r.error); return null; }
  return addPdfItem(r, opts);
}
async function addPdfFiles() { for (const p of await window.mind.pdfPick()) await addPdfPath(p); }

/* =====================================================================
   Reading a PDF in the background
   ===================================================================== */
const parsePdfDate = (s) => { const m = /D:(\d{4})(\d{2})?(\d{2})?(\d{2})?(\d{2})?(\d{2})?/.exec(String(s || '')); return m ? new Date(+m[1], (+m[2] || 1) - 1, +m[3] || 1, +m[4] || 0, +m[5] || 0, +m[6] || 0).getTime() : 0; };
async function renderPageTo(page, width) {
  const base = page.getViewport({ scale: 1 }), vp = page.getViewport({ scale: width / base.width });
  const c = document.createElement('canvas'); c.width = Math.max(1, Math.round(vp.width)); c.height = Math.max(1, Math.round(vp.height));
  const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
  await page.render({ canvasContext: g, viewport: vp, canvas: c }).promise;
  return c;
}
function detectPdfKind(text) {
  const t = text.slice(0, 30000), isbn = findIsbn(t);
  if (isbn) return { kind: 'book', isbn };
  if (/\b(invoice|receipt)\b/i.test(t) && /\b(total|amount due|subtotal|balance due|bill to|tax)\b/i.test(t)) return { kind: 'invoice' };
  if (/\babstract\b/i.test(t) && (/\breferences\b/i.test(text) || /\b(doi|arxiv)\b/i.test(t))) return { kind: 'paper' };
  if (/\b(curriculum vitae|résumé|resume)\b/i.test(t) && /\bexperience\b/i.test(t) && /\beducation\b/i.test(t)) return { kind: 'resume' };
  return { kind: '' };
}
async function processPdf(it) {
  const pdf = it.pdf, doc = await openPdfDoc(pdf.file);
  try {
    pdf.pages = doc.numPages;
    const meta = await doc.getMetadata().catch(() => null), info = (meta && meta.info) || {};
    const mt = goodPdfTitle(info.Title);
    if (pdf.autoTitle && mt) { it.title = mt; pdf.autoTitle = false; }
    if (info.Author) { pdf.author = String(info.Author).trim().slice(0, 120); it.author = pdf.author; }
    const when = parsePdfDate(info.CreationDate); if (when) pdf.createdAt = when;

    const p1 = await doc.getPage(1);
    const thumb = await window.mind.storeImage((await renderPageTo(p1, 520)).toDataURL('image/jpeg', 0.85)); // first page becomes the cover
    if (thumb) it.image = thumb;

    let text = '';
    for (let n = 1; n <= Math.min(doc.numPages, 400) && text.length < PDF_TEXT_CAP; n++) {
      const tc = await (n === 1 ? p1 : await doc.getPage(n)).getTextContent();
      text += `${tc.items.map((x) => x.str + (x.hasEOL ? '\n' : ' ')).join('')}\n`;
    }
    text = text.replace(/[ \t]+/g, ' ').replace(/ ?\n ?/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
    pdf.scanned = text.replace(/\s/g, '').length < 30 * Math.min(doc.numPages, 3);   // pages that are only pictures have no text to read
    if (pdf.scanned && ocrEnabled()) {
      let ocr = ''; const pages = Math.min(doc.numPages, PDF_OCR_PAGES);
      for (let n = 1; n <= pages; n++) {
        setStatus(`Reading scanned PDF… page ${n} of ${pages}`);
        const r = await (typeof smartOcrData === 'function' ? smartOcrData : window.mind.ocrData)((await renderPageTo(n === 1 ? p1 : await doc.getPage(n), 1600)).toDataURL('image/png')).catch(() => null);
        if (r && r.ok) { const t = cleanOcr(r.text, r.confidence); if (t) ocr += `${t}\n\n`; }
      }
      if (ocr) { text = ocr.trim(); pdf.ocr = pages; }
    }
    it.pdfText = text.slice(0, PDF_TEXT_CAP);
    if (text) {
      const sum = summarize(text.slice(0, 20000));
      if (sum) it.summary = sum.length > 320 ? `${sum.slice(0, 317).trimEnd()}…` : sum; // keep cards and panels tidy even when a PDF has endless sentences
      keywords(text.slice(0, 8000), 4).forEach((k) => addDetectTag(it, k));
      const sc = detectScript(text.slice(0, 4000)); if (sc) { it.script = sc; addDetectTag(it, sc); }
      const k = detectPdfKind(text); it.pdfKind = k.kind || undefined;
      if (k.kind) addDetectTag(it, k.kind);
      if (k.isbn) it.isbn = k.isbn;
    }
    pdf.done = true; delete pdf.error;
    autoSection(it);
  } finally { closePdf(doc); }
}
const needsPdf = (it) => !it.trashed && it.pdf && it.pdf.file && !it.pdf.done;
let pdfBusy = false;
async function pdfQueue() {
  if (pdfBusy) return; pdfBusy = true;
  try {
    for (;;) {
      const it = db.items.find(needsPdf); if (!it) break;
      setStatus(`Reading PDFs… ${db.items.filter(needsPdf).length} left`);
      try { await processPdf(it); } catch (e) { it.pdf.done = true; it.pdf.error = String(e.message || e).slice(0, 160); } // a damaged file must not block the rest
      persist(); if ($('#overlay').hidden) render();
    }
  } finally { pdfBusy = false; setStatus(''); }
}

/* =====================================================================
   How PDFs look and what you can do with them
   ===================================================================== */
const PDF_KIND_LABEL = { book: 'a book', invoice: 'an invoice or receipt', paper: 'a research paper', resume: 'a résumé' };
function pdfButtons(it) {
  const b = (label, cls, fn) => el('button', { className: `pill${cls ? ' ' + cls : ''}`, onclick: fn }, label);
  const name = it.pdf.name || `${it.title}.pdf`;
  return [
    b('Read', '', () => openPdfViewer(it)),
    b('Open in PDF app', 'ghost', async () => { const err = await window.mind.pdfOpen({ url: it.pdf.file, name }); if (err) toast(err); }),
    b('Show file', 'ghost', () => window.mind.pdfReveal(it.pdf.file)),
    b('Save a copy…', 'ghost', async () => { if (await window.mind.pdfSaveAs({ url: it.pdf.file, name })) toast('Copy saved'); }),
  ];
}
function pdfRows(it) {
  if (!it.pdf) return [];
  const pdf = it.pdf, rows = [], add = (label, value) => { if (value) rows.push(el('div', { className: 'drow' }, el('span', { className: 'meta' }, label), typeof value === 'string' ? el('span', {}, value) : value)); };
  if (!pdf.done) add('PDF', 'Reading this PDF…');
  else if (pdf.error) add('PDF', `Could not read this file (${pdf.error}). The stored copy may be damaged.`);
  else add('PDF', [`${pdf.pages} page${pdf.pages === 1 ? '' : 's'}`, pdf.size ? fmtBytes(pdf.size) : ''].filter(Boolean).join(' · '));
  if (pdf.author) add('Author', pdf.author);
  if (pdf.createdAt) add('Created', fmtDate(pdf.createdAt));
  if (it.pdfKind) add('Looks like', PDF_KIND_LABEL[it.pdfKind] || it.pdfKind);
  if (pdf.lastPage > 1) add('Reading', `you stopped on page ${pdf.lastPage}`);
  if (pdf.scanned) add('Scanned', pdf.ocr ? `Pages are pictures; text was read from the first ${pdf.ocr} pages` : 'Pages are pictures with no text. Turn on "Read text inside images" in Settings, then Re-scan, to make it searchable');
  if (it.pdfText) rows.push(el('details', { className: 'ocr' }, el('summary', {}, 'Text from this PDF'), el('pre', {}, it.pdfText.slice(0, 6000) + (it.pdfText.length > 6000 ? '\n…' : '')),
    el('button', { className: 'pill ghost', onclick: () => { navigator.clipboard?.writeText(it.pdfText).catch(() => {}); toast('Text copied'); } }, 'Copy text')));
  return rows;
}

/* =====================================================================
   The in-app reader: page by page, zoom, and Find across the whole file
   ===================================================================== */
async function openPdfViewer(it, startPage = 0, query = '', opts = {}) { // opts.direct: opened straight from a card, so closing goes back to the grid (not to the details)
  const pdf = it.pdf; let lib, doc;
  try { lib = await loadPdfjs(); doc = await openPdfDoc(pdf.file); } catch { return toast('Could not open this PDF. The stored file may be missing.'); }
  const total = doc.numPages; let n = Math.min(Math.max(1, startPage || pdf.lastPage || 1), total), zoom = 0, curScale = 1, token = 0, findToken = 0, task = null, resizeT = 0;
  const pageText = new Map();
  const canvas = el('canvas'), hl = el('div', { className: 'pv-hl' }), pageBox = el('div', { className: 'pv-page' }, canvas, hl);
  const scroll = el('div', { className: 'pv-scroll' }, pageBox), side = el('div', { className: 'pv-side' }); side.hidden = true;
  const num = el('input', { className: 'pv-num', type: 'number', min: 1, max: total, value: n });
  const findIn = el('input', { className: 'pv-find', placeholder: 'Find in this PDF…', value: query });
  const btn = (t, title, fn) => el('button', { className: 'pv-btn', title, onclick: fn }, t);

  async function paintHighlights(pg, vp, scale) {
    hl.replaceChildren(); const q = findIn.value.trim().toLowerCase(); if (q.length < 2) return;
    const tc = await pg.getTextContent();
    tc.items.forEach((item) => {
      if (!item.str || !item.str.toLowerCase().includes(q)) return;
      const t = lib.Util.transform(vp.transform, item.transform), h = Math.hypot(t[2], t[3]);
      hl.append(el('i', { style: `left:${t[4]}px;top:${t[5] - h * 0.85}px;width:${Math.max(item.width * scale, 6)}px;height:${h * 1.1}px` }));
    });
  }
  async function show(page) {
    n = Math.min(Math.max(1, page), total); num.value = n; const my = ++token;
    const pg = await doc.getPage(n); if (my !== token) return;
    const base = pg.getViewport({ scale: 1 }), avail = Math.max(200, scroll.clientWidth - 48);
    curScale = zoom || Math.min(2.5, Math.max(0.3, avail / base.width));
    const dpr = window.devicePixelRatio || 1, vp = pg.getViewport({ scale: curScale });
    canvas.width = Math.round(vp.width * dpr); canvas.height = Math.round(vp.height * dpr);
    canvas.style.width = pageBox.style.width = `${Math.round(vp.width)}px`; canvas.style.height = pageBox.style.height = `${Math.round(vp.height)}px`;
    if (task) { try { task.cancel(); } catch { /* already finished */ } }
    task = pg.render({ canvasContext: canvas.getContext('2d'), viewport: vp, canvas, transform: dpr !== 1 ? [dpr, 0, 0, dpr, 0, 0] : null, background: '#ffffff' });
    try { await task.promise; } catch { return; } // a newer page replaced this one
    if (my !== token) return;
    pdf.lastPage = n; scroll.scrollTop = 0; paintHighlights(pg, vp, curScale);
  }
  const pageString = async (p) => {
    if (!pageText.has(p)) { const tc = await (await doc.getPage(p)).getTextContent(); pageText.set(p, tc.items.map((x) => x.str).join(' ').replace(/\s+/g, ' ')); }
    return pageText.get(p);
  };
  async function findAll() {
    const q = findIn.value.trim(), my = ++findToken; side.replaceChildren();
    if (q.length < 2) { side.hidden = true; show(n); return; }
    side.hidden = false; const head = el('div', { className: 'pv-sh' }, 'Searching…'); side.append(head); const lc = q.toLowerCase(); let hits = 0;
    for (let p = 1; p <= total && hits < 200; p++) {
      if (my !== findToken) return;
      const s = await pageString(p), i = s.toLowerCase().indexOf(lc);
      if (i >= 0) { hits++; side.append(el('div', { className: 'pv-hit', onclick: () => show(p) }, el('b', {}, `p. ${p}`), ` ${i > 30 ? '…' : ''}${s.slice(Math.max(0, i - 30), i + q.length + 50)}…`)); }
    }
    head.textContent = hits ? `${hits} page${hits === 1 ? '' : 's'} with “${q}”` : pdf.scanned ? 'No text layer to search: this PDF is made of pictures' : `No match for “${q}”`;
    show(n); // redraw so the matches on this page light up
  }
  let findT = 0; findIn.oninput = () => { clearTimeout(findT); findT = setTimeout(findAll, 300); };
  num.onchange = () => show(+num.value || 1);

  const zoomBy = (f) => { zoom = (zoom || curScale) * f; show(n); };
  const onKey = (e) => {
    if ((e.ctrlKey || e.metaKey) && ['k', 'd'].includes(e.key.toLowerCase())) { e.stopPropagation(); e.preventDefault(); return; } // the reader owns the keyboard while open
    if (e.key === 'Escape') { e.stopPropagation(); e.preventDefault(); close(); return; }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'f') { e.stopPropagation(); e.preventDefault(); findIn.focus(); findIn.select(); return; }
    if (e.target.closest?.('input')) return;
    if (e.key === 'ArrowRight' || e.key === 'PageDown') { e.preventDefault(); show(n + 1); }
    else if (e.key === 'ArrowLeft' || e.key === 'PageUp') { e.preventDefault(); show(n - 1); }
    else if (e.key === 'Home') show(1); else if (e.key === 'End') show(total);
    else if (e.key === '+' || e.key === '=') zoomBy(1.2); else if (e.key === '-') zoomBy(1 / 1.2);
  };
  const onResize = () => { if (!zoom) { clearTimeout(resizeT); resizeT = setTimeout(() => show(n), 150); } };
  function close() {
    token++; findToken++; try { task && task.cancel(); } catch { /* nothing running */ }
    document.removeEventListener('keydown', onKey, true); removeEventListener('resize', onResize);
    room.remove(); closePdf(doc); persist(); render(); if (!opts.direct) openItem(it);
  }
  const room = el('div', { id: 'pdfview' },
    el('div', { className: 'pv-bar' }, btn('← Close', 'Close (Esc)', close), el('span', { className: 'pv-title' }, it.title),
      btn('‹', 'Previous page (←)', () => show(n - 1)), num, el('span', { className: 'pv-of' }, `/ ${total}`), btn('›', 'Next page (→)', () => show(n + 1)),
      btn('−', 'Zoom out (-)', () => zoomBy(1 / 1.2)), btn('+', 'Zoom in (+)', () => zoomBy(1.2)), btn('Fit', 'Fit to width', () => { zoom = 0; show(n); }), findIn),
    el('div', { className: 'pv-stage' }, side, scroll));
  $('#overlay').hidden = true; $('#overlay').replaceChildren();
  document.body.append(room); document.addEventListener('keydown', onKey, true); addEventListener('resize', onResize);
  await show(n); if (query) findAll();
}
