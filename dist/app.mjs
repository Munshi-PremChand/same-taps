import { readPackage, sharedLanguages, model, cellAt, compare, trace, repairCopy,
  canRepair, scan, routeCheck, reachableWords, findRoutes, prettyMessage, routeKey,
  practiceNote } from "./boards.mjs";

const $ = selector => document.querySelector(selector);
const offlineAssets = JSON.parse(document.getElementById("offline-assets")?.textContent || "null");
async function exampleBytes(name) {
  const resource = "./examples/" + name;
  if (offlineAssets) {
    const url = offlineAssets[resource];
    if (!url) throw new Error("This example is missing from the offline edition.");
    return Uint8Array.from(atob(url.slice(url.indexOf(",") + 1)), char => char.charCodeAt(0));
  }
  const response = await fetch(resource);
  if (!response.ok) throw new Error("Could not open the example board.");
  return new Uint8Array(await response.arrayBuffer());
}
const el = (name, cls, text) => {
  const node = document.createElement(name);
  if (cls) node.className = cls;
  if (text !== undefined) node.textContent = text;
  return node;
};
function icon(name) {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("class", "icon"); svg.setAttribute("aria-hidden", "true");
  const use = document.createElementNS(svg.namespaceURI, "use");
  use.setAttribute("href", "./icons.svg#" + name); svg.append(use); return svg;
}
function button(label, style, glyph, fn) {
  const b = el("button", style); b.type = "button";
  if (glyph) b.append(icon(glyph));
  b.append(document.createTextNode(label)); b.addEventListener("click", fn); return b;
}
function external(label, href) {
  const a = el("a", "", label); a.href = offlineAssets?.[href] || href;
  if (offlineAssets?.[href]) a.download = href.split("/").at(-1);
  else { a.target = "_blank"; a.rel = "noopener noreferrer"; }
  return a;
}
const presets = {
  spanish: {
    title: "School board · Spanish", locale: "es",
    files: ["escuela-actual.grd.json", "escuela-anterior.grd.json"],
    boards: ["Updated board", "Older backup"],
    phrases: [
      { path: [[1,10],[2,7]], caption: "Classroom board" },
      { path: [[5,10],[3,3]], caption: "Help" }
    ]
  },
  english: {
    title: "Core words · English", locale: "en",
    files: ["printed-layout.obz", "digital-layout.obz"],
    boards: ["Printed layout", "Digital layout"],
    phrases: [
      { path: [[2,4],[2,2]], caption: "Position word" },
      { path: [[1,3],[2,4]], caption: "Chatting" }
    ]
  }
};
const spanishGloss = new Map([["PIZARRA","Classroom board"], ["ARMARIO DE BAÑO","Bathroom cabinet"],
  ["COLEGIO","School"], ["NECESITO AYUDA","I need help"]]);
const sessions = new Map();
let active, loadId = 0, opener, dialogVersion = 0, phase = 0;
const dialog = $("#modal"), body = $("#dialog-body");
const labels = { changed: "Changed", match: "Match", unknown: "Needs device check", kept: "Kept" };
const icons = { changed: "circle-alert", match: "circle-check", unknown: "circle-help", kept: "check-check" };
function announce(text) { $("#announcement").textContent = text; }
function setNotice(text, action) {
  const note = $("#notice"); note.replaceChildren(); note.hidden = !text;
  if (text) note.append(icon("circle-check"), el("span", "", text));
  if (action) note.append(button(action.label, "text-link", "", action.fn));
}
// Feedback on taps: short tones, a vibration where the device has one, speech of what a key says,
// a ripple from the touch point and a burst of paper when a route is learned. Sound is one switch;
// every moving effect is skipped when the person asks for reduced motion.
const calm = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;
let soundOn = true, audio;
function tone(notes, { type = "sine", gap = .09, length = .14, volume = .07 } = {}) {
  if (!soundOn) return;
  try {
    audio ??= new (window.AudioContext || window.webkitAudioContext)();
    if (audio.state === "suspended") audio.resume();
    notes.forEach((frequency, i) => {
      const at = audio.currentTime + i * gap, osc = audio.createOscillator(), gain = audio.createGain();
      osc.type = type; osc.frequency.value = frequency;
      gain.gain.setValueAtTime(.0001, at);
      gain.gain.exponentialRampToValueAtTime(volume, at + .012);
      gain.gain.exponentialRampToValueAtTime(.0001, at + length);
      osc.connect(gain); gain.connect(audio.destination); osc.start(at); osc.stop(at + length + .02);
    });
  } catch { /* Sound is optional. */ }
}
const sounds = {
  step: () => tone([440, 660], { type: "triangle", length: .09 }),
  match: () => tone([523, 659, 784], { length: .16 }),
  changed: () => tone([392, 311], { length: .2, gap: .13 }),
  miss: () => tone([196], { type: "triangle", length: .12, volume: .05 }),
  done: () => tone([523, 659, 784, 1047], { length: .2, gap: .1 })
};
function buzz(pattern) { if (soundOn) try { navigator.vibrate?.(pattern); } catch { /* Optional. */ } }
const utterances = new Set(); // Keeps each utterance alive until its end event has fired.
function hush() {
  window.speechSynthesis?.cancel(); utterances.clear();
  for (const node of document.querySelectorAll(".speaking")) node.classList.remove("speaking");
}
function markSpeaking(utterance, node, first, last) {
  utterances.add(utterance);
  if (node && first) utterance.addEventListener("start", () => node.classList.add("speaking"));
  const finished = () => { utterances.delete(utterance); if (node && last) node.classList.remove("speaking"); };
  utterance.addEventListener("end", finished); utterance.addEventListener("error", finished);
}
function localVoice(language) {
  const base = language.split(/[-_]/)[0].toLowerCase();
  return window.speechSynthesis?.getVoices().find(v => v.localService && v.lang.split(/[-_]/)[0].toLowerCase() === base);
}
// Speaks [parts, language, node] lines one after another. Unlike speak(), a missing voice is not reported:
// this runs on ordinary taps, and the written output is already on screen.
function sayInTurn(lines) {
  if (!soundOn || !window.speechSynthesis) return;
  hush();
  for (const [parts, language, node] of lines) {
    const voice = parts?.length && localVoice(language); if (!voice) continue;
    for (const [i, part] of parts.entries()) {
      const utterance = new SpeechSynthesisUtterance(part); utterance.voice = voice; utterance.lang = voice.lang;
      markSpeaking(utterance, node, i === 0, i === parts.length - 1); window.speechSynthesis.speak(utterance);
    }
  }
}
function celebrate() {
  if (calm()) return;
  const layer = el("div", "confetti"); layer.setAttribute("aria-hidden", "true");
  const colors = ["#2d7a52", "#b35c1a", "#1a1a2e", "#d9a441", "#3d7ea6"];
  for (let i = 0; i < 30; i++) {
    const bit = document.createElement("i"), angle = (i / 30) * Math.PI * 2 + Math.random() * .5, reach = 80 + Math.random() * 150;
    bit.style.cssText = "--x:" + Math.round(Math.cos(angle) * reach) + "px;--y:" + Math.round(Math.sin(angle) * reach + 90) + "px;--r:" +
      Math.round(Math.random() * 540 - 270) + "deg;background:" + colors[i % colors.length] + ";animation-delay:" + Math.round(Math.random() * 90) + "ms";
    layer.append(bit);
  }
  (dialog.open ? dialog : document.body).append(layer);
  setTimeout(() => layer.remove(), 1600);
}
document.addEventListener("pointerdown", event => {
  const target = event.target.closest?.(".practice-key:enabled, .board-cell:enabled, .button:not(:disabled), .phrase-item, .list-row:not(:disabled)");
  if (!target || calm()) return;
  const box = target.getBoundingClientRect(), size = Math.max(box.width, box.height) * 2;
  const ink = el("span", "ripple"); ink.setAttribute("aria-hidden", "true");
  ink.style.cssText = "width:" + size + "px;height:" + size + "px;left:" + (event.clientX - box.left - size / 2) + "px;top:" + (event.clientY - box.top - size / 2) + "px";
  target.append(ink); setTimeout(() => ink.remove(), 600);
});
const soundToggle = $("#sound-toggle");
if (soundToggle) {
  soundToggle.prepend(icon("volume-2"));
  soundToggle.addEventListener("click", () => {
    soundOn = !soundOn; soundToggle.dataset.on = String(soundOn);
    soundToggle.querySelector("span").textContent = soundOn ? "Sound on" : "Sound off";
    if (soundOn) sounds.step(); else hush();
    announce(soundOn ? "Sounds and speech on taps are on." : "Sounds and speech on taps are off.");
  });
}
function showDialog(title, kicker = "", wide = false) {
  if (!dialog.open) { opener = document.activeElement; dialog.showModal(); }
  dialogVersion++;
  dialog.classList.toggle("wide", wide);
  $("#dialog-title").textContent = title; $("#dialog-kicker").textContent = kicker;
  body.replaceChildren(); dialog.scrollTop = 0;
  $("#dialog-title").focus({ preventScroll: true });
  return body;
}
function closeDialog() { if (dialog.open) dialog.close(); }
dialog.addEventListener("close", () => {
  dialogVersion++;
  if (opener?.isConnected) opener.focus();
  else if (phrase()) $("#add-word").focus();
  else $("#empty-work button")?.focus();
});
$("#close-dialog").addEventListener("click", closeDialog);
dialog.addEventListener("click", e => { if (e.target === dialog) {
  const r = dialog.getBoundingClientRect();
  if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) closeDialog();
}});
function paragraph(text, cls = "dialog-intro") { return el("p", cls, text); }
function detailBox(title, value) { const n = el("div", "detail-box"); n.append(el("small", "", title), el("strong", "", value)); return n; }
function foot(...nodes) { const f = el("div", "dialog-foot"); f.append(...nodes); return f; }
function newSession(key, reference, candidate, names, phrases) {
  const s = { key, reference, candidate, names: [...names], phrases: phrases.map(p => ({ ...p })), selected: 0, kept: new Set(), lastExport: null, practiceNotes: new Map() };
  s.words = reachableWords(reference); refreshCandidate(s); return s;
}
function refreshCandidate(s) {
  s.candidateWords = reachableWords(s.candidate);
  s.scan = scan(s.reference, s.candidate, s.words);
  s.routes = routeCheck(s.reference, s.candidate);
}
const routeSummary = s => s.routes.changed.length + " of " + s.routes.checked + " familiar routes changed" +
  (s.routes.deviceCheck.length ? ". " + s.routes.deviceCheck.length + " need a device check" : "") + ".";
const tapsText = path => path.map(([r, c], i) => (i ? "row " : "Row ") + r + ", column " + c).join(", then ");
async function choosePair(key) {
  const stamp = ++loadId; setNotice(""); phase = 0;
  window.speechSynthesis?.cancel();
  $("#work-grid").hidden = true; $("#loading").hidden = false; $("#loading").textContent = "Opening boards…";
  try {
    let s = sessions.get(key);
    if (!s) {
      const config = presets[key];
      if (!config) throw new Error("Load two files to open a personal board pair.");
      const files = await Promise.all(config.files.map(async name => model(readPackage(await exampleBytes(name), name), config.locale)));
      s = newSession(key, files[0], files[1], config.boards, config.phrases); sessions.set(key, s);
    }
    if (stamp !== loadId) return;
    active = s; $("#dataset").value = key; $("#loading").hidden = true; $("#work-grid").hidden = false;
    render(); announce(routeSummary(s));
  } catch (error) {
    if (stamp !== loadId) return;
    $("#loading").replaceChildren(document.createTextNode(error.message + " "),
      button("Retry", "text-link", "rotate-ccw", () => choosePair(key)));
  }
}
const phrase = () => active?.phrases[active.selected];
function statusNode(status) {
  const node = el("span", "status-icon " + status); node.append(icon(icons[status]));
  node.setAttribute("role", "img");
  node.setAttribute("aria-label", labels[status]); return node;
}
function displayStatus(item, result) { return active.kept.has(routeKey(item.path)) && result.status === "changed" ? "kept" : result.status; }
function choosePhrase(index) {
  active.selected = index; phase = 0; window.speechSynthesis?.cancel(); setNotice(""); render();
}
function addPhrase(path, caption) {
  const k = routeKey(path); let i = active.phrases.findIndex(p => routeKey(p.path) === k);
  if (i < 0) {
    const r = trace(active.reference, path); if (r.status !== "word") throw new Error("Choose a reachable reference word.");
    active.phrases.push({ path, caption: caption || r.steps.at(-1).page.title }); i = active.phrases.length - 1;
  }
  closeDialog(); choosePhrase(i); announce("Phrase selected.");
}
function renderRail() {
  const list = $("#phrase-list");
  const restoreFocus = list.contains(document.activeElement);
  list.replaceChildren();
  $("#phrase-count").textContent = active.phrases.length;
  active.phrases.forEach((item, i) => {
    const result = compare(active.reference, active.candidate, item.path), cell = result.lastL;
    const row = el("button", "phrase-item"); row.type = "button"; row.setAttribute("aria-current", String(i === active.selected));
    const thumb = el("span", "phrase-thumb");
    if (cell?.image) { const img = el("img"); img.src = cell.image; img.alt = ""; thumb.append(img); }
    else thumb.append(icon("audio-lines"));
    const info = el("span", "phrase-info"); info.append(el("strong", "", cell?.label || "Untitled phrase"), el("small", "", item.caption));
    row.append(thumb, info, statusNode(displayStatus(item, result))); row.addEventListener("click", () => choosePhrase(i)); list.append(row);
  });
  if (restoreFocus) list.querySelector('[aria-current="true"]')?.focus({ preventScroll: true });
  $("#scan-routes").textContent = active.routes.changed.length.toLocaleString() + " of " + active.routes.checked.toLocaleString();
  $("#scan-total").textContent = active.scan.pairs.toLocaleString();
  $("#scan-changes").textContent = active.scan.changes.length.toLocaleString();
  $("#scan-stable").textContent = active.scan.expanded.toLocaleString();
}
function pathView(path, board, selectedStep = -1) {
  const wrap = el("ol", "tap-strip");
  wrap.setAttribute("role", "list");
  const steps = trace(board, path).steps;
  steps.forEach(({ cell, page, pos }, i) => {
    const step = el("li", "step");
    if (i) step.append(icon("chevron-right"));
    if (i === selectedStep) step.setAttribute("aria-current", "step");
    const tile = el("span", "tap-tile");
    const map = el("span", "tap-map");
    map.setAttribute("aria-hidden", "true");
    map.style.setProperty("--rows", page.rows);
    map.style.setProperty("--cols", page.columns);
    map.style.setProperty("--row", pos[0]);
    map.style.setProperty("--col", pos[1]);
    const copy = el("span", "step-copy");
    const name = el("span", "step-word", cell?.label || "Empty");
    name.lang = board.lang;
    copy.append(name, el("span", "step-loc", "Row " + pos[0] + " · Col " + pos[1]));
    tile.append(map, copy);
    step.append(tile);
    wrap.append(step);
  }); return wrap;
}
const outputDescription = (board, step) => {
  const c = step?.cell;
  if (!c) return { words: "Empty cell", note: "No button at this location" };
  if (c.kind === "unknown") return { words: "Device check needed", note: "Unsupported action" };
  if (c.printedLabel && c.kind === "word") return { words: c.label, note: "Printed cell label", readLabel: true };
  if (c.speech.length) return { words: prettyMessage(c.speech), note: c.kind === "link" ? "Speaks and opens a board" : "Spoken message", speak: c.speech };
  if (c.kind === "link") return { words: board.pages.get(c.target)?.title || c.label, note: "Opens a board" };
  return { words: "Silent button", note: "No speech action" };
};
function speak(parts, language, node) {
  const synth = window.speechSynthesis;
  const voices = synth?.getVoices().filter(v => v.localService && v.lang.split(/[-_]/)[0].toLowerCase() === language.split(/[-_]/)[0].toLowerCase());
  if (!voices?.length) {
    const msg = "A local voice for this language is unavailable in this browser. The written output is shown.";
    if (dialog.open) { body.querySelector(".voice-note")?.remove(); body.append(paragraph(msg, "dialog-note voice-note")); }
    else setNotice(msg);
    announce(msg); return;
  }
  hush();
  for (const [i, part] of parts.entries()) {
    const utterance = new SpeechSynthesisUtterance(part); utterance.voice = voices[0]; utterance.lang = voices[0].lang;
    markSpeaking(utterance, node, i === 0, i === parts.length - 1); synth.speak(utterance);
  }
}
function outputAt(side, result, index) {
  const isLeft = side === "left", board = isLeft ? active.reference : active.candidate;
  const step = result[side].steps[index];
  if (!step) return { words: "Route stopped", note: "An earlier tap ended this route" };
  return outputDescription(board, step);
}
function outputCard(side, result, index, status, out) {
  const isLeft = side === "left", board = isLeft ? active.reference : active.candidate;
  const step = result[side].steps[index];
  const card = el("section", isLeft ? "output-card" : "output-card " + status);
  const meta = el("div", "output-meta");
  meta.append(el("h4", "output-type", isLeft ? "Trusted board" : "Board to check"),
    el("span", "board-name", active.names[isLeft ? 0 : 1]));
  const text = el("p", "output-words", out.words);
  if (step?.cell && (out.speak || out.readLabel || step.cell.kind === "link")) text.lang = board.lang;
  const message = el("div", "message-block"), group = el("div", "message-text");
  if (step?.cell?.image) {
    const tile = el("span", "output-symbol"), img = el("img", "symbol-image"); img.src = step.cell.image;
    img.alt = "Symbol labeled " + step.cell.label; tile.append(img); message.append(tile);
  }
  group.append(el("small", "output-kind", out.note), text);
  const gloss = active.key === "spanish" && out.speak ? spanishGloss.get(out.words) : "";
  if (gloss) { const translation = el("span","translation",gloss); translation.lang = "en"; group.append(translation); }
  message.append(group);
  card.append(meta, message);
  if (out.speak || out.readLabel) {
    const listen = button("", "listen", "volume-2", () => speak(out.speak || [out.words], board.lang, card));
    listen.title = "Read " + (isLeft ? "trusted" : "candidate") + " output aloud";
    if (out.readLabel) listen.title = "Read printed label aloud";
    listen.setAttribute("aria-label", listen.title);
    card.append(listen);
  }
  return card;
}
function playNextTap() {
  const steps = phrase().path.length;
  const replay = phase >= steps;
  phase = phase < steps ? phase + 1 : 0;
  render();
  announce($("#player-feedback").innerText);
  if (replay) hush(); else tapFeedback(phase === steps);
}
// What the person hears after a practice tap: the key that was pressed, then, on the last tap,
// the trusted board followed by the board to check, each lighting up as it speaks.
function tapFeedback(complete) {
  const result = compare(active.reference, active.candidate, phrase().path), last = phase - 1;
  const lines = side => { const out = outputAt(side, result, last); return out.speak || (out.readLabel ? [out.words] : null); };
  buzz(12);
  if (!complete) { sounds.step(); sayInTurn([[result.left.steps[last]?.cell?.speech, active.reference.lang]]); return; }
  (result.status === "match" ? sounds.match : sounds.changed)();
  const cards = document.querySelectorAll("#player-feedback .player-outcome");
  sayInTurn([[lines("left"), active.reference.lang, cards[0]], [lines("right"), active.candidate.lang, cards[1]]]);
}

function renderPlayer(result, leftOutput, rightOutput) {
  const steps = result.left.steps, total = steps.length;
  const complete = phase === total;
  const pair = active.key === "custom" ? "Your board pair" : languageName(active.reference.lang) + " example";
  $("#player-title").textContent = pair;
  $("#player-progress").textContent = phase + " of " + total + (total === 1 ? " tap" : " taps");
  const pct = total ? Math.round((phase / total) * 100) : 0;
  const bar = $("#player-progress-bar");
  bar.style.width = pct + "%";
  if (phase === 0) delete bar.dataset.complete;
  const primary = $("#rehearse");
  const next = steps[phase]?.cell;
  primary.replaceChildren(icon(complete ? "rotate-ccw" : "hand"),
    document.createTextNode(complete ? "Replay sequence" : "Tap " + next.label));
  primary.onclick = playNextTap;
  primary.className = complete ? "button secondary" : "button primary";
  const resultsLink = $("#see-results");
  resultsLink.className = complete ? "button primary" : "button secondary";
  resultsLink.textContent = complete ? "Review comparison" : "View results";
  const tray = $("#practice-keys"), restoreFocus = tray.contains(document.activeElement);
  tray.replaceChildren();
  tray.hidden = complete;
  // Keep the current tap in view on longer routes without shrinking the tap targets.
  const start = Math.min(phase, Math.max(0, total - 2));
  for (const [offset, step] of steps.slice(start, start + 2).entries()) {
    const index = start + offset, cell = step.cell;
    const key = el("button", "practice-key");
    key.type = "button";
    key.disabled = index !== phase;
    key.setAttribute("aria-label", "Practice tap " + (index + 1) + " of " + total + ", " + cell.label);
    key.dataset.state = index < phase ? "done" : index === phase ? "next" : "waiting";
    const number = el("span", "key-number", String(index + 1));
    const art = el("span", "key-art");
    if (cell.image) {
      const img = el("img"); img.src = cell.image; img.alt = ""; art.append(img);
    } else art.append(icon(cell.kind === "link" ? "folders" : "audio-lines"));
    const label = el("strong", "key-label", cell.label); label.lang = active.reference.lang;
    const gloss = active.key === "spanish" && spanishGloss.get(cell.label);
    key.append(number, art, label, el("small", "", gloss || "Row " + step.pos[0] + " · Col " + step.pos[1]));
    if (index === phase) {
      const handIcon = icon("hand"); handIcon.classList.add("hand-anim"); key.append(handIcon);
    }
    if (index < phase) {
      const doneIcon = icon("check"); doneIcon.style.color = "#2d7a52"; key.append(doneIcon);
    }
    key.onclick = playNextTap;
    tray.append(key);
  }
  const feedback = $("#player-feedback");
  feedback.classList.toggle("show-outcomes", complete);
  if (!phase) {
    const target = result.lastL.label, first = steps[0].cell.label;
    const name = active.key === "spanish" ? spanishGloss.get(target) || target : target;
    feedback.textContent = "Try to reach “" + name + "”. Start with " + first + ".";
  } else if (!complete) {
    feedback.textContent = "Opened " + steps[phase].page.title + " on the trusted board. Next, tap " + next.label + ".";
  } else {
    feedback.replaceChildren();
    const compResult = compare(active.reference, active.candidate, phrase().path);
    bar.dataset.complete = compResult.status;
    for (const [description, source, lang, isCandidate] of [
      [leftOutput, "Trusted board", active.reference.lang, false],
      [rightOutput, "Board to check", active.candidate.lang, true]
    ]) {
      const outcome = el("span", "player-outcome");
      if (!isCandidate) {
        outcome.classList.add("outcome-trusted");
      } else {
        outcome.classList.add(compResult.status === "match" ? "outcome-match" : "outcome-changed");
      }
      const gloss = active.key === "spanish" && spanishGloss.get(description.words);
      const words = el("strong", "", description.words);
      if (description.speak || description.readLabel) words.lang = lang;
      outcome.append(el("span", "outcome-source", source), words);
      if (gloss) outcome.append(el("span", "outcome-gloss", gloss));
      feedback.append(outcome);
    }
  }
  if (restoreFocus) (tray.querySelector("button:enabled") || $("#see-results")).focus({preventScroll:true});
}

function render() {
  renderRail();
  const item = phrase(), detail = $("#phrase-detail");
  let empty = document.getElementById("empty-work");
  $(".studio").hidden = !item;
  $(".words-panel").hidden = !item;
  if (!item) {
    detail.hidden = true;
    if (!empty) { empty = el("section", "rehearsal empty-detail"); empty.id = "empty-work"; detail.after(empty); }
    empty.replaceChildren(el("h1", "", "Choose your first phrase"), paragraph("Search the trusted board or record the cells you usually select."));
    empty.append(button("Choose a phrase", "button primary", "plus", showAdd)); return;
  }
  if (empty) empty.remove(); detail.hidden = false;
  const result = compare(active.reference, active.candidate, item.path), status = displayStatus(item, result);
  $("#phrase-title").textContent = result.lastL?.label || "Untitled phrase";
  $("#phrase-title").lang = active.reference.lang;
  $("#phrase-caption").textContent = item.caption;
  const badge = $("#status-badge"); badge.className = "status " + status; badge.replaceChildren(icon(icons[status]), document.createTextNode(labels[status]));
  $("#tap-count").textContent = item.path.length + (item.path.length === 1 ? " tap" : " taps");
  $("#tap-strip").replaceChildren(...pathView(item.path, active.reference, phase - 1).children);
  $("#output-mode").textContent = phase ? "Tap " + phase + " of " + item.path.length : "Final selection preview";
  const i = phase ? phase - 1 : item.path.length - 1;
  const leftOutput = outputAt("left", result, i), rightOutput = outputAt("right", result, i);
  $("#outputs").replaceChildren(outputCard("left", result, i, "match", leftOutput),
    outputCard("right", result, i, phase && phase < item.path.length ? "unknown" : result.status, rightOutput));
  $("#reason").textContent = phase && phase < item.path.length
    ? "You’re partway through the route. The decision applies to the whole phrase."
    : result.reason;
  renderPlayer(result, leftOutput, rightOutput);
  const second = $("#second-action");
  second.replaceChildren(icon(status === "changed" ? "settings-2" : "list-checks"),
    document.createTextNode(status === "changed" ? "Review change" : "Phrase details"));
  second.onclick = showDecision;
  const noteKey = routeKey(item.path);
  const noteBtn = $("#save-note-btn");
  noteBtn.hidden = !active.practiceNotes.has(noteKey);
  noteBtn.onclick = () => showHandoffNote(noteKey);
}

function showAdd() {
  if (!active) return;
  showDialog("Add a protected phrase", "Trusted board");
  body.append(paragraph("Choose a word you rely on, or record the exact cells you use to reach it."));
  const search = el("input", "searchbox"); search.type = "search"; search.placeholder = "Find a word on the trusted board"; search.setAttribute("aria-label", "Find a word");
  const list = el("div", "list-scroll");
  function fill() {
    list.replaceChildren();
    const term = search.value.trim().toLocaleLowerCase();
    const found = active.words.filter(w => [w.cell.label, ...w.cell.speech].some(t => t.toLocaleLowerCase().includes(term)));
    if (!found.length) list.append(paragraph("No matching spoken words on reachable pages.", "dialog-note"));
    for (const word of found.slice(0,50)) {
      const row = el("button", "list-row"), description = el("span");
      description.append(el("strong", "", word.cell.label), el("small", "", word.page.title + " · " + word.path.length + (word.path.length === 1 ? " tap" : " taps")));
      row.append(description, icon("plus")); row.onclick = () => addPhrase(word.path); list.append(row);
    }
    if (found.length > 50) list.append(paragraph("Showing 50 of " + found.length + " results. Type more letters to narrow the list.", "dialog-note"));
  }
  search.oninput = fill; fill(); body.append(search, list, foot(button("Record my taps", "button secondary", "hand", () => showRecorder([]))));
  search.focus();
}
function showRecorder(path, rehearse = false) {
  const board = active.reference, result = trace(board, path);
  showDialog(rehearse ? "Rehearse on the grid" : "Record familiar taps", "Trusted board", true);
  if (path.length) body.append(pathView(path, board));
  if (rehearse && path.length) {
    const feedback = el("div", "choice-grid"), checked = trace(active.candidate, path);
    const outcome = checked.steps.length === path.length ? outputDescription(active.candidate, checked.steps.at(-1)).words : "Route stopped";
    feedback.append(detailBox("Trusted board", outputDescription(board, result.steps.at(-1)).words),
      detailBox("Same cells on the board to check", outcome)); body.append(feedback);
  }
  if (result.status === "word") {
    const word = result.steps.at(-1).cell;
    if (!rehearse) body.append(detailBox("Selected speech", prettyMessage(word.speech)));
    const already = active.phrases.some(p => routeKey(p.path) === routeKey(path));
    body.append(foot(button("Undo tap", "button secondary", "undo-2", () => showRecorder(path.slice(0,-1),rehearse)),
      button(already ? "Finish rehearsal" : "Protect this route", "button primary", "check", () => addPhrase(path)))); return;
  }
  if (result.status !== "link" || !result.next) {
    body.append(paragraph("This location needs a check in the original app."),
      button("Undo tap", "button secondary", "undo-2", () => showRecorder(path.slice(0,-1),rehearse))); return;
  }
  const page = result.next;
  const bar = el("div", "board-tools"); bar.append(el("strong", "", page.title));
  if (path.length) bar.append(button("Undo tap", "button secondary", "undo-2", () => showRecorder(path.slice(0,-1),rehearse)));
  const planned = rehearse && phrase()?.path;
  const onPath = planned && planned.length > path.length && routeKey(planned.slice(0,path.length)) === routeKey(path);
  const next = onPath ? cellAt(page, planned[path.length]) : null;
  body.append(bar, paragraph(next ? "The next familiar selection is " + next.label + ". You can also try another cell." :
    "Select the cells you usually use. Arrow keys move between available cells.", "dialog-note"));
  const field = spatialGrid(page, next, pos => {
    if (path.length >= 40) { announce("The route limit is 40 selections."); return; }
    showRecorder([...path, pos],rehearse);
  });
  body.append(field);
  if (path.length || rehearse) (field.querySelector(".planned:enabled") || field.querySelector("button:enabled"))?.focus();
}

function spatialGrid(page, next, select) {
  const scroll = el("div", "board-scroll"), grid = el("div", "board-grid");
  grid.style.setProperty("--cols", page.columns);
  // Boards wider than six columns keep cells large enough for a whole word and scroll sideways instead.
  if (page.columns > 6) grid.classList.add("wide-board");
  grid.setAttribute("role", "group"); grid.setAttribute("aria-label", page.title);
  const interactive = new Map();
  for (let row = 1; row <= page.rows; row++) for (let col = 1; col <= page.columns; col++) {
    const pos = [row, col], cell = cellAt(page, pos), usable = cell && ["link","word"].includes(cell.kind);
    const b = el("button", "board-cell" + (cell && next === cell ? " planned" : "")); b.type = "button"; b.disabled = !usable;
    if (cell && cell === next) b.setAttribute("aria-current", "step");
    if (cell?.image) { const img = el("img"); img.src = cell.image; img.alt = ""; b.append(img); }
    b.append(document.createTextNode(cell?.label || ""));
    b.setAttribute("aria-label", "Row " + row + ", column " + col + (cell ? ", " + cell.label : ", empty"));
    if (cell?.kind === "link") b.append(" ", icon("corner-down-right"));
    if (usable) {
      interactive.set(pos.join(","), b);
      b.onclick = () => select(pos, cell, b);
      b.onkeydown = e => {
        const delta = { ArrowLeft: [0,-1], ArrowRight: [0,1], ArrowUp: [-1,0], ArrowDown: [1,0] }[e.key];
        if (!delta) return;
        e.preventDefault(); let [r,c] = pos;
        while (true) {
          r += delta[0]; c += delta[1];
          if (r < 1 || r > page.rows || c < 1 || c > page.columns) return;
          const target = interactive.get([r,c].join(",")); if (target) { target.focus(); return; }
        }
      };
    }
    grid.append(b);
  }
  scroll.append(grid); return scroll;
}

function download(data) {
  const blob = new Blob([data.bytes], { type: data.filename.endsWith(".obz") ? "application/zip" : "application/json" });
  const uri = URL.createObjectURL(blob), link = el("a"); link.href = uri; link.download = data.filename;
  document.body.append(link); link.click(); link.remove(); setTimeout(() => URL.revokeObjectURL(uri), 30000);
}
function showDecision() {
  const item = phrase(), result = compare(active.reference, active.candidate, item.path);
  showDialog("Review " + result.lastL.label, "Phrase decision");
  body.append(paragraph(result.reason));
  const cards = el("div", "choice-grid");
  cards.append(detailBox("Trusted board", outputDescription(active.reference, result.left.steps.at(-1)).words),
    detailBox("Board to check", outputDescription(active.candidate, result.right.steps.at(-1)).words)); body.append(cards);
  if (canRepair(result, active.candidate)) {
    body.append(paragraph("Apply the trusted message to this button in a separate copy. Same Taps will reopen the copy and recheck every other protected route.", "dialog-note"));
    const control = button("Verify and download repair", "button primary", "download", () => {
      try {
        const out = repairCopy(active.reference, active.candidate, item.path, active.phrases.map(p => p.path));
        active.candidate = out.board; active.names[1] = out.filename; active.lastExport = out; active.kept.delete(routeKey(item.path));
        refreshCandidate(active); phase = 0; download(out); closeDialog(); render(); announce(routeSummary(active));
        setNotice("Verified copy downloaded. " + out.protectedCount + " other protected " + (out.protectedCount === 1 ? "route was" : "routes were") + " rechecked.",
          { label: "Download again", fn: () => download(out) });
        sounds.done(); celebrate();
      } catch (e) { body.append(paragraph(e.message, "dialog-error")); }
    });
    body.append(control);
  } else if (result.status === "changed") {
    const alternatives = findRoutes(active.candidateWords, result.lastL).filter(w => routeKey(w.path) !== routeKey(item.path));
    if (alternatives.length) {
      const best = alternatives[0];
      body.append(el("h3", "", "A route to the original word"), pathView(best.path, active.candidate),
        button("Practice this route", "button primary", "hand", () => showPractice(best, 0)));
    } else body.append(paragraph("No supported alternate route to the original spoken message was found in this file.", "dialog-note"));
  }
  const actions = [];
  if (result.status === "changed") {
    const kept = active.kept.has(routeKey(item.path));
    actions.push(button(kept ? "Reopen decision" : "Keep this difference", "button secondary", kept ? "undo-2" : "check", () => {
      if (kept) active.kept.delete(routeKey(item.path)); else active.kept.add(routeKey(item.path));
      closeDialog(); render(); setNotice(kept ? "Phrase reopened for review." : "Difference marked as intentional for this session.");
    }));
  }
  actions.push(button("Remove from list", "button quiet", "trash-2", () => {
    active.kept.delete(routeKey(item.path)); active.phrases.splice(active.selected,1); active.selected = Math.max(0,active.selected - 1);
    phase = 0; closeDialog(); render(); announce("Phrase removed from this rehearsal.");
  }));
  body.append(foot(...actions));
}
function practiceTap(cell) {
  buzz(12); sounds.step();
  if (cell.speech?.length) sayInTurn([[cell.speech, active.candidate.lang]]);
}
function showPractice(word, count, spatial = false) {
  showDialog("Practice the new route", "Board to check", spatial);
  body.append(pathView(word.path, active.candidate, count - 1));
  const steps = trace(active.candidate, word.path).steps;
  if (count) body.append(detailBox("Selection " + count, outputDescription(active.candidate, steps[count - 1]).words));
  if (count < word.path.length) {
    const next = steps[count];
    if (spatial) {
      const instruction = paragraph("Find " + next.cell.label + " at row " + next.pos[0] + ", column " + next.pos[1] + ".", "dialog-note");
      instruction.setAttribute("aria-live","polite"); body.append(el("h3","",next.page.title),instruction);
      const field = spatialGrid(next.page, next.cell, (pos,cell,pressed) => {
        if (pos[0] === next.pos[0] && pos[1] === next.pos[1]) { practiceTap(next.cell); showPractice(word,count + 1,true); }
        else {
          instruction.textContent = "That cell selects " + cell.label + ". Find " + next.cell.label + " at row " + next.pos[0] + ", column " + next.pos[1] + ".";
          sounds.miss(); buzz([8, 40, 8]);
          if (pressed && !calm()) { pressed.classList.remove("nope"); void pressed.offsetWidth; pressed.classList.add("nope"); }
        }
      });
      body.append(field);
      if (field.scrollWidth > field.clientWidth + 4) field.before(paragraph(next.page.columns + " columns. Scroll sideways to see them all.", "dialog-note grid-hint"));
      field.querySelector(".planned:enabled")?.focus();
    } else body.append(button("Tap " + next.cell.label, "button primary", "hand", () => { practiceTap(next.cell); showPractice(word, count + 1); }));
    body.append(foot(button(spatial ? "Use step controls" : "Practice on grid", "button secondary", "grid-2x2", () => showPractice(word,count,!spatial))));
  } else {
    if (count) {
      const banner = el("p", "success-banner"); banner.setAttribute("role", "status");
      banner.append(icon("circle-check"), el("span", "", "You reached " + word.cell.label + " in " + count + (count === 1 ? " tap." : " taps.")));
      body.prepend(banner); setTimeout(sounds.done, 200); celebrate();
    }
    function savePractice() {
      const item = phrase(), key = routeKey(item.path);
      active.practiceNotes.set(key, practiceNote(active.candidate, word.path, item.caption,
        active.kept, { reference: active.reference, familiarPath: item.path }));
      render();
      return key;
    }
    body.append(foot(
      button("Read aloud", "button secondary", "volume-2", () => speak(word.cell.speech, active.candidate.lang)),
      button("Save handoff note", "button secondary", "file-check-2", () => showHandoffNote(savePractice())),
      button("Finish practice", "button primary", "check", () => {
        const key = savePractice();
        closeDialog();
        setNotice("Rehearsed the new route to " + word.cell.label + ".",
          { label: "Save handoff note", fn: () => showHandoffNote(key) });
      })
    ));
  }
}

function showHandoffNote(noteKey) {
  const noteText = active.practiceNotes.get(noteKey);
  if (!noteText) {
    showDialog("Handoff note", "Practice summary");
    body.append(paragraph("No completed practice note found for this route.", "dialog-error"));
    return;
  }
  showDialog("Handoff note", "Practice summary");
  body.append(paragraph("This note records what was practiced on the board to check. Review it, then copy or download it. No board files are included."));
  const preview = el("textarea", "note-preview");
  preview.readOnly = true;
  preview.value = noteText;
  preview.setAttribute("aria-label", "Handoff note preview");
  preview.setAttribute("rows", "12");
  body.append(preview);
  const status = paragraph("", "dialog-note"); status.setAttribute("role", "status");
  const copyBtn = button("Copy to clipboard", "button secondary", "", async () => {
    try {
      await navigator.clipboard.writeText(noteText);
      copyBtn.replaceChildren(icon("check"), document.createTextNode("Copied"));
      status.textContent = "Handoff note copied to clipboard.";
    } catch {
      status.textContent = "Clipboard is unavailable. Select and copy the text above, or download the note.";
    }
  });
  const dl = button("Download note", "button primary", "download", () => {
    const blob = new Blob([noteText], { type: "text/plain" });
    const uri = URL.createObjectURL(blob);
    const link = el("a");
    link.href = uri;
    link.download = "practice-note.txt";
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(uri), 30000);
    status.textContent = "Handoff note downloaded.";
  });
  body.append(foot(copyBtn, dl), status);
  preview.focus();
}

function showScan() {
  if (!active) return;
  const { pairs, changes, expanded } = active.scan;
  showDialog("Board scan", "Comparison details");
  body.append(paragraph("The scan pairs ordinary speech buttons with the same page name, button ID, position, label, and available picture identity. Rehearsing a route also works across different IDs."));
  body.append(detailBox("Comparable buttons", pairs.toLocaleString()), detailBox("Changed spoken messages", String(changes.length)));
  const list = el("div", "list-scroll");
  for (const word of changes) {
    const row = el("button","list-row"); row.disabled = !word.path; const desc = el("span");
    desc.append(el("strong","",word.cell.label),el("small","",word.page.title + (word.path ? " · Inspect route" : " · No supported route from home")));
    row.append(desc, icon("chevron-right")); row.onclick = () => addPhrase(word.path); list.append(row);
  }
  if (changes.length) body.append(list);
  body.append(detailBox("Stable custom messages different from their labels", String(expanded)),
    paragraph("The count covers eligible button pairs. Hidden cells, recorded audio and device-specific actions may need the original app.", "dialog-note"));
  const { checked, changed, deviceCheck } = active.routes;
  body.append(el("h3", "", "Familiar routes that changed"),
    paragraph(changed.length + " of " + checked + " routes from home on the trusted board do something different on the board to check. This works across different button IDs and file formats. Choose a route to add it to your phrases.", "dialog-note"));
  const routeList = (kind, items) => {
    const box = el("div", "list-scroll"); box.dataset.routeList = kind;
    for (const item of items) {
      const row = el("button", "list-row"), desc = el("span");
      row.type = "button";
      desc.append(el("strong", "", item.word), el("small", "", tapsText(item.path)), el("small", "", "The other board: " + item.candidate));
      row.append(desc, icon("plus")); row.onclick = () => addPhrase(item.path); box.append(row);
    }
    return box;
  };
  if (changed.length) body.append(routeList("changed", changed));
  if (deviceCheck.length) body.append(el("h3", "", "Needs a device check"),
    paragraph("These routes use an action, language or link this app does not run. They are not counted as matching or changed.", "dialog-note"),
    routeList("device", deviceCheck));
  announce(routeSummary(active));
}

function showImport() {
  showDialog("Load your boards", "Local files");
  const version = dialogVersion;
  body.append(paragraph("Use the board you know as the reference, then choose the backup or replacement you want to check."));
  const packages = [null,null], readIds = [0,0];
  const err = paragraph("", "dialog-error"); err.hidden = true; err.setAttribute("role","alert");
  const localeField = el("label", "field", "Vocabulary language"), languages = el("select");
  localeField.append(languages); localeField.hidden = true;
  const go = button("Open rehearsal", "button primary", "layers-2", () => {
    try {
      const lang = languages.value;
      const boards = packages.map(p => model(p, lang));
      const session = newSession("custom", boards[0], boards[1], packages.map(p => p.filename), []);
      if (!session.words.length) throw new Error("The trusted board has no supported spoken-word route from its starting grid.");
      sessions.set("custom", session);
      if (!$('#dataset option[value="custom"]')) { const opt = el("option","","My boards"); opt.value = "custom"; $("#dataset").append(opt); }
      closeDialog(); choosePair("custom");
    } catch (e) { err.hidden = false; err.textContent = e.message; }
  }); go.disabled = true;
  function update() {
    go.disabled = true; localeField.hidden = true;
    if (!packages.every(Boolean)) return;
    const common = sharedLanguages(...packages);
    if (!common.length) { err.hidden = false; err.textContent = "These files do not share a vocabulary language."; return; }
    languages.replaceChildren(...common.map(lang => { const o = el("option","",languageName(lang)); o.value=lang; return o; }));
    localeField.hidden = common.length < 2; go.disabled = false;
  }
  ["Trusted board","Board to check"].forEach((label,i) => {
    const field = el("label","field",label), input = el("input"); input.type="file"; input.accept=".grd,.json,.obf,.obz";
    input.id = "board-file-" + i; field.append(input); body.append(field);
    input.onchange = async () => {
      const serial = ++readIds[i], file = input.files[0]; packages[i]=null; err.hidden=true; update();
      if (!file) return;
      try {
        if (file.size > 64*1024*1024) throw new Error("Each file must be 64 MB or smaller.");
        const data=readPackage(new Uint8Array(await file.arrayBuffer()),file.name);
        if (serial !== readIds[i] || dialogVersion !== version) return;
        packages[i]=data; update();
      } catch(e) { if (serial === readIds[i] && dialogVersion === version) { err.hidden=false; err.textContent=label + " · " + e.message; } }
    };
  });
  body.append(paragraph("AsTeRICS .grd or .grd.json and Open Board .obf or .obz. Files are read in browser memory and disappear when you reload.", "dialog-note"),
    localeField,err,foot(button("Cancel","button secondary","",closeDialog),go));
}
function languageName(lang) {
  try { return new Intl.DisplayNames(["en"],{type:"language"}).of(lang) || lang; } catch { return lang; }
}
function showSources() {
  showDialog("Board credits and evidence", "Sources");
  body.append(paragraph("The examples are original. Personal files are read on this device. Buttons with unsupported actions are marked for a check in the original app."));
  function credit(title, text, links) {
    const box=el("section","credit-block"); box.append(el("h3","",title),paragraph(text));
    for (const [label,url] of links) {
      const link = external(label,url);
      if (url.startsWith("./examples/") && !url.endsWith("attribution.json")) { link.download = url.split("/").at(-1); link.removeAttribute("target"); }
      box.append(link);
    }
    body.append(box);
  }
  credit("Original teaching boards", "Both example pairs were written for Same Taps: the vocabulary, layouts, messages and small pictures. They are not copies of any publisher’s board. They are released under the project’s MIT license.",
    [["Credits and routes","./examples/attribution.json"]]);
  credit("Reproduce a comparison", "Download the example files and load them through the ordinary file picker. Rows and columns start at one in the main vocabulary grid.",
    [["Updated Spanish board","./examples/escuela-actual.grd.json"],["Older Spanish backup","./examples/escuela-anterior.grd.json"],["Printed layout","./examples/printed-layout.obz"],["Digital layout","./examples/digital-layout.obz"]]);
  credit("Earlier checks on published boards", "During development, a repair made by this app was restored in the AsTeRICS AAC app, and two published boards were compared locally. Those board files are not bundled. The record lists what was tested and what was not.",
    [["Verification record","./verification.json"]]);
}
$("#guide-open").onclick = () => {
  showDialog("How to rehearse a board change");
  const guide = [
    ["Choose two boards", "Use an example, or load the board you know and the version you want to check."],
    ["Try a phrase you use", "Choose it from the phrase list, then tap the tiles in order. To practice the exact positions, choose Try on grid."],
    ["Compare the results", "Read or listen to each board’s output. If a phrase changed, open Review change to keep the difference, try a new route, or save a supported repair."]
  ];
  const list = el("ol", "guide-list");
  for (const [title, copy] of guide) {
    const item = el("li"); item.append(el("strong", "", title), paragraph(copy)); list.append(item);
  }
  body.append(list, foot(button("Back to rehearsal", "button primary", "", closeDialog)));
};
$("#source-foot").onclick = showSources;
$("#open-grid").onclick = () => showRecorder([],true);
$("#import-top").onclick = showImport; $("#scan-open").onclick = showScan; $("#add-word").onclick = showAdd;
$("#dataset").onchange = e => choosePair(e.target.value);
// Some browsers populate local voices asynchronously after the first enumeration.
window.speechSynthesis?.getVoices();
choosePair("spanish");
