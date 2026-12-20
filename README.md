# GateCraft Lite

A digital logic simulator that runs from one HTML file. Place gates on a fixed grid, wire outputs to inputs, flip a switch and step the clock one tick at a time to see why a lamp changed.

Plain HTML, CSS and JavaScript with one layered SVG. No libraries, no build step.

![The landing page hero: a logic gate drawn as a cloud of points](docs/landing.png)

![The simulator with the half adder loaded and the XOR gate selected](docs/editor-half-adder.png)

| SR latch holding a bit while the clock runs | A bad file is rejected and the board is left alone |
| --- | --- |
| ![SR latch running](docs/latch-running.png) | ![Import dialog listing validation errors](docs/import-rejected.png) |

![Day theme with the oscillator running](docs/oscillator-day.png)

[Open the live simulator](https://sanika2506.github.io/GateCraft/) · [Open GateCraft in CodeSandbox](https://codesandbox.io/p/sandbox/r2ll5y)

The CodeSandbox editor opens the simulator in its Preview panel without signing in. Use the Half adder, SR latch, and Oscillator buttons above the board to load the three presets.

## Run it

Open `index.html` in a browser. That is the whole setup.

To host it, upload the folder as it is to any static host. On GitHub Pages: push the folder to a repository, open Settings → Pages, and serve the `main` branch from the root.

To run the logic tests without a browser:

```
node tests/core.test.js
```

## What is on the page

| Region | What it does |
| --- | --- |
| Landing sections | Hero, a ticker, four numbers, a feature grid, the engine explained in three steps, three circuits to load, the parts table and an FAQ. |
| Simulator toolbar | Sheet name, part and wire counts, autosave time, the three examples, Export, Import, Clear, and the Night / Day theme switch. |
| Parts rail | AND, OR, NOT, XOR, NOR, Switch (toggle input) and Lamp (LED output). |
| Board | 30 × 18 cells at 40 px, one SVG with separate layers for grid, wires, gates and overlays. |
| Inspector | **Readout** lists every switch and lamp with its value. **Selection** shows the selected gate's truth table with the live row highlighted. **Trace** draws the last 48 ticks as square waves. |
| Transport | Run / Pause, Step, tick speed from 50 to 1,000 ms, the tick counter and a status line. |

The simulator sits in the second section of the page. The number, Space and S shortcuts act only while it is on screen, so Space still scrolls the rest of the page.

HIGH and LOW never depend on colour alone. A HIGH wire is a solid heavy line, a LOW wire is a thin dashed one, and every pin, lamp and readout row prints its value as a digit.

## Controls

| Action | Mouse or touch | Keyboard |
| --- | --- | --- |
| Pick a part | Click it in the rail, or drag it onto the board with a mouse | `1` to `7` |
| Place | Click an empty cell | Arrow keys move the outline, `Enter` places |
| Move | Drag a part. It snaps to the grid and saves once on release | Focus the part, then arrow keys |
| Flip a switch | Click it. A drag past 5 px moves it and leaves the value alone | Focus it, `Enter` or `Space` |
| Wire | Click one pin, then a pin of the other direction | `Tab` to a pin, `Enter`, `Tab` to the other pin, `Enter` |
| Cancel a wire or placement | Click empty space | `Esc` |
| Remove a wire | Click it | Focus it, `Enter` or `Delete` |
| Remove a part | Select it, then the orange × or "Remove part" | Select it, `Delete` or `Backspace` |
| Run or pause | Run button | `Space` |
| Step one tick | Step button | `S` |

Wiring rules: input-to-input and output-to-output are refused with a reason shown beside the pin. An input that already has a wire keeps it, and the message says to remove that wire first. One output can feed any number of inputs, including an input on its own gate.

## File structure

```
gatecraft/
├── index.html        Landing page, the simulator markup, dialogs
├── style.css         Tokens and themes, simulator styles, landing styles, motion, responsive
├── js/
│   ├── model.js      Gate definitions, IDs, derived pins and every edit operation
│   ├── engine.js     stepSimulation, the two buffers, switch updates and the clock
│   ├── render.js     SVG layers, wire routing, signal styles, animation cleanup, panels
│   ├── interact.js   Pointer, touch and keyboard control of the board
│   ├── storage.js    Version 1 JSON: serialize, validate, load, autosave, download
│   ├── presets.js    Half adder, SR latch and oscillator as version 1 JSON
│   ├── main.js       The app object, control bindings and start-up
│   └── site.js       Landing page motion only. The simulator runs without it
├── fonts/            Unbounded, Geist, Geist Mono, Instrument Serif (SIL Open Font License)
├── tests/            core.test.js (Node) and browser_check.py (headless Chrome)
├── docs/             Screenshots used in this file
├── README.md
└── plan.md
```

The scripts are classic scripts loaded in dependency order. Each attaches itself to one global, `GC`.

## The tick loop

One tick is one gate delay. `stepSimulation(state)` in `js/engine.js` does four things:

1. **Read.** Every logic gate reads its inputs from `current`, which is `state.pinState`, the committed values of the previous tick. A pin with no wire reads 0.
2. **Evaluate.** Each gate is evaluated exactly once and its result goes into `nextOut`. Switches join `nextOut` as sources.
3. **Fill.** A fresh map, `nextPins`, gets every output, and each wire copies its source value to its input pin.
4. **Commit.** `state.pinState = nextPins`, `state.tick += 1`, and the function returns which pins rose and fell so the renderer can animate them.

No gate calls another gate, so a feedback loop costs one pass over the gate list per tick. There is no recursion to overflow.

Switches and lamps add no delay. `setToggle()` writes the switch output and every input it feeds straight into `state.pinState`. A lamp shows its incoming pin.

The clock (`createClock` in `engine.js`) holds at most one `setInterval`. `play()` returns early if a timer exists, `setSpeed()` clears the old timer before starting the new one and does nothing to a paused clock, and `step()` calls `pause()` first, so one Step always adds exactly one to the counter.

Animation follows committed values and never holds up a tick. `updateSignals()` in `render.js` starts by calling `cancelAnimations()`, so pulses from an older tick are dropped when the next one arrives, when a wire disappears or when a circuit loads.

## JSON format, version 1

```json
{
  "version": 1,
  "name": "Inverter",
  "nextId": 6,
  "gates": [
    { "id": "g1", "type": "TOGGLE", "x": 2, "y": 3, "value": 0, "label": "A" },
    { "id": "g2", "type": "NOT", "x": 6, "y": 3 },
    { "id": "g3", "type": "LED", "x": 10, "y": 3 }
  ],
  "wires": [
    { "id": "w4", "from": "g1:out", "to": "g2:in0" },
    { "id": "w5", "from": "g2:out", "to": "g3:in0" }
  ],
  "snapshot": { "tick": 12, "outputs": { "g2": 1 } }
}
```

| Field | Required | Meaning |
| --- | --- | --- |
| `version` | yes | Must be `1`. |
| `gates[].id` | yes | `g` plus a number, unique. |
| `gates[].type` | yes | `AND`, `OR`, `NOT`, `XOR`, `NOR`, `TOGGLE` or `LED`. |
| `gates[].x`, `y` | yes | Whole grid cells of the top-left corner. The part must fit on the 30 × 18 board and overlap nothing. |
| `gates[].value` | for `TOGGLE` | `0` or `1`. |
| `gates[].label` | no | Up to 12 characters, shown on switches and lamps. |
| `wires[].id` | yes | `w` plus a number, unique. |
| `wires[].from` | yes | An existing output pin, `g7:out`. |
| `wires[].to` | yes | An existing input pin, `g9:in0` or `g9:in1`. One wire per input. |
| `nextId` | no | The saved counter. Never trusted on its own, see question 2. |
| `name` | no | Sheet name shown in the masthead. |
| `snapshot` | no | Tick count and committed logic outputs. Without it the board loads at tick 0 with every gate output at 0. |

Pins are not stored. They are derived from the gate type and ID by `pinsOf()` in `model.js`.

`validate()` in `storage.js` builds a temporary circuit and returns either `{ ok: true, circuit, snapshot }` or `{ ok: false, errors }`. Files, pasted text, the autosave and the presets all go through it. The live board is replaced only by `load()`, and only after validation passes, so a bad file changes nothing.

Autosave writes to `localStorage` under `gatecraft.circuit` after each completed edit. The snapshot is saved on Pause, on Step and on Export. A restored board always comes back paused. If storage is blocked the page shows a warning and keeps working, and Export still works.

## README question 1

> Open your stepSimulation function and walk me through two ticks of an SR-Latch using your actual variables. What would break in your code if you updated the wire values directly instead of using a second buffer?

The SR latch preset uses two NOR gates. `g3` drives Q and `g4` drives Q̅. The wires are `g1:out → g3:in0` (Reset), `g4:out → g3:in1` (feedback), `g3:out → g4:in0` (feedback) and `g2:out → g4:in1` (Set). The preset is seeded at Q = 0, Q̅ = 1.

**Before the first tick.** The learner clicks the SET switch. `setToggle(state, 'g2', 1)` writes `g2:out = 1` and `g4:in1 = 1` into `state.pinState` at once. The gate outputs have not moved.

```
current = state.pinState
  g3:in0 = 0   g3:in1 = 1   g3:out = 0      Q  = 0
  g4:in0 = 0   g4:in1 = 1   g4:out = 1      Q̅ = 1
```

**Tick 1.** `stepSimulation` loops over `circuit.gates` and reads only from `current`:

- `g3`: `inputs = [0, 1]`, `TYPES.NOR.fn(0, 1) = 0`, so `nextOut.set('g3', 0)`
- `g4`: `inputs = [0, 1]`, `TYPES.NOR.fn(0, 1) = 0`, so `nextOut.set('g4', 0)`

`nextPins` is then filled: `g3:out = 0`, `g4:out = 0`, and the wire loop copies `g4:out` to `g3:in1 = 0` and `g3:out` to `g4:in0 = 0`. The buffers swap. Set has forced Q̅ low, but `g3` computed its answer from the old Q̅ of 1, so Q is still 0.

**Tick 2.** `current` is now the map built in tick 1:

- `g3`: `inputs = [0, 0]`, NOR gives 1, `nextOut.set('g3', 1)`
- `g4`: `inputs = [0, 1]`, NOR gives 0, `nextOut.set('g4', 0)`

After the swap Q = 1 and Q̅ = 0, and `g4:in0` is 1. Release SET and `g4` reads `[1, 0]`, which still gives 0, so the loop holds the bit.

| Tick | Set | Reset | Q (`g3:out`) | Q̅ (`g4:out`) |
| ---: | ---: | ---: | ---: | ---: |
| 0 | 1 | 0 | 0 | 1 |
| 1 | 1 | 0 | 0 | 0 |
| 2 | 1 | 0 | 1 | 0 |
| 3 | 0 | 0 | 1 | 0 |

**Without the second buffer.** Suppose the loop wrote each result straight into `state.pinState` and pushed it down the wires before moving to the next gate. The result of tick 1 would then depend on the order of the `circuit.gates` map:

- `g3` first: it reads Q̅ = 1 and writes Q = 0. Then `g4` writes Q̅ = 0. Outputs after tick 1 are (0, 0), the same as now.
- `g4` first: it writes Q̅ = 0 and that value lands on `g3:in1` immediately. `g3` then reads `[0, 0]` in the same tick and writes Q = 1. Outputs after tick 1 are (1, 0).

So the same circuit would settle in one tick or in two depending on which gate was created first, and loading a file with the gates listed in another order would change its behaviour. A later gate would be reading a value from the tick still in progress, so "one tick, one gate delay" would stop being true and the stepped trace would no longer match what the learner is told. The test `reversing gate evaluation order preserves the trace` in `tests/core.test.js` reverses the map and compares traces. It passes with two buffers and would fail with one.

The other naive approach, a recursive `getOutput()` that follows wires backwards, would call `g3 → g4 → g3 → …` on this circuit until the stack overflows. The test `a 200-gate inverter ring runs 5,000 ticks` covers that case.

## README question 2

> When I delete a gate that has 3 wires attached, show me everything you clean up in your state and on the screen. Also, after I import a saved JSON file and place a new gate, how do you stop its ID from clashing with the imported ones?

### Deleting a gate

Take the AND gate `g4` in the half adder. It has three wires: `w8` and `w10` coming in, `w12` going out to the Carry lamp.

**State**, in `removeGate(state, id)` in `model.js`:

1. `wiresOfGate(circuit, 'g4')` collects every wire whose `from` or `to` starts with `g4:`. All three are deleted from `circuit.wires`.
2. For each removed wire that fed a pin on another part, that input is reset: `state.pinState.set('g6:in0', 0)`. The Carry lamp goes dark instead of keeping a stale 1.
3. The gate's own pins, `g4:in0`, `g4:in1` and `g4:out`, are deleted from `state.pinState`.
4. `circuit.toggles.delete(id)` removes a switch value if the part was a switch.
5. `circuit.gates.delete(id)`.

Removing a single wire with `removeWire()` uses the same input reset.

**Editor state**, in `app.removeGate(id)` in `main.js`:

6. If a wire was being drawn from one of the gate's pins, or the gate was being dragged, `app.cancelModes()` clears `ui.wireFrom`, the pointer and the reason label, so the dashed preview goes with the gate.
7. If the selection was the gate or one of its wires, `ui.selected` is cleared.

**Screen**, in `app.commit()`, which calls `renderAll()` in `render.js` once and then autosaves once:

8. `cancelAnimations()` stops any pulse or lamp ring still running on the removed nodes.
9. The wire layer is rebuilt from `circuit.wires`, so the three wire groups are gone, along with their junction dots and any bridge another wire drew to hop over them.
10. The gate layer is rebuilt from `circuit.gates`, so the gate body, its pins, its corner marks and its delete control are gone.
11. `renderOverlay()` redraws the overlay with no pending wire.
12. The panels refresh: counts in the masthead, the readout, the selection panel and the trace rows.
13. `storage.autosave()` writes the new circuit.

Because the wire and gate layers are always rebuilt from the maps, there is no SVG node left that points at a deleted ID. The next `stepSimulation` iterates only what remains in `circuit.gates` and `circuit.wires`. The test `deleting a gate removes its three wires and resets orphaned inputs` checks the state half of this, and the browser check deletes a gate while a wire preview is attached to it and then steps.

### IDs after an import

Gates and wires share one increasing counter, `circuit.nextId`. `addGate()` takes `'g' + c.nextId++` and `addWire()` takes `'w' + c.nextId++`, so a number is never used twice inside one circuit.

On import, `validate()` in `storage.js` tracks `largest`, the biggest numeric suffix on any gate or wire ID in the file, and then sets:

```js
circuit.nextId = Math.max(Number.isInteger(data.nextId) ? data.nextId : 1, largest + 1);
```

The saved counter is used only if it is already higher. A file that contains `w92` with a stale `"nextId": 6` loads with `nextId = 93`, and the next gate placed is `g93`. The test `a stale counter cannot cause an id collision` covers exactly that file. The same validator also rejects a file that uses one ID twice.

## Verification

`node tests/core.test.js` runs 14 checks on the model, engine and storage: the AND truth table, the wiring rules, gate deletion, the half adder, the latch trace in both gate orders, the latch reset, the oscillator, a 200-gate ring, the single timer, snapshot round-trip, ten kinds of bad file and the stale counter.

`tests/browser_check.py` drives the real page in headless Chrome. It builds an AND circuit by clicking, checks all four input pairs, drags a switch without flipping it, moves the gate, deletes it with a wire preview attached, steps the latch, runs the oscillator at 50 ms, alternates Run, Pause and Step, reloads to restore the autosave, exports, imports bad and good files, and loads the page with local storage blocked. It reports any console error. It also checks that the shortcuts stay quiet while the simulator is scrolled off screen. A separate pass built and deleted an AND circuit using only the keyboard.

## Design

The page is a near-black studio layout with one lime signal colour and an orange heat accent, a wide display face (Unbounded) against a serif italic (Instrument Serif), hairline cells and a rounded frame around the live simulator. A Day theme inverts it to paper and ink. The reference for the layout was a dark AI-ops landing page on Dribbble: big headline crossed by a central visual, a row of numbers, a bordered feature grid, three steps and an FAQ. Nothing was copied from it. The hero visual here is a logic gate drawn as about 2,800 points on a canvas, with a signal sweeping through it.

Motion on the landing page (`js/site.js`):

- a counting loader that lifts away, then letters of the headline rise one by one
- the particle gate morphs through AND, OR, XOR, NOR and NOT and leans toward the pointer
- labels resolve out of a run of 0s and 1s, numbers count up, headings slide up line by line
- sections blur in on scroll, the ticker skews with scroll speed, a progress bar tracks the page
- a cursor ring, magnetic buttons and a spotlight that follows the pointer across the feature cards
- small loops in the feature cards: two buffers swapping, a bit circling a latch, square waves, JSON typing, keys pressing
- the simulator frame opens up as it scrolls in, and the Read / Evaluate / Commit marker follows the real clock

Motion in the simulator: a plotter line draws a preset in from left to right, a HIGH wire draws itself from its source and splits at junctions, a lamp throws one ring on a rising edge, and a placed part settles in 120 ms.

With reduced motion switched on, none of these run, the loader is skipped and the values still read from line pattern and digits.

## Decisions taken

| Decision in the brief | Choice |
| --- | --- |
| First visit | Opens on the live half adder. A valid autosave opens instead when one exists. |
| SR latch | NOR added to the palette, two gates, seeded at (0, 1). |
| Saved state | Optional snapshot of tick and logic outputs. Restores paused. |
| Occupied input | Keeps its wire and explains how to remove it. |
| Theme | Near-black with a lime signal in Night and Day versions, replacing the cyberpunk proposal. |

## Known limitations

- No undo or redo, and no Clock part. The oscillator preset stands in for a clock.
- Wires are routed automatically. A route can pass behind a part that sits in its way.
- The board is a fixed 30 × 18 cells. On a narrow screen it pans instead of shrinking.
- Clicking a wire removes it straight away, without a confirmation.
- Dragging a part out of the rail works with a mouse. On touch, tap the part and then tap a cell.
- The trace shows up to six switches and lamps.
