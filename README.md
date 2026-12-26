<p align="center"><img src="build/logo.svg" width="128" alt="Capsa logo: a white italic C on a dark red tile"></p>

<h1 align="center">Capsa</h1>

<p align="center">A private, local-first library for everything you save.</p>

<p align="center"><img src="docs/capsa-tour.gif" width="760" alt="A tour of Capsa: filtering by notes, links, pictures and quotes, searching with a typo, a recipe card, writing a note, a picture, a PDF with search, a video, a time capsule, collections, Explore views, Rediscover and light mode"></p>

<p align="center"><sub>A tour of the real app: notes, quotes, links, pictures, recipes, PDFs, videos, time capsules, collections, Explore, Rediscover and light mode. The sample pictures are public-domain artworks from Wikimedia Commons.</sub></p>

Save links, notes, pictures, quotes and PDFs. Capsa sorts them, reads them and makes them easy to find again.
Everything lives in a database on your own computer. There is no account and no cloud.

> A *capsa* was the round case Romans used to keep their scrolls. This one keeps yours.

**Status: early alpha.** It works and is used daily. Expect rough edges. See [Known limitations](#known-limitations).

Capsa is an independent open-source project. It is not affiliated with any other product.

## Contents

- [What it does](#what-it-does)
- [Saving](#saving)
- [Finding things](#finding-things)
- [Organising](#organising)
- [Smart cards](#smart-cards)
- [Notes and writing](#notes-and-writing)
- [Music](#music)
- [PDFs](#pdfs)
- [What Capsa sees in your pictures](#what-capsa-sees-in-your-pictures)
- [Optional AI](#optional-ai)
- [Keyboard shortcuts](#keyboard-shortcuts)
- [Install and run](#install-and-run)
- [Your data](#your-data)
- [Security](#security)
- [Known limitations](#known-limitations)
- [Tests](#tests)

## What it does

- **Saves anything in one step.** Paste a link, drop a picture or PDF, or press `Ctrl+Shift+M` anywhere to save what is on the clipboard.
- **Finds things the way you remember them.** By a word, a typo, a colour, a date, or what is in a picture.
- **Organises itself.** Tags, sections, colours and smart cards are worked out for you. You can change any of them.
- **Runs on your computer.** Search, text reading and picture understanding use open-source models that ship with the app.
- **Stays yours.** Your library is a normal file in your Documents folder. Export it at any time.

## Saving

- **Links** save instantly. The card appears at once, and Capsa fetches the title, picture, summary and article text in the background. If you are offline, it tries again later.
- **Pictures** from files, the clipboard or drag and drop. Each one is stored once, by its content.
- **Notes** with Markdown, checklists and `[[links]]` to other items.
- **Quotes and highlights.** Text in quotation marks becomes a quote, with its author when one is given. Other selected text becomes a highlight linked to where it came from.
- **Colour palettes.** Type a few colour codes like `#E07A5F #3D405B #81B29A` and they become a palette card. Click a colour to copy it.
- **PDFs** and local video files.
- **Music.** Drop songs on the window, or use the ✦ menu and "Add music". See [Music](#music).
- **Imports:** browser bookmarks (folders become tags), Markdown and text notes, and folders of pictures. Exports from other tools also work:
  CSV files (Raindrop, Pocket, spreadsheets, mymind-style tables) and JSON files (Karakeep, Pocket, plain lists). Capsa matches columns by name,
  and keeps each item's tags, note, folder and original date. Choose them under Import in the command menu. A CSV or JSON from a tool Capsa does not
  know still works when it has a column or field named like `url`, `title`, `note`, `tags` or `created`.
- **Duplicate guard:** saving a link you already have opens the saved one.

## Finding things

Type in the search bar. Results are ranked, small typos are forgiven ("cofee"), accents and capitals are ignored,
and related words count ("dessert" finds a note about cake).

**Search pills.** Press Enter after a word to turn it into a filter, then keep typing to narrow it down.
`shoes` Enter `blue` shows blue shoes. Backspace removes the last pill. Esc clears the search.

**Search syntax:**

| Type | To find |
|---|---|
| `cats \|\| dogs` | either word |
| `-red` or `-"in stock"` | items without it (a colour word also leaves out that colour) |
| `"exact phrase"` | those words in that order |
| `tag:travel` or `#travel` | a tag |
| `site:github.com` | a website |
| `type:recipe`, or words like `notes`, `images`, `quotes`, `highlights`, `recipes`, `books`, `pdfs`, `todos`, `repos` | a kind of item |
| `gone` (also `dead`, `broken`) | saved links whose page no longer exists, see [Gone pages](#gone-pages) |
| `color:cobalt` or `color:#c4622d` | a colour, by name or code |
| `object:dog` | things the local picture model saw |
| `text:invoice` | text read from pictures and PDFs |
| `format:png` | a file type |
| `created:2024-05`, `created:2024-05-01..2024-06-15`, `before:2024`, `after:2023-06`, `published:2023` | a date or a range |
| `last week`, `in march`, `may 19th` | a date in plain words |
| `pinned`, `trash` | pinned items, or what is in the Trash |

**Smart search** (on by default, can be turned off in Settings). Capsa learns your pictures and notes in the background.
Then "puppy" finds a dog photo with no tag on it, "teeth checkup" finds "dentist appointment", and "dgo" still finds the dog.
Items that really contain your words always come first.

**Colour search.** Every picture gets its main colours, measured the way the eye sees them. A small bright accent counts,
not only the big background. Search with about 80 colour names (cobalt, terracotta, sage, navy) or a colour code.
Click a colour on an item to find others like it.

**Find similar.** Pictures that look alike first, then items about the same things.

## Organising

- **Collections.** Save any search with "Save as collection". It keeps filling itself as you save new things, and gets its own colour.
  From an item's detail view you can add it to a collection by hand, or keep it out.
- **Suggest collections.** Capsa looks for groups of look-alike pictures and notes on the same topic and offers them.
  Nothing is created until you press Add.
- **Pinned.** A dock under the search bar holds what you are working on now. Drag a card onto it to pin it. Drag inside it to reorder.
- **Sections.** Everything is sorted into sections such as Code, Design, Reading, Videos, Shopping and Food.
  Move any item yourself, or edit the keywords and websites of each section.
- **Tags.** Added for you, in the spelling you already use. Rename, merge or remove tags everywhere in the tag manager.
- **Rediscover.** One forgotten item at a time. Press → to keep it or ← to send it to the Trash.
- **Moodboards.** Your pictures sorted by colour, or gathered around one colour.
- **Also:** archive (hide without deleting), a reading list with reading times, reminders ("tomorrow 9am", "in 2 hours"),
  sorting, three card sizes, Shift+click to select several, and a Trash that keeps things for 30 days.

## Smart cards

When a page describes itself, Capsa reads that description and shows the useful parts on the card.

| Saved page | What you see |
|---|---|
| Recipe | time, servings and rating. Opens into ingredients you can tick off and numbered steps |
| Product | brand, price and rating |
| Book | author and pages. Publisher, year and ISBN in the detail view |
| GitHub, GitLab or Codeberg repository | stars and main language |
| arXiv paper | paper number and year. Authors in the detail view, and the full PDF is downloaded and kept |
| Movie | year, length and rating |
| TV episode | series, season and episode |
| Video game | platforms and rating |
| Home for sale | price, beds and baths |
| YouTube, Vimeo, TikTok and other videos | provider, length and channel |
| Any other page | a screenshot when it has no picture of its own. You can change the picture yourself |

Articles open in a reading view. Choose the font, width, size, and a light, sepia or dark page.
The article text is kept, so it survives the page going offline.

## Notes and writing

- Markdown preview with headings, lists, checkboxes, quotes, code blocks, tables, links and strikethrough.
- Type `[[` to link another item. Capsa suggests matches as you type, or creates a new linked note.
- Backlinks show which notes point to an item.
- Four note typefaces to choose from in Settings.
- Focus mode (`Ctrl+Shift+F`): full-screen writing with a word goal and soft background sound.
- A tasks hub collects every `- [ ]` checkbox from every note. `Ctrl+D` opens today's daily note.
- Time capsules: notes hidden until a date you choose (hidden in the app, not encrypted).

## Music

- Add MP3, M4A, AAC, FLAC, Ogg, Opus or WAV files. Capsa keeps its own copy, so moving the original never breaks anything.
- The title, artist, album and cover picture are read from the song file. A song without a cover gets its first letter on the record.
- Press ▶ on a card to play and ❚❚ to pause. The record spins on the card while you keep browsing.
- Click the song's name in the player bar to open the turntable: a big record with the cover in the middle and across the background.
- Space plays and pauses, Esc goes back, and your keyboard's media keys work.
- Volume, shuffle and repeat (off, all, this song) are remembered.
- **Playlists.** Open a collection that has songs and press "Play songs". Only those play, in the order shown. To put a song in a collection, give it a tag the collection looks for.
- Songs make your library and its backups larger, like any other file you keep in it.

**From Spotify and Apple Music:** paste a song, album or playlist link into the same box (Apple Music playlists are not supported). Capsa saves the title, artist and cover, and plays the public **30-second preview**. These services do not let other apps play whole songs, so "Full song" opens them. Adding or playing contacts Spotify or Apple.

On the turntable and in Music:

- **Up next** lists what plays after this song. "Play next" on a song's detail view puts it at the front.
- **Notes and moods.** Write why you saved a song and mark it chill, study, gym and so on. The Music section can show one mood, and search finds your notes.
- **Hear again** suggests a song you saved over two weeks ago and have not played lately.
- **Sleep timer:** 15, 30 or 60 minutes.
- **Sound ring** moves around the record with song files. It cannot work for YouTube songs.
- **YouTube playlists.** Paste a playlist link into "Add music from YouTube, Spotify or Apple Music". Its songs (up to about 100) become a collection.

**From YouTube:** use the ✦ menu and "Add music from YouTube, Spotify or Apple Music", or open a saved YouTube link and press "Play as music". A link goes to Music by itself when YouTube files it under Music, including videos you saved earlier. "Keep as video" moves one back, and it stays there.

- Capsa does not download anything from YouTube. It plays the song with YouTube's own player, kept out of sight so you see only the record. "Watch video" shows it, which is also how you skip an advert.
- It needs the internet, may show ads, and some owners do not allow their videos to play inside other apps. "Open" plays those on YouTube.
- Playing or adding a YouTube song contacts YouTube and Google.

## PDFs

- Drop PDFs onto the window, or use the ✦ menu and "Add PDF files". Capsa keeps its own copy, so moving the original never breaks anything.
- Each PDF gets a cover, page count, author, summary and searchable text. Scanned pages are read with text recognition.
  Invoices, research papers, résumés and books are recognised and filed for you.
- A link to a PDF is downloaded and kept as a real PDF.
- The built-in reader uses pdf.js, the PDF engine inside Firefox. All pages in one scroll, text you can select, working links,
  contents and page previews, find with every match lit up, zoom, rotate and form filling. It remembers where you stopped.
- Highlight, draw or add notes, then "Save a copy with marks" (`Ctrl+S`). Capsa never changes its own stored copy.
- Library search covers about the first 60,000 characters of each PDF. The reader's find covers the whole file.

## What Capsa sees in your pictures

All of this runs on your computer. Nothing is uploaded for it.

- **What is in a picture.** The SigLIP model connects pictures and words. On 400 real photo searches it put the right photo
  first 81% of the time, and in the top five 97.5% of the time.
- **Text in pictures.** PaddleOCR reads photos, screenshots, signs and receipts, with Tesseract as a second opinion.
  Code screenshots are filed under Code.
- **Meaning of notes.** The MiniLM model finds notes by what they mean, not only by their words.
- **People and objects.** Whether and where people appear (counts and outlines only), plus about 70 everyday things such as books,
  laptops, food, animals and vehicles. Capsa never works out who someone is.
- **Names you gave, matched to faces (off by default).** Name a person on a picture once. If you switch on "Suggest names for faces and
  captions you have already named" in Settings, Capsa can suggest that name on other pictures with the same face, or where the words in
  the picture mention it ("Kobe doubted himself, too."). It is a question on the card, and you answer Yes or No. A second switch, also
  off, lets Capsa name a picture by itself when the face is a very close match. Such a picture says so and has a Wrong button, and a
  name put on this way never teaches Capsa another one. Each face is kept as a list of 1,024 numbers (not a picture of the face) in your library, so it is also in
  backups and sync. "Forget all face data" in Settings deletes every list, but older backups keep their copy until they rotate out.
- **Picture type:** screenshot, photo, illustration, logo or document. Also near-duplicates, QR codes (never opened automatically),
  ISBN numbers and video player screenshots.
- **Instant previews.** Each picture gets a tiny blurred preview, so the grid never jumps while pictures load.

## Optional AI

Capsa works fully without AI. If you want summaries and tags written for you, pick a provider in Settings.

- **Ollama (free, on your computer).** If [Ollama](https://ollama.com) is running, Capsa uses it for summaries and tags.
  With a vision model installed, it also describes pictures, lists what is in them and reads their text. Nothing leaves your computer.
- **Anthropic (your own key).** Sends an item's title and up to 6,000 characters of its text. The key is stored encrypted. Pictures are never sent.
- **Off.** Nothing is sent.
- **Automatic** (the default) uses Ollama when it is running, then your Anthropic key if you added one, and otherwise nothing.

## Keyboard shortcuts

| Key | Action |
|---|---|
| `/` or Enter | Search |
| Enter (in search) | Turn the word into a filter pill |
| Esc | Clear the search, or close what is open |
| `N` | New note |
| `Ctrl+Enter` | Finish the note you are writing |
| `Ctrl+Shift+F` | Focus mode |
| ← → | Previous or next item while one is open. Keep or forget in Rediscover |
| Shift+click | Select several items |
| `S` | Select mode |
| `Ctrl+K` | Command palette |
| `Ctrl+D` | Today's note |
| `Ctrl+Shift+M` | Save the clipboard, from anywhere |

On a Mac, use ⌘ in place of Ctrl.

## Install and run

**Run from source.** Requires Node.js 22 or newer.

```bash
npm install
npm run models
npm start
```

`npm run models` downloads the picture, note and text-reading models once (about 250 MB) and checks each file's checksum.
Without them Capsa still runs, with smart search off and Tesseract reading text. They are not stored in git.

**Install on Linux** into your home folder, with a menu entry:

```bash
bash scripts/install-linux.sh
```

**Build the apps:**

```bash
npm run package:win     # dist/Capsa-win32-x64/Capsa.exe
npm run package:linux   # dist/Capsa-linux-x64/Capsa
npm run package:mac     # dist/Capsa-darwin-arm64/Capsa.app (Apple chip) and -darwin-x64 (Intel)
```

Build the Mac app on a Mac, as it has to be signed there. Or use GitHub: open **Actions**, pick **Build apps** and press
**Run workflow**. Pushing a version tag (for example `v0.1.0`) builds all three and attaches them to a release.

- **Linux:** unpack and run `Capsa`. On Ubuntu 24.04 and later, if it closes at once with a sandbox message, run
  `sudo chown root Capsa-linux-x64/chrome-sandbox && sudo chmod 4755 Capsa-linux-x64/chrome-sandbox` once.
- **Windows and Mac:** the builds are not signed, so Windows and macOS will warn you. On a Mac, right-click the app and
  choose **Open** the first time.

### Update Capsa

Quit Capsa first. Your library is kept separately from the app, so updating does not touch it. A backup from Settings
before you update is still a good idea.

**If you installed on Linux with the script,** run this in the folder you cloned, then open Capsa again:

```bash
git pull
npm install
npm run models
bash scripts/install-linux.sh
```

**If you run from source,** run the same first three commands, then `npm start`.

**If you downloaded a build,** get the newest one from the [releases page](https://github.com/foundry-tx/capsa/releases),
delete the old app folder and unpack the new one in its place. Capsa does not update itself. A release can be older than
the code on `main`, so a new feature described here may need the source install until the next release.

## Your data

Your library is normally in `Documents/Capsa`: the database `capsa.db`, pictures and PDFs in `media`, and snapshots in
`backups` (at most one an hour, plus one before any large delete). If your Documents folder is synced by OneDrive,
Dropbox or a similar service, a new library goes into Capsa's own data folder instead. Settings shows the exact path.

If you used this app when it was called Mindspace, your `Documents/Mindspace` folder is found and used as it is. Nothing is moved.

**Do not put a library inside a folder that a cloud service syncs live.** Syncing an open database can corrupt it.
Use the sync folder in Settings to share a library between your computers.

**Export** makes a `.json` file plus a folder beside it ending in `-files`, with every picture and PDF. Keep the two together.

**What leaves your computer:**

- Saving a link downloads that page and its picture. When the page has no picture, Capsa opens it in a hidden, locked-down
  window to take a screenshot.
- For a repository link, the star count comes from the public GitHub, GitLab or Codeberg API. For an arXiv link, the paper's PDF is downloaded.
- Web pictures inside a note are loaded when the note is shown.
- If you choose Anthropic for AI, the text described in [Optional AI](#optional-ai) is sent.
- Links to your own network (localhost, 192.168.x.x, a NAS) are never fetched.
- Nothing else. There is no account, no analytics and no crash reporting.

## Security

- The window is sandboxed. It can only show Capsa's own page and has no access to your files or programs.
- Only Capsa's own window can give commands to the main program.
- Links open in your browser only if they are web links. Never files, network shares or program links.
- Added files are checked by their real type. Look-alike names such as `clip.mp4#x.exe` and programs are refused.
- Saved pages, pictures and PDFs cannot run scripts.
- Data from a sync folder or backup is checked before it is trusted. Downloads have time and size limits.
- The packaged app has Electron's risky switches turned off. On Windows and Mac it refuses to start if its code was changed.
- Your Anthropic key is stored with your system's own protection (Windows, the Mac Keychain, or the Linux keyring).

Your library itself is **not encrypted**. Use disk encryption such as BitLocker, FileVault or LUKS if others use your computer.
Capsa has not been independently audited. Please report security problems privately, as described in [SECURITY.md](SECURITY.md).

## Gone pages

Web pages disappear. Open the command menu (Ctrl+K) and choose **Check saved links for pages that are gone**. Capsa asks each saved link's site
whether the page still exists, without downloading it. A link is marked **Page gone** only when the site itself answers 404 or 410.
Blocks, busy sites, timeouts and a lost connection never mark anything. Search `gone` to list them. The readable copy Capsa saved when you
saved the link stays, so you can still press **Read**. It checks three links at a time, one request per site every 1.5 seconds, and
looks at each link at most once a month. Links on your own computer or network are never contacted.

## Known limitations

- **No automatic updates, and the apps are not signed.** You download new versions yourself, and Windows and macOS will warn you.
- **Sync is "last edit wins".** If the same item changes on two computers before they sync, the newer edit replaces the other.
- **Automatic sorting is a best guess.** Tags, sections, code detection and suggested collections are sometimes wrong.
  Languages written without spaces (Chinese, Japanese, Thai) get no automatic tags. Date words in search are English only.
- **Smart search can miss things,** or show a loosely related item. It understands English best and does not fix very bad misspellings.
  Learning a big library takes time, about half a second per picture, in the background.
- **Text reading is not perfect.** Blurry, rotated or tiny text can lose characters, and accented letters are not read. Check numbers that matter.
- **Smart cards depend on the page.** They only appear when a page describes itself, and only for links saved from now on.
  Sites that block automated visitors stay plain links.
- **Local AI through Ollama is new.** It has only been tested against a simulated Ollama.
- **Large libraries.** The whole library is loaded into memory at start-up. It stays smooth at 10,000 to 20,000 items.
  Hundreds of thousands of items will be slow.
- **Screen readers** have not been tested with a real screen reader.
- If something goes wrong, details are written to `capsa.log` in the app's settings folder.

## Tests

```bash
npm test
```

Runs more than 200 automated checks with Node's built-in test runner. They cover the web-page reader against hostile pages, data checks,
backups and recovery, importers, the search syntax and date words, colours, background jobs, AI providers, smart cards,
collections, reminders, Markdown and code detection. Nothing extra needs installing.

Measured in the app on a 10,000-item library: link saves took 44 ms typically, searches 3 to 30 ms, and cards never moved while scrolling.

## License

MIT. See [LICENSE](LICENSE).

## Third-party components

Capsa bundles open-source software: Electron, pdf.js, Human, jsQR, Tesseract.js, transformers.js, ONNX Runtime,
ThumbHash, the SigLIP, MiniLM and PaddleOCR models, CLIP's word list (used for spelling fixes) and several fonts.
The full list and license texts are in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) and the [`licenses/`](licenses) folder.
