# Board rehearsal requirements

1. When a person loads a trusted vocabulary and a replacement, open both from local files and let the person select a shared language. Accept native AsTeRICS backups, standalone Open Board files and linked Open Board archives.
2. When the person records familiar taps from home, retain their row and column sequence. Rehearse that sequence on both boards. Distinguish spoken text, printed labels, silent navigation, missing cells and device-specific behavior.
3. When a protected word has moved, find a reachable route to the original message and let the person try it. A change may be intentional.
4. When the person approves a supported single-button speech correction, create a separate file. Reopen that file and verify the intended message and all other protected routes before offering the download.
5. When editing one phrase also changes another protected selection, explain the conflict and preserve the current session and input files.
6. When a person loads a trusted board and a board to check, the system shall replay the shortest route to every word reachable from home on the trusted board against the board to check, so the person learns which familiar routes changed without already knowing which word to test.
   1. WHEN both boards are loaded, THE SYSTEM SHALL replay one shortest route to each word cell reachable from the trusted board's declared home on the board to check, and report the number of routes checked.
   2. THE SYSTEM SHALL classify every checked route as changed, needing a device check, or matching, using the same comparison as the rehearsal of a single route.
   3. THE SYSTEM SHALL report, for each route that is not a match: the taps as one-based rows and columns, the trusted board's word, what the board to check does at the end of that route, the status and the reason.
   4. THE SYSTEM SHALL list routes that need a device check separately from changed routes. A device-check route is never counted as matching and never counted as changed.
   5. WHEN the person chooses a reported route, THE SYSTEM SHALL add it to the phrase list through the same action as adding a recorded route, so the person can review it, practice it or keep it.
   6. WHEN the two boards use different button IDs, different page names or different file formats, THE SYSTEM SHALL still check every route, because routes are replayed by row and column, not by identifier.
   7. WHEN a board is checked against itself, THE SYSTEM SHALL report no changed routes and no device-check routes for any board whose routes are fully supported.
   8. WHEN a verified repair replaces the board to check, THE SYSTEM SHALL recompute the check and announce the new count.
   9. THE SYSTEM SHALL keep the check in browser memory, make it reachable and operable by keyboard alone, and fit a 320-pixel-wide window without horizontal scrolling.
