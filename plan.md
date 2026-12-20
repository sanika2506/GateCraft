# Build plan

GateCraft Lite, 400 points across three checkpoints. Each phase ends with a check that can be repeated.

| Phase | Deliverable | Verification | State |
| --- | --- | --- | --- |
| 1 | Components, derived pins and the two-buffer tick engine (`model.js`, `engine.js`). | AND truth table, inverter loop and latch trace in `tests/core.test.js`. | Done |
| 2 | SVG grid, parts rail and editing: place, move, wire, reject, cancel, delete (`render.js`, `interact.js`). | Build, move, rewire and delete an AND circuit by hand. | Done |
| 3 | Run, Pause, Step and speed, with visible state on wires, pins and lamps. | One gate delay per tick, one live timer, Step adds exactly one. | Done |
| 4 | Version 1 JSON, validation, autosave, clearing and three presets (`storage.js`, `presets.js`). | Valid and invalid files, reload, stale ID counter. | Done |
| 5 | Datasheet theme in Paper and Carbon, motion, responsive layout. | Half adder at 50 ms and 1,000 ms, a 390 px screen, reduced motion. | Done |
| 6 | README with both questions answered, screenshots, release checks. | Fresh browser session, no console errors. | Done |

## Checkpoint map

| Checkpoint | Points | Where it lives |
| --- | ---: | --- |
| 1. Workspace and wiring | 150 | `model.js` edit operations, `interact.js`, the wire and gate layers in `render.js` |
| 2. Simulation and feedback | 150 | `stepSimulation`, `setToggle` and `createClock` in `engine.js` |
| 3. Save, load and presets | 100 | `storage.js`, `presets.js`, the dialogs in `main.js` |

## Release checklist

- [x] All three checkpoints pass with no uncaught errors during wiring, deletion, playback or file operations.
- [x] A keyboard user can place, connect, toggle and delete. Touch users reach the same controls.
- [x] Opens locally with no build step and stays usable when local storage is blocked.
- [x] README covers setup, controls, file structure, JSON format and known limitations.
- [x] README question 1 traces the latch through two ticks and explains the second buffer.
- [x] README question 2 covers deletion cleanup and the imported ID counter.
- [x] Screenshots of the editor, a running latch and the import flow are in `docs/`.
- [ ] Deploy, open the public link once to confirm it works, then add it to the README.

## Not built

A Clock part, undo and redo, and manual wire routing. The live timing diagram from the optional list is in, as the Trace panel.
