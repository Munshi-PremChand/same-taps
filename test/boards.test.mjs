import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { readPackage, model, sharedLanguages, compare, repairCopy, reachableWords, findRoutes, scan, trace, practiceNote, routeKey } from "../dist/boards.mjs";
import * as api from "../dist/boards.mjs";
import { zipSync, unzipSync, strToU8, strFromU8 } from "../dist/vendor/fflate.mjs";

const classroom = [[1,10],[2,7]], help = [[5,10],[3,3]];
const here = [[2,4],[2,2]], please = [[1,3],[2,4]];
const example = async (name, lang) => model(readPackage(await readFile(new URL("../dist/examples/"+name,import.meta.url)),name),lang);
const spanish = await Promise.all(["escuela-actual.grd.json","escuela-anterior.grd.json"].map(name=>example(name,"es")));
const english = await Promise.all(["printed-layout.obz","digital-layout.obz"].map(name=>example(name,"en")));
const lastMessage = result => result.steps.at(-1).cell.speech;
const hash = b => createHash("sha256").update(b).digest("hex");

test("the scan discovers the Spanish change across visible matching buttons and retains custom phrases", () => {
  const [a,b] = spanish, found = scan(a,b,reachableWords(a));
  assert.equal(found.pairs,37); assert.equal(found.expanded,6);
  assert.deepEqual(found.changes.map(w=>[w.cell.label,w.path]),[["PIZARRA",classroom]]);
  assert.deepEqual(lastMessage(trace(b,classroom)),["ARMARIO DE BAÑO"]);
  assert.deepEqual(trace(b,help).steps[0].cell.speech,[]);
  assert.deepEqual(lastMessage(trace(b,help)),["NECESITO AYUDA"]);
});

test("Spanish repair changes only the chosen speech text, and the result can be imported again", () => {
  const [a,b] = spanish, originalHash = hash(b.pkg.bytes);
  const exportFile = repairCopy(a,b,classroom,[classroom,help]);
  assert.equal(hash(b.pkg.bytes),originalHash);
  assert.equal(compare(a,b,classroom).status,"changed");
  assert.equal(compare(a,exportFile.board,classroom).status,"match");
  assert.equal(compare(a,exportFile.board,help).status,"match");
  assert.equal(exportFile.protectedCount,1);
  const final = model(readPackage(exportFile.bytes,exportFile.filename),"es");
  const action = trace(final,classroom).steps.at(-1).cell.raw.actions[0];
  assert.equal(action.speakText.es,"PIZARRA");
  action.speakText.es = "ARMARIO DE BAÑO"; assert.deepEqual(final.pkg.doc,b.pkg.doc);
});

test("the English layouts move here one selection deeper and preserve please", () => {
  const [a,b] = english, changed = compare(a,b,here);
  assert.equal(changed.status,"changed"); assert.equal(changed.lastR.label,"this");
  const route = findRoutes(reachableWords(b),changed.lastL)[0];
  assert.deepEqual(route.path,[[2,4],[1,2],[2,2]]); assert.equal(compare(a,b,please).status,"match");
  assert.throws(()=>repairCopy(a,b,here,[please]),/single text change/);
});

const obf = (id, label, extra = {}) => ({
  format:"open-board-0.1", id, name:id, locale:"en_US",
  grid:{rows:1,columns:1,order:[["word"]]}, buttons:[{id:"word",label,...extra}]
});
function wordArchive(message, extraAction = {}) {
  const root = obf("root","Food",{load_board:{path:"pages/snack.obf"}});
  const leaf = obf("snack","Tea",{vocalization:message,...extraAction});
  return zipSync({
    "manifest.json":strToU8(JSON.stringify({root:"home.obf",paths:{boards:{root:"home.obf",snack:"pages/snack.obf"}}})),
    "home.obf":strToU8(JSON.stringify(root)), "pages/snack.obf":strToU8(JSON.stringify(leaf)),
    "images/preserved.bin":Uint8Array.from([0,24,39,255])
  });
}
test("Open Board archive repair preserves siblings and binary assets, including relative links", () => {
  const original = wordArchive("Coffee"), target = model(readPackage(original,"candidate.obz"));
  const reference = model(readPackage(wordArchive("Tea"),"trusted.obz"));
  const route = [[1,1],[1,1]];
  assert.deepEqual(sharedLanguages(reference.pkg,target.pkg),["en_US"]);
  assert.equal(compare(reference,target,route).status,"changed");
  const result = repairCopy(reference,target,route,[route]);
  const before=unzipSync(original), after=unzipSync(result.bytes);
  assert.deepEqual(Object.keys(before).sort(),Object.keys(after).sort());
  for(const key of Object.keys(before).filter(k=>k!=="pages/snack.obf")) assert.deepEqual(after[key],before[key]);
  assert.equal(JSON.parse(strFromU8(after["pages/snack.obf"])).buttons[0].vocalization,undefined);
  assert.equal(compare(reference,result.board,route).status,"match");
});

const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jh1sAAAAASUVORK5CYII=", "base64");
const svg = strToU8('<svg xmlns="http://www.w3.org/2000/svg" width="8" height="8"><circle cx="4" cy="4" r="4"/></svg>');
const dataURL = (type, bytes) => "data:image/" + type + ";base64," + Buffer.from(bytes).toString("base64");
function pictureArchive({ record, manifestPath, filePath = "pictures/tea.png", bytes = png, speech = "Tea" }) {
  const home = obf("home", "Tea", { image_id: 0, vocalization: speech });
  if (record) home.images = [{ id: 0, ...record }];
  return zipSync({
    "manifest.json": strToU8(JSON.stringify({root: "boards/home.obf", paths: {images: {0: manifestPath}}})),
    "boards/home.obf": strToU8(JSON.stringify(home)), [filePath]: bytes
  });
}
const pictures = options => model(readPackage(pictureArchive(options), "pictures.obz"));
const tea = board => board.pages.get(board.home).anchors[0];

test("Open Board pictures resolve by archive path, board-relative path, or manifest image ID", () => {
  for (const options of [
    {record: {path: "./pictures/tea.png"}},
    {record: {path: "../pictures/tea.png"}},
    {record: {path: "tea.png"}, filePath: "boards/tea.png"},
    {manifestPath: "./pictures/tea.png"},
    {record: {path: "missing.png"}, manifestPath: "pictures/tea.png"},
    {record: {content_type: "image/png"}, manifestPath: "symbols/0", filePath: "symbols/0"}
  ]) assert.equal(tea(pictures(options)).image, dataURL("png", png));
  const inline = dataURL("svg+xml", svg);
  assert.equal(tea(pictures({record: {data: inline}, manifestPath: "pictures/tea.png"})).image, inline);
});

test("SVG pictures survive a repaired OBZ and the scan compares the actual artwork", () => {
  const options = {record: {url: "https://example.invalid/tea"}, manifestPath: "pictures/tea.svg", filePath: "pictures/tea.svg", bytes: svg};
  const a = pictures(options), b = pictures({...options, speech: "Coffee"});
  assert.equal(tea(b).image, dataURL("svg+xml", svg));
  assert.equal(scan(a, b, reachableWords(a)).changes.length, 1);
  const changedArt = pictures({...options, bytes: strToU8(strFromU8(svg).replace('r="4"', 'r="3"'))});
  assert.equal(scan(a, changedArt, reachableWords(a)).pairs, 0);
  const repaired = repairCopy(a, b, [[1,1]], []);
  assert.deepEqual(unzipSync(repaired.bytes)[options.filePath], svg);
  assert.equal(tea(repaired.board).image, tea(a).image);
});

test("unavailable local images and remote-only images retain their text cells", () => {
  for (const options of [
    {record: {url: "https://example.invalid/tea.png"}},
    {record: {path: "/pictures/tea.png"}},
    {record: {path: "../../pictures/tea.png"}},
    {manifestPath: "missing.png"}
  ]) {
    const cell = tea(pictures(options));
    assert.equal(cell.image, "");
    assert.deepEqual(cell.speech, ["Tea"]);
  }
});

test("an alias to the same button blocks an edit that would change another protected route", () => {
  const make = message => {
    const data = obf("home","Coffee",{vocalization:message});
    data.grid={rows:1,columns:2,order:[["word","word"]]};
    return model(readPackage(strToU8(JSON.stringify(data)),"cafe.obf"));
  };
  const a=make("Coffee please"), b=make("Coffee");
  assert.throws(()=>repairCopy(a,b,[[1,1]],[[[1,1]],[[1,2]]]),/another protected route/);
  assert.deepEqual(lastMessage(trace(b,[[1,2]])),["Coffee"]);
});
test("device-only actions, unresolved links and recorded speech never become equal text", () => {
  const reference = model(readPackage(wordArchive("Tea"),"tea.obz"));
  for (const change of [{sound_id:0},{action:":home"},{load_board:{url:"https://example.invalid/missing"}}]) {
    const b = model(readPackage(wordArchive("Tea",change),"candidate.obz"));
    assert.equal(compare(reference,b,[[1,1],[1,1]]).status,"unknown");
  }
  const native = JSON.parse(new TextDecoder().decode(spanish[0].pkg.bytes));
  const home = native.grids.find(p=>p.id===native.metadata.homeGridId);
  const school = home.gridElements.find(c=>c.label?.es==="COLEGIO");
  school.actions.find(a=>a.modelName==="GridActionNavigate").toGridId = "page-outside-this-export";
  const incomplete = model(readPackage(strToU8(JSON.stringify(native)),"incomplete.grd"),"es");
  assert.equal(trace(incomplete,[[1,10]]).status,"unknown");
});
test("invalid formats and missing declared roots produce an actionable import error", () => {
  assert.throws(()=>readPackage(strToU8("this is not JSON"),"x.obf"),/readable UTF-8 JSON/);
  assert.throws(()=>readPackage(zipSync({"home.obf":strToU8("{}")}),"x.obz"),/manifest/);
});

// --- Handoff note tests ---
// Routes: hereOld is the original two-tap route that now lands on "this" in the digital layout.
// hereNew is the three-tap route to "here" on the digital layout.
const hereOld = [[2,4],[2,2]], hereNew = [[2,4],[1,2],[2,2]];

test("three-tap practice of 'here' on the English digital board produces a complete handoff note", () => {
  const [a, b] = english; // a=author (reference), b=digital (candidate)
  const note = practiceNote(b, hereNew, "Position word");
  // Header line names the word
  assert.ok(note.startsWith("Practice complete — here"), "note opens with the spoken word");
  // Caption appears
  assert.ok(note.includes("Position word"), "caption is present");
  // All three taps appear with their labels
  assert.ok(note.includes("Tap 1:"), "tap 1 is present");
  assert.ok(note.includes("Small Words"), "step-1 label appears");
  assert.ok(note.includes("Tap 2:"), "tap 2 is present");
  assert.ok(note.includes("Place Words"), "step-2 label appears");
  assert.ok(note.includes("Tap 3:"), "tap 3 is present");
  assert.ok(note.includes("here"), "step-3 word appears");
  // Row/col coordinates are recorded
  assert.ok(note.includes("Row 2, Col 4"), "first tap position is recorded");
  assert.ok(note.includes("Row 1, Col 2"), "second tap position is recorded");
  assert.ok(note.includes("Row 2, Col 2"), "third tap position is recorded");
  // No board file or filename
  assert.ok(!note.includes(".obz"), "note contains no archive filename");
  assert.ok(!note.includes(".obf"), "note contains no board filename");
  assert.ok(!note.includes("digital-layout"), "note contains no board filename");
  // Footer
  assert.ok(note.includes("No board files are included"), "footer is present");
});

test("familiar taps distinguish the printed layout’s label from the digital board’s speech", () => {
  const [a, b] = english;
  // The slide shows “here” at the familiar position. The digital board speaks “this”.
  const note = practiceNote(b, hereNew, "Position word", new Set(), { reference: a, familiarPath: hereOld });
  assert.ok(note.includes("Trusted board label: here"), "note states what the author printed");
  assert.ok(note.includes("Board being checked says: this"), "note states what the candidate board says");
  assert.ok(note.includes("Familiar taps (2 taps):"), "familiar route tap count is present");
  // The practiced route is still present
  assert.ok(note.includes("3 taps"), "practiced route is still included");
  assert.ok(!note.includes(".obz"), "no filenames in context note");
});

test("finishing practice of 'here' then switching to 'please' produces separate independent notes", () => {
  const b = english[1];
  const noteHere = practiceNote(b, hereNew, "Position word");
  const notePlease = practiceNote(b, please, "Chatting");
  // Each note names its own word
  assert.ok(noteHere.includes("here"), "here note names 'here'");
  assert.ok(notePlease.includes("please"), "please note names 'please'");
  // Notes are independent: neither bleeds into the other
  assert.ok(!noteHere.startsWith("Practice complete — please"), "here note does not start with please");
  assert.ok(!notePlease.startsWith("Practice complete — here"), "please note does not start with here");
  // please route is two taps
  assert.ok(notePlease.includes("2 taps"), "please note records 2 taps");
  // here note is three taps
  assert.ok(noteHere.includes("3 taps"), "here note records 3 taps");
  // Captions are distinct
  assert.ok(noteHere.includes("Position word"), "here note carries its caption");
  assert.ok(notePlease.includes("Chatting"), "please note carries its caption");
});

test("an explicitly kept difference is recorded in the note; no kept differences produces no mention", () => {
  const b = english[1];
  const keptKey = routeKey(hereOld);
  const withKept = practiceNote(b, hereNew, "Position word", new Set([keptKey]));
  assert.ok(withKept.includes("1 difference"), "one kept difference is mentioned");
  const withoutKept = practiceNote(b, hereNew, "Position word", new Set());
  assert.ok(!withoutKept.includes("difference"), "no mention of differences when none were kept");
});

test("an unfinished practice route that stops early throws instead of producing a note", () => {
  const b = english[1];
  // Single tap on a navigation cell: ends at a link, not a word
  assert.throws(() => practiceNote(b, [[2,4]], "Position word"), /not complete/);
});

test("two separate board sessions produce notes whose content does not overlap", () => {
  const bEn = english[1];   // digital-layout.obz, en
  const bEs = spanish[1];   // escuela-anterior.grd.json, es
  const noteEn = practiceNote(bEn, hereNew, "Position word");
  const noteEs = practiceNote(bEs, classroom, "Classroom board");
  // English note contains English labels
  assert.ok(noteEn.includes("here"), "English note contains 'here'");
  assert.ok(noteEn.includes("Small Words"), "English note contains 'Small Words'");
  // Spanish note contains Spanish labels
  assert.ok(noteEs.includes("COLEGIO"), "Spanish note contains 'COLEGIO'");
  // Spanish note outputs the changed speech (what the board says now), not 'PIZARRA'
  assert.ok(noteEs.includes("ARMARIO DE BAÑO"), "Spanish note records what the board actually says");
  // No cross-contamination
  assert.ok(!noteEn.includes("COLEGIO"), "English note has no Spanish content");
  assert.ok(!noteEs.includes("here"), "Spanish note has no English content");
  // Neither note contains the other board's filename
  assert.ok(!noteEn.includes("escuela"), "English note has no Spanish filename");
  assert.ok(!noteEs.includes("layout"), "Spanish note has no English filename");
});

// --- Route check tests ---
// Namespace access keeps a missing export from breaking the whole file.
const routeCheck = (...args) => api.routeCheck(...args);
const summary = report => report.changed.map(r => [r.word, r.path, r.candidate]);

test("route check: English pair has 18 routes, 15 match, and on, here and there change", () => {
  const [a, b] = english, report = routeCheck(a, b);
  assert.equal(report.checked, 18);
  assert.equal(report.changed.length, 3);
  assert.equal(report.deviceCheck.length, 0);
  assert.equal(report.checked - report.changed.length - report.deviceCheck.length, 15);
  assert.deepEqual(summary(report).sort(), [
    ["here", [[2,4],[2,2]], "this"],
    ["on", [[2,4],[1,2]], "Place Words"],
    ["there", [[2,4],[2,3]], "that"]
  ].sort());
  for (const route of report.changed) {
    assert.equal(route.status, "changed");
    assert.ok(route.reason.length > 0);
  }
});

test("route check: Spanish pair has 37 routes, 36 match, PIZARRA changes and AYUDA is absent", () => {
  const [a, b] = spanish, report = routeCheck(a, b);
  assert.equal(report.checked, 37);
  assert.deepEqual(summary(report), [["PIZARRA", classroom, "ARMARIO DE BAÑO"]]);
  assert.equal(report.deviceCheck.length, 0);
  assert.ok(!report.changed.some(r => r.word === "AYUDA" || r.word === "NECESITO AYUDA"));
  assert.equal(compare(a, b, help).status, "match");
});

test("route check: a board checked against itself reports nothing", () => {
  for (const board of [...english, ...spanish]) {
    const report = routeCheck(board, board);
    assert.ok(report.checked > 0);
    assert.deepEqual(report.changed, []);
    assert.deepEqual(report.deviceCheck, []);
  }
});

test("route check: routes that compare calls unknown are listed apart, never matching or changed", () => {
  const reference = model(readPackage(wordArchive("Tea"), "tea.obz"));
  const candidate = model(readPackage(wordArchive("Tea", { sound_id: 0 }), "candidate.obz"));
  const report = routeCheck(reference, candidate);
  assert.equal(report.checked, 1);
  assert.deepEqual(report.changed, []);
  assert.equal(report.deviceCheck.length, 1);
  assert.equal(report.deviceCheck[0].status, "unknown");
  assert.deepEqual(report.deviceCheck[0].path, [[1,1],[1,1]]);
  assert.equal(report.deviceCheck[0].candidate, "Device check needed");
});

// --- Route check properties ---
// A small seeded generator builds Open Board archives, so the properties run through the real reader.
function random(seed) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const vocabulary = ["go", "stop", "more", "help", "yes", "no", "eat", "drink", "play", "done", "up", "down"];
function generateSpec(seed) {
  const next = random(seed), pick = list => list[Math.floor(next() * list.length)];
  const pageCount = 1 + Math.floor(next() * 4);
  const pages = [];
  for (let p = 0; p < pageCount; p++) {
    const rows = 1 + Math.floor(next() * 3), columns = 1 + Math.floor(next() * 4), cells = [];
    for (let r = 0; r < rows; r++) for (let c = 0; c < columns; c++) {
      const roll = next();
      if (roll < 0.2) continue;
      if (roll < 0.35 && pageCount > 1) cells.push({ r, c, kind: "link", label: "to " + pick(vocabulary), target: Math.floor(next() * pageCount) });
      else {
        const label = pick(vocabulary) + " " + p + r + c;
        cells.push({ r, c, kind: "word", label, say: next() < 0.3 ? label.toUpperCase() + " please" : label });
      }
    }
    pages.push({ rows, columns, cells });
  }
  if (!pages[0].cells.some(cell => cell.r === 0 && cell.c === 0)) pages[0].cells.unshift({ r: 0, c: 0, kind: "word", label: "start", say: "start" });
  return { pages };
}
// Different button and page IDs per prefix prove the check does not depend on identifiers.
function buildBoard(spec, prefix, name) {
  const files = {}, boards = {};
  spec.pages.forEach((page, p) => {
    const buttons = [], order = Array.from({ length: page.rows }, () => Array(page.columns).fill(null));
    page.cells.forEach((cell, i) => {
      const button = { id: prefix + "b" + i, label: cell.label };
      if (cell.kind === "link") button.load_board = { id: prefix + "page" + cell.target };
      else button.vocalization = cell.say;
      if (cell.device) button.sound_id = 0;
      buttons.push(button); order[cell.r][cell.c] = button.id;
    });
    const path = "pages/" + prefix + p + ".obf";
    boards[prefix + "page" + p] = path;
    files[path] = strToU8(JSON.stringify({ format: "open-board-0.1", id: prefix + "page" + p, name: "Page " + p, locale: "en_US",
      grid: { rows: page.rows, columns: page.columns, order }, buttons }));
  });
  files["manifest.json"] = strToU8(JSON.stringify({ root: "pages/" + prefix + "0.obf", paths: { boards } }));
  return model(readPackage(zipSync(files), name + ".obz"));
}
function mutate(spec, seed) {
  const next = random(seed ^ 0x9e3779b9), copy = structuredClone(spec);
  for (const page of copy.pages) {
    for (let i = page.cells.length - 1; i >= 0; i--) {
      const cell = page.cells[i], roll = next();
      if (i === 0 && page === copy.pages[0]) continue;
      if (roll < 0.1) page.cells.splice(i, 1);
      else if (roll < 0.2 && cell.kind === "word") cell.say += " changed";
      else if (roll < 0.28 && cell.kind === "word") cell.label += " moved";
      else if (roll < 0.34 && cell.kind === "word") cell.device = true;
      else if (roll < 0.4 && cell.kind === "link") { cell.kind = "word"; cell.say = cell.label; delete cell.target; }
    }
    if (next() < 0.1) page.columns += 1;
  }
  return copy;
}
const seeds = [1, 2, 3, 5, 8, 13, 21, 34, 55, 89, 144, 233, 377, 610, 987, 1597, 2584, 4181, 6765, 10946];
const forSeeds = (property, body) => test(property, () => {
  for (const seed of seeds) {
    try { body(seed); }
    catch (error) { error.message = "seed " + seed + ": " + error.message; console.log("FAILED seed", seed); throw error; }
  }
});
const keys = list => list.map(r => routeKey(r.path));

forSeeds("P1: a generated board checked against itself has no changed routes", seed => {
  const spec = generateSpec(seed), board = buildBoard(spec, "a", "same");
  const twin = buildBoard(spec, "z", "same");
  for (const other of [board, twin]) {
    const report = routeCheck(board, other);
    assert.deepEqual(report.changed, []);
    assert.equal(report.checked, reachableWords(board).length);
  }
});

forSeeds("P2: reported routes replay as not a match and unreported routes replay as a match", seed => {
  const spec = generateSpec(seed), reference = buildBoard(spec, "a", "trusted");
  const candidate = buildBoard(mutate(spec, seed), "c", "candidate"), report = routeCheck(reference, candidate);
  const words = reachableWords(reference), reported = new Map([...report.changed, ...report.deviceCheck].map(r => [routeKey(r.path), r]));
  assert.equal(report.checked, words.length);
  assert.equal(reported.size, report.changed.length + report.deviceCheck.length, "a route is reported twice");
  for (const route of report.changed) assert.equal(compare(reference, candidate, route.path).status, "changed");
  for (const route of report.deviceCheck) assert.equal(compare(reference, candidate, route.path).status, "unknown");
  for (const { path } of words) {
    const status = compare(reference, candidate, path).status;
    if (reported.has(routeKey(path))) assert.notEqual(status, "match", routeKey(path));
    else assert.equal(status, "match", routeKey(path));
  }
});

forSeeds("P3: changing one reachable word's spoken text on the candidate reports its route", seed => {
  const spec = generateSpec(seed), reference = buildBoard(spec, "a", "trusted"), words = reachableWords(reference);
  assert.ok(words.length > 0);
  for (const target of words) {
    const edited = structuredClone(spec), page = [...reference.pages.values()].indexOf(target.page);
    edited.pages[page].cells.find(c => c.r + 1 === target.cell.row && c.c + 1 === target.cell.col).say = "edited message";
    const report = routeCheck(reference, buildBoard(edited, "c", "candidate"));
    assert.ok(keys(report.changed).includes(routeKey(target.path)), "missing " + routeKey(target.path));
  }
});
