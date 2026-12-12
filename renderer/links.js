/* ---------- clickable web links ----------
   Any web link in a note, quote, summary or saved page is clickable and opens in your web browser,
   on the cards and in the detail view. Only http and https links are ever opened. */

const URL_RE = /\b(?:https?:\/\/|www\.)[^\s<>"'`]+/gi;
function trimLink(raw) { // drops punctuation that belongs to the sentence ("see https://x.com/a.") and unmatched closing brackets
  let u = raw.replace(/[.,;:!?'"]+$/, '');
  while (/[)\]}]$/.test(u)) {
    const close = u.slice(-1), open = { ')': '(', ']': '[', '}': '{' }[close];
    if (u.split(close).length - 1 > u.split(open).length - 1) u = u.slice(0, -1).replace(/[.,;:!?'"]+$/, ''); else break;
  }
  return u;
}
function toWebUrl(u) { // the real address to open, or null if it is not a web link
  const full = /^www\./i.test(u) ? `https://${u}` : u;
  try { const x = new URL(full); return x.protocol === 'http:' || x.protocol === 'https:' ? x.href : null; } catch { return null; }
}
function findLinks(text) {
  const out = []; text = String(text || '');
  for (const m of text.matchAll(URL_RE)) {
    const shown = trimLink(m[0]), href = toWebUrl(shown);
    if (href) out.push({ text: shown, href, start: m.index, end: m.index + shown.length });
  }
  return out;
}
function linkAnchor(text, href) {
  return el('a', { className: 'ext-link', href, title: `Open in your browser: ${href}`, onclick(e) { e.preventDefault(); e.stopPropagation(); window.mind.openExternal(href); } }, text);
}
function linkify(text) { // text with its links turned into clickable ones (built from DOM nodes, never from HTML)
  const frag = document.createDocumentFragment(); let last = 0; text = String(text);
  findLinks(text).forEach((l) => { if (l.start > last) frag.append(text.slice(last, l.start)); frag.append(linkAnchor(l.text, l.href)); last = l.end; });
  if (last < text.length) frag.append(text.slice(last));
  return frag;
}
function linkifyIn(root, selector) { // links inside the text of each matching element; labels, bold text and other markup are left alone
  root.querySelectorAll(selector).forEach((n) => {
    const walker = document.createTreeWalker(n, NodeFilter.SHOW_TEXT, { acceptNode: (t) => (t.parentElement.closest('a,pre,code,textarea,button,script,style') || !/https?:\/\/|www\./i.test(t.nodeValue) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT) });
    const texts = []; while (walker.nextNode()) texts.push(walker.currentNode);
    texts.forEach((t) => { if (findLinks(t.nodeValue).length) t.replaceWith(linkify(t.nodeValue)); });
  });
}

const _cardBeforeLinks = cardEl;
cardEl = function (it) {
  const c = _cardBeforeLinks(it);
  linkifyIn(c, '.pad p, .pad .memo-line');
  const src = c.querySelector('.pad .src'), href = it.url && toWebUrl(it.url);
  if (src && href) src.replaceChildren(linkAnchor(`${src.textContent} ↗`, href)); // the site name on a saved page opens the page
  // A PDF opens in the reader with one click. Close it (Esc) and you are back on your grid.
  if (it.pdf && it.pdf.file && !it.trashed) {
    const details = () => openItem(it);
    c.classList.add('opens-web'); c.title = 'Opens the PDF reader (Esc to close)';
    c.onclick = (e) => {
      if (state.select) return toggleSelect(it, c);
      if (e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return details();
      openPdfViewer(it, 0, '', { direct: true });
    };
    c.oncontextmenu = (e) => { e.preventDefault(); details(); };
    c.append(el('button', { className: 'info', title: 'Details, notes, tags…', onclick(e) { e.stopPropagation(); details(); } }, 'ⓘ'));
    return c;
  }
  // A saved web page (a GitHub repo, a YouTube video, an article...) goes straight to your browser when you click it.
  // Details, notes and tags are one click away on the (i) button, or with right-click or Ctrl+click.
  if (it.type === 'link' && href && !it.pdf && !it.localPath && !it.trashed) {
    const details = () => openItem(it);
    c.classList.add('opens-web'); c.title = `Opens in your browser: ${href}`;
    c.onclick = (e) => {
      if (state.select) return toggleSelect(it, c); // while selecting, clicking still just selects
      if (e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return details();
      toast(`Opening ${new URL(href).hostname.replace(/^www\./, '')} in your browser…`); window.mind.openExternal(href);
    };
    c.oncontextmenu = (e) => { e.preventDefault(); details(); };
    c.append(el('button', { className: 'info', title: 'Details, notes, tags…', onclick(e) { e.stopPropagation(); details(); } }, 'ⓘ'));
  }
  return c;
};

const _openBeforeLinks = openItem;
openItem = function (it) {
  _openBeforeLinks(it);
  if (it.trashed || isSealed(it)) return;
  const side = document.querySelector('#overlay .side'); if (!side) return;
  const href = it.url && toWebUrl(it.url);
  if (href && !side.querySelector('.pm-url')) { // the saved address itself, right under the title
    const anchor = side.querySelector('.meta') || side.querySelector('h2');
    if (anchor) anchor.after(el('div', { className: 'pm-url' }, linkAnchor(it.url, href)));
  }
  linkifyIn(side, 'p:not(.meta), .summary');
  const area = side.querySelector('textarea:not(.pm-memo)');
  if (area) { // notes: every link you type or paste appears below the text as a clickable link
    const row = el('div', { className: 'pm-links' });
    const paint = () => {
      const seen = new Set(), ls = findLinks(area.value).filter((l) => !seen.has(l.href) && seen.add(l.href)).slice(0, 12);
      row.replaceChildren(...(ls.length ? [el('span', { className: 'meta' }, ls.length === 1 ? 'Link' : 'Links'), ...ls.map((l) => linkAnchor(l.text.length > 52 ? `${l.text.slice(0, 49)}…` : l.text, l.href))] : []));
    };
    area.addEventListener('input', paint); paint(); area.after(row);
  }
};


/* =====================================================================
   Safety and keyboard access (loaded last, so it wraps everything above)
   ===================================================================== */
// A damaged item is shown as a small placeholder instead of breaking the whole list.
const _cardSafe = cardEl;
cardEl = function (it) {
  let c;
  try { c = _cardSafe(it); } catch (e) {
    console.warn('Showing a damaged item as a placeholder', it && it.id, e);
    c = el('div', { className: 'card broken' }, el('div', { className: 'pad' },
      el('h3', {}, String((it && it.title) || 'Damaged item').slice(0, 80)),
      el('p', {}, 'Part of this item could not be read, so it is shown in this simple form.'),
      el('div', { className: 'row' }, el('button', { className: 'pill ghost', onclick: (e) => { e.stopPropagation(); try { trashItem(it); render(); toast('Moved to Trash'); } catch { /* ignore */ } } }, 'Move to Trash'))));
  }
  // Cards can be reached with Tab and opened with Enter or Space.
  c.tabIndex = 0;
  c.setAttribute('role', 'article');
  c.setAttribute('aria-label', String((it && (it.title || it.text || it.type)) || 'Item').replace(/\s+/g, ' ').slice(0, 120));
  return c;
};

// Chips and menu rows made from plain elements become real keyboard targets.
const FOCUSABLE_CLICKS = '.chip, .sec-chip, .more-row, .pal-row, .dchip';
function makeFocusable(root) {
  root.querySelectorAll(FOCUSABLE_CLICKS).forEach((n) => {
    if (n.tagName === 'BUTTON' || n.tabIndex >= 0 || !n.onclick) return;
    n.tabIndex = 0; n.setAttribute('role', 'button');
  });
}
new MutationObserver((muts) => { for (const m of muts) m.addedNodes.forEach((n) => { if (n.nodeType === 1) { if (n.matches?.(FOCUSABLE_CLICKS)) makeFocusable({ querySelectorAll: () => [n] }); makeFocusable(n); } }); })
  .observe(document.body, { childList: true, subtree: true });
makeFocusable(document.body);

document.addEventListener('keydown', (e) => {
  const t = e.target;
  if ((e.key === 'Enter' || e.key === ' ') && t instanceof HTMLElement && t.tabIndex >= 0 && !/^(INPUT|TEXTAREA|SELECT|BUTTON|A)$/.test(t.tagName) && !t.isContentEditable
      && (t.classList.contains('card') || t.getAttribute('role') === 'button')) {
    e.preventDefault(); t.click();
  }
  // Keep Tab inside an open dialog.
  const ov = $('#overlay');
  if (e.key === 'Tab' && !ov.hidden) {
    const f = [...ov.querySelectorAll('button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])')].filter((n) => !n.disabled && n.offsetParent !== null);
    if (!f.length) return;
    const first = f[0], last = f[f.length - 1];
    if (!ov.contains(document.activeElement)) { e.preventDefault(); first.focus(); }
    else if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
  }
});

// A dialog gets a name, takes focus when it opens, and gives focus back to where you were when it closes.
let _returnFocus = null;
const _openOverlayBase = openOverlay;
openOverlay = function (modal) {
  if ($('#overlay').hidden) _returnFocus = document.activeElement;
  _openOverlayBase(modal);
  const ov = $('#overlay'), h = modal.querySelector?.('h1, h2, h3');
  ov.setAttribute('aria-label', (h && h.textContent.trim().slice(0, 80)) || 'Details');
  const first = ov.querySelector('textarea, input:not([type=hidden]), button');
  setTimeout(() => { if (!ov.hidden && !ov.contains(document.activeElement)) (first || ov).focus?.(); }, 0);
};
const _closeModalBase = closeModal;
closeModal = function () {
  const back = _returnFocus; _returnFocus = null;
  _closeModalBase();
  setTimeout(() => { try { if (back && back.isConnected) back.focus(); } catch { /* the card was removed */ } }, 0);
};
