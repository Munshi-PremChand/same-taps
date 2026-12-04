// Check the publisher's unmodified OBZ files without redistributing their artwork.
const assert = require("node:assert/strict");
const { createHash } = require("node:crypto");
const fs = require("node:fs/promises");
const path = require("node:path");
const { pathToFileURL } = require("node:url");

const hash = bytes => createHash("sha256").update(bytes).digest("hex");
const embeddedBytes = url => Buffer.from(url.slice(url.indexOf(",") + 1), "base64");

// Use the source grid and ZIP members as the oracle, independently of the app's importer.
function expectedGrid(entries, boardPath, doc, manifest) {
  const images = new Map((doc.images || []).map(i => [String(i.id), i]));
  const buttons = new Map(doc.buttons.map(b => [String(b.id), b]));
  return doc.grid.order.flatMap((row, r) => row.map((key, c) => {
    const b = buttons.get(String(key));
    if (key == null || !b || b.hidden) return null;
    const record = images.get(String(b.image_id));
    const candidates = [record?.path, record?.path && path.posix.join(path.posix.dirname(boardPath), record.path),
      manifest.paths?.images?.[b.image_id]];
    const member = candidates.filter(Boolean).map(p => path.posix.normalize(p)).find(p => Object.hasOwn(entries, p));
    const bytes = record?.data ? embeddedBytes(record.data) : entries[member];
    const speech = b.load_board || b.action || b.actions?.length || b.sound_id != null ? null : b.vocalization ?? b.label;
    return { row: r + 1, col: c + 1, label: b.label, digest: bytes ? hash(bytes) : null,
      speech, target: b.load_board?.path || manifest.paths?.boards?.[b.load_board?.id] };
  })).filter(Boolean);
}

async function verifyModel(filename) {
  const { readPackage, model, cellAt } = await import("../dist/boards.mjs");
  const { unzipSync, strFromU8 } = await import("../dist/vendor/fflate.mjs");
  const bytes = await fs.readFile(filename);
  const entries = unzipSync(bytes);
  const manifest = JSON.parse(strFromU8(entries["manifest.json"]));
  const actual = model(readPackage(bytes, path.basename(filename)));
  const grids = new Map();
  let pictures = 0;
  for (const [name, contents] of Object.entries(entries)) {
    if (!name.endsWith(".obf")) continue;
    const doc = JSON.parse(strFromU8(contents));
    const page = actual.pages.get(String(doc.id ?? name));
    assert.ok(page, name);
    const cells = expectedGrid(entries, name, doc, manifest);
    grids.set(name, cells);
    for (const cell of cells) {
      const source = cellAt(page, [cell.row, cell.col]).image;
      assert.equal(source ? hash(embeddedBytes(source)) : null, cell.digest, name + " / " + cell.label);
      if (cell.digest) pictures++;
    }
  }
  assert.equal(actual.pages.size, grids.size);
  assert.ok(pictures > 0, "Expected local artwork in this fixture");
  const home = grids.get(manifest.root);
  return { home, grids, summary: { file: path.basename(filename), sha256: hash(bytes), pages: grids.size,
    picturedCells: pictures, homePictures: home.filter(c => c.digest).length } };
}

async function decodedDigests(images) {
  return images.evaluateAll(async elements => Promise.all(elements.map(async img => {
    await img.decode();
    if (!img.naturalWidth || !img.naturalHeight || !img.src.startsWith("data:image/")) {
      throw new Error("Expected a decoded, local picture in " + img.parentElement.getAttribute("aria-label"));
    }
    const bytes = Uint8Array.from(atob(img.src.split(",")[1]), c => c.charCodeAt(0));
    const digest = await crypto.subtle.digest("SHA-256", bytes);
    return Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, "0")).join("");
  })));
}
async function checkGrid(page, cells) {
  const expected = cells.filter(c => c.digest);
  const images = page.locator("#modal .board-cell img");
  const labels = await images.evaluateAll(elements => elements.map(img => img.parentElement.getAttribute("aria-label")));
  assert.deepEqual(labels, expected.map(accessibleName));
  assert.deepEqual(await decodedDigests(images), expected.map(c => c.digest));
  return expected.length;
}
const accessibleName = c => `Row ${c.row}, column ${c.col}, ${c.label ?? ""}`;

async function verifyPicker(browser, html, filename, fixture) {
  const context = await browser.newContext({ offline: true });
  try {
    const page = await context.newPage();
    const requests = [], errors = [];
    page.on("request", r => { if (/^https?:/.test(r.url())) requests.push(r.url()); });
    page.on("pageerror", e => errors.push(e.message));
    await page.goto(pathToFileURL(path.resolve(html)).href);
    const button = name => page.getByRole("button", {name, exact: true});
    await button("Load boards").click();
    for (let i = 0; i < 2; i++) {
      const selecting = page.waitForEvent("filechooser");
      await page.locator("#board-file-" + i).click();
      await (await selecting).setFiles(filename);
    }
    await button("Open rehearsal").click();
    await button("Choose a phrase").click();
    await button("Record my taps").click();
    await page.locator("#modal .board-grid").waitFor();
    let cells = fixture.home;
    const verified = [await checkGrid(page, cells)];
    const link = fixture.home.find(c => fixture.grids.get(c.target)?.some(cell => cell.digest));
    if (link) {
      await button(accessibleName(link)).click();
      cells = fixture.grids.get(link.target);
      verified.push(await checkGrid(page, cells));
    }
    const word = cells.find(c => c.digest && typeof c.speech === "string" && c.speech.length);
    if (word) {
      await button(accessibleName(word)).click();
      await button("Protect this route").click();
      assert.equal(await page.locator("#status-badge").innerText(), "Match");
      assert.deepEqual(await page.locator("#outputs .output-words").allTextContents(), [word.speech, word.speech]);
      assert.deepEqual(await decodedDigests(page.locator("#outputs .symbol-image")), [word.digest, word.digest]);
    }
    assert.deepEqual(errors, []);
    assert.deepEqual(requests, []);
    return { decodedPicturesPerGrid: verified, comparedWord: word?.label ?? null, httpRequests: requests.length };
  } finally { await context.close(); }
}

async function run([mode, ...args]) {
  const html = mode === "--offline" ? args.shift() : null;
  if (!args.length || (!html && mode !== "--model")) {
    throw new Error("Use --model BOARD.obz ... or --offline APP.html BOARD.obz ...");
  }
  const browser = html && await require("playwright-core").chromium.launch({ executablePath: process.env.CHROME_BIN });
  try {
    for (const filename of args) {
      const fixture = await verifyModel(filename);
      if (browser) fixture.summary.filePicker = await verifyPicker(browser, html, filename, fixture);
      console.log(JSON.stringify(fixture.summary));
    }
  } finally { if (browser) await browser.close(); }
}
run(process.argv.slice(2)).catch(error => { console.error(error.message); process.exitCode = 1; });
