# Same Taps

Rehearse a communication-board change before a device handoff. Load a trusted board and a backup, choose the words you want to protect, and try your familiar sequence on both. The browser reads the selected files in memory. Optional read-aloud uses an installed local voice for the vocabulary language.

## Run

Serve the static site from the project root with Python 3. Open the printed localhost address. No build, package installation, account, or API key is needed.

~~~sh
python3 -m http.server 8080 --bind 127.0.0.1 --directory dist
~~~

To build a single-file edition that opens directly in a current browser, run `python3 tools/make_offline.py same-taps.html`. The file includes the application, both sample pairs and credits. Its content security policy disables network connections.

## Try a rehearsal

The two examples need no files. Select **School board · Spanish** or **Core words · English** from the board pair menu.

1. **Spanish.** Choose **Tap COLEGIO**, then **PIZARRA**. Both boards reach the same picture. The older backup speaks ARMARIO DE BAÑO. The updated board speaks PIZARRA.
2. Choose **Review change**, then **Verify and download repair**. The app exports a new file, reopens it and replays the other protected phrases. Select **AYUDA** to see that its full message, NECESITO AYUDA, survives.
3. **English.** Switch to the English pair. The same two cells select **here** on the printed layout and **this** on the digital layout. Choose **Review change** and practice the three-tap route to **here**.
4. Choose **Finish practice**, then **Save handoff note**. The preview shows exactly what the note contains. Switch to **please** and back to **here**. The note is still available.
5. Use **Load boards** to try a pair of your own. Choose two AsTeRICS backups, Open Board files, or a mixture with a common language. Search for a word or choose **Add a phrase → Record my taps**.

## File support

Supported formats are AsTeRICS `.grd` / `.grd.json`, Open Board `.obf`, and Open Board `.obz` archives with a declared home page. Each file can be up to 64 MB. The reader interprets ordinary vocabulary cells, internal navigation, and supported configured text. Recorded audio, unresolved links, device actions and unsupported pronunciation behavior receive a device-check result. A page marked as a printed layout supplies labels and links, not speech.

Open Board pictograms can be embedded as base64 data or stored separately inside an OBZ. Same Taps reads PNG, JPEG, GIF, WebP and SVG from the image record’s path or the manifest’s `paths.images` entry. It also accepts paths relative to the board’s folder. A cell with only an external image URL keeps its text label offline.

Stable IDs let the optional scan compare corresponding buttons across editions. Cell-by-cell rehearsal works across different IDs. A proposed text repair requires matching labels and a supported speech configuration. The app writes only to a newly downloaded copy. Browser memory holds personal files, chosen routes and decisions until the page is closed or reloaded.

## Verify

Node.js 20 or later runs the regression tests with no packages.

~~~sh
node --test test/boards.test.mjs
~~~

The tests cover the Spanish scan (37 comparable buttons, one changed message), the intentional AYUDA expansion, the English route change, a blocked edit to a shared button, unsupported device actions, preservation of unrelated archive entries, pictures in Open Board archives, and the handoff note.

The browser tests open the real file picker, the spatial grid, the 320-pixel layout and keyboard navigation. They need `playwright-core` and Chrome.

~~~sh
npm install --no-save playwright-core
CHROME_BIN="/path/to/chrome" node test/browser.cjs
CHROME_BIN="/path/to/chrome" node test/browser.cjs handoff
~~~

`node test/browser.cjs handoff` follows the handoff-note regression: practice the three taps to **here**, finish, save the note, switch to **please** and return.

`test/obz-pictures.cjs` checks pictures in large Open Board archives. It needs a board file you supply and is not part of the default checks. Earlier development runs against published boards are listed in [dist/verification.json](dist/verification.json). Those boards are not bundled.

## Boards and licenses

The application code is MIT-licensed. The example boards, vocabulary and small pictures in `dist/examples/` were written for this project and carry the same license. They are not copies of any publisher's board. `python3 tools/make_examples.py` regenerates them. [Example credits](dist/examples/attribution.json)

Third-party code: fflate 0.8.3 and Lucide 1.84.0, with license files in `dist/vendor/`. The interface uses the system font. There are no network requests at runtime.

The formats are public: [AsTeRICS Grid](https://github.com/asterics/AsTeRICS-Grid) and [Open Board Format](https://www.openboardformat.org/). Same Taps is not affiliated with either project.

## Kiroween build evidence

Category: Frankenstein. The app joins two board formats that were not designed to be compared (AsTeRICS Grid JSON backups and Open Board archives), a printed-layout reader and a replay engine that works across them.

The root `.kiro/` contains a domain brief (steering), a rehearsal spec, a board-reviewer agent configuration and a file-save hook that runs the regression suite. The first implementation and these files were prepared with Codex. The handoff-note feature and the later interface work were developed in Kiro CLI sessions. The hook ran 18 times in the handoff-note session.

No communicator or communication partner has yet tested Same Taps. The task list marks that item open.
