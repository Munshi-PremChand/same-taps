# Verification tasks

- [x] Reproduce the historic PIZARRA and unchanged AYUDA outcomes from published board files.
- [x] Exercise a moved word and a passing word on the two English layouts.
- [x] Reopen exported AsTeRICS and Open Board copies and verify unrelated data survives.
- [x] Reject a repair that also changes a second protected route to the same button.
- [ ] Have an AAC user or communication partner choose personal phrases and record a decision made during an uncoached rehearsal.

These checks describe the implementation. Actual Kiro-session evidence is tracked separately from this brief.

## Route check

- [x] Spec: requirement 6 and the design section are written before any code.
- [x] `routeCheck(reference, candidate)` reproduces the English pair (18 routes, 15 match, 3 change: on, here, there) and the Spanish pair (37 routes, 36 match, 1 change: PIZARRA; AYUDA absent), and reports nothing for a board checked against itself.
- [x] Properties P1, P2 and P3 hold over a fixed list of seeds.
- [x] The Board scan panel shows "Familiar routes that changed", and the scan dialog lists changed routes and device-check routes; choosing a changed route adds it to the phrase list. The check refreshes with the candidate.
- [x] `node test/browser.cjs routes` passes, including the 320-pixel layout.
- [x] README and the build record are updated.

## Build record, 5 December 2026

- First failures: the four route-check tests in `test/boards.test.mjs` failed with `api.routeCheck is not a function` (16 existing tests passed). The browser suite `routes` failed waiting for `#scan-routes`, which did not exist yet. I wrote both before the code.
- Measured before the spec: English 18 routes, 15 match, 3 change (on, here, there). Spanish 37 routes, 36 match, 1 changes (PIZARRA). These matched the brief.
- Files changed: `dist/boards.mjs` (new `routeCheck`, composing `reachableWords`, `compare` and `stepOutput`), `dist/app.mjs` (`refreshCandidate` computes `s.routes`; `renderRail`, `showScan`, `choosePair` and the repair handler show or announce it), `dist/index.html` (one line in the scan panel), `test/boards.test.mjs`, `test/browser.cjs`, `README.md`, and the three spec files.
- Properties P1, P2 and P3 passed on the first run over 20 seeds. None failed, so no code or property was changed because of them. Across the seeds the P2 pairs held 87 routes: 58 matching, 26 changed, 3 needing a device check.
- Final counts: Node tests 23 pass, 0 fail (16 existing, 4 route check, 3 properties). Browser: default suite passed, `handoff` passed, `routes` passed (also against the single file from `tools/make_offline.py`, which I deleted).
- Not covered by a browser test: the "Needs a device check" list in the scan dialog (covered only by the Node test of the report). The full-page 320-pixel screenshot of the open dialog is tiled and does not show the route list; the layout is checked by overflow assertions.
- Save hook: no hook output reached me during this session, so I observed 0 runs and ran `node --test test/boards.test.mjs` by hand after each change.
- No communicator or communication partner has tested the route check. The open task above stays open.
