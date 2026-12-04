import { unzipSync, zipSync, strToU8, strFromU8 } from "./vendor/fflate.mjs";

const MiB = 1024 * 1024;
const MAX_INPUT = 64 * MiB;
const decoder = new TextDecoder("utf-8", { fatal: true });
const id = value => String(value ?? "");
const basic = text => String(text ?? "").trim().normalize("NFC").toLocaleLowerCase();
const sameLocale = (a, b) => typeof a === "string" && typeof b === "string" &&
  a.toLowerCase().split(/[-_]/)[0] === b.toLowerCase().split(/[-_]/)[0];
const key = (row, col) => row + "," + col;
const plain = value => value !== null && typeof value === "object" && !Array.isArray(value);
const integer = (value, maximum) => Number.isInteger(value) && value > 0 && value <= maximum;
export const prettyMessage = parts => parts.join(" · ");
const sameSpeech = (a, b) => a.length === b.length && a.every((part, i) => part === b[i]);
export const routeKey = route => route.map(pos => pos.join(",")).join("/");

function decode(bytes, description) {
  try { return JSON.parse(decoder.decode(bytes)); }
  catch { throw new Error(description + " does not contain readable UTF-8 JSON."); }
}

function unpack(bytes, include = () => true, expanded = 0) {
  let entries = 0;
  return unzipSync(bytes, { filter(entry) {
    entries++;
    if (entries > 12000) throw new Error("This archive contains too many entries.");
    if (!include(entry.name)) return false;
    expanded += entry.originalSize;
    if (entry.originalSize > 48 * MiB || expanded > 160 * MiB) {
      throw new Error("This expanded archive exceeds the local reading limit.");
    }
    return true;
  }});
}

const absolutePath = /^(?:[a-z][\w+.-]*:|[\\/])/i;
function canonicalPath(path) {
  if (typeof path !== "string" || absolutePath.test(path)) return null;
  const parts = [];
  for (const part of path.replaceAll("\\", "/").split("/")) {
    if (part === "..") { if (!parts.length) return null; parts.pop(); }
    else if (part && part !== ".") parts.push(part);
  }
  return parts.join("/");
}
const parentOf = path => path.slice(0, Math.max(path.lastIndexOf("/"), path.lastIndexOf("\\")) + 1);

// Image paths are archive-rooted in OBZ. Some exporters use paths relative to the .obf.
function imagePaths(recordPath, boardPath, manifestPath) {
  const paths = [];
  if (typeof recordPath === "string" && recordPath && !absolutePath.test(recordPath)) {
    paths.push(canonicalPath(recordPath), canonicalPath(parentOf(boardPath) + recordPath));
  }
  paths.push(canonicalPath(manifestPath));
  return paths.filter(Boolean);
}

const imageTypes = new Map(Object.entries({
  png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", gif: "image/gif",
  webp: "image/webp", svg: "image/svg+xml"
}));
const supportedImageTypes = new Set(imageTypes.values());

function readArchiveImages(bytes, documents, manifestImages, expanded) {
  const wanted = new Map();
  for (const { path, doc } of documents) {
    const records = new Map((doc.images ?? []).map(record => [id(record.id), record]));
    for (const button of doc.buttons ?? []) {
      if (button.image_id == null) continue;
      const record = records.get(id(button.image_id));
      for (const candidate of imagePaths(record?.path, path, manifestImages?.[button.image_id])) {
        const ext = /\.([a-z]+)$/i.exec(candidate)?.[1].toLowerCase();
        const mime = imageTypes.get(ext) ?? record?.content_type;
        if (supportedImageTypes.has(mime)) wanted.set(candidate, mime);
      }
    }
  }
  const images = new Map();
  if (!wanted.size) return images;
  const entries = unpack(bytes, name => wanted.has(canonicalPath(name)), expanded);
  for (const [name, data] of Object.entries(entries)) {
    const path = canonicalPath(name);
    // SVG, like raster artwork, is used solely as an <img> source.
    images.set(path, "data:" + wanted.get(path) + ";base64," + btoa(strFromU8(data, true)));
  }
  return images;
}

function localized(value, language) {
  if (typeof value === "string") return value;
  if (!plain(value)) return "";
  const lang = Object.keys(value).find(k => k.toLowerCase() === language.toLowerCase())
    ?? Object.keys(value).find(k => sameLocale(k, language));
  return lang && typeof value[lang] === "string" ? value[lang] : "";
}

function languageList(pages) {
  const counts = new Map();
  for (const page of pages) for (const cell of page.gridElements ?? []) {
    if (plain(cell.label)) for (const [lang, word] of Object.entries(cell.label)) {
      if (typeof word === "string" && word.trim()) counts.set(lang, (counts.get(lang) ?? 0) + 1);
    }
  }
  return [...counts.keys()].sort((a, b) => counts.get(b) - counts.get(a));
}

export function readPackage(bytes, filename) {
  if (!(bytes instanceof Uint8Array)) bytes = new Uint8Array(bytes);
  if (!bytes.length || bytes.length > MAX_INPUT) throw new Error("Choose a board file between 1 byte and 64 MB.");
  if (bytes[0] === 0x50 && bytes[1] === 0x4b) {
    const entries = unpack(bytes, name => canonicalPath(name) === "manifest.json" || /\.obf$/i.test(name));
    const manifestName = Object.keys(entries).find(n => canonicalPath(n) === "manifest.json");
    if (!manifestName) throw new Error("An Open Board archive needs a root manifest.json.");
    const manifest = decode(entries[manifestName], "The manifest");
    const paths = Object.keys(entries).filter(n => /\.obf$/i.test(n));
    if (!paths.length || paths.length > 1500) throw new Error("The archive needs between 1 and 1,500 boards.");
    const documents = paths.map(path => ({ path, doc: decode(entries[path], path) }));
    const root = documents.find(d => canonicalPath(d.path) === canonicalPath(manifest.root));
    if (!root) throw new Error("The archive's starting board is missing.");
    const languages = [root.doc.locale || "und"];
    const expanded = Object.values(entries).reduce((size, data) => size + data.length, 0);
    const archiveImages = readArchiveImages(bytes, documents, manifest.paths?.images, expanded);
    return { type: "obz", filename, bytes, documents, manifest, archiveImages, rootPath: root.path, languages };
  }
  const doc = decode(bytes, "The board file");
  if (Array.isArray(doc.grids) && plain(doc.metadata)) {
    if (!doc.grids.length || doc.grids.length > 1500) throw new Error("Expected between 1 and 1,500 grids.");
    const vocab = doc.grids.filter(g => g.id !== doc.metadata.globalGridId);
    if (!vocab.length) throw new Error("This backup contains no vocabulary grids.");
    const languages = languageList(vocab);
    if (!languages.length) languages.push(doc.metadata.localeConfig?.contentLang || "und");
    return { type: "asterics", filename, bytes, doc, languages };
  }
  if (plain(doc.grid) && Array.isArray(doc.buttons)) {
    return { type: "obf", filename, bytes, documents: [{ path: "board.obf", doc }], rootPath: "board.obf", languages: [doc.locale || "und"] };
  }
  throw new Error("Choose an AsTeRICS grid backup or an Open Board .obf or .obz file.");
}

export function sharedLanguages(a, b) {
  const common = a.languages.filter(x => b.languages.some(y => sameLocale(x, y)));
  if (common.length) return common;
  if (a.languages.includes("und")) return b.languages;
  if (b.languages.includes("und")) return a.languages;
  return [];
}

function blankPage(pageId, title, rows, columns) {
  if (!integer(rows, 160) || !integer(columns, 160) || rows * columns > 6000) {
    throw new Error("A board has missing or unsupported grid dimensions.");
  }
  return { id: pageId, title: title || "Untitled board", rows, columns, cells: new Map(), anchors: [] };
}

function addCell(page, cell, width = 1, height = 1) {
  if (!integer(cell.row, page.rows) || !integer(cell.col, page.columns) ||
      !integer(width, 160) || !integer(height, 160) ||
      cell.row + height - 1 > page.rows || cell.col + width - 1 > page.columns) {
    throw new Error("A board has a button outside its declared grid.");
  }
  page.anchors.push(cell);
  for (let r = cell.row; r < cell.row + height; r++) for (let c = cell.col; c < cell.col + width; c++) {
    const k = key(r, c);
    page.cells.set(k, page.cells.has(k)
      ? { kind: "unknown", label: "Overlapping cells", row: r, col: c, speech: [], image: "", target: null }
      : cell);
  }
}

function safeImage(value) {
  return typeof value === "string" && value.length <= 3 * MiB &&
    /^data:image\/(png|jpeg|gif|webp|svg\+xml);base64,[A-Za-z0-9+/=\s]+$/.test(value) ? value : "";
}

function astericsModel(pkg, lang) {
  const pages = new Map();
  for (const g of pkg.doc.grids) {
    if (g.id === pkg.doc.metadata.globalGridId) continue;
    if (!g.id || pages.has(id(g.id)) || !Array.isArray(g.gridElements)) throw new Error("Invalid or duplicate vocabulary grid.");
    const cols = Math.max(g.minColumnCount || 0, ...g.gridElements.map(e => (e.x ?? -1) + (e.width ?? 1)));
    const page = blankPage(id(g.id), localized(g.label, lang) || Object.values(g.label ?? {})[0], g.rowCount, cols);
    for (const e of g.gridElements) {
      if (e.hidden || e.additionalProps?.hidden) continue;
      const label = localized(e.label, lang), actionList = Array.isArray(e.actions) ? e.actions : [];
      const button = { id: id(e.id), label, row: e.y + 1, col: e.x + 1, speech: [], target: null,
        kind: "word", image: safeImage(e.image?.data), imageKey: e.image?.data || e.image?.url || "",
        raw: e, width: e.width ?? 1, height: e.height ?? 1 };
      let supported = e.type === "ELEMENT_TYPE_NORMAL" && !!label;
      for (const action of actionList) {
        if (action.modelName === "GridActionSpeakCustom") {
          const text = localized(action.speakText, lang);
          if (!text) supported = false; else button.speech.push(text);
        } else if (action.modelName === "GridActionSpeak") {
          const forms = e.wordForms;
          if ((Array.isArray(forms) ? forms.length : forms && Object.keys(forms).length) ||
              (e.pronunciation && Object.keys(e.pronunciation).length) ||
              (action.speakLanguage && !sameLocale(action.speakLanguage, lang))) supported = false;
          else button.speech.push(label);
        } else if (action.modelName === "GridActionNavigate" && action.navType === "navigateToGrid" && action.toGridId && !button.target) {
          button.target = id(action.toGridId);
        } else supported = false;
      }
      button.kind = !supported ? "unknown" : button.target ? "link" : button.speech.length ? "word" : "silent";
      addCell(page, button, button.width, button.height);
    }
    pages.set(page.id, page);
  }
  const home = id(pkg.doc.metadata.homeGridId);
  if (!pages.has(home)) throw new Error("Set and export a starting vocabulary grid in the AsTeRICS board first.");
  for (const page of pages.values()) for (const cell of page.anchors) {
    if (cell.kind === "link" && !pages.has(cell.target)) cell.kind = "unknown";
  }
  return { pkg, lang, home, pages };
}

function openModel(pkg, lang) {
  const pages = new Map(), paths = new Map(), aliases = new Map();
  for (const { path, doc } of pkg.documents) {
    if (!doc.grid || !Array.isArray(doc.buttons) || !Array.isArray(doc.grid.order)) throw new Error("An Open Board page has no readable grid.");
    const pageId = id(doc.id || path);
    if (pages.has(pageId)) throw new Error("Open Board page IDs must be unique.");
    pages.set(pageId, blankPage(pageId, doc.name, doc.grid.rows, doc.grid.columns));
    paths.set(canonicalPath(path), pageId);
  }
  for (const [alias, path] of Object.entries(pkg.manifest?.paths?.boards ?? {})) {
    const pageId = paths.get(canonicalPath(path));
    if (pageId) aliases.set(alias, pageId);
  }
  for (const { path, doc } of pkg.documents) {
    const page = pages.get(id(doc.id || path));
    // A page marked printed (or exported from a PowerPoint) supplies labels and links, not speech.
    const printedPage = doc.ext_same_taps_source?.printed === true || /\.pptx$/i.test(doc.ext_same_taps_source?.source || "");
    const buttons = new Map(doc.buttons.map(b => [id(b.id), b]));
    const images = new Map((doc.images ?? []).map(img => [id(img.id), img]));
    for (const [r, row] of doc.grid.order.entries()) {
      if (!Array.isArray(row)) throw new Error("An Open Board row is unreadable.");
      for (const [c, buttonId] of row.entries()) {
        if (buttonId == null) continue;
        const raw = buttons.get(id(buttonId));
        if (!raw) throw new Error("A grid refers to a button missing from its file.");
        if (raw.hidden) continue;
        const label = typeof raw.label === "string" ? raw.label : "";
        const link = raw.load_board;
        const direct = id(link?.id);
        const target = link && (pages.has(direct) ? direct : aliases.get(direct) ??
          paths.get(canonicalPath(link.path)) ?? paths.get(canonicalPath(parentOf(path) + (link.path || ""))));
        const image = images.get(id(raw.image_id));
        const manifestImage = pkg.manifest?.paths?.images?.[raw.image_id];
        let source = safeImage(image?.data);
        if (!source && pkg.archiveImages && raw.image_id != null) {
          const candidates = imagePaths(image?.path, path, manifestImage);
          const found = candidates.find(p => pkg.archiveImages.has(p));
          source = pkg.archiveImages.get(found) || "";
        }
        const behavior = raw.action || raw.actions?.length || raw.sound_id != null || (link && !target) ||
          (doc.locale && lang !== "und" && !sameLocale(doc.locale, lang)) || typeof (raw.vocalization ?? raw.label) !== "string";
        const speech = link ? [] : [raw.vocalization ?? label].filter(s => s.length);
        const cell = { id: id(raw.id), row: r + 1, col: c + 1, label, target: target || null,
          kind: behavior ? "unknown" : link ? "link" : speech.length ? "word" : "silent",
          printedLabel: printedPage && !link && !behavior && raw.vocalization == null,
          speech, raw, image: source, imageKey: source || image?.data || image?.url || image?.path || manifestImage || "",
          width: 1, height: 1 };
        addCell(page, cell);
      }
    }
  }
  return { pkg, lang, home: paths.get(canonicalPath(pkg.rootPath)), pages };
}

export function model(pkg, language = pkg.languages[0]) {
  return pkg.type === "asterics" ? astericsModel(pkg, language) : openModel(pkg, language);
}

export function cellAt(page, pos) { return page?.cells.get(key(pos[0], pos[1])); }

export function trace(board, path) {
  let page = board.pages.get(board.home);
  const steps = [];
  for (const [index, pos] of path.entries()) {
    const cell = cellAt(page, pos);
    steps.push({ page, pos, cell });
    if (!cell) return { status: "empty", steps };
    if (cell.kind === "unknown") return { status: "unknown", steps };
    if (cell.kind !== "link") return { status: index + 1 === path.length ? cell.kind : "early", steps };
    page = board.pages.get(cell.target);
    if (!page) return { status: "unknown", steps };
  }
  return { status: "link", steps, next: page };
}

export function reachableWords(board) {
  const seen = new Set([board.home]), queue = [[board.home, []]], words = [];
  for (let i = 0; i < queue.length; i++) {
    const [pageId, prefix] = queue[i], page = board.pages.get(pageId);
    for (const cell of page.anchors) {
      if (cellAt(page, [cell.row, cell.col]) !== cell) continue;
      const path = [...prefix, [cell.row, cell.col]];
      if (cell.kind === "word") words.push({ path, cell, page });
      if (cell.kind === "link" && board.pages.has(cell.target) && !seen.has(cell.target)) {
        seen.add(cell.target); queue.push([cell.target, path]);
      }
    }
  }
  return words;
}

export function compare(reference, candidate, path) {
  const left = trace(reference, path), right = trace(candidate, path);
  const lastL = left.steps.at(-1)?.cell, lastR = right.steps.at(-1)?.cell;
  let status = "match", reason = "The same board cells reach the same words.";
  if (left.status === "unknown" || right.status === "unknown") {
    status = "unknown"; reason = "This route uses an action, language, or linked board that needs a check in the original app.";
  } else if (left.status !== "word" || right.status !== "word") {
    status = "changed"; reason = "The same sequence does not reach a spoken word on both boards.";
  } else if (!sameSpeech(lastL.speech, lastR.speech)) {
    status = "changed"; reason = basic(lastL.label) === basic(lastR.label)
      ? "The label stays the same. The configured message changes."
      : "The same cells select a different word on the board under review.";
  } else if (left.steps.some((step, i) => basic(step.cell.label) !== basic(right.steps[i]?.cell?.label))) {
    status = "changed"; reason = "The spoken word agrees, but a label along the route has changed.";
  } else if (left.steps.some((s, i) => s.page.rows !== right.steps[i].page.rows || s.page.columns !== right.steps[i].page.columns)) {
    status = "changed"; reason = "The words agree at these cells. The board dimensions changed, so their physical positions can differ.";
  } else if (reference.pkg.type === "asterics" && candidate.pkg.type === "asterics" &&
      left.steps.some((step, i) => !sameSpeech(step.cell.speech, right.steps[i].cell.speech))) {
    status = "changed"; reason = "The final word agrees. A navigation button speaks a different message along the way.";
  }
  return { left, right, status, reason, lastL, lastR };
}

export function findRoutes(words, cell) {
  if (!cell) return [];
  const matches = words.filter(w => basic(prettyMessage(w.cell.speech)) === basic(prettyMessage(cell.speech)));
  return matches.sort((a, b) => a.path.length - b.path.length);
}

export function scan(reference, candidate, words) {
  function byIdentity(board) {
    const index = new Map();
    for (const page of board.pages.values()) for (const cell of page.anchors) {
      if (cell.kind !== "word" || cell.width !== 1 || cell.height !== 1 || cell.speech.length !== 1 ||
          !cell.id || !cell.label || (board.pkg.type === "asterics" && cell.raw.actions.length !== 1)) continue;
      const k = JSON.stringify([page.title, cell.id]);
      index.set(k, index.has(k) ? null : { page, cell });
    }
    return index;
  }
  const index = byIdentity(candidate), sources = byIdentity(reference);
  const routes = new Map(words.map(w => [w.cell, w.path]));
  let pairs = 0, expanded = 0;
  const changes = [];
  for (const [k, word] of sources) {
    if (!word) continue;
    const a = word.cell, b = index.get(k)?.cell;
    if (!b ||
        a.row !== b.row || a.col !== b.col || a.label !== b.label || a.imageKey !== b.imageKey) continue;
    pairs++;
    if (a.speech[0] !== b.speech[0]) changes.push({ ...word, path: routes.get(a) ?? null });
    else if (basic(a.label) !== basic(a.speech[0])) expanded++;
  }
  return { pairs, expanded, changes };
}

// Replays the shortest route to every word reachable on the trusted board against the board to check.
export function routeCheck(reference, candidate) {
  const words = reachableWords(reference), changed = [], deviceCheck = [];
  for (const { path, cell } of words) {
    const result = compare(reference, candidate, path);
    if (result.status === "match") continue;
    const report = { path, word: prettyMessage(cell.speech) || cell.label, status: result.status,
      candidate: stepOutput(candidate, result.right.steps.at(-1)), reason: result.reason };
    (result.status === "unknown" ? deviceCheck : changed).push(report);
  }
  return { checked: words.length, changed, deviceCheck };
}

export function canRepair(result, candidate) {
  const { lastL, lastR } = result;
  if (result.left.status !== "word" || result.right.status !== "word" || !lastL || !lastR ||
      !basic(lastL.label) || basic(lastL.label) !== basic(lastR.label) ||
      lastL.speech.length !== 1 || lastR.speech.length !== 1 || lastL.speech[0] === lastR.speech[0]) return false;
  if (candidate.pkg.type !== "asterics") return true;
  const actions = lastR.raw.actions;
  return actions.length === 1 && ["GridActionSpeak", "GridActionSpeakCustom"].includes(actions[0].modelName);
}

function newTextMap(previous, locale, value) {
  if (typeof previous === "string") return value;
  const map = { ...(previous ?? {}) };
  const existingKey = Object.keys(map).find(k => k.toLowerCase() === locale.toLowerCase()) ??
    Object.keys(map).find(k => sameLocale(k, locale)) ?? locale;
  map[existingKey] = value;
  return map;
}

function applySpeech(board, path, value) {
  const item = trace(board, path).steps.at(-1).cell;
  if (board.pkg.type === "asterics") {
    const action = item.raw.actions[0];
    if (action.modelName === "GridActionSpeakCustom") {
      if (typeof action.speakText === "string" && board.pkg.languages.length > 1) {
        throw new Error("This custom message is shared across languages. Edit it in the original app.");
      }
      action.speakText = newTextMap(action.speakText, board.lang, value);
    } else {
      // Keep the original default text in every other available language.
      action.modelName = "GridActionSpeakCustom";
      action.speakText = newTextMap(item.raw.label, board.lang, value);
    }
  } else if (value === item.raw.label) {
    delete item.raw.vocalization;
  } else item.raw.vocalization = value;
}

function encodePackage(pkg, modifiedPage) {
  if (pkg.type === "asterics") return strToU8(JSON.stringify(pkg.doc));
  if (pkg.type === "obf") return strToU8(JSON.stringify(pkg.documents[0].doc));
  const entries = unpack(pkg.bytes);
  const changed = pkg.documents.find(({ path, doc }) => id(doc.id || path) === modifiedPage);
  entries[changed.path] = strToU8(JSON.stringify(changed.doc));
  return zipSync(entries, { level: 4 });
}

function outcome(board, path) {
  const result = trace(board, path);
  return JSON.stringify([result.status, result.steps.map(s => [s.cell?.label, s.cell?.kind, s.cell?.speech])]);
}

export function stepOutput(board, step) {
  const c = step?.cell;
  if (!c) return "Empty cell";
  if (c.kind === "unknown") return "Device check needed";
  if (c.speech.length) return prettyMessage(c.speech);
  if (c.kind === "link") return board.pages.get(c.target)?.title || c.label;
  return "Silent button";
}

export function practiceNote(board, path, caption, keptRouteKeys = new Set(), context = {}) {
  if (!path || path.length === 0) throw new Error("A note requires at least one practiced tap.");
  const result = trace(board, path);
  if (result.status !== "word") throw new Error("Practice is not complete: the route did not reach a spoken word.");
  const finalCell = result.steps.at(-1).cell;
  const finalWord = prettyMessage(finalCell.speech);
  const lines = [];
  lines.push("Practice complete — " + finalWord);
  if (caption) lines.push(caption);
  lines.push("");
  // If the caller supplied a familiar route and a reference board, explain what changed.
  const { reference, familiarPath } = context;
  if (reference && familiarPath && familiarPath.length > 0) {
    lines.push("Familiar taps (" + familiarPath.length + (familiarPath.length === 1 ? " tap" : " taps") + "):");
    for (const [name, source] of [["Trusted board", reference], ["Board being checked", board]]) {
      const replay = trace(source, familiarPath), last = replay.steps.at(-1);
      if (replay.status === "word") {
        lines.push("  " + name + (last.cell.printedLabel ? " label: " + last.cell.label : " says: " + prettyMessage(last.cell.speech)));
      } else {
        const prefix = replay.status === "early" ? "route ended early at " : "";
        lines.push("  " + name + ": " + prefix + stepOutput(source, last));
      }
    }
    lines.push("");
  }
  lines.push("Route practiced (" + path.length + (path.length === 1 ? " tap" : " taps") + "):");
  for (const [i, step] of result.steps.entries()) {
    const c = step.cell;
    const out = stepOutput(board, step);
    lines.push("  Tap " + (i + 1) + ": " + (c?.label || "Empty") + " — Row " + step.pos[0] + ", Col " + step.pos[1] + " → " + out);
  }
  if (keptRouteKeys.size) {
    lines.push("");
    lines.push("Explicitly kept " + keptRouteKeys.size + " difference" + (keptRouteKeys.size === 1 ? "" : "s") + " in this session.");
  }
  lines.push("");
  lines.push("Generated by Same Taps. No board files are included.");
  return lines.join("\n");
}

export function repairCopy(reference, candidate, path, protectedPaths) {
  const result = compare(reference, candidate, path);
  if (!canRepair(result, candidate)) throw new Error("This selection cannot be repaired as a single text change.");
  // Reopen a new copy, so the selected file and the current session are never mutated on a failed check.
  const pkg = readPackage(candidate.pkg.bytes, candidate.pkg.filename), editable = model(pkg, candidate.lang);
  const changedPage = result.right.steps.at(-1).page.id;
  applySpeech(editable, path, result.lastL.speech[0]);
  const bytes = encodePackage(pkg, changedPage), reopened = model(readPackage(bytes, pkg.filename), candidate.lang);
  const check = trace(reopened, path), restored = check.steps.at(-1)?.cell;
  if (check.status !== "word" || prettyMessage(restored.speech) !== prettyMessage(result.lastL.speech)) {
    throw new Error("The exported copy did not reproduce the chosen message.");
  }
  const others = protectedPaths.filter(p => routeKey(p) !== routeKey(path));
  if (others.some(p => outcome(candidate, p) !== outcome(reopened, p))) {
    throw new Error("This edit would change another protected route. The existing board is still in use.");
  }
  const extension = pkg.type === "asterics" ? ".grd" : "." + pkg.type;
  const stem = pkg.filename.replace(/\.(?:grd\.json|obz|obf|grd|json)$/i, "");
  return { bytes, board: reopened, filename: stem + "-rehearsed" + extension, protectedCount: others.length };
}
