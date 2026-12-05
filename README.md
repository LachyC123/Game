# Beyond the Next Ridge

A first-person exploration game for the browser. You play a father walking an endless,
persistent world in search of his missing daughter. There are no markers, no compass, no
hot/cold and no clue system. The world never tells you how close she is, and it never rolls
for a reunion when you walk into a place. You carry her drawing; the fold runs through his face.

No combat, hunger, XP or completion percentage. You walk, look, open, climb, ride, sit and
listen, and you write your own names for places in the journal.

## Run it

```
npm install
npm run dev        # http://localhost:5173  (add ?dev for the position / fps overlay)
npm run build      # typecheck + production build into dist/
npm run preview    # serve the build
```

There is no server. Everything is generated from the seed in the browser, and saves go to
IndexedDB.

### Checks

```
npm run typecheck
npm run sample            # offline sampler: what the generator makes, duplicates counted
npm run test:structure    # walk every cave end to end with the real controller, incl. save/reload
npm run playtest          # Chromium journeys + screenshots into docs/  (needs Playwright, see below)
```

`playtest` uses Playwright, which is not a dependency because it needs its own browser
download. Install it once with `npm i -D playwright && npx playwright install chromium`, or
make any existing install reachable with `NODE_PATH`. To run only some journeys, list them:
`ONLY=25 npm run playtest` runs journeys 2 and 5.

## Controls

| | Keyboard / mouse | Touch |
|---|---|---|
| Walk | WASD / arrows | left thumb (anywhere on the left half) |
| Brisk walk | hold Shift (or set it to toggle) | push the thumb to the edge |
| Look | mouse (click to capture) | drag on the right half |
| Use: doors, rungs, seats, gates, the striker | E (or F) | **use** |
| Lantern | L | **lamp** |
| Take out / put away the drawing | Q | **drawing** |
| Journal (names, sketches) / map | J or Tab / M | **book** |
| Make a sketch for the journal | K | — |
| Settings, "find safe footing" | Esc | **≡** |

Head bob is **off** by default (Esc → settings). The settings also hold look sensitivity,
invert Y, field of view, volume, reduced motion, brisk-walk toggle, use prompts, the hour,
graphics quality (light / balanced / full), and pixel size (chunky / normal / fine).
The pixel size is worked out from the shorter side of the screen in device pixels, so a
phone held upright gets about the same size of pixel as a desktop.

## What's here

**Bellwater Reach** is the hand-made first region, around the start. The generated provinces
begin beyond it.

- **The bell in the ridge.** A buried bronze bell. You squeeze through the rubble at its mouth,
  stand under it, swing the timber striker, and climb to the loft door.
- **The indigo terraces.** A dye-house with cloth lines and a sluice you can open. It has a
  lived-in recess, a waterwheel, and a dyed rivulet that runs under the workshop and into a rift.
- **The lantern crossing.** A herd of lantern-bearing beasts wades the river on a schedule.
  You walk up the ramp onto the keeper's platform and are carried across. The child is never
  implied to have ridden it.
- **Under the reach.** A sinkhole spiral down into a rift cave. From below you look back up
  through the slot to daylight ("I was underneath that window all along"), and walk out on a
  gently rising passage that comes up under dry ground.

**Other searchers.** Scattered through the world are other people looking for someone they
lost: a son, a daughter, the twins, the youngest. Each went somewhere and didn't come back.
Some sit by a small fire or a cairn they keep, some stand looking at the hills, some wave you down. Walk up and press **E** (*speak*) and they tell you who they lost
and come with you. Nobody's search is solved by joining you, and none of them has seen your
daughter.

- **They follow your footing.** Followers walk the exact line you walked, a few metres apart,
  so they go where you went: through the bell's squeeze, up the crossing ramp, down the
  cave spiral. On open ground they spread into a loose column instead of a single file.
- **They rest when you rest.** Stand still for a few seconds in the open and they gather
  round you; most sit down.
- **The crossing.** When you ride the keeper's platform they wade the river beside the herd
  rather than all piling on.
- **They talk now and then.** Every few minutes one says something about their own search.
  No line refers to your child.
- **You name them.** The journal lists everyone walking with you, with their description
  ("the old man in the indigo hood with the walking staff") and a field for the name you
  give them. They are saved with your walk.
- **How many.** There is no cap. The Reach has five searchers placed by hand (by the
  river bank, near the dye-house, two near the bell, above the sinkhole). In generated land
  about two districts in three have one or two, placed near a site but outside its clear
  zone, on flat dry ground, at least 30 m apart.

**Generated provinces:** ochre marsh, birch moor, basalt steps, salt flats and chalk downs.
Each has its own terrain shape, palette, stone, wetness and family weights. Rivers run across
chunk and district edges.

## Evidence

### Screenshots (`docs/screenshots/`, device scale 2, software rendered)

| | |
|---|---|
| `01-opening-bank.jpg` | the opening on the river bank, the drawing raised |
| `02-under-the-bell.jpg` | under the bell after squeezing in through the mouth |
| `03-occupied-room.jpg` | a lived-in cottage in a generated hamlet (`hamlet@4,-15#2`) |
| `04-on-the-moving-crossing.jpg` | standing on the keeper's platform mid-river |
| `05-rift-looking-back-to-daylight.jpg` | in the rift cave, looking up the slot to the sky |
| `06-phone-touch.jpg` | Pixel 7 emulation with touch controls |
| `07-walking-together.jpg` | fifteen people following along the river path, looking back |
| `08-resting-together.jpg` | the same group sitting down round you after you stop |
| `09-phone-pixel-size.jpg` | iPhone 13 emulation: before the pixel-size fix, after (normal), and fine |

### Journeys (`npm run playtest` → `docs/playtest-report.json`)

All input goes through the real paths: keyboard events to walk and use, mouse drags to look,
CDP touch events on the phone. Where a journey has to *start* somewhere (the bell, the
crossing, a cottage, the cave) the test places the walker with the developer teleport. That
is test staging, not a player ability. On long walks the test re-aims the view every few
hundred milliseconds, standing in for a hand on the mouse. Waits are counted in game time,
because software rendering runs the game far slower than real time.

**Latest full run: 42/42 checks passed.**
1. **First launch.** The drawing is raised, then the line about the fold, then he puts it
   away. W walks 7.7 m. A mouse drag turns the view. Q brings the drawing out. Esc opens
   settings, and head bob is off. After a save and reload, the card offers "Walk on" and
   "Begin a new walk", and he wakes where he stood.
2. **The bell.** Walked in through the squeeze with W, from x −58.5 to x −65.7; the roof is
   overhead. Two companions came through the squeeze behind and stand inside too.
3. **The cottage.** The house is planned as lived in, and its walls hold when walking about.
4. **The crossing.** Walked up the ramp onto the platform, then carried 6.1 m across the
   river while standing still. Three companions waded after, staying 2.4–4.7 m away.
5. **The cave.** Walked down the spiral with W: 30 waypoints, 21 m of descent.
6. **The phone (Pixel 7 emulation).** All five touch buttons are inside the screen. The left
   thumb walks 14.1 m, a right-side drag looks around, and the drawing and menu buttons work.

7. **Meeting another searcher.** The searcher by the fire up the bank from the start is
   sitting there; looking at them offers *speak*; E makes them say their line once, in
   quotes, and join. Walking on, they keep 3.5 m behind. With 14 more added by the developer
   tool, fifteen follow in a loose column (farthest 19.9 m). Stopping, 13 of 15 sit down
   around you. After a save and a reload all fifteen are back, within 3.6 m.

None of the journeys logged a page error.

### Structural walk test (`npm run test:structure`)

For every cave it builds the real terrain chunks, site builders, cave mesh and player
controller, then walks the route with forward input from the first entrance to the last exit.
Halfway along it records the spot a save would keep, discards the world, regenerates it from
the seed and carries on from that spot. Last full run: **31/31 caves walkable** (the Reach
cave plus 30 generated sinkholes), including the save/reload midway.

### Counts, kept separate

These are different things and must not be added together.

**Hand-made assets** (all are code-drawn; no image or audio files are shipped):
- 19 texture painters with 42 palette ramps, giving 52 named materials at 24–32 texels/m;
- 23 billboard sprites (reeds, sedges, gorse, birch leaf, figures, …);
- 21 procedural sound voices (steps by surface, water, cloth, bell with partials, cranes,
  herd calls, reed notes, loops for water/wheel/drip/hum).

**World rules:**
- 6 province types (the Reach plus 5 generated);
- 14 generated site families: cairn/tower, shepherd hut, hamlet, crane pool, quarry, mill
  house, ribs, sinkhole cave, wind organ, balconies, drowned lane, walking hill, ferry post,
  and the footbridge, which is placed on routes;
- 4 authored Reach site families;
- 26 compatibility checks (river distance, slope, needs a hillside, needs a deep river,
  needs lower ground for a daylight exit, …). A failed combination is recorded and retried at
  another spot. If it still fails, a deterministic fallback (a cairn) is used.

**Other searchers** (same sample):
- 2,074 generated searchers in 3,000 districts (0.69 per district), plus 5 hand-placed in
  the Reach;
- their look is drawn from 5 small palettes (coat, trim, legs, skin, hair), 4 head
  coverings, 3 props and build: 2,002 distinct looks among the 2,074;
- their opening line is assembled from 45 hand-written fragments (which child, where they
  went, when, what the parent did after, why they'll walk with you): 1,997 distinct lines. These are
  combinations of a small set of phrases; many will feel alike long before they repeat;
- 16 hand-written musings, shared by everyone.

**Sampled places** (`npm run sample`, 3000 districts of 400 m, seed 1717, generator v5):

| | |
|---|---|
| places planned | 6612 (2.2 per district, no empty districts) |
| distinct signatures (topology + verbs + relation) | 39 |
| distinct coarse layouts | 2065 |
| places repeating an earlier layout | 4547 (68.8 %) |
| fallbacks used | 272 (mostly ferry posts with no deep river near) |

Distinct layouts per family (layouts / places): hamlet 896/974, shepherd hut 707/1033,
drowned lane 139/242, ribs 70/300, sinkhole 55/289, mill house 47/338, wind organ 46/282,
crane pool 30/628, cairn 26/1467, walker 15/203, quarry 12/507, balconies 12/257,
ferry post 10/92.

How to read this:
- The hamlet and hut layout counts are inflated. Their fingerprints include roof, plaster
  and stone choices, so two huts that differ only in thatch versus slate count as two.
- The number of places that feel different is closer to the **39 signatures**, plus the
  hand-made Reach.
- Cairns, quarries and balconies repeat heavily.
- The number of possible seeds is not a number of places, and this README doesn't claim one.

### A worked example: a new place from existing rules

`hamlet@4,-15#2` (the cottage in screenshot 03) is about 6 km from the start. Nothing in it was
placed by hand. This is how the rules built it:

1. **Province.** District (4, −15) falls in a *birch moor* province cell. That province's
   family weights favour shepherd huts, cairns, sinkholes, balconies, wind organs and hamlets.
2. **Motif.** The district draws one shared motif for its buildings: *blue-vein stone, rose
   plaster, turf roofs, madder cloth, red trim*.
3. **First site.** It tries a *sinkhole* first. The check "keep 28 m from the river" fails at
   five spots, and all five failures are recorded in `district.failures`. It then gets a
   sinkhole on a different draw (`sinkhole@4,-15#0`, a spiral with its daylight exit on a
   hillside 70 m away).
4. **The hamlet.** The *hamlet* rule checks river distance (≥ 28 m) and slope (≤ 0.16 over
   18 m). Both pass at (1784, −5712), so it lays a lane of 3 houses on alternating sides.
   Each house gets a levelled pad, an orientation facing the lane, and a size of
   2.4–3.4 × 3.0–4.2 m. Each has a 75 % chance of being enterable and a 60 % chance of
   being lived in.
5. **House 0 is lived in.** So the cottage builder furnishes it from the shared kit: hearth,
   bunk with a fur, a pot on a crane arm, a table with things left on it, and a shelf of
   jars. Houses 1 and 2 are left empty, with hay where the bed was.
6. **Footbridge.** The district's route to (1, 0) crosses the river, so a footbridge is
   added (`bridge@route@4,-15>1,0#64`).
7. **Persistence.** The address alone reproduces all of it, so nothing about the place is
   stored. Only your changes are saved: a door you opened, the names you wrote, where you
   stood.

The same rules, with a different province, motif and slope, give a slate-roofed,
ochre-plastered lane with a well and two-storey houses on the salt flats.

### Performance

Only measured with **software rendering** (Chromium + SwiftShader in a container without a
GPU). These numbers are a floor for regressions; they say nothing about a laptop or phone GPU.
The frame rate is wall-clock time; the simulation itself never steps more than 50 ms per
frame.

| run | quality | frame rate (median) | draw calls | triangles |
|---|---|---|---|---|
| desktop, 1280×720 at device scale 2 (2560×1440) | full | **3.9 fps** | 75 | 374k |
| Pixel 7 emulation (1082×2202 physical) | light | **24 fps** | — | — |

The draw calls rose from 55 to 75 with this change. On the opening bank the first searcher
and their campfire are now in view: one figure is the full set of instanced body parts plus
their shadows, and the camp adds a few meshes. More people in view don't add more calls.
The phone figure moved from 28 to 24 fps between runs. I haven't separated how much of that
is the extra figure and how much is run-to-run variation on a shared CPU.

The desktop figure is CPU rasterisation of 3.7 million pixels with shadows. It is not a
prediction for a GPU. The phone run uses the "light" setting it picks by default.

Other searchers and followers are drawn as one instanced mesh per body part, so the count
of people doesn't add draw calls: 20 followers measured +35 draw calls (the parts plus their
shadow pass) over the same view without them.

Built-in measures: a low-resolution main buffer (render scale), three quality levels (draw
distance, sprite density, shadow detail), chunked terrain with LOD, BVH collision, and site
loading by radius.

## Not verified

The brief asked for this list in plain terms:

- **Real GPU frame rates.** Neither the 60 fps laptop target nor the 30 fps phone target
  has been measured on real hardware. Every frame rate here comes from SwiftShader.
- **Real phones.** Touch was only tested with Chromium's Pixel 7 emulation and synthetic
  CDP touch events. Real iOS/Android browsers, notches/safe areas on physical devices,
  multi-touch edge cases and on-screen keyboard behaviour for journal names are untested.
- **Safari and Firefox.** Only Chromium has been run.
- **Audio on any device.** Sounds are generated live with WebAudio. Their mix and spatial
  placement were not listened to; only that the nodes are created without errors.
- **Pointer lock in a real desktop browser.** The headless tests look around with mouse
  drags, not locked-pointer motion.
- **Long sessions.** Memory over hours of walking, and IndexedDB quota behaviour, are
  untested.
- **Followers in every place.** Followers were tested through the bell squeeze, the crossing
  (wading) and on open ground with 15 people, including save/reload. Ladders and rungs,
  the cave spiral, tight cottage doorways and the generated families have not been walked
  with a group. A follower that falls more than 14 m behind is placed back near you rather
  than pathfinding, which can look abrupt.
- **Many followers on real hardware.** Every follower costs nothing extra in draw calls
  (all people share about 15 instanced meshes, +35 calls measured with 20 followers
  including shadows), but CPU cost of 50+ followers was not measured.
- **Most generated families walked by hand.** Each has been built and rendered. Only the
  caves have the automated walk-through, and only the hamlet cottage has a journey test.

## Known weaknesses (seen in the screenshots)

- Cottage interiors are dark. The hearth is a flat ember patch with no warm light thrown
  on the room.
- Sinkhole rims read as a dark rocky dish around a central well, and a few slivers show at
  rim edges.
- The dye-house recess is dark.

## Developer notes

- `?dev` shows a position, fps and draw-call overlay.
- `window.__game.companions.devRecruit(n, window.__game.player)` adds n generated
  followers on the spot. It is for tests and screenshots only (journeys 2, 4 and 7 use it to
  stage a group); in play, people join only by being spoken to.
- `window.__game.tp(x, z, yaw)` from the browser console moves the walker. It is a
  developer tool for tests and debugging; the game has no teleport.
- `GENERATOR_VERSION` (src/world/worldgen.ts) is stored in saves. A save made with an
  older generator is never deleted. Its journal, names and map are kept, the start card says
  the land has been redrawn, and you wake on the river bank. Saves rotate through backup
  copies. "Begin a new walk" asks first, then puts the old walk aside in an archive slot instead of deleting it.
- `tools/dev/profile.ts` prints a floor profile through a cave mesh.

Code layout: `src/world` (provinces, rivers, planner, recipes, chunk meshing, caves),
`src/sites` (builders for each family), `src/player` (controller, collision, input,
interaction), `src/render` (painted textures, sprites, atmosphere, hands), `src/ui`,
`src/save`, `src/audio`, `src/people` (other searchers, followers, the instanced figure renderer).
