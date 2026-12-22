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
   The in-app reader, built on pdf.js's own viewer (the PDF reader inside Firefox; Mozilla, Apache-2.0):
   every page in one scroll, selectable and copyable text, working links and contents, page previews,
   Find with every match lit up, zoom and rotate, filling in forms, and highlighting, drawing and
   typing notes on pages. Marks are never written into your stored copy: "Save a copy" writes a new file.
   ===================================================================== */
let viewerLibP = null;
function loadPdfViewerLib() {
  if (viewerLibP) return viewerLibP;
  viewerLibP = (async () => {
    const lib = await loadPdfjs();
    globalThis.pdfjsLib = lib; // the viewer components look for the engine here
    if (!document.querySelector('link[data-pdfviewer]')) {
      const css = el('link', { rel: 'stylesheet', href: 'mind-pdf://p/web/pdf_viewer.css' }); css.dataset.pdfviewer = '1';
      await new Promise((res) => { css.onload = css.onerror = res; document.head.append(css); });
    }
    return { lib, V: await import('mind-pdf://p/web/pdf_viewer.mjs') };
  })();
  viewerLibP.catch(() => { viewerLibP = null; });
  return viewerLibP;
}
const PV_ZOOMS = [['page-width', 'Fit width'], ['page-fit', 'Whole page'], ['auto', 'Automatic'], ['0.5', '50%'], ['0.75', '75%'], ['1', '100%'], ['1.25', '125%'], ['1.5', '150%'], ['2', '200%'], ['3', '300%']];

async function openPdfViewer(it, startPage = 0, query = '', opts = {}) { // opts.direct: opened straight from a card, so closing goes back to the grid (not to the details)
  const pdf = it.pdf; let lib, V, doc;
  try { ({ lib, V } = await loadPdfViewerLib()); doc = await openPdfDoc(pdf.file); } catch { return toast('Could not open this PDF. The stored file may be missing.'); }
  const total = doc.numPages, E = lib.AnnotationEditorType;
  const btn = (t, title, fn, cls = '') => el('button', { className: `pv-btn${cls ? ' ' + cls : ''}`, title, 'aria-label': title, onclick: fn }, t);

  /* the page area: pdf.js wants a scrolling box with a .pdfViewer inside */
  const viewerDiv = el('div', { className: 'pdfViewer' });
  const scroll = el('div', { className: 'pv-scroll', tabIndex: 0 }, viewerDiv);
  const eventBus = new V.EventBus();
  const linkService = new V.PDFLinkService({ eventBus, externalLinkTarget: V.LinkTarget.BLANK, externalLinkRel: 'noopener noreferrer nofollow' }); // web links open in your browser
  const findController = new V.PDFFindController({ eventBus, linkService });
  const viewer = new V.PDFViewer({
    container: scroll, viewer: viewerDiv, eventBus, linkService, findController,
    textLayerMode: 1, removePageBorders: true, annotationMode: lib.AnnotationMode.ENABLE_FORMS, annotationEditorMode: E.NONE,
    annotationEditorHighlightColors: 'yellow=#FFFF98,green=#53FFBC,blue=#80EBFF,pink=#FFCBE6,red=#FF4F5F',
  });
  linkService.setViewer(viewer);

  /* toolbar */
  const num = el('input', { className: 'pv-num', type: 'number', min: 1, max: total, value: 1, 'aria-label': 'Page number' });
  const zoomSel = el('select', { className: 'pv-zoom', 'aria-label': 'Zoom' }, ...PV_ZOOMS.map(([v, t]) => el('option', { value: v }, t)), el('option', { value: 'custom', hidden: true }, ''));
  const findIn = el('input', { className: 'pv-find', placeholder: 'Find in this PDF…', value: query, 'aria-label': 'Find in this PDF' });
  const findCount = el('span', { className: 'pv-of pv-count' });
  const saveBtn = btn('Save a copy with marks', 'Save a new PDF that includes your highlights, drawings, notes and filled-in forms', saveMarked, 'pv-save'); saveBtn.hidden = true;
  const tools = [['Highlight', E.HIGHLIGHT, 'Highlight text: select words on the page'], ['Draw', E.INK, 'Draw on the page'], ['Note', E.FREETEXT, 'Click on the page to type a note']]
    .map(([t, mode, title]) => { const b = btn(t, title, () => setTool(mode)); b.dataset.mode = mode; return b; });
  let tool = E.NONE;
  async function setTool(mode) {
    mode = tool === mode ? E.NONE : mode;
    try { viewer.annotationEditorMode = { mode }; } catch { return; }
    tool = mode; tools.forEach((b) => b.classList.toggle('on', +b.dataset.mode === mode));
  }
  let saved = true;
  doc.annotationStorage.onSetModified = () => { saved = false; saveBtn.hidden = false; };
  async function saveMarked() {
    try {
      const bytes = await doc.saveDocument();
      const name = (pdf.name || `${it.title || 'document'}.pdf`).replace(/\.pdf$/i, '') + ' (marked).pdf';
      if (await window.mind.pdfSaveBytes({ name, bytes })) { saved = true; toast('Copy saved with your marks'); }
    } catch { toast('Could not save a copy of this PDF'); }
  }

  /* side panel: contents (the PDF's own outline) and page previews */
  const side = el('div', { className: 'pv-side' }); side.hidden = true;
  const tabs = el('div', { className: 'pv-tabs' }), sideBody = el('div', { className: 'pv-sidebody' });
  side.append(tabs, sideBody);
  const outline = await doc.getOutline().catch(() => null);
  let thumbObs = null;
  function showOutline() {
    sideBody.replaceChildren();
    const tree = (items, depth) => items.forEach((o) => {
      const row = el('div', { className: 'pv-hit pv-toc', style: `padding-left:${10 + depth * 14}px`, title: o.title || '' }, o.title || '(untitled)');
      row.onclick = () => { if (o.dest) linkService.goToDestination(o.dest); else if (o.url) window.mind.openExternal(o.url); };
      sideBody.append(row); if (o.items?.length && depth < 6) tree(o.items, depth + 1);
    });
    tree(outline || [], 0);
  }
  function showThumbs() {
    sideBody.replaceChildren(); thumbObs?.disconnect();
    thumbObs = new IntersectionObserver((entries) => entries.forEach(async (e) => {
      if (!e.isIntersecting || e.target.dataset.done) return; e.target.dataset.done = '1';
      try {
        const pg = await doc.getPage(+e.target.dataset.p), vp = pg.getViewport({ scale: 1 }), sc = 150 / vp.width, v2 = pg.getViewport({ scale: sc });
        const c = e.target.querySelector('canvas'); c.width = Math.round(v2.width); c.height = Math.round(v2.height);
        await pg.render({ canvasContext: c.getContext('2d'), viewport: v2, canvas: c, background: '#ffffff' }).promise;
      } catch { /* the reader was closed */ }
    }), { root: sideBody, rootMargin: '300px' });
    for (let p = 1; p <= total; p++) {
      const t = el('div', { className: 'pv-thumb', onclick: () => { viewer.currentPageNumber = p; } }, el('canvas', { width: 150, height: 194 }), el('span', { className: 'meta' }, String(p)));
      t.dataset.p = p; sideBody.append(t); thumbObs.observe(t);
    }
    markThumb();
  }
  const markThumb = () => sideBody.querySelectorAll('.pv-thumb').forEach((t) => t.classList.toggle('on', +t.dataset.p === viewer.currentPageNumber));
  let sideTab = outline?.length ? 'contents' : 'pages';
  function drawTabs() {
    tabs.replaceChildren(...[outline?.length ? ['contents', 'Contents'] : null, ['pages', 'Pages']].filter(Boolean)
      .map(([k, t]) => el('button', { className: `pv-tab${sideTab === k ? ' on' : ''}`, onclick: () => { sideTab = k; drawTabs(); } }, t)));
    sideTab === 'contents' ? showOutline() : showThumbs();
  }
  const toggleSide = () => { side.hidden = !side.hidden; if (!side.hidden) drawTabs(); else thumbObs?.disconnect(); requestAnimationFrame(onResize); }; // the page area changed width: refit

  /* find: pdf.js lights up every match on every page and steps through them */
  const find = (type = '', findPrevious = false) => {
    const q = findIn.value.trim();
    eventBus.dispatch('find', { source: null, type, query: q, caseSensitive: false, entireWord: false, highlightAll: true, findPrevious, matchDiacritics: false });
    if (!q) findCount.textContent = '';
  };
  eventBus.on('updatefindmatchescount', ({ matchesCount: m }) => { findCount.textContent = m.total ? `${m.current} of ${m.total}` : ''; });
  eventBus.on('updatefindcontrolstate', ({ state, matchesCount: m }) => {
    if (state === V.FindState.NOT_FOUND) findCount.textContent = pdf.scanned ? 'no text layer' : 'no match';
    else if (m?.total) findCount.textContent = `${m.current} of ${m.total}`;
  });
  let findT = 0; findIn.oninput = () => { clearTimeout(findT); findT = setTimeout(() => find(''), 250); };
  findIn.onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); find('again', e.shiftKey); } };

  /* page number, zoom, remembering where you were */
  eventBus.on('pagechanging', ({ pageNumber }) => { num.value = pageNumber; pdf.lastPage = pageNumber; if (!side.hidden && sideTab === 'pages') markThumb(); });
  eventBus.on('scalechanging', ({ presetValue, scale }) => {
    if (presetValue && PV_ZOOMS.some(([v]) => v === presetValue)) zoomSel.value = presetValue;
    else { const o = zoomSel.querySelector('option[value=custom]'); o.textContent = `${Math.round(scale * 100)}%`; zoomSel.value = 'custom'; }
  });
  num.onchange = () => { const n = Math.min(total, Math.max(1, +num.value || 1)); viewer.currentPageNumber = n; num.value = n; };
  zoomSel.onchange = () => { if (zoomSel.value !== 'custom') viewer.currentScaleValue = zoomSel.value; };
  const zoomBy = (f) => { viewer.currentScale = Math.min(10, Math.max(0.25, viewer.currentScale * f)); };
  scroll.addEventListener('wheel', (e) => { if (!(e.ctrlKey || e.metaKey)) return; e.preventDefault(); zoomBy(e.deltaY < 0 ? 1.1 : 1 / 1.1); }, { passive: false });
  const onResize = () => { const v = viewer.currentScaleValue; if (['page-width', 'page-fit', 'auto'].includes(v)) viewer.currentScaleValue = v; };

  const onKey = (e) => {
    const mod = e.ctrlKey || e.metaKey, k = e.key.toLowerCase();
    if (mod && ['k', 'd'].includes(k)) { e.stopPropagation(); e.preventDefault(); return; } // the reader owns the keyboard while open
    if (e.key === 'Escape') { e.stopPropagation(); e.preventDefault(); if (tool !== E.NONE) setTool(tool); else close(); return; }
    if (mod && k === 'f') { e.stopPropagation(); e.preventDefault(); findIn.focus(); findIn.select(); return; }
    if (mod && k === 's' && !saved) { e.stopPropagation(); e.preventDefault(); saveMarked(); return; }
    if (e.target.closest?.('input,select,textarea,[contenteditable="true"]') || tool !== E.NONE) return;
    if (e.key === 'ArrowRight' || (e.key === 'PageDown' && !scroll.contains(document.activeElement))) { e.preventDefault(); viewer.nextPage(); }
    else if (e.key === 'ArrowLeft' || (e.key === 'PageUp' && !scroll.contains(document.activeElement))) { e.preventDefault(); viewer.previousPage(); }
    else if (e.key === 'Home' && mod) viewer.currentPageNumber = 1; else if (e.key === 'End' && mod) viewer.currentPageNumber = total;
    else if (e.key === '+' || e.key === '=') zoomBy(1.2); else if (e.key === '-') zoomBy(1 / 1.2);
  };
  function close() {
    if (!saved && !confirm('You have highlights or notes that are not saved.\n\nClose the PDF and lose them? (Choose Cancel, then "Save a copy with marks" to keep them.)')) return;
    document.removeEventListener('keydown', onKey, true); removeEventListener('resize', onResize); thumbObs?.disconnect();
    try { viewer.setDocument(null); linkService.setDocument(null); } catch { /* already torn down */ }
    room.remove(); closePdf(doc); persist(); render(); if (!opts.direct) openItem(it);
  }
  const room = el('div', { id: 'pdfview' },
    el('div', { className: 'pv-bar' },
      el('div', { className: 'pv-grp pv-nav' }, btn('← Close', 'Close (Esc)', close), btn('☰', 'Contents and page previews', toggleSide), el('span', { className: 'pv-title' }, it.title),
        btn('‹', 'Previous page (←)', () => viewer.previousPage()), num, el('span', { className: 'pv-of' }, `/ ${total}`), btn('›', 'Next page (→)', () => viewer.nextPage()),
        btn('−', 'Zoom out (-)', () => zoomBy(1 / 1.2)), zoomSel, btn('+', 'Zoom in (+)', () => zoomBy(1.2)),
        btn('⟳', 'Rotate pages', () => { viewer.pagesRotation = (viewer.pagesRotation + 90) % 360; })),
      el('div', { className: 'pv-grp pv-tools' }, ...tools, saveBtn),
      el('div', { className: 'pv-grp pv-search' }, findIn, findCount, btn('↑', 'Previous match (Shift+Enter)', () => find('again', true)), btn('↓', 'Next match (Enter)', () => find('again', false)))),
    el('div', { className: 'pv-stage' }, side, el('div', { className: 'pv-main' }, scroll)));
  $('#overlay').hidden = true; $('#overlay').replaceChildren();
  document.body.append(room); document.addEventListener('keydown', onKey, true); addEventListener('resize', onResize);

  eventBus.on('pagesinit', () => {
    viewer.currentScaleValue = 'page-width';
    const start = Math.min(Math.max(1, startPage || pdf.lastPage || 1), total);
    if (start > 1) viewer.currentPageNumber = start;
    if (query) find('');
    scroll.focus({ preventScroll: true });
  }, { once: true });
  viewer.setDocument(doc); linkService.setDocument(doc, null);
}
