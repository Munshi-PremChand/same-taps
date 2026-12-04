# Board rehearsal design

`readPackage` retains the selected bytes and reads board documents. The native file adapter resolves grids from the declared home and interprets supported speech and navigation actions. The Open Board adapter uses the manifest, stable button IDs and the explicit grid order. Archive entries outside the changed page retain their original uncompressed bytes on export.

A rehearsal is a sequence of one-based cells. Replay it independently on each board. A breadth-first traversal enumerates one shortest supported route to each reachable word cell. A person can also record a different route manually. Native scan results pair a button by page name, button ID, position, label and picture identity across the two versions.

`repairCopy` reparses a fresh copy of the file, changes the selected speech configuration, serializes, and reopens the result. Compare complete outcomes for the other protected routes, including speech on navigation buttons. A disagreement rejects the export.

The visible controls use native input, button and dialog elements. The grid supports arrow keys, and a textual version of each output remains available when a local speech voice is missing.

## Route check

`routeCheck(reference, candidate)` composes two existing functions and adds no second reading of board files. `reachableWords(reference)` lists one shortest route to each reachable word cell on the trusted board. `compare(reference, candidate, path)` replays that route on both boards and returns a status of `match`, `changed` or `unknown`, plus a reason and the last cell reached on each side. Replay is by row and column from each board's own home, so button IDs, page names and file format do not matter. The existing ID-based `scan` stays as it is and keeps its button-ID numbers.

The result is `{ checked, changed, deviceCheck }`. `checked` is the number of routes replayed. Each entry in `changed` and `deviceCheck` holds `path`, `word` (the trusted board's spoken message, or its label if it is printed), `candidate` (what the other board does at the end of the route, in the same wording as `stepOutput`), `status` and `reason`. Matching routes are counted but not listed. `unknown` results go only to `deviceCheck`.

The interface computes the check where a session is built and again wherever the candidate is refreshed after a verified repair. Choosing a listed route calls the existing `addPhrase(path)`.

Correctness properties, checked over generated boards read through `readPackage`:

- P1: for any generated board, `routeCheck(board, board)` reports no changed routes.
- P2: for any generated pair, every reported route replays through `compare` as not a match, and every checked route that is not reported replays as a match.
- P3: changing the spoken text of one reachable word on the candidate makes that word's route appear in the report.
