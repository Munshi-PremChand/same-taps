// Optional Chromium checks. Point SAME_TAPS_URL at a served app or run against dist in memory.
const { chromium } = require("playwright-core");
const fs = require("node:fs/promises");
const path = require("node:path");
const os = require("node:os");
const assert = require("node:assert/strict");

const dist = path.resolve(__dirname, "../dist");
const examples = path.join(dist, "examples");
const mime = { ".html":"text/html", ".mjs":"text/javascript", ".svg":"image/svg+xml", ".css":"text/css",
  ".ttf":"font/ttf", ".json":"application/json", ".obz":"application/zip" };

async function serveFiles(page) {
  await page.route("https://rehearsal.test/**", async route => {
    const pathname = decodeURIComponent(new URL(route.request().url()).pathname);
    const file = path.resolve(dist, "." + (pathname === "/" ? "/index.html" : pathname));
    if (!file.startsWith(dist + path.sep)) return route.fulfill({status:404,body:""});
    try {
      await route.fulfill({contentType:mime[path.extname(file)] || "application/octet-stream",body:await fs.readFile(file)});
    } catch { await route.fulfill({status:404,body:""}); }
  });
}

async function run() {
  const folder = process.env.SAME_TAPS_QA_DIR || await fs.mkdtemp(path.join(os.tmpdir(),"same-taps-"));
  await fs.mkdir(folder,{recursive:true});
  const browser = await chromium.launch({headless:true,executablePath:process.env.CHROME_BIN});
  try {
    const page = await browser.newPage({viewport:{width:1340,height:900},acceptDownloads:true});
    const errors=[], requests=[];
    page.on("pageerror",e=>errors.push(e.message));
    page.on("request",r=>requests.push(r.url()));
    const url = process.env.SAME_TAPS_URL || "https://rehearsal.test/";
    if (!process.env.SAME_TAPS_URL) await serveFiles(page);
    await page.goto(url); await page.locator("#work-grid").waitFor();
    const button = name => page.getByRole("button",{name,exact:true});
    const outputs = () => page.locator("#outputs .output-words").allTextContents();
    assert.deepEqual(await outputs(),["PIZARRA","ARMARIO DE BAÑO"]);
    const positions = await page.locator("#tap-strip .tap-map").evaluateAll(maps =>
      maps.map(map => ["--row", "--col"].map(key => Number(map.style.getPropertyValue(key)))));
    assert.deepEqual(positions, [[1, 10], [2, 7]]);
    assert.equal(await page.locator("#scan-total").innerText(),"37");
    assert.equal(await page.locator("#scan-stable").innerText(),"6");
    await page.evaluate(()=>document.fonts.ready);
    await page.screenshot({path:path.join(folder,"desktop.png"),fullPage:true});
    // Walk the opening example using only the illustrated keys and the keyboard.
    const firstKey = button("Practice tap 1 of 2, COLEGIO");
    await firstKey.focus();
    await firstKey.press("Enter");
    assert.equal(await page.locator("#player-progress").innerText(), "1 of 2 taps");
    const nextKey = button("Practice tap 2 of 2, PIZARRA");
    assert.ok(await nextKey.evaluate(node => node === document.activeElement));
    await nextKey.press("Space");
    assert.equal(await page.locator("#player-progress").innerText(), "2 of 2 taps");
    assert.deepEqual(await page.locator("#player-feedback .outcome-gloss").allTextContents(), ["Classroom board", "Bathroom cabinet"]);
    assert.ok(await page.locator("#see-results").evaluate(node => node === document.activeElement));
    await page.keyboard.press("Enter");
    assert.ok(await page.locator("#compare-heading").evaluate(node => node === document.activeElement));
    await button("Replay sequence").click();
    await button("Quick guide").click();
    await page.getByRole("heading", {name:"How to rehearse a board change"}).waitFor();
    await page.keyboard.press("Escape");
    assert.ok(await button("Quick guide").evaluate(node => node === document.activeElement));
    await button("Try on grid").click();
    await button("Row 1, column 10, COLEGIO").click();
    await button("Row 2, column 7, PIZARRA").click();
    assert.deepEqual(await page.locator("#modal .detail-box strong").allTextContents(),["PIZARRA","ARMARIO DE BAÑO"]);
    await button("Finish rehearsal").click();
    await button("Inspect scan").click();
    await page.getByRole("button",{name:/PIZARRA.*Inspect route/}).click();
    await button("Tap COLEGIO").click();
    assert.equal(await page.locator('#tap-strip [aria-current="step"] .step-word').innerText(), "COLEGIO");
    await button("Tap PIZARRA").click();
    await button("Review change").click();
    const downloading=page.waitForEvent("download");
    await button("Verify and download repair").click();
    const file=await downloading, repair=path.join(folder,file.suggestedFilename()); await file.saveAs(repair);
    await page.waitForFunction(()=>document.querySelector("#status-badge").textContent==="Match");
    assert.deepEqual(await outputs(),["PIZARRA","PIZARRA"]);
    const help = page.getByRole("button",{name:/AYUDA Help/});
    await help.focus();
    await help.press("Enter");
    assert.ok(await page.locator('#phrase-list [aria-current="true"]:focus').count());
    assert.deepEqual(await outputs(),["NECESITO AYUDA","NECESITO AYUDA"]);
    await button("Tap PALABRAS").click(); assert.deepEqual(await outputs(),["Palabras","Palabras"]);
    await button("Tap AYUDA").click(); assert.deepEqual(await outputs(),["NECESITO AYUDA","NECESITO AYUDA"]);
    await page.locator("#dataset").selectOption("english");
    await page.waitForFunction(()=>document.querySelector("#phrase-title").textContent.toLowerCase()==="here");
    assert.deepEqual(await outputs(),["here","this"]); await button("Review change").click();
    await button("Practice this route").click();
    await button("Practice on grid").click();
    await button("Row 2, column 4, Small Words").click();
    await button("Row 1, column 2, Place Words").click();
    await button("Row 2, column 2, here").click();
    await button("Finish practice").click();
    await page.getByRole("button",{name:/please Chatting/i}).click(); assert.deepEqual(await outputs(),["please","please"]);

    const referenceFile=process.env.SAME_TAPS_HOLDOUT || path.join(examples,"escuela-actual.grd.json");
    const candidateFile=process.env.SAME_TAPS_HOLDOUT || repair;
    await button("Load boards").click();
    const requestStart=requests.length;
    await page.locator("#board-file-0").setInputFiles(referenceFile);
    await page.locator("#board-file-1").setInputFiles(candidateFile);
    await button("Open rehearsal").click();
    await page.getByRole("heading",{name:"Choose your first phrase"}).waitFor();
    await button("Choose a phrase").click();
    await page.getByRole("searchbox",{name:"Find a word"}).fill(process.env.SAME_TAPS_HOLDOUT_WORD || "PIZARRA");
    await page.locator("#modal .list-row").first().click();
    assert.equal(await page.locator("#status-badge").innerText(),"Match");
    const uploadedWord=await page.locator("#phrase-title").innerText();
    await button("Add a phrase").click(); await button("Record my taps").click();
    const gridButtons=page.locator("#modal .board-cell:enabled"); await gridButtons.first().focus();
    await page.keyboard.press("ArrowRight");
    assert.ok(await page.locator("#modal .board-cell:focus").count());
    await page.keyboard.press("Escape");
    assert.equal(await page.locator("dialog[open]").count(),0);
    const appOrigin=new URL(url).origin;
    const foreign=requests.slice(requestStart).filter(s=>s.startsWith("http")&&new URL(s).origin!==appOrigin);
    assert.deepEqual(foreign,[]);
    await page.setViewportSize({width:320,height:780}); await page.locator("#dataset").selectOption("spanish");
    await page.waitForFunction(()=>document.querySelector("#phrase-count").textContent==="2");
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
    await page.screenshot({path:path.join(folder,"mobile.png"),fullPage:true});
    assert.deepEqual(errors,[]);
    console.log(JSON.stringify({spanish:"repair reopened",english:"three-tap route practiced",uploadedWord,
      uploadForeignRequests:foreign.length,keyboardGrid:true,mobileWidth:320,repair},null,2));
  } finally { await browser.close(); }
}
async function runHandoffNote() {
  const browser = await chromium.launch({headless:true,executablePath:process.env.CHROME_BIN});
  const folder = process.env.SAME_TAPS_QA_DIR || await fs.mkdtemp(path.join(os.tmpdir(),"same-taps-handoff-"));
  await fs.mkdir(folder,{recursive:true});
  try {
    const page = await browser.newPage({viewport:{width:1340,height:900},acceptDownloads:true});
    const errors = [];
    page.on("pageerror", e => errors.push(e.message));
    const url = process.env.SAME_TAPS_URL || "https://rehearsal.test/";
    if (!process.env.SAME_TAPS_URL) await serveFiles(page);
    await page.goto(url);
    await page.locator("#work-grid").waitFor();

    // Switch to the English example.
    await page.locator("#dataset").selectOption("english");
    await page.waitForFunction(() => document.querySelector("#phrase-title").textContent.toLowerCase() === "here");

    // "here" shows as Changed: familiar two taps say "here" on trusted, "this" on candidate.
    assert.deepEqual(
      await page.locator("#outputs .output-words").allTextContents(),
      ["here", "this"],
      "before practice: trusted=here, candidate=this"
    );

    // Open decision dialog to reach the practice flow.
    const button = name => page.getByRole("button", {name, exact:true});
    await button("Review change").click();
    await button("Practice this route").click();

    // Practice the three-tap route on the grid.
    await button("Practice on grid").click();
    await button("Row 2, column 4, Small Words").click();
    await button("Row 1, column 2, Place Words").click();
    await button("Row 2, column 2, here").click();

    // At this point "Save handoff note" and "Finish practice" are both in the footer.
    assert.ok(
      await page.getByRole("button", {name:"Save handoff note"}).isVisible(),
      "Save handoff note is visible after completing practice"
    );

    // Click "Finish practice" — the dialog closes.
    await button("Finish practice").click();

    // The notice must carry a "Save handoff note" action link.
    const noticeLink = page.locator("#notice").getByRole("button", {name:"Save handoff note"});
    assert.ok(
      await noticeLink.isVisible(),
      "Save handoff note action appears in the notice after finishing practice"
    );

    // Click the notice link: the handoff note dialog opens.
    await noticeLink.click();
    const preview = page.locator("textarea.note-preview");
    await preview.waitFor();
    const noteText = await preview.inputValue();

    // The note must explain the change: familiar route output on both boards, then the practiced route.
    assert.ok(noteText.includes("here"), "note contains the word 'here'");
    assert.ok(noteText.includes("Trusted board label: here"), "author layout supplies a printed label");
    assert.ok(noteText.includes("Board being checked says: this"), "note records the digital board’s speech");
    assert.ok(noteText.includes("3 taps"), "note records the three practiced taps");
    assert.ok(noteText.includes("Row 2, Col 4"), "first tap position is in the note");
    assert.ok(noteText.includes("Row 1, Col 2"), "second tap position is in the note");
    assert.ok(noteText.includes("Row 2, Col 2"), "third tap position is in the note");
    assert.ok(!noteText.includes(".obz"), "note excludes archive filenames");
    assert.ok(!noteText.includes("layout.obz"), "note excludes board filenames");

    // The note preview wraps at a narrow width — check the textarea is not wider than 320px.
    const previewBox = await preview.boundingBox();
    assert.ok(previewBox.width <= 340, "note preview fits within 320px viewport tolerance");

    await page.screenshot({path:path.join(folder,"note-open.png")});

    // Close the note dialog.
    await page.getByRole("button", {name:"Close dialog"}).click();
    await page.waitForFunction(() => !document.querySelector("dialog[open]"));

    // === BUG: switch to "please" then return to "here" — the save action must still be accessible. ===
    await page.getByRole("button", {name:/please Chatting/i}).click();
    await page.waitForFunction(() => document.querySelector("#phrase-title").textContent.toLowerCase() === "please");

    await page.getByRole("button", {name:/here Position word/i}).click();
    await page.waitForFunction(() => document.querySelector("#phrase-title").textContent.toLowerCase() === "here");

    // The notice is gone (choosePhrase clears it), so the save action must surface via the detail panel
    // or the decision dialog — specifically, a "Save handoff note" button must be reachable for "here"
    // without having to repeat the practice.
    const saveAgain = page.getByRole("button", {name:"Save handoff note"});
    assert.ok(
      await saveAgain.isVisible(),
      "Save handoff note is still accessible after returning to 'here' from 'please'"
    );

    // The re-opened note must be identical to the first one.
    await saveAgain.click();
    const previewAgain = page.locator("textarea.note-preview");
    await previewAgain.waitFor();
    const noteTextAgain = await previewAgain.inputValue();
    assert.equal(noteTextAgain, noteText, "note content is identical after switching away and back");
    await page.getByRole("button", {name:"Close dialog"}).click();

    // === Unfinished practice: stopping after one tap on a phrase with no prior note must NOT surface a save action. ===
    // Switch to "please" for this check — it has no completed note.
    await page.getByRole("button", {name:/please Chatting/i}).click();
    await page.waitForFunction(() => document.querySelector("#phrase-title").textContent.toLowerCase() === "please");
    // "please" is a match, so there is no "Review change" / "Practice this route" flow.
    // Use the recorder to simulate a partial entry: open the grid, click one navigation tap, then close.
    await button("Try on grid").click();
    await page.waitForFunction(() => !!document.querySelector("dialog[open]"));
    // Click one tap (Chatting navigation cell) — the dialog stays open at the next level.
    await button("Row 1, column 3, Chatting").click();
    // Close without finishing.
    await page.getByRole("button", {name:"Close dialog"}).click();
    await page.waitForFunction(() => !document.querySelector("dialog[open]"));
    // No "Save handoff note" should appear — "please" has no completed note.
    assert.equal(
      await page.locator("#phrase-detail").getByRole("button", {name:"Save handoff note"}).count(),
      0,
      "unfinished practice on a phrase with no prior note leaves no save action"
    );

    // === Fresh board pair clears the decision. ===
    // Switch to Spanish — a different pair — then back to English.
    await page.locator("#dataset").selectOption("spanish");
    await page.waitForFunction(() => document.querySelector("#scan-total").innerText === "37");
    await page.locator("#dataset").selectOption("english");
    // English session resumes from cache; work-grid is already visible.
    await page.waitForFunction(() => !document.querySelector("#work-grid").hidden);
    // The English session is preserved in memory (cached), so the note should still be there.
    // Now simulate a truly fresh load by selecting a custom pair via import.
    await button("Load boards").click();
    const examples = path.join(path.resolve(__dirname,"../dist"),"examples");
    await page.locator("#board-file-0").setInputFiles(path.join(examples,"printed-layout.obz"));
    await page.locator("#board-file-1").setInputFiles(path.join(examples,"digital-layout.obz"));
    await button("Open rehearsal").click();
    await page.getByRole("heading", {name:"Choose your first phrase"}).waitFor();
    // Protect the same route before testing that a new pair starts without a note.
    await button("Choose a phrase").click();
    await page.getByRole("searchbox").fill("here");
    await page.locator("#modal .list-row").filter({has:page.getByText("here",{exact:true})}).first().click();
    assert.equal(
      await page.locator("#phrase-detail").getByRole("button", {name:"Save handoff note"}).count(),
      0,
      "fresh board pair session has no saved note"
    );

    await button("Review change").click();
    await button("Practice this route").click();
    const modal = page.getByRole("dialog");
    for (const name of ["Tap Small Words", "Tap Place Words", "Tap here", "Save handoff note"]) {
      await modal.getByRole("button", {name, exact:true}).click();
    }
    assert.match(await modal.locator("textarea").inputValue(), /Trusted board label: here/, "file picker retains printed-label provenance");
    await button("Close dialog").click();
    assert.ok(await page.locator("#save-note-btn").isVisible(), "direct save is immediately available again");
    await page.screenshot({path:path.join(folder,"after-fresh.png")});
    assert.deepEqual(errors, [], "no JS errors");
    console.log(JSON.stringify({
      handoffNote:"pass",
      noteLength:noteText.length,
      folder
    }, null, 2));
  } finally {
    await browser.close();
  }
}

async function runRoutes() {
  const browser = await chromium.launch({headless:true,executablePath:process.env.CHROME_BIN});
  const folder = process.env.SAME_TAPS_QA_DIR || await fs.mkdtemp(path.join(os.tmpdir(),"same-taps-routes-"));
  await fs.mkdir(folder,{recursive:true});
  try {
    const page = await browser.newPage({viewport:{width:1340,height:900}});
    const errors = [];
    page.on("pageerror", e => errors.push(e.message));
    const url = process.env.SAME_TAPS_URL || "https://rehearsal.test/";
    if (!process.env.SAME_TAPS_URL) await serveFiles(page);
    await page.goto(url); await page.locator("#work-grid").waitFor();
    await page.locator("#dataset").selectOption("english");
    await page.waitForFunction(() => document.querySelector("#phrase-title").textContent.toLowerCase() === "here");

    // The panel shows changed of checked.
    assert.equal(await page.locator("#scan-routes").innerText(), "3 of 18");
    assert.match(await page.locator(".scan-panel").innerText(), /Familiar routes that changed/);
    const phrasesBefore = await page.locator("#phrase-list .phrase-item").count();

    // Open the scan with the keyboard.
    await page.locator("#scan-open").focus();
    await page.keyboard.press("Enter");
    const changedList = page.locator('#modal [data-route-list="changed"]');
    await changedList.waitFor();
    assert.match(await page.locator("#announcement").innerText(), /3 of 18/);
    const words = await changedList.locator(".list-row strong").allTextContents();
    assert.deepEqual([...words].sort(), ["here", "on", "there"]);
    const thereRow = changedList.locator(".list-row").filter({has: page.getByText("there", {exact:true})});
    const rowText = await thereRow.innerText();
    assert.match(rowText, /row 2, column 4, then row 2, column 3/i);
    assert.match(rowText, /that/);
    assert.equal(await page.locator('#modal [data-route-list="device"]').count(), 0, "no device-check routes in this pair");
    // The existing button-ID scan numbers stay in the dialog.
    assert.match(await page.locator("#modal").innerText(), /Comparable buttons/);

    // Reach the row by Tab alone, then choose it with Enter.
    let reached = false;
    for (let i = 0; i < 12 && !reached; i++) {
      await page.keyboard.press("Tab");
      reached = await thereRow.evaluate(node => node === document.activeElement);
    }
    assert.ok(reached, "the 'there' row is reachable with Tab");
    await page.keyboard.press("Enter");
    await page.waitForFunction(() => !document.querySelector("dialog[open]"));
    assert.equal(await page.locator("#phrase-list .phrase-item").count(), phrasesBefore + 1);
    await page.waitForFunction(() => document.querySelector("#phrase-title").textContent.toLowerCase() === "there");
    assert.deepEqual(await page.locator("#outputs .output-words").allTextContents(), ["there", "that"]);

    // Layout at 320 pixels: the page and the dialog do not scroll sideways.
    await page.setViewportSize({width:320,height:780});
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), "page fits at 320px");
    await page.locator("#scan-open").focus();
    await page.keyboard.press("Enter");
    await changedList.waitFor();
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), "page fits with the scan open");
    const overflow = await page.evaluate(() => {
      const box = document.querySelector("#modal").getBoundingClientRect();
      return [...document.querySelectorAll("#modal *")].filter(n => {
        const r = n.getBoundingClientRect(); return r.width && (r.right > box.right + 1 || r.left < box.left - 1);
      }).map(n => n.className || n.tagName);
    });
    assert.deepEqual(overflow, [], "nothing in the scan dialog extends past it");
    assert.ok(await page.evaluate(() => { const d = document.querySelector("#modal"); return d.scrollWidth <= d.clientWidth; }));
    await page.screenshot({path:path.join(folder,"routes-320.png"),fullPage:true});
    await page.keyboard.press("Escape");
    assert.deepEqual(errors, [], "no JS errors");
    console.log(JSON.stringify({routes:"pass", changedListed:words.length, folder}, null, 2));
  } finally { await browser.close(); }
}

if (require.main === module) {
  const suites = {handoff: runHandoffNote, routes: runRoutes};
  const suite = suites[process.argv[2]] || run;
  suite().catch(e => { console.error(e.message); process.exitCode = 1; });
}
module.exports = {serveFiles, runHandoffNote, runRoutes};
