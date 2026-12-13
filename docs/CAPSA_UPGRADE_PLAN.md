# Capsa upgrade plan: audit, gap matrix and roadmap

Audited on 2026-12-13 against branch `feature/pdf-reader` (commit `c88fb54`): about 5,200 lines of app code, 80 passing tests.
The optional clean-room UX audit with `rea-agents` was skipped, because REA is not configured on this machine.

## The most important finding

The upgrade brief assumes a web stack: Next.js, a Postgres server, pg-boss, Docker Compose, SeaweedFS and imgproxy. **Capsa is not that.**
It is a desktop app: Electron with one local SQLite file, used by one person on one computer, with no server and no accounts.

The brief also says to prefer enhancing Capsa's current stack over migrating, unless a component is a hard bottleneck.
None of Capsa's components is a hard bottleneck today. So this plan **keeps Electron and SQLite** and maps each requirement onto that stack.

| Brief asks for | Capsa equivalent in this plan | Why |
|---|---|---|
| PostgreSQL + pgvector | SQLite (`node:sqlite`, already used) + FTS5 + an in-memory or `sqlite-vec` vector index | A desktop app must not ask users to run a database server |
| pg-boss jobs in the save transaction | A `jobs` table written in the **same SQLite transaction** as the item | Same guarantee (no saved item without its job), no extra service |
| Docker Compose, SeaweedFS, imgproxy | Files on local disk (already used) + thumbnails made once at save time | There is no server to proxy, and a library is one person's files |
| `docker compose up` with no keys | Installer runs with no keys and no network (true today, except one optional AI feature) | The desktop equivalent of the same promise |
| Playwright screenshots | A hidden, sandboxed Electron window (Electron already ships Chromium) | Avoids shipping a second Chromium of about 150 MB |
| Next.js, React, Tailwind v4, TanStack DB, Motion | Keep the current plain-JS renderer; adopt ideas, not frameworks | A rewrite would risk every working flow, against rule 1 |
| Browser extension, mobile app, MCP | Need a small local HTTP port exposed by the desktop app | New surface area: each needs a security review |

A separate "Capsa server" (Postgres, Docker, multi-user) could come later as its own project. It is not an upgrade of this app, and this plan doesn't cover it.

## 1. Current stack inventory

| Layer | What Capsa uses today |
|---|---|
| Shell | Electron 45.3 (sandboxed renderer, `contextIsolation`, strict CSP, fuses hardened). Linux install via `scripts/install-linux.sh` |
| Frontend | Plain JavaScript, 13 global scripts loaded in order (`app.js` → `smart-spaces.js`), one CSS file, no framework, no build step |
| Backend | Electron main process (`main.js`, 511 lines): IPC handlers, every call checked by `trustedEvent` |
| Database | One SQLite file through `node:sqlite`: tables `items` (JSON blob per item), `spaces`, `deleted`, `meta`; WAL, `synchronous=FULL`, schema version in `user_version`. The renderer loads the whole library into memory at start |
| Saving | The renderer batches changes and writes them 250 ms later (`persist` → `flush` → IPC `db:save`). It retries with back-off and writes synchronously on close |
| Storage | Images and PDFs as files in `media/`, named by content hash, served through `mind-media://` |
| Queue / workers | None as such. Enrichment runs as loops in the renderer (`detectQueue`, `pdfQueue`, smart-learning) plus one Web Worker for AI models. Nothing is persisted, so a crash loses queue position (the loops rescan and resume) |
| Search | In-memory JavaScript: words, related-word lists, typo tolerance, date words (`search.js`), plus SigLIP and MiniLM vectors held in memory (`smart.js`). No database index |
| AI | Local and free: SigLIP base (pictures), MiniLM (notes), PaddleOCR + Tesseract (text in images), Human (faces and objects). One optional paid feature: `aiEnrich` calls Anthropic with the user's own key |
| Colours | Links: an average colour from a 24 × 24 downscale. Images: a palette and colour names (`detect.js`). RGB distance, not a perceptual space |
| PDF | pdf.js engine and full viewer (new reader on `feature/pdf-reader`) |
| Import / export | Imports Netscape bookmark HTML, Markdown and text notes, image folders and PDFs. Exports a JSON backup plus a media folder, and a web page. Sync uses one JSON file in a folder the user chooses |
| Capture clients | None. The old browser extension was removed. There is a global quick-save hotkey that reads the clipboard |
| Tests | 80 Node unit tests (`npm test`). No end-to-end or layout-shift tests |

Deprecated dependencies the brief asked about: there is **no MinIO** and **no extension bundler** to replace.
`@electron/packager` stops silently on Node 26, which is why `install-linux.sh` exists.

## 2. Gap matrix

Score key: **Complete**, **Partial**, **Missing**, or **N/A** (doesn't apply to a desktop app).
"Bottleneck" marks something that hurts speed or smoothness today.

### Track 1: smoothness and visual calm

| Requirement | Score | What the code does today |
|---|---|---|
| Zero layout shift (stored width, height, ThumbHash) | **Missing**, bottleneck | Width and height are stored only for analysed images (`it.w`, `it.h`), and never for link covers. No ThumbHash. Cards jump when pictures load |
| Virtualized, height-balanced masonry | **Missing**, bottleneck | CSS `columns` with append-only paging of 120 cards (`paginate` in `pro.js`). The DOM keeps growing, and CSS columns re-balance on every append, so cards already on screen move between columns |
| Spring card-to-detail transition | **Missing** | The detail view swaps in without animation |
| Local-first, offline | **Complete** for the core | Everything is local by design. Pages saved while offline are stored as plain links and not fetched again later (see Track 2) |
| Visual calm, tokens, note typefaces | **Partial** | CSS variables, light and dark themes, the dark-red brand. Hex colours, not OKLCH. One note font |

### Track 2: sacred capture path and worker pipeline

| Requirement | Score | What the code does today |
|---|---|---|
| Save returns in under 100 ms | **Missing** for links, bottleneck | `saveUrl` **awaits the web page download** (`fetchPage`) before the item exists, so saving a link takes as long as the website does (seconds, up to the timeout). Notes and images do save at once |
| Job enqueued in the same transaction | **Missing** | No job table. Background work is in-memory loops that rescan the library |
| Separate, idempotent, retryable stages | **Partial** | Stages exist informally (`analyzed`, `vec.v`, `pdf.done` flags) and are mostly safe to rerun. No retry count, no error record, no stage list |
| Pluggable AI provider with a `noop` mode | **Partial** | The local models degrade cleanly when files are missing. The optional text AI is hard-wired to one paid provider |

### Track 3: smart cards and smart bookmarking

| Requirement | Score | What the code does today |
|---|---|---|
| Heuristics: hex palette, quote vs highlight, `[[links]]`, arXiv, canonical sites | **Partial** | Videos (YouTube, Vimeo), PDFs, QR codes, prices and code are detected. `[[Title]]` only boosts "related" scores: no stored link edges. No hex-palette cards, arXiv handling or quote/highlight split |
| Schema.org JSON-LD into a typed entity | **Partial** | `detect-web.js` and `html-meta.js` read some JSON-LD (product, book, recipe, video) into loose fields (`kind`, `price`, `isbn`, `author`). No single typed `main_entity` |
| Reading mode, permanent archive | **Partial** | Article text is extracted and kept (`it.article`). No formatted HTML or Markdown archive, no reading-mode screen, no highlight-to-card |
| Screenshot fallback for pages without an image | **Missing** | Pages without an `og:image` get a text-only card |
| Specialised card renderers | **Partial** | One generic card with chips. Video and PDF have extras. No dedicated recipe, book, product, property or repository card |

### Track 4: local AI, colour search, "similar" items

| Requirement | Score | What the code does today |
|---|---|---|
| Local vision-language model (tags, summaries) | **Missing** | Tags come from keyword rules plus object detection. Summaries come from first sentences, or the optional paid AI |
| Picture embeddings and "find similar" | **Complete** | SigLIP base, measured at 80.8% right-first-time on 400 searches. "Find similar" exists. Vectors are in memory, not an index: fine to about 50,000 items, unmeasured beyond that |
| Fast OCR and PDF text | **Complete** for OCR, **Partial** for PDF | PaddleOCR with Tesseract fallback. PDF text via pdf.js (first ~60,000 characters searchable). No layout-aware PDF-to-Markdown |
| Perceptual colour (OKLAB) extraction and search | **Partial** | Palette and colour names exist for images. Distance is RGB, not OKLAB. Links get one averaged colour, which is often a muddy grey |

### Track 5: search syntax, collections, pinning, notes, review

| Requirement | Score | What the code does today |
|---|---|---|
| Query parser: filter chips, OR, `-not`, `"exact"`, `site:`, `tag:`, `color:`, types, dates | **Partial** | Date words, typo tolerance and related words exist, as ad-hoc matching. No formal parser, no OR, no `-term`, few scoped operators |
| Hybrid ranking (full text + vectors) | **Partial** | Word scores and vector scores are combined by hand. No full-text index, no rank fusion |
| Smart collections with manual include/exclude | **Partial** | Rule-based collections that also fill by meaning (`smart-spaces.js`). No manual include/exclude overrides, no colour badge, no "save this search" |
| Pinned dock with drag-and-drop | **Partial** | Pinning exists (★), but pins are sorted, not dragged, and there is no dock |
| Rediscover review deck | **Partial** | Keep / Forget / Next buttons. No keyboard arrows, no swipe, no unlock at 20 cards |
| Quick note, expanded note, focus mode, notes on any card | **Partial** | Notes, a focus modal and a per-item note (`memo`) exist. No inline `[[` autocomplete, no `/` menu, no stored link graph |
| Full keyboard contract | **Partial** | Several shortcuts exist (`app.js`, `links.js`). Not the full set, and no focus-aware manager |

### Track 6: infrastructure, capture clients, portability

| Requirement | Score | What the code does today |
|---|---|---|
| Object storage and image proxy | **N/A** | Local files are the right design for a desktop app. Thumbnails can be made at save time instead (Track 1) |
| Browser extension | **Missing** | Removed earlier. Needs a local, authenticated port in the app |
| Mobile capture | **Missing** | No mobile app, and there is no server for a phone to reach |
| Streaming API, MCP server | **Missing** | No local API at all |
| Full export and more importers | **Partial** | JSON + media backup and bookmark HTML. No ZIP, no Pocket, Raindrop, Karakeep or mymind `cards.csv` importers |
| Encrypted private notes | **Missing** | Sealed "capsules" hide content until a date but aren't encrypted. Backups aren't encrypted |

## 3. Things in the brief I'd change before building

1. **mymind's own names.** The brief uses "Top of Mind", "Serendipity", "Spaces", "Mind Notes", "Same Vibe" and the EVERYTHING / SPACES / SERENDIPITY menu. These are mymind's product vocabulary, and earlier we removed them from Capsa to reduce look-alike risk. This plan uses Capsa's own words: **Pinned**, **Collections**, **Rediscover**, **Notes**, **Find similar**. A mymind `cards.csv` importer is fine: reading a user's own export is interoperability.
2. **Model names to check before use.** The brief names `qwen3.5:4b`, `qwen3.5:9b`, `gemma4:12b` and `qwen3.8:27b`. I haven't verified that these exist in Ollama, or their licences. Check each one before it becomes a default.
3. **Hardware.** This computer has 7 GB of memory, with about 1 GB free while working. A 4-billion-parameter vision model needs about 3 to 4 GB. So the language-model features must be optional, and off by default on small machines.
4. **Playwright.** Electron already includes Chromium. A hidden, sandboxed window can take screenshots without shipping a second browser.
5. **The one paid feature.** The optional text AI calls Anthropic with the user's own key. Rule 3 asks for no paid APIs, so it should become one provider among several, with local Ollama and `noop` as the free defaults.

## 4. Roadmap: small, testable steps

Each step is about one pull request, keeps every existing item loading, and adds tests. Schema changes only add things: new JSON fields or new tables, and `user_version` goes up by one with a migration that can run twice safely.

### First: fix what users feel today

| # | Step | Track | Check before calling it done |
|---|---|---|---|
| 1 | **Save links instantly.** Create the card at once (URL, a "fetching…" state), then fetch the page in the background and fill it in. Retry later if offline | 2 | Save under 100 ms with the network cut off. The page is filled in after reconnecting. No duplicate cards |
| 2 | **Persistent job table.** `jobs(item_id, stage, status, tries, error, run_after)`, written in the same SQLite transaction as the item. One runner works through the stages (`fetch`, `media`, `colors`, `ocr`, `embed`, `pdf`). Today's loops move onto it | 2 | Kill the app mid-job and restart: the job resumes. Run every stage twice: identical item data |
| 3 | **Store picture size and a ThumbHash** at save time, plus a backfill job for existing items. The card reserves its exact space and shows a blurred colour preview, then fades in the picture | 1 | Layout-shift score 0 while the first screen loads, measured in the app. Backfill run twice gives no changes the second time |
| 4 | **Virtualized masonry.** Replace CSS columns with a fixed-lane layout: positions computed from stored sizes, only visible cards in the DOM, and lane positions cached per window-width band | 1 | 10,000-card library: scrolling at 60 fps, measured. Cards never jump on append or small resize |

### Next: better cards and search

| # | Step | Track | Check |
|---|---|---|---|
| 5 | **Formal query parser** in `search.js`: chips with Enter, `\|\|`, `-term`, `"exact"`, `tag:`, `site:`, `type:`, `color:`, dates. Keep today's typo tolerance and related words | 5 | Parser unit tests for every operator. Old searches return the same results |
| 6 | **SQLite FTS5 index** next to the JSON blobs, plus rank fusion with the vector scores | 5 | Search under 50 ms at 10,000 and 50,000 items, measured |
| 7 | **OKLAB colours.** Median-cut palette ranked by share × chroma² with a grey floor, stored per item. `color:` searches and clicking a swatch both use it. Backfill for old items | 4 | Colour-name tests. "terracotta" and "cobalt" return the expected test pictures |
| 8 | **Typed entities from JSON-LD** (`main_entity` with `@type`) and dedicated cards: recipe, book, product, video, repository | 3 | Saved test pages for each type render the right card. Old items still render |
| 9 | **Reading mode** with a stored article archive, and highlight-to-quote | 3 | Article readable with the network off. A highlight creates a linked quote |
| 10 | **Stored `[[links]]`**, `[[` autocomplete, notes on any card, hex-palette notes | 5 | Links update when a note's text changes. Deleting a note removes only its own links |
| 11 | **Collections:** "save this search", include/exclude overrides, colour badge. **Pinned dock** with drag-and-drop. **Rediscover** with arrow keys | 5 | Interaction tests for each |
| 12 | **Card transition** (View Transition API, with a plain fallback) and a note typeface setting | 1 | No dropped frames on the test machine. Works with reduced motion switched on |

### Later: AI and capture clients

| # | Step | Track | Check |
|---|---|---|---|
| 13 | **`AIProvider` interface** with `noop`, `ollama` and the existing optional cloud provider. Local summaries and tags when Ollama is running | 2, 4 | The app works fully with Ollama stopped. Tags are re-used, not duplicated |
| 14 | **Screenshot fallback** for pages without an image (hidden sandboxed window, cookie-banner dismissal) | 3 | Screenshots for test pages. No page scripts touch Capsa |
| 15 | **Local API** (localhost only, token-protected), then the **WXT browser extension** and an **MCP server** on top of it | 6 | Security review. Requests are refused without the token |
| 16 | **Importers** (Pocket, Raindrop, Karakeep, mymind `cards.csv`) and **ZIP export** | 6 | Round-trip test: export, import into an empty library, compare |
| 17 | **Encrypted private notes** | 6 | Encrypted at rest; no plain text in the database, backups or sync file |

Mobile capture (Expo) needs a server or a sync service the phone can reach. That is a product decision, not a step in this list.

## 5. Verification gates, adapted to a desktop app

| Gate in the brief | How it is checked for Capsa |
|---|---|
| Migration safety | Load a copy of a real library (the backup of `~/Documents/Mindspace`) before and after each step. Compare item counts and every item's fields. Run each backfill twice |
| Save under 100 ms, search under 50 ms | Timed in the real Electron app against generated libraries of 10,000 and 50,000 items |
| Layout shift 0, light and dark | Measured with the browser's layout-shift API inside the real app, driven through its debugging port (already used to test the PDF reader) |
| Offline and AI off | Network blocked and Ollama stopped: saving, search and reading all work |
| No paid dependencies | A fresh install with no keys and no network: every core feature works |
