<p align="center"><img src="build/logo.svg" width="128" alt="Capsa logo: a white italic C on a dark red tile"></p>

<h1 align="center">Capsa</h1>

A private, local-first desktop library for notes, bookmarks, images, PDFs and ideas.
Your library is stored in a SQLite database on your own computer.

> A *capsa* was the cylindrical case Romans used to keep their scrolls. This one keeps yours.

**Status: early alpha.** It works and is used daily, but expect rough edges. See [Known limitations](#known-limitations).

Capsa is an independent open-source project. It is not affiliated with any other product and uses no third-party
branding or assets.

## Features

- Save links (title, image, summary, reader view), images, notes and highlights
- Automatic tags, summaries and dominant-color detection, all computed on your computer
- Search by keyword, tag, type, site, date ("last month") and color. Results are ranked, related words are matched
  ("dessert" finds a note about cake), "quoted phrases" work, and close matches appear when nothing fits exactly
- **Smart search** (on by default, can be switched off in Settings): Capsa learns your pictures and notes in the background with
  three open-source models that run on your computer, so you can find a photo by what is in it ("puppy" finds a dog photo, with
  no tag needed), find a note by meaning ("teeth checkup" finds "dentist appointment"), and still find the right item when you
  spell the word wrong ("pancackes", "dgo"). Words you type that really appear in an item always rank first
- Related cards by shared topic, and automatic tags that include repeated two-word phrases
- Your own note on any card, searchable and shown on the card
- Archive: hide items without deleting them (also for a whole selection)
- Reading list: "Read later" with an estimated reading time, unread and read filters
- Reminders: "tomorrow 9am", "friday 3pm", "in 2 hours", "dec 3"; a notification when due
- Tag manager: rename a tag, merge two tags, or remove one everywhere
- Find similar: pictures that look alike first, then items about the same things
- Sort (newest, oldest, A to Z, recently opened) and small, medium or large cards
- Smart Collections that auto-collect items by rule. With smart search on they also gather things by meaning, so a collection
  called "puppy" can hold your dog photos, and it keeps filling as you save. **Suggest collections** (in the Collections view) looks
  for groups of look-alike pictures and notes about the same thing in your library and offers them; nothing is created until you press Add.
  Related items blend meaning and appearance, not only shared words.
- Pinned items, Rediscover (resurfaces old items), Moodboards
- `[[wiki links]]` with backlinks, a Markdown preview (headings, bullet and numbered lists, checkboxes, quotes, code blocks, tables, links, bold, italic, strikethrough), related items
- Trash with 30-day restore, multi-select bulk actions, command palette (`Ctrl+K`)
- Sync between your devices through a folder you choose (OneDrive, Dropbox, ...)
- Optional AI summaries and tags with your own Anthropic API key (key stored encrypted). See [Your data](#your-data)
  for exactly what is sent
- Global quick-save hotkey (`Ctrl+Shift+M`): saves whatever is on the clipboard
- Daily rolling database backups with automatic recovery

### PDFs

- Drop PDFs onto the window, or use the ✦ menu → "Add PDF files…" (also in `Ctrl+K` and Import). Capsa keeps its own copy,
  stored once by content, so moving or deleting the original never breaks anything
- Each PDF gets its first page as a cover, page count, author, a summary and searchable text. Scanned PDFs (pictures of
  pages) are read with OCR. Invoices, research papers, résumés and books (ISBN) are recognised and filed for you
- A link to a PDF is downloaded and kept as a real PDF
- Built-in reader, built on pdf.js's own viewer (the PDF reader inside Firefox): every page in one scroll, text you can
  select and copy, working links (web links open in your browser), the PDF's contents and page previews in a side panel,
  Find with every match lit up, zoom (also `Ctrl`+scroll), rotate, and filling in forms. It remembers where you stopped.
- Mark up PDFs: **Highlight** text, **Draw**, or add a **Note** on a page, then **Save a copy with marks** (`Ctrl+S`) to
  write a new PDF that includes them. Capsa never changes its own stored copy, and warns you before closing with unsaved marks.
  You can also open a PDF in your PDF app, show the file, or save a plain copy
- The library search covers the first ~60,000 characters of each PDF; the reader's Find covers the whole file

### Detection

Detection runs on your computer; nothing is uploaded for it.

- **Images:** type (screenshot, photo, illustration, logo, document), size and orientation, a five-colour palette with
  colour names, near-duplicate finding, and offline text recognition (OCR) that makes text inside images searchable and files
  code screenshots under Code and quote pictures under Ideas & quotes. Text is read with PaddleOCR (English, digits and Chinese;
  good on photos, screenshots, signs and receipts), with Tesseract as a second opinion when little is found
- **Smart search models:** SigLIP (understands pictures and short phrases), MiniLM (understands sentences) and PaddleOCR (reads text).
  SigLIP replaced CLIP: on 400 real photo searches (200 COCO photos with human-written captions) it put the right photo first 81% of
  the time and in the top five 97.5% of the time, against 59% and 89% for CLIP.
  They ship with the app and work offline; nothing is uploaded and nothing is downloaded when you use Capsa
- **People, faces and objects:** finds whether and where people appear (counts and outline boxes only, nobody is
  identified, no face data is kept), plus books, laptops, food, animals, vehicles and about 70 other everyday things.
  Pictures are filed under People, Reading, Food, Nature & animals or Travel accordingly
- **Books, QR codes, video players:** ISBN numbers in notes and photos, QR codes decoded from pictures (never opened
  automatically), and screenshots of a video player recognised from their time readout
- **Quotes:** pasted quotes (`"..." - Author`, `> blockquotes`) are saved as quotes with their author
- **Videos:** links to YouTube, Vimeo, TikTok, Twitch, Loom and others (provider, length, channel), plus local video
  files with a thumbnail and length
- **Colours:** search by colour name, colour codes in notes get swatches, a screen colour picker
- **More:** product prices, reading time, authors, PDFs/audio, non-Latin writing systems

### Sections

Everything you save is sorted automatically into sections such as Code, Design, Reading, Videos, Shopping and
Food. Pasted code is detected by its shape (fences, keywords, SQL, shell commands, Dockerfiles), tagged with its
language and shown as a snippet with a Copy button. Links are sorted by website and keywords, quotes and images by
their words and file names. Move any item yourself, edit the keywords and websites for each section, or add your own.
Automatic sorting is a best guess, so check it.

### Search, collections and shortcuts
- **Pills:** press Enter after a word to turn it into a filter, then keep typing to narrow it (`shoes` Enter `blue`). Backspace removes the last pill, Esc clears them.
- **Syntax:** `cats || dogs` (either), `-red` and `-"in stock"` (leave out; a colour word also leaves out that colour), `"exact phrase"`, `tag:travel` or `#travel`, `site:github.com`, `type:recipe`, `color:cobalt` or `color:#c4622d`, `object:dog` (things the local vision model saw), `text:invoice` (text read from pictures and PDFs), `format:png`, `created:2024-05`, `created:2024-05-01..2024-06-15`, `before:` / `after:`, `published:2023`, `pinned`, `trash`, and words like `notes`, `images`, `quotes`, `highlights`, `recipes`, `books`, `pdfs`, `todos`, `repos`. Plain words keep the ranked, typo-tolerant search; dates such as `last week`, `in march` and `may 19th` work too.
- **Collections:** any search can be saved as a collection with "Save as collection". It keeps filling itself, has a colour, and you can add or keep out single items by hand from an item's detail view.
- **Pinned:** a dock under the search bar holds what you are working on. Drag a card onto it to pin it, and drag inside it to reorder.
- **Rediscover:** one forgotten item at a time. → keeps it, ← sends it to the Trash (for 30 days).
- **Keys:** `/` or Enter to search, `N` new note, Ctrl/⌘+Enter to finish a note, Ctrl/⌘+Shift+F focus mode, ← → to move between open items, Shift+click to select several, Esc to close. Typing `[[` in a note suggests items to link, or creates a new linked note.

### Built for large libraries

- No limits on notes, quotes, images or links beyond your free disk space. Tested with 5,000+ items, and the interface
  stayed responsive in a 30,000-item test
- Images are stored as files (de-duplicated by content) instead of inside the database; link thumbnails are
  cached locally so they never disappear; cards load a page at a time
- **Bulk import** of browser bookmarks (folders become tags), notes (`.md`/`.txt`) and image folders, with
  background enrichment of imported links
- **Duplicate guard**: saving a link you already have opens it instead; "Remove duplicate links" cleans up
- **Tasks hub**: every `- [ ]` checkbox from every note in one list, plus a daily note (`Ctrl+D`)

### More (the ✦ menu)

- **Constellation:** a force-directed map of how your items connect
- **Rhythm:** streaks, a six-month activity heatmap and your current themes
- **Time capsules:** notes hidden until a future date (hidden in the app, not encrypted)
- **Focus Room:** full-screen writing with a word goal and generated ambient sound
- **Export as a web page:** turn any Collection, tag or search into a standalone HTML page

## Run from source

Requires Node.js 22 or newer.

```bash
npm install
npm run models   # downloads the smart-search and text-reading models (about 245 MB), checks their checksums, and is needed once
npm start
```

`npm run models` is optional for development: without those files Capsa still runs, with smart search off and Tesseract reading text.
The files come from Hugging Face (SigLIP, MiniLM) and the npm registry via jsDelivr (PaddleOCR, ONNX Runtime), pinned to exact versions
and verified by SHA-256, so a changed file at the source is refused. They are not stored in git.

## Build the app

Capsa runs on Windows, Linux and Mac.

```bash
npm run package:win     # dist/Capsa-win32-x64/Capsa.exe
npm run package:linux   # dist/Capsa-linux-x64/Capsa
npm run package:mac     # dist/Capsa-darwin-arm64/Capsa.app (Apple chip) and -darwin-x64 (Intel)
```

The Linux and Windows apps can be built on any computer. Build the Mac app on a Mac: it has to be signed there,
or macOS refuses to open it.

To get all three without setting anything up, use GitHub: open the repository's **Actions** tab, pick
**Build apps** and press **Run workflow**. The finished apps are listed at the bottom of the run as downloads.
Pushing a version tag (for example `git tag v0.1.0 && git push origin v0.1.0`) builds them too and attaches them
to a GitHub release.

- **Linux:** unpack `Capsa-linux-x64.tar.gz` and run `Capsa` inside it. On Ubuntu 24.04 and later, if it
  closes at once with a sandbox message, run `sudo chown root Capsa-linux-x64/chrome-sandbox && sudo chmod 4755 Capsa-linux-x64/chrome-sandbox` once.
- **Windows and Mac:** the builds are **not code-signed**, so Windows SmartScreen and macOS Gatekeeper will warn you.
  On a Mac, unzip, drag `Capsa.app` to Applications, then right-click it and choose **Open** the first time
  (or allow it under System Settings → Privacy & Security).

## Your data

Images and PDFs are stored as files in the `media` folder of your library (the database holds only references).
A backup made with **Export** is a `.json` file plus a folder beside it, named like the file and ending `-files`, with every picture and
PDF the list uses. Keep the two together. (Older backups with pictures inside the `.json` still import.)

The library is normally `Documents/Capsa` (database `capsa.db`, snapshots in `backups`, at most one an hour plus one before any large delete).
If your Documents folder is inside OneDrive, Dropbox or a similar service, a **new** library is created in Capsa's own data folder
instead (open Settings to see the exact path). It is never part of this repository. If you used this app when it was called Mindspace,
your existing `Documents/Mindspace` folder is found and used as it is; nothing is moved or renamed.

**Do not put a library inside a folder that a cloud service syncs live.** Syncing an open database file can corrupt it. Use the built-in
sync folder feature instead. (iCloud's "Desktop & Documents" keeps the normal path, so Capsa cannot tell; turn it off for this folder if you use it.)

**What leaves your computer:**

- Saving a link downloads that page (and its image). That is the point of saving it.
- Remote images in a note can be fetched when the note is shown.
- If you add an Anthropic API key, the optional AI feature sends the item's title and up to 6,000 characters of its
  text to Anthropic to get a summary and tags. Without a key, nothing is sent.
- Nothing else is uploaded. There is no account, no analytics and no crash reporting.

## Security

What protects your library:

- The window is sandboxed and can only show the app's own page. It cannot be sent to a website, and it has no access to files or programs.
- Only the app's own window may give commands to the main program; anything else is refused.
- Links open in your browser only if they are web links (`http` or `https`). Never files, network shares or program links.
- Files you add are checked by their real type. Network paths, look-alike file names ("clip.mp4#x.exe") and programs are refused.
- Saved pages, images and PDFs cannot run script, and the page policy blocks scripts, frames and outside connections.
- Data from a sync folder or backup file is checked before it is trusted. Web downloads have time and size limits.
- The packaged app is sealed into one archive with Electron's safety switches set (no "run as Node" mode, no inspect flags). On Windows and Mac it also refuses to start if its code is changed; Electron has no such check on Linux.
- Your Anthropic key (optional) is stored encrypted with the system's own protection (Windows data protection, the Mac Keychain, or the Linux keyring).

Limits: your library is stored as a normal file in `Documents/Capsa` and is **not encrypted**, so use disk encryption
such as BitLocker, FileVault or LUKS if others can use your computer. The apps are unsigned. This software has not been
independently audited, and no software can promise to be unhackable. Please report security problems privately; see
[SECURITY.md](SECURITY.md).

## Known limitations

This is an early alpha. The findings of the two test passes, and which of them are fixed, are in [TEST_REPORT.md](TEST_REPORT.md). What is still true:

- **No automatic updates, and the apps are not signed.** You have to download new versions yourself. Windows will show a SmartScreen warning,
  and a recent Mac will refuse the app until you allow it in System Settings, Privacy & Security.
- **Sync is "last edit wins".** If the same item is changed on two computers before they sync, the newer edit replaces the other one.
  Collections you delete stay deleted, but renaming a collection does not travel between computers. The sync folder is read and written
  by Capsa only when something changed, but a cloud service still has to upload the whole file each time.
- **Keep the library out of a cloud-synced folder.** New libraries are created in a local folder when your Documents folder is synced by
  OneDrive, iCloud or Dropbox, because syncing a live database file can corrupt it. A library you already have keeps its place.
- **Backups are two things:** the `.json` file and the folder named `...-files` beside it (pictures and PDFs). Keep them together.
- **The AI key** is stored with the system's secure storage. On Linux that needs GNOME Keyring or KWallet; without one Capsa refuses to store it.
- **Links to your own network** (localhost, 192.168.x.x, a NAS, a router) are saved as plain links and are never fetched, so they have no title or thumbnail.
- Automatic tags, section sorting and code detection are heuristics (rules of thumb) and sometimes wrong. Check them. Scripts written without
  spaces (Chinese, Japanese, Thai) are searchable but get no automatic tags, and sections and date words in search are English only.
- **Suggested collections are rough.** Picture groups are named from about 150 everyday subjects, so an unusual group may get a nearby
  name. Note groups are named from their common words and can be clumsy. Groups need at least
  four similar items, and note themes work best with several notes per topic. The match thresholds were tuned on a few dozen photos.
- **Smart search is a helper, not an oracle.** Without it, search is ranked keyword search with related words and tolerance for small
  typos (it ignores accents and capitals in any language). With it, pictures and notes are also matched by meaning, but it can miss
  things and can show a loosely related item; it only shows a match when one clearly stands out. SigLIP understands English best, and
  very bad misspellings (more than about two slips in a word) are not corrected. Learning a large library takes time (about 0.5 seconds
  per picture, so roughly three hours for 20,000 pictures, in the background), uses a few hundred MB of memory while it works, and adds about
  1 KB per item to your library, backups and sync file. The models are released when idle.
- **Reading text in pictures** is much better than before but not perfect. It can drop or change characters in blurry, rotated or
  tiny text (a blurred "$1,299.00" came out as "$1,99.00" in a test), loses indentation in code, and does not know accented letters
  (é, ü) or other scripts; Tesseract is tried as a second opinion when little is found. Check numbers that matter.
- The whole library is loaded into memory at start-up. It stays responsive at tens of thousands of items (measured at 20,000), but there is
  no database full-text index, so libraries of hundreds of thousands of items will be slow. Pictures are shown at full size, not as thumbnails.
- Keyboard and screen-reader support are much better than they were but have not been checked with a real screen reader.
- If something goes wrong, details are written to `capsa.log` in the app's settings folder.

## Tests

```bash
npm test
```

Runs the automated checks (about 70): the web-page reader against hostile pages, data validation, backups and recovery,
importers, search date words, reminders, Markdown and the code detector. They run on Node's built-in test runner and
need nothing installed.

## License

MIT. See [LICENSE](LICENSE).

## Third-party components

Capsa bundles open-source software, including pdf.js, Human, jsQR, Tesseract.js, transformers.js, ONNX Runtime, the SigLIP, MiniLM and PaddleOCR models, CLIP's word list (for spelling fixes), Electron and several fonts. The full
list with license texts is in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) and the [`licenses/`](licenses) folder.
