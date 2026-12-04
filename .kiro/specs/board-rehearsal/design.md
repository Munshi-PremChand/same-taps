# Board rehearsal design

`readPackage` retains the selected bytes and reads board documents. The native file adapter resolves grids from the declared home and interprets supported speech and navigation actions. The Open Board adapter uses the manifest, stable button IDs and the explicit grid order. Archive entries outside the changed page retain their original uncompressed bytes on export.

A rehearsal is a sequence of one-based cells. Replay it independently on each board. A breadth-first traversal enumerates one shortest supported route to each reachable word cell. A person can also record a different route manually. Native scan results pair a button by page name, button ID, position, label and picture identity across the two versions.

`repairCopy` reparses a fresh copy of the file, changes the selected speech configuration, serializes, and reopens the result. Compare complete outcomes for the other protected routes, including speech on navigation buttons. A disagreement rejects the export.

The visible controls use native input, button and dialog elements. The grid supports arrow keys, and a textual version of each output remains available when a local speech voice is missing.
