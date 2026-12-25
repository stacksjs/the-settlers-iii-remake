# Browser playthrough checks

Tested locally on 2026-12-21 UTC with Bun 1.4.4 on macOS ARM64, based on
`450b3142a1239b78dddc63d75b3b9cded1312395`. These checks exercise the
browser implementation and the shared simulation. They leave the Gold
roadmap issues open.

## Reproduce

Use the two local servers and asset verification described in the
[README](../../../README.md#verify). The same-origin API provides login.
The automated checks used a separate SQLite database and the CI auth
configuration. Browser reports live in `storage/framework/runtime/shots`.
Only non-media diagnostics are selected for CI upload.

## Generated campaign checks

Run `bun run test:campaigns` to play the generated missions. For a single
mission, add its slot name, for example `bun run test:campaigns base-roman-06`.
Each test starts from the mission's normal opening stock, uses player
orders and advances the same local computer controllers as Play. The
strategies know the layout of the generated maps. Scouting orders target
likely approaches, and attacks require a visible fort.

The runner saves during play, restores the checkpoint and repeats the
remaining orders. It compares the final checksums and checks the economy
audit in both worlds. Every slot writes its orders and winning save to
`storage/framework/runtime/campaign-playthrough`. With all slots present,
`bun run test:campaigns --verify-series` launches them in order through
the campaign menu's unlock rules. Before each win, the runner removes the
starting castle through the simulation's demolition command. The inspector
protects the castle. This exercises the loss of the final fort without
simulating an enemy attack. It restores a save between the command and
the next objective check, verifies the failed objective and compares both
checksums. After recording the defeat, it reloads the progress record,
checks that the unlocked missions are unchanged and starts a retry. The
retry must match the opening checksum. It then restores the winning save,
checks its objectives and reloads the progress record before proceeding.

All 73 generated missions across nine series passed loss, retry and
victory checks. The winning saves used Gold 0.18.0, Roman 0.39.0,
Egyptian and Asian 0.22.0 and Amazon 0.23.0. Winning runs used
743 player orders. The 57 Gold and two Amazon runs were replayed for
the new versions. The other 14 winning saves were verified against
unchanged opening identities.
The runs covered one tutorial, eight gold races, ten territory
objectives, 26 island expeditions, 20 land conquests and eight timed
defenses. All 64 transitions unlocked the expected mission after restoring
progress. On this machine, I ran the slots individually using
`bun --smol scripts/campaign-playthrough.ts <slot>` before the series check.

The [per-mission results](generated-campaign-playthrough.json) contain
the rules profile, simulation ticks and checksums. The winning save must
match the opening rules and content. The final tick records when the strategy
checked the result, which can be later than the winning event. A null next
slot marks the end of a series.

Mission CD Egyptian 5 exposed a difference between a running settlement
and a reloaded save. Demolishing a building cleared part of a neighboring
farm's protected ground. After restoring at tick 8065 the farmer planted
elsewhere. The simulation now tracks overlapping reservations. The
two-site regression in `tests/unit/engine-audit.test.ts` checks this
without a full campaign run.

## Victory on the supplied single-player map

Run `bun --smol scripts/demo-siege-playthrough.ts` with the local demo
archive. The script verifies the archive and map against the inventory,
loads `Map/SINGLE/demo.map` at seed 1, and keeps the Normal Roman computer
opponent. The map SHA-256 is
`f07da93f2ff9c33ca2ff706259dc82f03a4353d4d14cb2a3e758b49aa2e8eeb1`.
Only player orders change the opening settlement. No extra goods, units,
sight or terrain edits are supplied.

The first 23 orders enabled the lake assault. The Amazons expanded toward the mines, shifted
the gem mine's working area, built a war gong and stored gems on ground
its wheels could reach. Two large temples provided the manna and a priest
for Disperse Fog. The player targeted the Roman tower at (186, 146)
while visible. The gong started with six charges, followed a 329-step
route and fired twice from (185, 162). A local save at tick 23550 kept
the first wave in flight. At tick 23670 the tower was gone, four charges
remained, both world audits were clean and the uninterrupted and restored
checksums were `237672e7`.

The next 28 orders captured nine towers and used two more charges on
the Roman stronghold. The player dismantled eight captured towers to
release guards for the next march. At tick 33757 the last tower was
visible at (138, 35). The final attack completed the imported objective
`defeat-p2` and fired the victory trigger. At tick 33878 the victorious
world had checksum `d1e9ae84`. Repeating the order from the approach
save and reopening the victory save both matched that checksum.

A separate branch from the approach save dismantled all four Amazon
towers through the normal confirmation path. Only the last demolition
warned about defeat. The loss persisted on reload. This exercises the
loss condition without attributing it to an enemy attack.

Run `bun --smol tests/browser/demo-conquest.ts http://127.0.0.1:3450/`
against the authenticated test servers for the mobile finish. The test
opens a portable save made before the last attack at 390 by 844. It
chooses Mobilize army, finds the visible fort, confirms the coordinates
in Fine aim and advances at 4x. The result survives Continue Playing.
The browser portion covers the last assault. The preceding orders run
in the shared simulation with the same computer opponent.

The mobile run passed 22 checks. The focused suites passed 245 tests
across 32 files. For local practice, `bun --smol scripts/demo-practice.ts`
opens each saved file again with the game's portable-save reader. The
three checkpoints are the opening at tick 0 (`49321e85`), the crossing
at 23670 (`237672e7`) and the final approach at 33757 (`5647f04b`).
The 121-tick replay of the final attack verified through `d1e9ae84`.
The files and screenshots stay in ignored local storage.

| Local check | SHA-256 |
| --- | --- |
| `scripts/demo-siege-playthrough.ts` | `b19eafc5e2374f99638bcc4d67ee70e39382810545b5e75ca9f8f9e5c75357ef` |
| `scripts/demo-practice.ts` | `2b6682b2067959fc63b7fa3f989581a106969ffa81d3604e1382840db87282d9` |
| `tests/browser/demo-conquest.ts` | `66faf889a43746b8f007610a5c24443b135cb1e4208374343b13d8ff5c44d3c2` |
| `tests/unit/fort-finder.test.ts` | `8b10058a89209f5615a1a5fe18e744a514d504c3110580b65041cb2733d942d9` |
| `tests/unit/lake-siege.test.ts` | `02f847af1f173f6c927a8d3558e6a7801f7b827db1031ed6c84e73d42a546606` |
| `storage/framework/runtime/shots/demo-conquest-victory.png` | `1a9b511dcd7cd5fe9128946a49813a2dc3675d6afd7b42fb592c01f3a1603815` |

These checks cover this supplied scenario under the engineering rules.
They do not verify original timing, other maps or campaign progression.

`tests/unit/lake-siege.test.ts` checks the absence of a foot route from
the settlement and a minimum firing distance of 17 on the loaded map.
A separate guarded crossing exercises victory, fog, physical ammo,
impact time and save continuity without local media. Amazon 0.23.0
and Gold 0.18.0 give the gong a maximum range of 17 and a 32,768-node
search budget. Previous saves retain 12 and 12,000. These values are
engineering choices pending S3-062 observation. The browser checks
covered 51 siege operations and 55 imported-map checks separately.
The full lake assault ran in the shared simulation.

## Guided training on T1

For S3-076, supply the local US demo and select **Tutorial terrain >
Guided training**. The option also works on an individually imported file
with the same SHA-256. The unmodified duel remains the default. The short
campaign tutorial and the Quick play sandbox keep their own rules.

The demo archive contains 59 English instructions in
`Gfx/Siedler3_07.f8007e01f.dat`. The unit suite verifies the member and
the NUL-delimited block from offset 207965 to 217811 exclusive. The app
stores new instructions in English, German and French. The game never
needs the text archive at runtime.

| Source | SHA-256 |
| --- | --- |
| T1.MAP | `395575b4f5d97e3d521003d18c3c574ad2b97ac22b17c4f7bd7efb63ed42be98` |
| Text member | `1f9a1477787fd8a5ed645d825f508a8e414b39fbfb5462a402bcfd2267e8610b` |
| Instruction block | `292b341c66d1622c635c5ed666bc52d0e685369539f80a49396b5551c3704ba5` |

| Prompt numbers, starting at zero | Adaptation |
| --- | --- |
| 0 to 6 | Use the existing map, time and restart controls. No progress awarded for opening the map. |
| 7 to 15 | Produce logs, planks and stone. |
| 16 to 22 | Garrison four forts, house settlers and renew timber production. |
| 23 to 30 | Deploy five geologists, locate both minerals and extract coal and iron ore. |
| 31 to 33 | Smelt iron, build both smithies and a medium residence. |
| 34 to 45 | Produce meat and bread, target the river and make room for the second farm. |
| 46 to 51 | Build barracks and more housing. Scout north with a thief. |
| 52 to 58 | Claim 88 gold bars, recruit ten new soldiers and defeat the northern opponent. |

The placement coordinates, objective thresholds, mission timing and Normal
computer opponent are engineering choices. The original executable's
triggers and behavior remain unverified. The new goals accept different
build orders. A sign expiring or an eastern tower being dismantled after
the garrison task leaves that task complete. The recruitment check counts
weapons issued to soldiers. Losing the last active fort ends the mission.

Run `bun scripts/demo-training.ts` with the verified archive. This follows
the current guide, checks site legality, sends ordinary commands and
waits for production and garrisons. The run opens each portable save
again and checks its inventory and checksum before continuing. Use the
printed folder under `storage/framework/runtime/settlements` for practice.

| Stage | Tick | Completed | Checksum |
| --- | ---: | ---: | --- |
| Opening | 0 | 0 | `ab3d84a6` |
| Survey | 7396 | 6 | `8a70ce87` |
| Northern assault | 30512 | 14 | `5caa6abe` |
| Final attack replay end | 32013 | 15 | `6c9a08f4` |

At 390 by 844, the map library test opened training, placed three buildings
with touch, advanced production, saved and reloaded the next objective.
Run `bun tests/browser/demo-conquest.ts http://127.0.0.1:3450/ "$folder/03-Assault.settlers.json"`
with the printed folder. The 29 checks covered importing the save,
mobilizing troops, finding and targeting the tower at 101, 42, winning
with all 15 tasks complete, cancelling a retry and returning to the
paused opening through Play Again.
Run `bun tests/browser/demo-replay.ts http://127.0.0.1:3450/ "$folder/04-Victory.replay.json"`
for the recorded attack. Its 24 checks followed the order, released and
restored the camera, matched the simulation checksum, stepped back before
the outcome and restarted playback.

## Local demo map library

For S3-006, S3-075 and S3-088, choose **New settlement > Custom map**
and supply the US Amazons demo archive from the [inspected inventory](../../fidelity/amazons-demo-inventory.json).
The reader checks its size and SHA-256 before inflating three known ZIP
members. It verifies the decoded sizes and hashes before offering a map.
Keep maps writes those three buffers in one IndexedDB transaction.
Autosaves and named settlements are independent. No archive, map data
or map screenshot is part of the CI report.

| Supplied file | Size in tiles | Player setup | Goal |
| --- | --- | --- | --- |
| `Map/SINGLE/demo.map` | 448 × 448 | Amazons against Romans | Authored defeat of player 2 |
| `Map/MULTI/Demo.map` | 640 × 640 | Four seats with team selection | Team conquest |
| `Map/TUTORIAL/T1.MAP` | 256 × 256 | Romans against Amazons | Default duel or guided training |

The default modes on the last two maps use engineering conquest rules.
The single-player map has a blank
English section and a German briefing and hint. Setup and Guide use
the map digest to select translated summaries. The original wording
remains available in the hint and portable save.

Run `./buddy test tests/unit/demo-maps.test.ts` with the archive present
for a byte comparison against the CLI reader. Tests also cover cancelled
and altered files, failed storage, retry and damaged copies. Run
`bun tests/browser/demo-library.ts http://127.0.0.1:3450/` against the
authenticated test servers. At 390 by 844, 101 checks covered rejection,
all three reviews, cancelling, keeping the maps, restoring them, starting
the mission, removing the library, resuming the autosave and switching
languages. The separate `tests/browser/original-map.ts` run passed 55
checks with the renamed individual file, including its portable save.

| Local check | SHA-256 |
| --- | --- |
| `resources/game/demo-maps.ts` | `de8850300ebb817d13d58cddb4478bb9200a25ade4e4f0d6ac8d9a2464514424` |
| `resources/game/demo-library.ts` | `38c65b6f121f6013f9bec268698b5a66a63f71bbcb94067e540b5764c6abe920` |
| `tests/unit/demo-maps.test.ts` | `3a5eb62edaf71eedd5c6e6883e5f55603b45ad50715930f8cc7664f104083f94` |
| `tests/browser/demo-library.ts` | `bfbe1b3b91cfe067f7854ee1d240cae5d7bc4f3be734038b5a3da16debf0d8c2` |
| `storage/framework/runtime/shots/demo-library-choices.png` | `de5b2914ffc0b77f8d7f4da9326e583045594558186b3f066738b4e5d0cc20e1` |
| `storage/framework/runtime/shots/demo-library-mission.png` | `70087cf97a1b61bee5c1c6fa2d64bc54d576ecc55663b5cd3ff51c2501ae2ce2` |

## Following orders on the supplied map

For S3-092 and S3-104, use the local directory printed by
`bun --smol scripts/demo-practice.ts` as `$practice`. Use the authenticated
test servers for the browser check.

```sh
bun --smol tests/browser/demo-replay.ts http://127.0.0.1:3450/ "$practice/04-Victory.replay.json"
bun --smol scripts/profile-playback.ts "$practice"
bun --smol scripts/profile-playback.ts "$practice" --planning
```

At 390 by 844, the replay passed 24 checks. Next order advanced to the
first verified frame after the attack at tick 33757. The camera showed
the Roman tower at (138, 35). Dragging and Center each released the
camera. Follow orders restored the same image. At 4x the browser
verified victory at tick 33878 with checksum `d1e9ae84`. Previous order
cleared the outcome and Restart cleared the target. The saved-games
browser suite passed 162 checks. A separate 5,000-tick browser fixture
matched `b413c661` on play, restore and replay.

For a backlog of local work, the controller finishes a tick and yields
after 10 ms or 32 ticks, whichever comes first. Replay seeks use the
same limits. An individual tick can exceed the time target. The clock
test spread 40 ticks over 20 frames while preserving every recorded
order and checksum. Multiplayer uses its own clock.

Each row below covers 300 ticks on the 448 by 448 map. All three paths
passed the economy audit and reached the same checksum. Times give
the median simulation work per frame in milliseconds in one Bun run
with `--smol` during local testing. The slowest recorded frame took
219 ms. These measurements exclude drawing and file loading. Native
hardware, frame rate and original timing remain unverified.

| Checkpoint | End tick | Checksum | Live | Recording | Seeking |
| --- | ---: | --- | ---: | ---: | ---: |
| Opening | 300 | `7b852096` | 12.3 | 11.8 | 11.5 |
| Crossing | 23970 | `1931dc51` | 14.6 | 13.0 | 13.1 |
| Final approach | 34057 | `e8d89f12` | 12.4 | 12.2 | 12.4 |

The planning run uses a second Normal controller to read the Roman
player's observation for 800 ticks per checkpoint. Only the game's
controller submits orders. Limiting nearby searches, sharing a soldier's
route search within a decision and avoiding repeated island searches
preserved the following results. Each digest covers the ordered pairs
of tick and proposed orders before and after the changes. The full
51-order run again ended at tick 33878 with checksum `d1e9ae84`.
The focused suite passed 347 tests across 47 files, including scouting,
island settlement, recovery from shortages and combat for all four
civilizations.

| Start | Decisions | End checksum | SHA-256 of proposed orders |
| --- | ---: | --- | --- |
| Opening | 7 | `c41b6ca7` | `1c4baa694935bc5cc77854cdf9915972aa35d95462b773b1389a9243a1fcebbc` |
| Crossing | 6 | `261a7e24` | `99c95f457ec6ce3dda5c7d5662ae05bbfd262fb517815b29508a6a9949d05bfa` |
| Final approach | 6 | `e59448cb` | `8fedda66b42675e4c1e123071bb41666daf668c185ca0f2925e0da36521591f8` |

| Local check | SHA-256 |
| --- | --- |
| `scripts/profile-playback.ts` | `6ac94f3d1891a9ee65a2f74dfb52a6c162757bd2cc24b04bd1ca56507a7526ed` |
| `tests/browser/demo-replay.ts` | `3a644f071498bc8c95953d46527eb9d0b14e71daf898339f9084aaf260d67753` |
| `tests/unit/replay-orders.test.ts` | `71a6ea4b0648a3312a3712de6ca53acfb3d8af2d0cf530b44f24c3a81e6282c1` |
| `tests/unit/frame-ticks.test.ts` | `a296b5e81c26d4f7b893b3802aa8c617c281304f43ed66f5425cf6f584cb2287` |
| `04-Victory.replay.json` | `db64caac61cc83a25ea3ffed614fcdbb8ebe3dd65d037193ed88f524ecec4574` |
| `storage/framework/runtime/shots/demo-replay-victory.png` | `e9e0d26dea33a43bf7f74ae3d2b059958a850860980792c636812f6c7f065826` |

## Placed settlers and unclaimed supplies

For S3-006, S3-029, S3-038 and S3-055, a supplied map can place goods
on a tile whose ownership byte is 255. The two scenarios below previously
dropped all of those piles. The loader now preserves their coordinates
and quantities. Goods belonging to an omitted player stay excluded.

| Supplied map | Unclaimed piles | Goods at launch |
| --- | ---: | --- |
| Map/SINGLE/demo.map | 15 | 64 bread, 24 fish, 24 gold, 8 grain |
| Map/TUTORIAL/T1.MAP | 11 | 88 gold |

The single-player file has SHA-256
`f07da93f2ff9c33ca2ff706259dc82f03a4353d4d14cb2a3e758b49aa2e8eeb1`.
The tutorial has SHA-256
`395575b4f5d97e3d521003d18c3c574ad2b97ac22b17c4f7bd7efb63ed42be98`.
Both were decoded from the supplied archive. The tests compare every
neutral pile against the file and audit the resulting world.

Run `./buddy test tests/unit/imported-supplies.test.ts`. The generated
`makeFrontierMap()` fixture has SHA-256
`2767fe2362404c7612d7c5de78aea4ac358e0db96c2e78e8945fa01142e75a21`.
With seed 12 and Gold 0.17.0 it starts at checksum `12f13f4e`. An
authored carrier counts toward the default 30. The pioneer retains a
shovel, the swordsman keeps rank three and the thief can scout immediately.
A pioneer sent to (50, 38) at tick zero claims eight gold. The save at
tick 2 has checksum `91df2d73`. Continuing from it, replaying the order
and playing straight through all reach `0e94d48a` at tick 402.

A separate run finishes a tower and claims both the gold and bread.
The ledger records a transfer, so the goods count toward stock but
never production. An unclaimed pile cannot supply a delivery job.
The save tests reject reservations, invalid quantities, building
ownership and a mismatch between the remaining goods and the ledger.
The scout test restores a remembered pile outside current sight.
A live quantity is available only while the tile is visible.

In Chrome at 390 by 844, `bun tests/browser/original-map.ts <base-url>`
passed 55 checks. The downloaded 9,716,573-byte single-player save still
held all 120 goods. With `SYNTHETIC_MAP=1`, 105 checks passed. The player
found the thief at (46, 39), inspected eight gold with the keyboard, sent
the thief and found seven gold left after delivery. The 41 steps in
`tests/browser/thief-orders.ts` also passed, including a reload while
carrying an enemy plank. The focused unit suites passed 227 tests in
25 files across map loading, logistics, combat, saves and replay.

The fallback castle, workforce minimum, claiming and retrieval rules
are local gameplay decisions. The files establish placement. The
original executable's collection rules remain unverified. Earlier
saves retain their existing world without regenerating omitted supplies.

## Starting supplies on imported maps

S3-074 uses the same starting stock for generated and imported skirmishes.
Only maps with no building, settler or stack records offer a choice. Even
one record locks both controls, including records omitted by the simulator.
The supplied four-player map stores a resource code of 3. Its meaning is
unverified. Medium and workers only preserve the previous local default.

| Preset | Workers | Planks | Stone | Optional soldiers |
| --- | ---: | ---: | ---: | ---: |
| Low | 28 | 20 | 18 | 7 |
| Medium | 38 | 30 | 26 | 7 |
| High | 52 | 45 | 40 | 7 |

Run `bun tests/browser/original-map.ts <base-url>` at 390 by 844. All
three Chrome runs reported zero browser errors.

- With `TEAM_MAP=1`, 77 checks passed on the four-player map. Cancel
  cleared Low and the patrol. The second review kept High and the patrol
  through faction, difficulty and team edits. The military roster opened
  with seven soldiers. After reload and a named restore, the Guide showed
  the chosen start. The downloaded 31,795,325-byte save had 45 planks and
  40 stone recorded as created and seven living soldiers for each player.
- With the supplied single-player map, 54 checks passed. The opening
  controls were absent. The map retained its briefing, objectives and ferry.
- With `SYNTHETIC_MAP=1`, 86 checks passed. On the crowded island only
  four of seven soldiers would fit with High supplies. Starting failed
  without replacing the game. Discard cleared the error. A second attempt
  with Low kept the patrol and started with all seven soldiers.

The supplied multiplayer and single-player map SHA-256 values are
`aa0ce0c87b172657bbd8fdb627b23d6f1884900bd01caaad7af8a9724689fe08`
and `f07da93f2ff9c33ca2ff706259dc82f03a4353d4d14cb2a3e758b49aa2e8eeb1`.
The crowded island from `tests/fixtures/original-map.ts` has SHA-256
`a4193648d113d5c328d2ae74ccf42f3b23a29ba54697263b29ed5c31ab325958`.
The four-seat fixture without placements has SHA-256
`6903eda38ff3cdf6063b3bce6653e270b84f3bfaad2304020cd0556b7f0d899d`.

The loader tests check each profession and the full goods ledger at
launch for all three presets. They restore at tick 60, compare checksums
at tick 140 and verify the recording. Older saves without opening details
remain readable. The desktop skirmish test passed 87 steps at 1440 by 960.

## Feeding inland computer settlements

For S3-071 and S3-074, run `bun --smol scripts/imported-map-economy.ts --resume`
with the supplied archive. The script verifies the archive and map against
the inventory, then starts `Map/MULTI/Demo.map` with seed 1 and Crosswise
teams. The Egyptian player issues no orders. The three computers run
through the same local controllers as in Play. The script checks goods
accounting at ten points and reports each player's production, mine meals
and surviving soldiers. The optional second run starts at tick 24,000
from the first run's save. It compares all seven remaining checkpoints,
including the initial restore.

On this map the Roman side starts close to a river. Requiring a fishing
hut before building waterworks meant the coal mine ran out of food.
The first comparison at tick 18,000 showed 24 coal and no bread. After
adding the inland route, the same settlement produced 33 coal and baked
seven loaves by that tick. Coal can also come from a charcoal maker.
The isolated mine test checks extraction directly.

At tick 60,000 the three computers had each grown grain, baked bread,
mined ore, smelted iron and recruited soldiers. These figures are total
production except for the last column, which counts surviving soldiers.

| Player | Difficulty | Bread | Coal | Iron ore | Iron bars | Soldiers |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| P2 Romans | Hard | 13 | 89 | 40 | 37 | 14 |
| P3 Asians | Normal | 17 | 48 | 8 | 8 | 4 |
| P4 Amazons | Easy | 20 | 56 | 72 | 24 | 10 |

The Asian side exposed two more problems. An ally's distant shoreline had
stopped the search for local water. Once a river was found, the farm
stood idle with no planting space. Before changing the working area,
the settlement had no iron ore at tick 60,000. After the change, the
farmer had harvested enough grain for 12 loaves by tick 48,000, and the
iron mine had supplied eight ore. The final checksum was `769f2240`.
The comparison leaves the human idle and makes no claim about winning
the match or the comparative strength of the difficulties.

The [recorded production totals and checksums](imported-map-economy.json)
show ten measurements. The save at tick 24,000 matched all seven
checksums through tick 60,000. The focused runs passed 165 tests in
23 files. All 87 desktop skirmish steps passed. The generated missions
`base-roman-01`, `base-roman-06`, `mission-egyptian-05` and `amazons-03`
ended in victory with their previously recorded checksums, including
after a mid-game restore for each mission.

The four additional cases in `tests/unit/engine-ai-recovery.test.ts`
cover the following situations.

- Two settlements with identical explored ground issue identical scouting
  orders despite a hidden river on only one map. An isolated pond visible to
  a distant scout does not stop local exploration.
- A river is visible beyond the border. A pioneer extends the territory
  before the waterworks start and produce water.
- A farmer cannot sow in the desert. One working area change leads to a
  grain harvest without abandoning the growing crop.
- A hungry coal mine consumes bread from its own settlement's waterworks,
  farm, mill and bakery. A save made during construction and continued
  with a fresh computer controller reaches the same checksum.

The island invasion on seed 77 also exposed a pioneer order after landing.
At tick 27,120 the available pioneers stood on neutral or opposing land.
The controller now returns individual pioneers on its own ground to
carrying when the rules allow that order. `tests/unit/ai-invasion.test.ts`
checks recruitment, boarding, sailing, landing and taking the rival castle
without a refused order.

These are local simulation checks. Original AI priorities, balance across
other seeds and native play remain unverified.

## Choosing civilizations and computer opponents on imported maps

For S3-006 and S3-074, the supplied four-player map has four open seats
(civilization 255). The player can choose any of the four civilizations
for each open seat. Fixed seats keep their map values. Each computer
has its own difficulty, including allies. Changing teams keeps the
choices. Cancelling the import discards them.

In Chrome at 390 by 844, `TEAM_MAP=1` passed 65 checks. The test starts
Crosswise as the Egyptians with a Roman rival on Hard, an Asian rival on
Normal and an Amazon ally on Easy. The Guide showed the same lineup after
reloading and opening a named copy. That copy used 359,598 characters
in the library. The 31,756,428-byte download restored all four choices,
both alliances and the briefing with no simulation audit errors. The test
closes Chrome before opening the downloaded world to limit peak memory.

The mixed fixture passed 66 checks with `SYNTHETIC_MAP=1`. It has two
open and two fixed civilizations. In `tests/unit/original-map-loader.test.ts`,
an Egyptian start with a completed large temple earns one blessing from
Horus. The brewery is available and a winery order is refused. A save at
tick 120 restores the same computer policies. Continuing to tick 360
and replaying from the start give the same checksum. In a separate
opening with three computers, their second build orders arrived at ticks
60 (Hard ally), 120 (Normal rival) and 240 (Easy rival).

The defaults of Romans for open seats and Normal for computers are local
game choices. These checks cover the browser and simulation only.

## Team selection on imported maps

For S3-006, S3-074 and S3-075, the supplied four-player map
`Map/MULTI/Demo.map` has starts at (162, 125), (436, 171), (226, 474)
and (480, 498) on a 640 by 640 grid. The first byte of each two-byte
pair after the 33-byte layout name agrees with the named grouping in
every record. The second byte is still opaque. The decoder keeps the
original bytes and the importer applies this interpretation only when
the record has one pair per seat and every group index is in range.

| Layout | Starting sides |
| --- | --- |
| North vs. South | P1 + P2 vs P3 + P4 |
| West vs. East | P1 + P3 vs P2 + P4 |
| 4 Alone | P1 vs P2 vs P3 vs P4 |
| Crosswise | P1 + P4 vs P2 + P3 |

In Chrome at 390 by 844, run `bun tests/browser/original-map.ts <base-url>`.
The supplied single-player map passed 53 checks, including fixed
civilizations, fleet access, save recovery and mission hints. Set
`TEAM_MAP=1` for the supplied four-player map or `SYNTHETIC_MAP=1`
for the mixed fixture described above. Both team tests select each
layout, cancel, reopen and start Crosswise. A separate 1440 by 960 run
of `tests/browser/skirmish.ts` passed all 87 steps, including a peace
offer, a save and a reload in a generated two-team match.

The focused unit runs passed 131 tests, including 35 checkpoint tests. A direct start and a start after
previewing other layouts had matching checksums and unexplored enemy
castles. Demolition orders on both sides of a save verified each team's
victory, loss and simultaneous elimination. Twenty independent players
and nineteen allies facing one rival both resolved within the trigger
limits. Invalid layouts and custom goals targeting an ally are covered.
The tests also verify controller continuity, replay and storage recovery.

This is a local game with computer-controlled seats. Named groupings
are supported by the [supplied map](../../fidelity/amazons-demo-inventory.json).
Seat control, the default layout and team victory rules remain engineering
choices. Original executable behavior and native delivery are unverified.

## Production goals in imported and edited maps

For S3-006, S3-075 and S3-081 the new `goods-produced` condition uses the
player's cumulative production ledger. Harvests, workplace output and
conversions recorded there count. Starting supplies, captures and imports
do not. The count survives consumption and export. The existing
`goods-at-least` condition still checks stock, including opening supplies.
Saves and replays retain their own mission definitions.

The reproduction in `tests/unit/original-map-loader.test.ts` starts with
four units of wine. Before the change, a request to produce four units
had already awarded victory by tick 41. A newly imported map now shows
0 of 4 after saving and resuming. The same opening with the prior
stock definition still wins. A separate four-civilization fixture
combines production with two protection deadlines, a building target
and territory. Only a log from the working woodcutter earns credit.

| Local Chrome run | Result |
| --- | --- |
| `bun tests/browser/editor-mission.ts <base-url>` | 86 checks. Add **Produce goods** to Forest watch with four starting logs. The inventory shows four owned and zero produced. Gathering the fifth log wins. |
| `bun tests/browser/inventory.ts <base-url>` | 67 checks, including ship and donkey deliveries toward stock targets. |
| `bun tests/browser/original-map.ts <base-url>` | 51 checks with the supplied map, 43 with `SYNTHETIC_MAP=1`. Both include a separate production goal in the import preview. |

The editor export with the extra goal has SHA-256
`39600dbf3eed737921deb11c6ac1f2b9626bb796277ea584fe19d146ae832028`.
Its original template remains
`d8312f542dc4974a6075c2c8efab50d7562be6508063dae0539317e97cdba1d9`.
The two-log unit scenario saves at one of two and compares the resumed
and replayed winning checksums. The trade test delivers foreign iron
to a player with both goals. Only stock completes. The inventory test
processes a harvested log at a sawmill and verifies both counters.

The focused runs passed 127 distinct tests across mission, editor,
inventory, trade, map import, replay, campaign, skirmish and related
suites. Lint, application, tooling and template checks, asset verification
and the public build passed. Production semantics for imported files
remain an engineering interpretation. The three-byte goal layout is
unverified against the original executable. The supplied demo maps
do not enable that goal.

## Restarting a local game

For S3-074, S3-075 and S3-090, **New settlement > Restart this game**
and the local result screen use the same confirmed action. A successful
restart stops any active recording, clears selections and opens the
verified starting position paused. Campaigns still use their recorded
slot. The action is unavailable in shared matches and guest play.

The optional `local.restart` entry holds the first local game and its
SHA-256. The entry is compressed where supported. It stays separate
from the simulation checksum, network state and replay. Tick-zero saves
already carry the opening. A restart reuses one snapshot without nesting
older attempts. Existing saves missing this entry remain playable.
The reader checks the rules and content identities, lineup, map briefing,
mission definition and opening tick before replacing a running world.
The editor may already have executed the starting construction orders
at tick 1. High Meadow uses its verified handoff at tick 2049, checksum
`549f5e92`, with troop groups of two, four and six soldiers.

Run `./buddy test tests/unit/{local-game,checkpoint,saved-games,editor-ui,battle-starts,demo-training}.test.ts`.
The checks include the following cases.

- Resume each supplied map from two compressed generations and match
  the opening checksum after a fresh read. Both generations together
  fit within 2,000,000 serialized characters on each map.
- Preserve a lost T1 attempt after loading it and starting a separate
  attempt. Confirm all 15 goals are open and the first site is available.
- Run an island match with Easy and Hard opponents to tick 320.
  After a save, load and retry, the same orders and checksum recur.
- Reject a swapped, damaged or cancelled starting position without
  disposing the current settlement. A quota fallback can drop the new
  opening while retaining current progress and the previous generation.

The six focused suites passed 68 tests. The 390 by 844 demo library
check reloads the second training objective,
cancels a restart, then confirms and checks the first building, clock
and paused controls. The separate final assault test exercises Play Again
from a portable save. At 1440 by 960, `tests/browser/skirmish.ts` negotiates
peace with player 2 in a Riverlands team match, reloads the checkpoint,
then restarts. The original war with player 2 and alliance with player 4
return. The Amazon seat, seed 78123 and 5,735 tile target stay the same.

## Large named saves and full browser storage

For S3-090 and S3-091, import the supplied single-player map at 390 by
844, save twice, then choose **Saved games** and **Save a copy**. Before
this change, Chrome rejected the named save because the plain JSON
exceeded the storage quota even with both checkpoints compressed.

| Browser test | Result in the isolated Chrome profile |
| --- | --- |
| `bun tests/browser/original-map.ts <base-url>` | 49 checks passed. The named archive used 145,448 characters alongside two checkpoints. The downloaded file measured 9,713,984 bytes. |
| `SYNTHETIC_MAP=1 bun tests/browser/original-map.ts <base-url>` | 41 checks passed with four civilizations. The archive used 7,387 characters and the file measured 407,432 bytes. |
| `bun tests/browser/saved-games.ts <base-url>` | 162 checks passed. With storage full, Ridge remained available and the dialog offered **Download current game**. The downloaded Delta file restored the Egyptian settlement. Releasing the test space let the player retry with the same name. |
| `bun tests/browser/checkpoints.ts` | Two documents used the installed Craft storage host and Web Locks. After reaching the browser quota, generation 7 fit alongside generation 6. Damaging generation 7 through the host restored generation 6. With no room for a restart, generation 8 saved current progress, reported the omission and kept generation 6 available. |

Both map tests reloaded the page, opened the named copy paused, and
checked the map briefing and hint. The portable files also opened
independently and passed the simulation audit. These sizes come from
one run and vary with the state at save time. The test deletes its
downloaded files on exit.

The named library reads older plain archives and packs eligible entries
when a copy is added. It verifies the selected payload before use.
A damaged payload can be removed without decoding the other settlements.
Exported files retain the version 1 JSON format. A quota retry uses the
same expected checkpoint so another window's intervening save wins.

The focused unit runs passed 107 tests. The 44 checkpoint and named
save tests include cancellation, concurrent changes, a failed retry,
and a fresh reader for each of the three supplied maps. The runner
releases each map's two worlds before loading the next. Another 46 tests
cover local games, replay, rule selection and map import, and 17 cover
campaigns and briefings. Lint, application and tooling type checks,
template checks and asset verification passed. The static build produced
eight public pages. Play, Multiplayer and Watch require the running server.

These checks cover browser storage. Compression needs compatible streams
and cannot guarantee space for every settlement. Native lifecycle and
storage behavior still need separate verification.

## Choosing a tile with touch or a keyboard

For S3-088, run `bun tests/browser/map-target.ts <base-url>`. The test
uses the generated Roman settlement with seed 43. The initial checkpoint
has SHA-256 `0c2522fcd50fbd10a8508254f345f6810ababff29b2a0dbd72fa5076dd7b09f9`.

All 72 checks passed in Chrome with emulated touch input. At 390 by 844
the player previews a woodcutter's hut, moves northwest and southeast,
then tries to build on the castle. The site stays blocked and the dispatch
describes the obstruction. A tap selects another tile. Moving west to
the map edge disables the west button. The test samples the canvas
between the controls and dispatch to check that the red target ring
remains visible. Cancelling restores focus to the map. After confirming
the suggested site at (56, 40), the restored save contains the castle
and exactly one new site. Its inventory audit passed.

The same run saved the suggested tile as Timber, rejected X = 9999
and previewed (0, 0). G reopened the places list. Tapping Timber restored
the original preview. The browser test decoded the stored checkpoint,
verified the name and coordinates, removed the mark using the minimap
controls and returned to inspection with Escape. The map-target unit
tests cover rectangular maps, invalid entries, renaming at the 12-place
limit, checksum isolation and keeping the latest list on restart.
Online places stay in the local controller for the current match.
This run did not exercise a live multiplayer reconnection.

With the training assault save, the 32 checks in
`tests/browser/demo-conquest.ts` include entering (101, 42) with the
army mobilized, checking that the attack remains pending and confirming
it. The tower fell, all 15 training goals completed and Play Again
returned to the paused opening.

The test also checks German at 390 by 844 and French at 320 by 640
with larger text and high contrast. The coordinates fit on one line
and the six directions and confirmation each have a touch area of at
least 44 by 44 CSS pixels. The direction buttons follow the map lattice.
The ring, controls and wording are browser design choices. These runs
do not verify native input or physical devices.

The trade planner passed 110 checks. Cancelling a second waypoint
kept the first. Fine aim added a new stop at the displayed coordinates.
The player removed that stop and saved the original route. The field
orders and geologist scenarios passed 108 and 36 checks respectively.
The working area and canvas resize scenarios passed. The related unit
suites passed 103 tests across 17 files.

## Directing geologists and recovering hammers

For S3-037, S3-048 and S3-071, run
`bun tests/browser/geologist-orders.ts <base-url>`. The seed 43 fixture
starts with an equipped geologist outside the border at (78, 40),
eight carriers and a spare hammer. The imported checkpoint has SHA-256
`c9cf528a51e363ec75e06c75c0b255804bb4d038a6ff8548b6d7233b782ba52a`.

All 36 checks passed at 390 by 844 with no browser errors. The player
locates the geologist, cancels targeting, redirects the same worker to
(28, 28), then cancels a second worker's hammer pickup. This also clears
the map tool. The player recalls the first worker and reloads during
the walk home. The save still shows the hammer equipped. After the
worker reaches owned ground the player returns them to carrying.
Both saves passed the inventory audit. The campaign progression and
mine working area browser checks also passed.

Run `./buddy test tests/unit/geologist-orders.test.ts` for the eight
simulation checks. These include stale orders, another player's orders,
an isolated surveyor, old saves, replay and computer recovery of the
only hammer. On a 384 by 384 plain, an open route from (260, 260) was
too far for a search in every direction. If the search reaches its
limit, the geologist can now aim for one of the three closest active
strongholds and stop on the first owned tile along the path.

The two-player test in `tests/unit/seat-frame.test.ts` sent a new
destination from the owner and a recall from the opponent on the same
turn. The simulation rejected the recall. After reconnecting, the owner
still saw the new target. The other player had no survey orders in
their panel. Across the related specialist, AI, economy, campaign,
replay, profile and simulation suites, 270 tests in 29 files passed.

The orders, return policy and search limits are engineering choices.
The tests do not establish historical survey radius, timing or tool
recovery behavior. Earlier profiles retain their previous orders.

## Defeat and retry on a phone

For S3-076 and S3-082, run `bun tests/browser/campaign-defeat.ts <base-url>`.
The fixture builds a guard tower in Base Roman 1 and removes the castle
through a simulation order. Its starting checkpoint has SHA-256
`c8c5e551a52eb4f833b515f9c57941a20e8041e5be1afe1d4a2d1f101a264ba3`.

All 18 checks passed at 390 by 844. The player inspects the last tower
through History, sees the warning, keeps the tower, then confirms removal.
Previously, the autosave still showed the mission in progress because
demolition ran before the next objective evaluation. The new checkpoint
has a failed primary objective. Reload shows defeat, leaving the second
mission locked. Play Again restores the first castle. The warning and
retry buttons fit the viewport and have at least 44 pixels of height.

| Artifact | SHA-256 |
|---|---|
| `scripts/campaign-playthrough.ts` | `8bd8186784f6b37d75818df155c02ac4ea18549f81a387e89fb29aee95f0ee47` |
| `generated-campaign-playthrough.json` | `3759461183a1a2f5800a1d5c1fdb17c4c9e99d324f9d3adb9d8af3f3374e16c0` |
| `tests/browser/campaign-defeat.ts` | `d2d69e7c71b31167cf8c5298a49fd908a25b854ef3e4276b18aec6a4b8b7890e` |

## Demolition during live play

For S3-033 and S3-094, run
`./buddy test tests/unit/demolition-confirmation.test.ts` and
`bun tests/browser/multiplayer.ts <base-url>`. Every verified online turn
creates a new player view. Comparing its JavaScript object identity with
the original selection previously blocked valid confirmations. Within
one match the controller now checks the building ID, owner, location,
type and turn order. A local reload still invalidates an open decision.
Losing another fort during the decision requires a new warning before
the last completed tower can be removed.

The two-browser match passed 138 steps. Four verified turns arrived while
the host considered removing a woodcutter's hut. Confirmation removed it
from the host's seat and left the guest's hut in place. The host built
another hut. Both clients then verified their first 20 updates without
a resync. Recovery, treaties, the remembered quarry and opposite results
also passed.

| Test | SHA-256 |
|---|---|
| `tests/unit/demolition-confirmation.test.ts` | `f4db5a78a8300839e207b9ece321b85d76f097adef6917297d85d598c7600cf1` |
| `tests/browser/multiplayer.ts` | `60f48c02c6b55918ca1c12a0ba05f57ee237da4a3b4c453661bb756630b79573` |

Run `bun tests/browser/demolition-dialog.ts <base-url>` to check
cancellation, confirmation, focus, touch target size and the saved result.
The test passed at 1280 by 720 and 320 by 568 at scale 1, and 812 by 375
at scale 2. In an earlier run at 320 by 568, focus stayed on Tear down.
After adding diagnostics and checks for 44-pixel buttons, the full run
and three further runs at that size passed. The cause remains unknown.
The test file has SHA-256
`3769aa962f7df3a9d6b08f77f8c4da507050be17242bf3bd9c4028d81432f945`.

The browser progression check
(`bun tests/browser/campaign-progression.ts <base-url>`) completed the
first two Roman missions and boarded a ferry in the third. In this pass,
261 unit tests across 28 files also passed, including checkpoint,
mission editor, replay and multiplayer tests.

## Starting a game, loading saves and opening replays

For S3-090, S3-091, S3-092 and S3-104, run `bun scripts/profile-startup.ts` in
three fresh processes. Each run imports the engine, records four ticks
of an 80 by 80 Gold session with seed 43, restores it, compares its
checksum and opens its replay. Heap readings use Bun's JavaScriptCore
heap statistics after garbage collection. They exclude the renderer
and server. The table gives local medians on the same machine.

| Measurement | Previous catalog | Indexed catalog |
|---|---:|---:|
| Engine import | 311 ms | 48 ms |
| Heap after import | 72,269,255 B | 34,654,782 B |
| Restore including checksum comparison | 749 ms | 46 ms |
| Open replay | 910 ms | 27 ms |
| Heap with all three sessions | 75,469,774 B | 38,014,242 B |

The catalog held 116 entries in published order when measured.
Current rules load
at startup. Historical saves select by ID and version and still require
the recorded digest. Replays copy the selected rules to isolate playback
from later changes. Tests check selection, unrelated profile reads,
conflicting digests and expansion of the archived snapshots. The series
runner restored wins and verified defeat and retry for all 73 generated
missions. Its report matched the retained report byte for byte.

### Sprite memory and rendering

The offline converter packed the same 12,689 frames into a 4096 by
3339 sheet. The previous sheet measured 1024 by 17160. At four bytes
per pixel this reduces a decoded copy from 67.0 to 52.2 MiB. The PNG
grew from 11,193,226 to 11,276,758 bytes. The converter shares pixels
only when dimensions and complete RGBA data match.

`bun run assets:verify` checks the ordered frame keys, numbers, dimensions,
anchors and decoded RGBA hashes against the previous conversion. Both
sheets produced `5ea92c95bb2853c126110160afc467315f5ad500b5c8ae78cde3f2ef55ba83ad`.
The full manifests matched after omitting the sheet path, sheet dimensions
and packed positions. The production build matched all 140 local files.
Browser checks passed for 2,664 player color samples, shadow layers and
fog, and 33,760 and 134,977 arrow pixel comparisons at scales one and
two respectively. The replay browser fixture passed. A guest startup
run reached playable controls in 3,141 ms with caching disabled and
1,331 and 1,265 ms on return visits. All 18 signed-in mobile recovery
steps passed after simulated index and sheet failures.

The focused unit runs passed 252 tests in 33 files. The checkpoint and
saved game group passed on rerun after the first worker stopped before
reporting any assertion. Lint and application, tooling and view type
checks passed.

### Empty building selections and garrisons

The inspector now supplies empty lists when there is no crew, stock,
supply list or fort to show. The first completed tutorial had 12 list
warnings, and the storage run exposed another 136 for guard roles and
rosters. Both browser checks now reject those warnings and console errors.
Two earlier phone attempts lost the browser connection. The completed
phone run after the crew and stock changes had a clean console through
construction, reload, victory, translated menus and replay. After the
roster changes, storage passed 87 steps without console messages or
failed requests. All 34 garrison checks passed, including the phone
roster, marching reinforcements and protection of the final guard.

### Two-player stability

The initial two-browser match after indexing rules verified 20 turns
per seat without resynchronization, recovered a dropped connection,
rejoined on reload and reached victory and defeat. The local views
worker also exited intermittently with status 137. This occurred with
two single-player windows, even with sprite requests blocked. A separate
HTTP-only run returned 14 successful authenticated Play responses
before the connection reset during the eighth pair. The API stayed
available. These observations do not establish the cause.

After repacking, three match attempts lost the worker, including one
with rendering concurrency temporarily set to one. The original server
configuration was restored. With the process settings below, two
consecutive matches on one worker verified 20/20 and 21/20 turns
respectively. Both recovered a disconnect and a page reload, checked
alliance visibility and ended with complementary victory and defeat.
Neither needed a resync. For S3-094 and S3-095 this remains a local
result. The default worker still needs investigation.

The four-player run first lost the isolated API process. After restarting
that process with `bun --smol`, 45 spectator checks passed in three
browsers. A team retry lost its views worker. A fresh worker completed
132 checks in four browsers, including seat assignment, a phone player,
team chat, alliance visibility and the two team outcomes. The successful
runs show that the flows can finish. They do not establish continuous
availability.

To reproduce the two runs, keep the API and authentication setup from
the README. Use this command for the views process only, with the
README's example ports. The settings apply to this process and its
children. The application and its environment files keep their defaults.

```sh
BUN_OPTIONS=--smol BUN_JSC_useJIT=false BUN_JSC_forceRAMSize=268435456 \
BUN_JSC_useConcurrentGC=false BUN_JSC_numberOfGCMarkers=1 MIMALLOC_PURGE_DELAY=0 \
HOST=127.0.0.1 PORT_API=3478 API_URL=http://127.0.0.1:3478 ./buddy serve --port 3450
```

## Storage capacity and carrier orders

For S3-034, S3-047 and S3-049, run
`./buddy test tests/unit/storage-capacity.test.ts` and
`bun tests/browser/storage-capacity.ts <base-url>`.
Roman 0.38.0, Egyptian, Asian and Amazon 0.21.0 and Gold 0.16.0 check
pile availability again when assigning each delivery. Gold 0.15.0
continues to accept eight different goods into six castle piles in
the original reproduction. Its save restores with the same checksum.

- Fourteen carriers have one unit each of eight different goods to
  collect. Coal, fish, water, bread, grain and logs have priority.
  The six reservations survive a save. Planks and stone stay on the
  ground. Each reserved pile counts before its first delivery arrives.
- When construction needs the last stone, the pile stays occupied
  until pickup. A coal delivery then reserves one of the eight free
  places. The inventory reports seven remaining. Other players' piles
  are excluded. Save validation and the simulation audit both flag
  excessive pile counts and oversized piles.
- The 390 by 844 browser run passed 36 steps. With the castle full
  and a second store paused, a player requests storage for two planks.
  The inventory shows the pause and links to the store. Resuming moves
  both planks there. Pausing again and stopping plank storage leaves
  them in place after a reload. The test checks the actual saved piles,
  orders, pause state, ledger and large-text controls in German and French.

The six piles of eight come from the existing storage-area rule.
Castle storage, assignment timing and pause behavior are engineering
assumptions. Space for a good does not guarantee a route or a carrier.

| Artifact | SHA-256 |
|---|---|
| `tests/unit/storage-capacity.test.ts` | `092535aac7c4521eb8045d194d4de2ad04610a5527ca7b42ed8208819e8bb07c` |
| `tests/browser/storage-capacity.ts` | `65f1eec591cdb41874057950995e290ac85f1b6e04f1a6538e85f87732789ce6` |
| Opening browser checkpoint | `13a299ccf34db627f35906adc4907b0fa5e688adf96c699940eac6fc37a07efd` |

The storage pass included 270 passing unit tests in 30 files. The
phone tutorial, storage inspection, inventory, production, working area
and demolition scenarios passed. The production view build matched all
140 local asset files. Lint and both type checks passed.

Multiplayer stability remains open. Of six local runs of
`bun tests/browser/multiplayer.ts <base-url>` during this pass, one
completed. The host and guest verified 21 and 20 turns respectively,
without resynchronizing. The other five runs lost the Stacks views
worker with exit status 137 at different points. In the last run the
host could not rejoin after a reload. The API was still listening.
This happened on both test port pairs, including a repeat on the same
servers as the success. The cause was not established. These results
limit the earlier multiplayer evidence to the runs described.

## Sharing the carrier reserve

For S3-035 and S3-031, run `bun tests/browser/carrier-reserve.ts <base-url>`.
The 390 by 844 browser scenario passed 34 checks. It uses
`tests/fixtures/workforce.ts` with four carriers, a woodcutter's hut,
two shovels, one axe and a 75% reserve. The Gold 0.15.0 checkpoint after
dispatching a pioneer has SHA-256
`6343b746228fbfceb309acbf98c27864beead7ebcbc48fcc94b5dfe03ac67590`.

- Gold 0.14.0 assigned both the pioneer and the woodcutter, leaving two
  carriers against a quota of three. In a separate sawmill scenario it
  refused the pioneer when a carrier was delivering a log, even though
  three carriers could remain. The earlier profile retains both outcomes.
- In Gold 0.15.0 the pioneer takes the only spare carrier. The hut
  waits. Raising the minimum to 85% shows the shortfall without taking
  back the pioneer. The player restores 75%, sets separate caps of
  eleven builders and nine diggers, and checks the German and French
  controls with larger text. The inspector offers a 50% minimum.
  Taking that option lets the hut hire a woodcutter and produce a log.
  The saved game has two carriers, a pioneer and a woodcutter. The
  inventory audit passes and the browser reloads the new settings.
- `tests/unit/carrier-reserve.test.ts` restores during tool collection,
  verifies replay and tests a real delivery alongside pioneer and thief
  orders. It also checks that a computer player waits for a spare carrier
  before ordering another specialist. A suspended house contributes no
  people until resumed. Four arrivals change the quota from three to six.
  Separate seat, construction and ferry tests check each player's own
  totals, free crew and availability aboard ship.

Roman 0.37.0, Egyptian, Asian and Amazon 0.20.0 and Gold 0.15.0 share
one reserve for civilian, specialist and military assignments. Exact
rounding, eligibility and the inspector shortcut are engineering choices.
These checks do not establish original timings or native input behavior.

## Island staffing and the second fort

For S3-073, run `./buddy test tests/unit/ai-colony.test.ts tests/unit/ai-territory.test.ts`.
The ten cases passed. In the peaceful version of the generated Roman 4 map,
the computer player sent both local haulers to claim ground before the
residence was built. It now waits while a pioneer is working. A treeless
landing gets a forester and woodcutter before the sawmill. With 21 carriers
out of 68 people, the 30% minimum blocked the sawyer even with a saw in
storage and eight logs in the mill. The rival can temporarily free one
worker and return to 30%. The test checks the island mill's own output
for a plank, then checks the inventory audit. The colony can expand
between completing storage and finishing the residence. The test now
measures the increase in held island tiles from the opening of storage
through completion of the sawmill.

Run `bun run test:campaigns base-roman-04` for the same map at war.
All four attackers entered the captured castle. The expedition can
select them again for the visible tower. The order leaves one on guard.
With seed 2388, twelve orders won at tick 6512. Restoring the checkpoint
at tick 5912 (`652e64c2`) reproduced the winning checksum `ef5e872a`.
The full series results above include this route.

| Fixture | SHA-256 |
|---|---|
| `tests/fixtures/workforce.ts` | `b33d3bb904b03da6e03a8e2c629be22854cb9383dbaa6f0fcf8ce6f88cde8688` |
| `tests/unit/ai-colony.test.ts` | `88591a706eb30b070c04cde0e152f25d919cb0bb218bd86d5fb03a2eb71311b4` |
| `tests/fixtures/island-expedition.ts` | `92203b6d1ef1f8e4e908a918fdced9ca8050e35809ccabe202cefec5931bd09e` |

## Live turns during reconnection

For S3-095, run `./buddy test tests/unit/match-presence.test.ts`.
In both new cases the player has turn 1. The server prepares turn 2,
and the live stream supplies turns 3, 2 and 3 before the response.
Previously the guest tried to apply turn 3 first. The browser now keeps
up to twelve live updates during the request. It applies the server's
reply, drops repeated turns and processes the rest in order. Both an
incremental response and a snapshot produced the server's player view.
A gap in the retained updates still requests a fresh snapshot.

The first browser run reported a resync by the end of treaty changes.
A subsequent run lost the test API and the following sign-in returned
HTTP 502. After restarting the test API, `bun tests/browser/multiplayer.ts <base-url>`
passed 130 steps. The host verified 20 updates and the guest 21 before
the outage. After reconnecting, the guest verified another 20 without
a resync. Reload, treaty changes, alliance visibility and opposite match
results passed. The touch workforce check then passed all 34 steps.
This exercise covers browser recovery. The cause of the test server
exit remains unknown.

| Test | SHA-256 |
|---|---|
| `tests/unit/match-presence.test.ts` | `3a874fb2febc9218a653083c88e05dc3eba3a043bdfb0c92bd599c15325e1ee0` |
| `tests/browser/multiplayer.ts` | `4463f43b4f0f8c31312e006595b35f538fda5d33b33d831f08b85afa7885249e` |
| `tests/browser/carrier-reserve.ts` | `406b5cbb7c0b9ab0f4a5d1403550d1e3d7306c09b306b088ce3be9fca52056a2` |

## Mine working areas and food distribution

For S3-043, S3-046 and S3-047, run
`bun tests/browser/mine-supply.ts <base-url>` with the authenticated
test setup above. All 44 checks passed at 390 by 844. The initial
Gold 0.14.0 checkpoint from `tests/fixtures/miners.ts` uses seed 31,
one marked coal vein and SHA-256
`e31b0e866ef3f8899bea7cd224a74aaed77b3935759d0d40775193c61a8c3fbc`.

- With all meals disabled, the player selected the hungry coal mine
  and moved its working area to a survey sign at (38, 40). The player
  enabled bread, opened the bread inventory, followed the link back to
  the mine and raised the share to two in Distribution. The inspector
  reflected the change. German and French fit at larger text size.
- The miner brought up three coal and left the six under the shaft at
  (33, 40) untouched. The checkpoint retained seven descents and the
  new share. After reload the player returned to the shaft. More coal
  came out with total consumption still at one bread. Both saves passed
  the physical inventory audit.
- `tests/unit/mine-supply.test.ts` moves the center during extraction,
  restores mid-cycle and compares checksums and replay. The inspector
  suggests only live, matching survey signs in explored territory
  owned by the player, within reach and outside the current area.
  All five mine types resume after deliveries are enabled. Pausing or
  exhausting a mine prevents new food orders. A picked load still arrives.
- `tests/unit/engine-distribution.test.ts` changes two smiths' shares
  after four coal loads are assigned equally. At weights three and one,
  the next four split three to one. Totals of five and three survive
  restoration. Reapplying an unchanged weight preserves the counts.

Roman 0.36.0, Egyptian, Asian and Amazon 0.19.0 and Gold 0.14.0 use
these changes. The published earlier profiles retain their mining and
allocation rules. Gold 0.13.0 still mines under the shaft even if a saved
order moved the marker. Its ineffective control is hidden. The working
area, share reset and meal yields are engineering choices. Original
timings and native play remain unverified by these checks.

## Concurrent tool and weapon production

For S3-045 and S3-084, run `bun tests/browser/smithies.ts <base-url>` with
the authenticated test setup above. The local run passed 49 touch checks
at 390 by 844. The initial Gold 0.13.0 save from `tests/fixtures/smithies.ts`
used seed 23 and SHA-256
`43eb1028a0f645dd479155668d20ddd53a67f699ed88f338fc0b075301e8e895`.

- The player ordered five shovels, a hammer and a bow, moved the hammer
  first and cancelled one shovel. The browser checked the pending list and
  bow weight against the save, reloaded, and observed the hammer and bow
  in production together. Cancelling one further shovel left three.
  The final checkpoint contained three produced shovels, one hammer and
  all three weapon types. The iron and coal counts matched and the
  simulation audit found no missing goods. Selecting a smithy opened
  its inspector. German and French queue controls fit at larger text size.
- `tests/unit/smithies.test.ts` also runs the same work sites with equal
  weights, no priority orders and 16 pairs of coal and iron. Gold 0.12.0
  made eight axes and eight spears. The new rules make four axes, four
  saws, four swords and four spears. A tick 140 save resumed to the same
  checksum as uninterrupted play at tick 980. The four standalone
  civilization profiles reproduced the balanced output at tick 1120.
- The tests replay both the old rotation and new orders. They cover
  unavailable inputs, zero weights, queue capacity, invalid requests and
  cancellation during work. `tests/unit/seat-frame.test.ts` submits orders
  from two seats. The private queue survives reconnection, and an edit
  based on the old order is refused after the first edit changes it.
- The 67 inventory steps and the sawmill production browser scenario passed.

Roman 0.35.0, Egyptian, Asian and Amazon 0.18.0 and Gold 0.13.0 use one
weighted rotation per owner and workshop type. Existing profiles retain
the shared cursor. The engine tests pin both sets of digests. The queue
controls, weights, capacities and timing are engineering decisions pending
original observation. The tests cover browser input and the shared simulation.
They leave native controls and matching original timings unverified.

## Local map review, scoring and large saves

For S3-006, S3-065 and S3-075, run `bun tests/browser/original-map.ts <base-url>`
under the login configuration above. With the locally supplied archive the
test selects `Map/SINGLE/demo.map` in a 390 by 844 touch viewport. Without
it, or with `SYNTHETIC_MAP=1`, the test uses a four-seat fixture. The
archive stays local. Its provenance and per-file hashes are in
[the map inventory](../../fidelity/amazons-demo-inventory.json).

- The supplied file passed 34 browser steps and the fixture passed 26.
  A truncated file showed an error. An unknown building goal offered
  unscored play. Discard and cancel preserved the paused settlement.
  The review showed the briefing, hint, goal and 15 piles on unowned land.
  Two saves fit on the device. A fresh page showed the map name, the full
  hint and a ferry at x = 83 in the military panel.
- `tests/unit/original-map-loader.test.ts` orders the same ferry from
  (83, 430) to (85, 430), saves mid-voyage and checks the resumed checksum.
  Other tests cover cargo ships, a vessel on land, a captured building,
  territory and goods goals, two protection deadlines and early defeat.
- `tests/unit/checkpoint.test.ts` advances each supplied map through tick 40,
  saves at ticks 40 and 60, reopens the checkpoint, then compares both
  simulations at tick 80. The table records local measurements in JSON
  characters. Each pair includes the previous generation. The figures vary
  with the compressor. All three audits were clean and all missions were
  still in play. Corruption tests recover the verified previous generation
  and protect unreadable saves from background writes.

| Map | First save | Compressed pair | Tick 80 checksum |
| --- | ---: | ---: | --- |
| MULTI/Demo.map | 31,743,652 | 709,680 | `4875cfd4` |
| SINGLE/demo.map | 9,702,131 | 286,508 | `d31c3103` |
| TUTORIAL/T1.MAP | 3,171,119 | 115,548 | `ee3a1ffb` |

The building target and protected seat indexing follow the pinned JSettlers
reader at `6ad8c4230a4aa4cd21840f8cb59a38344e41c3e0`. Active buildings,
minutes, cumulative output for new production goals, one-time goals,
team grouping, Roman defaults for open seats and default conquest are
engineering choices.
Custom file import runs separately from the Quick play tutorial. Unsupported
map sections and scenery remain, and early simulation checks do not establish
campaign completion or original timing. The version 3 checkpoint requires
gzip decompression. Small plain checkpoints and downloaded saves retain their
existing formats. Only browser storage was exercised on a running client.

## Sound during construction, combat and reconnects

The S3-087 browser check runs with `bun tests/browser/audio.ts <base-url>`
using the login above. It measures Web Audio with an analyser at the output
of the game channels. The report records counts and signal levels without
saving audio. The browser run used a 390 by 844 touch viewport.

- The game requested the six supplied WAV files once. With music and ambience
  muted, placing a woodcutter's hut played one 157 ms sample. Finishing
  construction played one 1027 ms sample.
- The player imported a local game containing two swordsmen, one controlled
  by the computer. The browser detected repeated combat at 4x and checked
  health loss in the new checkpoint. The simulation test also sampled
  exactly one attack cycle apart to catch a missed strike when the remaining
  cooldown looked unchanged.
- A failed audio activation kept sound off. A retry succeeded. Muting cut
  off active notes and hiding the page suspended playback. Returning to
  the page resumed music on the same context without replaying past orders.
  All four volume settings and the spoken alert preference survived reload.
- The device voice test used a controlled list of voices. A remote French
  voice and a local German voice produced the fallback tone in French.
  A local French voice received the French preview at the selected gain.
  Changing languages cancelled the line.
- The room test sent orders from two seats, decoded private updates, loaded
  a fresh snapshot and applied the next turn. The listener heard only its
  own accepted placement. Tests also covered visibility, cloned event windows,
  repeated events in one tick, priority, overlapping effects and disposal.

The 71 audio steps and the 55 campaign steps passed. The first successful
duel run recorded three combat cues before pausing and one audio context.
The duel save payload had SHA-256
`2911a70923de3090716760e2eab79c3b2db91de58c3da74124313a49b6245bf3`.
The related unit runs passed 215 tests in 27 files.

The supplied sounds are documented in the [import receipt](../../content/import-receipt.json).
The sample choices, synthesized faction music, wind, fallback tones and
device speech are engineering choices. Original music and voice recordings,
matched original timing, physical speakers, installed voice quality and
native audio hosts remain unverified.

| File | SHA-256 |
|---|---|
| `resources/game/audio-scheduler.ts` | `35adbe2dd29c3267f3762eb3c1c7801cbcf616987c1011bffca88338f744e1d5` |
| `resources/game/audio-web.ts` | `f209700ecbaf44d7746241634ba49443b3fbe6c236539d92b92221e58b615ad0` |
| `resources/game/controller.ts` | `feddcb33e0f1969f488bb671b2d4818adac0ffa52fc0ad246f9f3d956a35aaac` |
| `resources/game/i18n.ts` | `0fd0aceda95304815588c29657e7c0725be4668cb8e865d9654bd3524aae972e` |
| `resources/views/play.stx` | `c4d2a69f9cfc75499ee34abab0e3c0c0f8d7266b5ff0b213a3923c8c428f101f` |
| `tests/browser/audio.ts` | `b5cc52725a4fa1329dedce74218daaeff1ac0cb501ff7724b3a340ae7ab23d16` |
| `tests/browser/campaign-steps.ts` | `c92cd6420665f724807edc660687a3c3e7c2053c834e76751513d60cd2547a69` |
| `tests/unit/audio-gameplay.test.ts` | `0b02028ac10e4fb8f7ff1890f2e0c45d16578ec02fa43ac69ed46eb4e22d1b45` |
| `tests/unit/audio-scheduler.test.ts` | `ff9c504bb03d39e4f953813ad200529cfcd8a7b73a41db78cfc61c8dfc5382d5` |
| `tests/unit/audio-web.test.ts` | `3bf304109ae11251770046492063810d849e9efffa1bb8f361221cdd387b549b` |
| `public/assets/settlers-original/sounds.json` | `994c9fb70bc8e1cd27da8f9ef277d130c441301844640d4216e90450471322db` |

## Campaigns and building controls in three languages

These browser and simulation checks cover part of S3-088. The game keeps
stable mission IDs, objectives and progress in saves. It reads the live
win condition for the selected language. A territory briefing shows the
growth percentage. The live goal shows the required number of tiles.

- `campaign-briefing.test.ts` compared German and French starting goods,
  targets, unlocks and campaign options against English for all 73
  generated missions. It also switched the display language for six
  running missions and checked the simulation checksum and goal progress.
- `inspection-complete.test.ts` checked costs, descriptions and offerings
  for all four civilizations. `workplace.test.ts` followed an axe pickup,
  a worker on the way and disabled log deliveries to a sawmill.
- `tutorial.ts` completed the tutorial twice in 146 steps at phone width.
  The run restored a checkpoint, won in English, reloaded with German and
  reduced motion selected, enlarged the text and won in French. It checked
  the briefing, storage control, working radius, construction status and
  replay. `campaign-progression.ts` won the first two Base Roman missions
  and put recruits aboard a ferry in the third in 86 steps.
- `working-area.ts` used 82 steps to check the German opening prompt
  and French map announcements. Enter placed one building. Shift+Enter kept the tool
  active. An occupied tile left it active for another try. Placing the
  next sawmill with a pointer returned to inspection. The test uses
  browser DOM events for the modified key and pointer sequence.
- `control-frame.ts` checked the guide, keyboard navigation and layout at
  six viewport sizes. `inventory.ts` passed 67 checks of stock, transport
  and delivery controls. These are desktop Chrome runs with resized viewports.

The unit runs passed 227 tests across 33 files. The checks covered
campaigns, placement, deliveries, skirmishes, combat and multiplayer
snapshots. The browser scenarios use the isolated login described above.

| File | SHA-256 |
|---|---|
| `resources/game/campaign-messages.ts` | `d1604046be09eb4dc9fd6eb2909f8e65f9fa2a6a90ef3b0f86195c4bd1f8369c` |
| `resources/game/campaign-briefing.ts` | `ac4a725753673d6acaf9bec54f2eb882483a7671bf83c861e727178428d5ef1b` |
| `resources/game/controller.ts` | `4a5d7eee4f202c8194890a76c64e3103d7861f079d320d6fc9d6e542b588e014` |
| `resources/game/workplace.ts` | `49e5571e8ca36591b5268712fe1d95113aeadbf6afa6ffb92745dc9e60dc760e` |
| `resources/views/play.stx` | `e631a63e1d66aafc4f99e6d9806f6f13ec69b0ddeef166b75da0e780113412a9` |
| `tests/browser/tutorial.ts` | `e21b4a855f9b0a5b88b9b87ad11e240e926c5ee1b5e6b3017282e6aea1e7f128` |
| `tests/browser/working-area.ts` | `ee2caf2d4cc7c9e1d8f98277686edfd2690dd0c4d929d4830cef0a49a1a99acf` |
| `tests/browser/campaign-progression.ts` | `5f7c28b62c2a9025c5fdfa6e657df54265f0a92823b390d143c5abe174e71581` |
| `tests/unit/campaign-briefing.test.ts` | `b3b9020770e80f80c4294994a3ce60972b278a8c2c40bb9da00208ea8b7a94df` |
| `tests/unit/inspection-complete.test.ts` | `27f01a1c69bb2bc5643110a728bd37535406362f66d16ff8808295ff110884a4` |
| `tests/unit/workplace.test.ts` | `5880981b0d1ecf33f19e528b00197824d2f567cddf2f1e03424349bac13314e9` |
| `tests/unit/i18n.test.ts` | `94bde87ea9bb1c879158bb517fb76be0d3f5f295952774cc45204e0e30d6318b` |

## Private player views and duel openings

These checks cover browser play for S3-094 and recovery for S3-095.
The Bun simulation retains the full map. Player browsers verify checksums
of their own observations, including after a reconnect. The server replay
test independently verifies the complete simulation for 40 turns.

- `tests/unit/seat-frame.test.ts` checked snapshots, per-seat updates,
  short and long recovery, damaged updates, other players' settings,
  unrelated treaty offers, unobserved deposits and automatic seeds.
  The four-seat case compared goods, visibility and owned
  land to the server session. Breaking an alliance removed live settlers
  and retained the last observed buildings at the next visibility refresh.
- The drawing test checked a moving body and shadow at the midpoint
  between two updates, reduced motion and removal from view.
- For seeds 1 through 32, the original duel had 37 of 64 starting
  positions without visible stone and one without trees. The same sample
  on `duel-128-v2` had both resources at all 64 positions. The measurement
  counted tree and stone object IDs at visible tiles after `duelSession`
  initialization. The original generator remains available as version 1.
- The seed-zero production test used the two players' filtered snapshots
  to suggest woodcutter and stonecutter sites. All four construction orders
  succeeded. After 3,000 further simulation ticks from the server
  checkpoint, each had at least 16 logs and 26 stone. The version 1
  crossing-traffic fixture still uses seed 269246.
- `bun tests/browser/multiplayer.ts <base-url>` passed 130 steps. Each
  browser verified 20 updates with no resync before the outage. The guest
  recovered past the quarry order and saw only two live buildings. An
  alliance revealed all five. Ending it left the host with three and the
  guest with two. The guest's HTTP snapshot retained the remembered
  stonecutter after shared sight ended. Both players saw their result.
- `bun tests/browser/team-lobby.ts <base-url>` passed 132 checks in four
  browsers. Allies shared live buildings from the start and saw the first
  allied castle fall before the team result.
- `bun tests/browser/watch.ts <base-url>` passed 45 checks in three
  browsers, including a pause, reconnection, simulated latency and the
  outcome for both perspectives. The observer used a phone viewport.
- Grouped Buddy runs passed 427 tests in 71 files. Terrain cache and
  replay checks passed in Chrome. The terrain checks compared 128815
  pixels at scale 1 and 131119 at scale 2. Pickier and both type checks
  passed. The separate public build produced eight pages and matched all
  140 game assets. The three signed-in pages used the dynamic server.
- The first combined build and browser rerun lost the local test API.
  The final checks used a separate build and fresh loopback servers.
  Screenshots include `mp-match-host.png` and `team-lobby-default-chat.png`
  in the local shots directory. These runs do not measure server capacity,
  native behavior or original-game balance.

| Test | SHA-256 |
|---|---|
| `tests/browser/multiplayer.ts` | `e43e7c9897a3f8c263a1b202c1a39797413b7633e34b6fa039b746fb8b4930c4` |
| `tests/browser/team-lobby.ts` | `a9723c634828bf374478db3b0fb7e88d1a3d0bf04d4c4cb43f33cb6143338fa8` |
| `tests/browser/watch.ts` | `4710c621d40710f8e941526b807b0dcf979b3e27c9fa7af09f60eb0001bf37b4` |
| `tests/unit/seat-frame.test.ts` | `67f207521cdc288bc8e7f30f3e0b28a372056cb9b2d284eb55b0225060587a03` |
| `tests/unit/match-presence.test.ts` | `eccf81ee99b04719d82c85148f30c65a98196af80c66927b4afc2fcebf562d3e` |
| `tests/unit/multiplayer-recovery.test.ts` | `943b094fc52f1be46070120abb04b46e4ac8606280db835894bbf003184da1f2` |
| `tests/unit/multiplayer-room.test.ts` | `665c94f3b510d070da5f7001c99e958da155ff47058bdd8f82a878439399b57e` |
| `tests/unit/placement-traffic.test.ts` | `8d7b6733a46beeae8ef738eb418148aaf41065695e70826156a18f0b644801d5` |

## Watching a match from a shared perspective

These runs cover browser observers for S3-096 and visibility of the
observer payload for S3-094. They used one local server, two signed-in
players and an independent spectator account. Spectators are off by
default. The server projects only the selected player's shared scene.

- The first run exposed a quiet stream disconnect. The API's default
  idle timeout was ten seconds and the stream's heartbeat was fifteen.
  With a four-second heartbeat the three browsers stayed connected
  through a twelve-second quiet lobby.
- `bun tests/browser/watch.ts <base-url>` passed 45 checks. The viewer
  used a 390 by 844 touch viewport and watched both sides of a duel.
  A guest enabled, withdrew and enabled sharing. The viewer switched
  perspectives, zoomed, panned, centered, saw a pause during the guest's
  departure and stayed on the same side when the guest rejoined. An
  offline interval and 250 ms of simulated latency tested recovery.
  Both players finished without resync. The losing and winning views
  reported their respective outcomes.
- The room tests checked denied seat actions, default privacy of legacy
  saves and both sides of a restored duel. The fog tests checked
  remembered terrain and buildings after a hidden intervention and
  demolition. The spectator retained the last observed state.
- The four-player run passed 128 checks. The two-player recovery test
  verified 20 turns per side with no resync before the outage. The
  grouped tests passed 419 tests across 69 files. Terrain cache and
  replay browser checks passed. Terrain comparisons covered 128815
  pixels at scale 1 and 131119 at scale 2.
- Pickier, application, tool and template type checks passed. The public
  build generated eight pages with 140 matching game assets. Play,
  multiplayer and watch ran dynamically with authentication.

This earlier run predates the seat views above. It used complete
simulation snapshots for seated players. Native support and observer
capacity at scale remain unverified.

| Test | SHA-256 |
|---|---|
| `tests/browser/watch.ts` | `4710c621d40710f8e941526b807b0dcf979b3e27c9fa7af09f60eb0001bf37b4` |
| `tests/browser/online-player.ts` | `542ccccf15b680ec4a3f0c894dfbe0bb5c116fc4dea48085dc7f9b687807976c` |
| `tests/browser/team-lobby.ts` | `54465eab01590f17ff71302d1600a7c7b9103283ee7d16043b5c56c477992340` |
| `tests/unit/match-watch.test.ts` | `466f455e2c2dd4d86983a614e369d1e44a7a2298ccd3aee88ab8c6c964183d9b` |
| `tests/unit/fog-memory.test.ts` | `4c8c4e7b923b7c40925f6f1a7f23755a25816c4d7b05c03004889c2b89df6768` |

## Chat and reconnection in browser matches

These runs cover part of S3-096. All messages used isolated browser test
accounts and a local server.

- The first host opened a lobby stream before the realtime hub existed.
  The stream now starts the hub on demand. A fresh server passed 118
  four-browser checks without browser errors. The expanded
  `bun tests/browser/team-lobby.ts <base-url>` run passed 128 checks.
  It set each host policy, checked both opposing seats' chat responses,
  sent public and team messages, and exercised separate drafts, muting,
  literal text, unread counts and the read-only result. One browser used
  a 390 by 844 touch viewport. All four verified turns without resync.
- `bun tests/browser/multiplayer.ts <base-url>` exposed a failed history
  read while the guest was offline. After adding bounded retries, the
  guest received one unread message and the host saw the same message
  after reloading. Both copies verified 20 turns each without resync
  before the outage and continued to the match result after recovery.
- The grouped runs passed 378 tests in 59 files, including five chat
  tests. Pickier and the TypeScript and template checks passed. The
  public build produced eight pages with 140 matching game assets.
  The guarded pages ran on the authenticated server. Guest play still
  placed a woodcutter's hut on the local server.

This earlier run covered browser clients in one server process before
spectator support. Native play and filtered updates for seated clients
remain open.

| Test | SHA-256 |
|---|---|
| `tests/browser/team-lobby.ts` | `4252998f61581bc49d4c8cd2f6cc6946d07d5c2f4d29c6602e3bb474618d2167` |
| `tests/browser/multiplayer.ts` | `e4e1b580e0abeb42a728b6ee3401c77bd27ce5bece2391edb3804b08c2bd70fd` |
| `tests/browser/touch-controls.ts` | `742c4798a57e11a07e11c06f673d8453c6d8132bb0b6c136fb8cbd65e69ee6e4` |
| `tests/unit/match-chat.test.ts` | `4fa7a8d2c8d2a4b903a3d026ea4024ddcc5f0859f5ca542c57eb2d3a6d7bc0f4` |

## Four players in a live room

S3-093, S3-094 and S3-096 cover the lobby, simulation and online play.
These checks use one Bun server, browser clients and engineering rules.
These earlier runs predate chat. They do not verify native clients, spectator mode, visibility-filtered
network updates or compatibility with an original executable.

- The initial four-browser test exposed a capacity selector that still
  opened two seats. The updated test checks the selected capacity before
  inviting guests. Joining twice keeps a seat. When another guest leaves,
  the browser requests its current seat number again. Team choices stay put.
- `bun tests/browser/team-lobby.ts <base-url>` passed 84 steps, including
  the 390 by 844 layout. The host rejected an invalid seed, then chose
  Riverlands, seed 0, 128 by 128, low resources, patrols and a territory
  race. A shared team disabled Start until an opponent joined. Four players
  saw the same seat colors and the combined Gold profile. Romans and
  Egyptians faced Asians and Amazons. All four browsers verified live
  turns and reported seven soldiers, one ally and two rivals each.
- The two opponents removed their own castles through the order API.
  The match continued after the first removal. Both winners and both
  losers saw the team outcome after the second, with zero resyncs.
  An earlier run logged a browser error after the host result, before
  the check recorded error details. Two subsequent runs reached all
  four outcomes without browser errors.
- `bun tests/browser/multiplayer.ts <base-url>` verified 20 turns per
  client in the classic Roman duel with no resync. A dropped connection
  recovered and a reloaded browser rejoined before victory and defeat.
- The grouped test runs passed 373 tests in 58 files. They cover mixed
  rules, incompatible settings, duplicate seats, a saved four-player
  skirmish, old saves without setup data and deterministic continuation.
  Pickier, type checks and the public build passed. The eight public
  pages had 140 matching assets. The authenticated pages ran dynamically.

Test sources at the time of the earlier run had these SHA-256 values.

| Test | SHA-256 |
|---|---|
| `tests/browser/team-lobby.ts` | `c9d8c4ee8b2a25e1a8330eadf63098ff70286d1c52159ae812af915867b67715` |
| `tests/unit/multiplayer-lobby.test.ts` | `a8ee708e31c8d005b07834e699832afec44c5b0cd40a6b8615dfd56c34732ed5` |

## Starting a battle from the game

S3-074 covers skirmish setup. The patrol and the High Meadow encounter
are local gameplay choices. They use normal player orders and the same
AI and rules as the other local skirmishes. They do not establish the
starting forces or balance of any original map.

**New settlement > Skirmish > Starting army** adds the same seven
soldiers to every player. `tests/unit/battle-starts.test.ts` checks the
civilian default, an unknown option, repeatable starts at all three
resource levels, four civilizations in two teams and the economy audit.
The online room settings are unchanged.

**New settlement > Quick play > Play High Meadow** uses the same opening
as `bun scripts/high-meadow.ts`. The game advances a separate session in
short batches until the patrol is in danger. Cancelling or switching
tabs discards that session. Only the verified position can replace the
autosave. The map now has its own ID, `high-meadow-v1`, and seed 12047.
The first named launch failed because the renderer lacked a player
color mapping. The test now checks both slots before the scripted rescue.

- `bun tests/browser/battle-starts.ts <base-url>` passed 47 checks at
  390 by 844. The player launched a patrol skirmish, cancelled preparation
  without changing its checkpoint, restarted the battle, reloaded at
  tick 2049, recalled Group 1 twice and sent pikeman 58 to the healer
  from the map. A save restored him at 200 HP with a clean audit.
  Restart returned the patrol at 190 HP, the healer order and the
  three original troop groups. The new checkpoint matched `549f5e92`.
- Before computer opponents began treating casualties, the two recordings
  differed from their predecessors only in the content ID and seed metadata.
  The rescue reached checksum `e28b1d55` and
  the victory reached `b89d8a88`. The rescue replay SHA-256 is
  `5cb20e54d92c69ade5a89d55f69d39f0840c8e49d58d8569c2ea47f1252284d2`.
  The victory replay SHA-256 is
  `7ef80a6818b41c34ccd398a55899ef5815d014c259bd8634ad54ba5d8af571fc`.
- Grouped runs passed 370 tests across 57 files, counting the three
  player color tests once. All 73 saved campaign wins across nine series
  restored. The phone checks passed 108 field order steps and 31 healing
  steps. The guest demo placed a woodcutter. Pickier and both type checks
  passed. The static build produced eight public pages with 140 matching
  assets. Play and multiplayer require the running app with authentication.
- A configured 2v2 skirmish survived a save and reload. Two signed-in
  browsers verified 20 of 20 online turns without resync. One recovered
  after a disconnection and rejoined after a reload. The match ended
  with a victory for one player and defeat for the other.

## Directing an army after a reload

S3-052 and S3-088 cover group recall and touch controls. The roster and
the rule for centering scattered troops are local interface choices.
Only the resulting orders enter the simulation. A single-player save
now keeps nine optional groups under its local settings. Loading clears
the selection. Saves without group data start with empty slots.

- `tests/unit/troop-roster.test.ts` exercises overlapping groups, legacy
  and named saves, malformed rosters, other players, interrupted duty,
  the last guard, patrols and fog. `tests/unit/ferry-rally.test.ts`
  checks that a group aboard a moving ferry centers on the vessel.
- `bun tests/browser/field-orders.ts <base-url>` passed 108 steps.
  The first run showed that a patrol on (38, 37) silently ended because
  the tile was inside the castle footprint. Movement now targets the
  entrance at (39, 43). Both swordsmen reached it and kept patrolling
  over 350 ticks in live and restored simulations. The phone showed
  both patrols after reload with French labels, large text and high
  contrast. The input state SHA-256 was
  `678548e80a19b0c966c7195406c010b75d29b176c0187392c06cb934ca87cee5`.
- The 57-step desktop check opened High Meadow, paged through seven
  soldiers and filtered by profession. Both pikemen occupied (51, 53).
  The player assigned them to Group 3, saved a named copy, reassigned
  Group 3 to six troops and loaded the two-person copy. Recall selected
  only 58 and 59. Locating bowman 60 kept that selection.
- `bun scripts/high-meadow.ts` now preassigns the patrol to Group 1,
  its relief to Group 2 and the whole field force to Group 3. The
  grouped copy is also available locally as `High-Meadow-Patrol.settlers.json`
  with SHA-256 `0b155c55fff15208147e7e06fc837da2d371f1e91e5a62a25566bab8d4e5fbe6`.
  A further 28 desktop checks followed the retreat through the loss of
  swordsman 55. Group counts changed from 2, 4, 6 to 2, 3, 5. The
  script recalled Group 3 for the counterattack and reproduced both
  replay files below byte for byte.

Grouped runs passed 339 tests across 50 files. The phone checks for
healers and guards passed 31 and 34 steps. Saved games passed 156.
Both multiplayer browsers verified 21 turns without resync and
recovered a disconnected client. The previous 73 campaign wins
restored with the same report. Pickier, both type checks and the
eight-page view build passed with 140 matching assets. The local
server required login for Play and accepted a guest woodcutter order.

## Bringing a patrol home

Roman 0.34.0, Egyptian, Asian and Amazon 0.17.0 and shared Gold 0.12.0
enable direct treatment orders. The previous 91 profiles retain their
identities. Hut selection, duty protection and the interruption rules
are engineering choices. Original timing and priorities remain unverified.

- `./buddy test tests/unit/healer-orders.test.ts` starts with a sword fight
  on a 96 by 96 map, seed 47. At tick 70 the wounded swordsman at (48, 55)
  has 90 of 100 HP. The hut at (24, 51) is staffed. The test orders a
  retreat outside the automatic radius, restores it on the march and
  compares checksums with a replay. Other checks cover stopping the
  hut, demolition, new orders, garrison duty, foreign troops, an island,
  an invalid treatment destination and earlier profiles. The fixture
  `tests/fixtures/field-hospital.ts` has SHA-256
  `7d9c5771ff83eb28af048f20e10311d5f6b68064c451e4a87dcb6a6dd847c43d`.
- `bun tests/browser/healer-orders.ts <base-url>` ran 31 checks at 390 by
  844 with touch input. The player located the swordsman, sent him for
  treatment, checked the hut, saved, reloaded and resumed at 4x. The
  restored soldier reached the hut, recovered to 100 HP and left the
  wounded list. Both checkpoint audits and the browser error log were
  empty. The imported state had SHA-256
  `1fa0244f3ecc188ef696547f35e4da5de6593757525c806efbfcd3a4619aefd5`.

### Computer patrols and healers

For S3-055 and S3-072, run `./buddy test tests/unit/ai-healing.test.ts`.
The computer uses the same wounded roster and working huts as the military
panel. It checks explored land routes to the treatment spot or a neighbor.
It chooses one reachable casualty per decision, starting with the lowest
fraction of health. The next decision sees which bed the game reserved.
Scouting, attack, defense and ferry groups exclude patients on the way.

In the seed 47 patrol test a swordsman stays in combat at 85 HP, withdraws
at 30 HP, takes another hit on the way home and recovers to 100 HP. The
threshold of one third within six tiles of a visible enemy soldier or fort
is an engineering choice. The separate save and replay test compares the
restored computer's next three decisions and the final checksums. Unexplored
ground, a water barrier and a suspended hut prevent a dispatch.

With the shared Gold profile each of the four civilizations builds one hut
for a returning casualty, assigns a healer, treats the swordsman and keeps
a castle guard. The simulation checks for refused orders and accounts for
the goods. The town with ten planks keeps the construction reserve. These
scenarios do not establish original opponent behavior or balance.

### High Meadow

This local example uses a custom starting army. Generate a small
continent, seed 12047, with high resources, elimination victory, Roman
player and normal Egyptian computer. Give both sides three swordsmen,
two pikemen and two bowmen in addition to the preset settlers. Use
the shared Gold profile, standard mission and local AI. Build a
woodcutter, sawmill, stonecutter, forester and healer's hut on the
nearest sites to the castle, except the forester near the woodcutter.
Set the forester's work area to the woodcutter. After 1750 more ticks,
send pikemen 58 and 59 to (51, 55). Egyptian scouts hit 58 at tick 2046.
Order 59 to (21, 27) with a forced move and send 55, 56, 57 and 60 to
(35, 37) to cover the retreat.

The save starts paused at tick 2049, checksum `549f5e92`. Send 58 to the
healer and resume. He recovers at tick 2292. The Egyptian computer now
builds and staffs its own hut. At tick 2900 the live and restored games
match checksum `1a987de7`. Soldier 57 already has the bed reserved, and 59
is also wounded. The healer treats them at ticks 3025 and 3235. All
survivors are healthy by tick 3262. The first recording verifies 52 orders
through checksum `2b09192e` with the battle still in progress.

The second recording resumes from the save. After the rescue, recall
Group 3 and use **Ignore enemies** to march toward (74, 78). The player
chooses each fort from the visible targets, regroups near its door and
attacks. A guard stays in each captured fort. The castle falls at tick
4181. The first attack on the eastern tower draws the soldiers away.
Regrouping for another attempt captures it at tick 6189. The final tower
falls at tick 6506. The Roman victory and Egyptian defeat verify at tick
6524 after 44 orders, checksum `da207e0e`. Both recordings pass the
inventory audit.

Run `bun scripts/high-meadow.ts` to generate the save and both recordings.
The rescue replay SHA-256 is
`64596ea051353c49f14cca85a176df33a4fdabc7112fc7461ee8bcf178699b8f`.
The victory replay SHA-256 is
`c03852c01a68b9cf2a883fa25307bc5698d5ed3eaac7899f1881f6554c091b23`.
The exported settlement includes a creation time, so its file hash
changes across runs.

The phone browser passed 59 checks at 390 by 844 with emulated touch.
Run `bun tests/browser/battle-starts.ts <base-url> <recordings-folder>`
with the directory printed by the generator. The player saved a treated
patrol, restarted the battle and imported both replays. Seeking to the end
verified both checksums. Only the conquest showed Victory.

The earlier desktop browser passed 26 checks for treatment and the opening
replay and nine for the victory replay. The phone garrison test
passed 34 steps. Both multiplayer browsers verified 20 turns without
resync and recovered a dropped connection. The grouped test runs
passed 328 tests in 48 files. The 73 earlier campaign wins and both
River saves and replays still matched. Pickier, both type checks and
the eight-page build passed, with 140 matching assets. Play required
login and the guest demo accepted a woodcutter order.

| Local file in `storage/framework/runtime/settlements` | SHA-256 |
| --- | --- |
| `High-Meadow.settlers.json` | `c08fd69767729e4093bb33fdc74f84ce116077d4d059ed9b69cd27e76d984f07` |
| `High-Meadow.replay.json` | `4d393f10fefee9c65a604e3af618f345d2d2e73bcf696afe995dec0c268a7067` |
| `High-Meadow-Victory.replay.json` | `6c40ed6438fc524f5738470f06a15ced41b79fe224a449ece5d09042d3df23fb` |

## Reinforcing a guard tower

Roman 0.33.0, Egyptian, Asian and Amazon 0.16.0 and shared Gold 0.11.0
enable the new garrison orders. The 86 earlier profiles retain their
identities and automatic staffing. The ordering of field troops and
spare guards is an engineering choice. Original staffing priorities
and timing remain unverified.

- `./buddy test tests/unit/garrison-orders.test.ts` uses a 96 by 96 grass
  map with seed 7. At tick 200 a castle at (24, 48) holds three soldiers
  while the tower at (56, 48) stands empty. The test calls an infantryman
  and a bowman, saves on the march, checks reservations and compares both
  worlds upon arrival. The owner can cancel a call and release a guard.
  The last soldier stays. A call followed by demolition replays with the
  same checksum. Invalid assignments to foreign buildings fail on restore.
- With six columns of water between the forts, a mainland soldier cannot
  fill the island tower. The extra bowman at (61, 50) now takes that
  local post automatically. Previously he kept trying to reach the castle.
  The fixture in `tests/fixtures/frontier.ts` has SHA-256
  `8d5e2eb419a8c7f96c097885cad0d49668c169658973237cacf64e3c6d9144a1`.
- `bun tests/browser/garrison-orders.ts <base-url>` checked 34 steps with
  touch input at 390 by 844. The browser imported the one-player variant,
  chose the tower from Settlers > Military and called reinforcements.
  Cancelling and immediately recalling infantry while paused originally
  took a second soldier and left the only bowman unable to leave. The same
  guard now completes the step in progress and resumes the march. The
  panel displayed a refusal when no second bowman was available. After
  saving and reloading, both guards entered. Releasing one disabled the
  other guard's Release button. The checkpoint audit and browser error
  log were empty. The imported state SHA-256 was
  `9294a19e5fa4f0b2eb14e728df2b7e35b95b27ac1c2bbdd0d8f925907e8402ca`.

### River Watch

This separate skirmish uses the River Accord setup below. The player also
built a weaponsmith and barracks and enabled automatic recruitment. The
starting iron and coal became two swords, two spears and two bows. At
tick 3765 the castle held three soldiers while a swordsman and both
bowmen were heading to the tower at (48, 28). In the browser, the tower
showed three reserved places and then three soldiers inside. The replay
ran through 57 submissions to checksum `cd38f0b1`. The 24-step browser
check used the in-game file controls for both files. After the routing
change, both River Watch and River Accord reproduced their original
checksums. Advancing River Watch to tick 4565 left three guards inside
each fort and an empty audit.

The final grouped unit run passed 321 tests across 47 files. Both
multiplayer browsers verified at least 20 turns without a resync, then
completed recovery and opposing match outcomes. The 73 previous winning
campaign saves produced the same report with `--verify-series`. Lint
and both type check commands passed. The view build generated eight
public pages. All 140 assets matched. The live server accepted a guest
woodcutter order and required login for Play.

| Local file in `storage/framework/runtime/settlements` | SHA-256 |
| --- | --- |
| `River-Watch.settlers.json` | `800f3632653283dc8a679384548f038266e3482f02290c10ae597db3676820b9` |
| `River-Watch.replay.json` | `8169b53c8247dc92cf1618665c83c626922d880459fe2395e9d7de7a9c0119dd` |

## Diplomacy and interrupted deliveries

Roman 0.32.0, Egyptian, Asian and Amazon 0.15.0 and shared Gold 0.10.0
add explicit treaty replies and keep the recipient fixed during transport.
All 81 earlier profiles retained their IDs, versions and digests among
the 86 published entries. Restoring the 73 winning saves from the colony
run with `--verify-series` reproduced the
[previous report](colony-campaign-playthrough.json) byte for byte.
This was a compatibility check of the earlier victories.

- Run `./buddy test tests/unit/negotiation.test.ts`. A refusal keeps peace
  in force. A delayed reply after withdrawal fails. War recalls six stones
  from a cargo ship, even if peace returns before the ship reaches home.
  A pioneer claiming the caravan's destination cannot redirect the iron
  on the road. The owner must choose the new recipient. A stale draft
  and a save with an invalid recipient fail. The fixture SHA-256 is
  `c613254a14def28883fe810a9ab070040cdbad4adbf41e46e067901a1a798c87`.
- Run `bun tests/browser/skirmish.ts <base-url>`. The Amazon player
  offered peace to the Egyptian computer player. Reloading preserved
  that agreement, war with the Asian opponent and the Roman alliance.
  The faction labels were checked both times. All 87 steps passed.
- Run `bun tests/browser/multiplayer.ts <base-url>` with the test
  accounts. Two browsers verified at least 20 turns each and exchanged
  offers, refusals and agreements. The guest also played at 390 by 844.
  All 113 steps passed, including recovery and the final win and loss.
  One earlier run saw a resync while the web server was restarted.
  The repeat with a stable server saw none.
- `tests/browser/trade-planner.ts` passed 92 checks and
  `tests/browser/colony.ts` passed 67, including the displayed recipients.
  In all, 235 unit tests across 34 files passed in groups.

### River Accord

The local save and replay in `storage/framework/runtime/settlements`
use a medium Riverlands map, high resources, seed 78123 and a 2v2
territory target of 5735 tiles. The Amazon player has a hard Roman
ally and faces easy Egyptian and normal Asian opponents. The opening
orders offer peace to Egypt, build a woodcutter, sawmill, stonecutter
and forester, then center planting on the woodcutter. After 650 more
ticks, the player orders a small guard tower and storage area, marks
planks and stone for storage and advances another 2900 ticks.

The replay has 51 submissions including computer orders. Verification
and the imported save agreed at tick 3559 with checksum `7c02d2dc`.
The browser opened the file through Saved games and showed 3027 of
5735 territory tiles. The replay ran at 4x to the same checksum. The
16-step import check logged no browser errors. All seven buildings
were active. Both worlds agreed again at tick 4359,
with an empty audit and production totals of ten logs, twenty planks and
twenty-one stones.

| Local file | SHA-256 |
| --- | --- |
| `River-Accord.settlers.json` | `cb42ec9dc75ecd5e4ee5b0b94c0d5b80d92c98e605d25fa2790167e39286ccb0` |
| `River-Accord.replay.json` | `80afd1d087b083cef023caf54325ade4ffb471751bedf363a602cbf6fdb05ad8` |

The treaty and recovery policies are browser engineering choices.
Original timing and behavior, every convoy loss case and native
multiplayer remain unverified.

## Recognizing buildings on the map

The River Accord save revealed a plain block at the eastern border. The
Asian opponent held that tower. The Amazon tower already had an atlas
entry. The renderer now draws local pixel art for missing Asian and
Egyptian buildings. These designs use the settlement's flag color, have a
fixed ground position during construction, and share their design with
the placement preview and build menu. They are new illustrations.
Imported atlas frames still take precedence.

- `bun tests/browser/settlement-art.ts` checked 74 distinct buildings
  and icons against the current shared profile. It checked site frames,
  color, clipping, eviction and cleanup. The test generates
  `settlement-art.png` and `settlement-art.json` in the browser reports.
  Its source SHA-256 is
  `db0d58ae567cbefdceafa8ceb7c2981dfdac225f8838182edcd846a41f2b49a4`.
- `bun tests/browser/siege-art.ts` verified the four workshop icons and
  28 map sprites after the two drawing modules began sharing brushes.
- `bun tests/browser/amazons.ts <base-url>` switched from a Roman
  woodcutter to the Egyptian, Asian and Amazon catalogs. All 36, 38 and
  39 menu pictures respectively loaded. The last settlement received
  its woodcutter order and spent planks. The test passed all 46 steps.
  The two military menu captures and `saved-games-river-open.png`
  were inspected at 1280 pixels wide. The rival tower now carries a
  yellow flag and has a peaked roof.
- A further 29 unit tests across nine files passed for map scenes,
  placement art, construction and the sprite atlas. Lint, both type
  check commands and the view build passed. The build generated eight
  public pages and all 140 asset files matched. Play and Multiplayer
  require the running server with authentication.

## Planning and supplying a colony

Roman 0.31.0, Egyptian, Asian and Amazon 0.14.0 and shared Gold 0.9.0
introduce pioneer site plans and check both legs of a delivery before
reserving stock. The catalog now has 81 profiles. The 76 earlier
identities retained their digests.

- On a 390 by 844 emulated phone, `tests/browser/colony.ts` passed 66
  checks. It opened Westport through Saved games, ferried five carriers
  and a pioneer, claimed a beach and planned a storage area. It tried
  both cargo lists, removed goods, marked the shore and dispatched the
  shipment. After **Build here**, the crew completed the store at
  (61, 45). The test saved the settlement, reopened it and checked the
  simulation audit. It writes Westport and Eastbank copies in the shots
  directory. The lists contain the full building cost. They do not
  deduct existing island stock or dispatch a shipment automatically.
- `tests/unit/site-claim.test.ts` restores a pioneer at work and checks
  identical completion. It tests cancellation, invalid plans and invalid
  saves. Two more shipments supply a woodcutter and sawmill on the
  island. The workers produce logs and planks there. Continuing the
  earlier manual cargo test's Eastbank save through the same orders also
  produced seven logs and one plank by tick 13086. The Timber Bay copy
  restored with an identical checksum and a clean audit.
- `tests/unit/delivery-routing.test.ts` checks inaccessible piles and
  carriers, a pioneer connecting markets, the inspector and the previous
  rules. `tests/unit/ai-colony.test.ts` checks that a shipyard can be
  built from home. A mainland guard tower claimed an entire test island
  before the pioneers landed. Moving that island six tiles farther out
  restored the intended situation. The test now checks that the landing
  is owned and the island still has unexplored ground.
- [Fresh campaign results](colony-campaign-playthrough.json) record 73
  victories with 748 orders, all nine series and all 64 unlocks. The
  previous 73 victories still restore and reproduce the earlier report.
  Simulation checksums changed in 43 fresh runs. Only Mission CD
  Egyptian 7 and Amazons 4 changed their order counts. The island party
  now scouts the perimeter if its initial sweep misses a fort. Attacks
  still require sight of the target.

The unit run covered 963 passing tests across all 157 files in 33
groups, including reruns after the delivery and naval changes. Separate
browser runs passed 90 trade checks, 67 inventory checks and a mouse
ferry crossing. All three exported examples resumed for another 1200
ticks with clean audits. Timber Bay reached seven planks in that time.

These runs cover generated objectives, simulated input and a flat
Roman shore. Original mission behavior, device performance and balance
on scarce or steep terrain remain unverified.

## Island settlement by ferry

Roman 0.30.0, Egyptian, Asian and Amazon 0.13.0 and shared Gold 0.8.0
add carrier boarding and individual pioneer orders. The catalog contains
76 profiles. All 71 earlier identities retained their digests. A restored
Roman 0.29.0 settlement keeps its previous ferry controls.

- `tests/fixtures/colony.ts` starts a Roman port on a grass map divided
  by a channel. Its workers supply an existing shipyard that builds both
  ships. There is no settlement on the opposite bank.
- The earlier version of `tests/browser/colony.ts` passed 32 checks at 390 by 844. It writes
  `Westport.settlers.json` in the shots directory, opens the file through
  Saved games and loads it from the preview. Touch controls called five
  carriers, gathered a pioneer and boarded the party.
  Arrow keys and Enter sent the ferry east. The player landed everyone
  and ordered the pioneer to claim the island. The saved game restored
  six people on the far bank, owned land and a clean simulation audit.
- `tests/unit/colony.test.ts` continues through building an active storage
  area with a hammer, a shovel, two stones and two planks shipped to the
  claimed shore. A second pioneer stayed on the mainland. The suite also
  checks reservations, cancellation, departure, sinking, malformed saved
  orders and matching checksums after restoring a walk or voyage.
- The mouse crossing checks that landing stays disabled at sea and waits
  for the ferry to stop. The cargo landing and trade planner browser
  suites passed separately. Browser checks used simulated input. The
  construction sequence used simulation commands.
- Fresh runs of Base Roman 3, Base Egyptian 4, Base Asian 4, Amazons 4
  and Three Gods 4 exercised all five new profiles with 62 commands.
  Restoring all 73 victories across nine series reproduced the previous
  report byte for byte.

The ferry ranges, profession changes, pacing and colony balance still
need comparison with recorded reference behavior. The port fixture tests
a flat shore with sufficient stock. Hills and scarcity can change the
workforce and materials a colony needs.

## Inventory and blocked deliveries

The first browser inventory used the mission's stock count. It showed
three stone and four gold while Production showed six and five.
`tests/fixtures/trade-network.ts` (SHA-256
`8df06e26ae41c9182a9b39e400a2155fe97b79bd460d330c8c39dfbaf6681d35`)
reproduces this using normal shipbuilding, breeding and trade orders.
At tick 521, three stone travel by ship and one gold travels by donkey.
Inventory, the resource strip and Production now count those goods for
their owner. The mission still waits for delivery.

`tests/browser/inventory.ts` passed 67 checks at 390 by 844 with
Chrome touch emulation. The two input saves had SHA-256 values
`4e226dcff9a95d56ed067bd3b200e437cd6e2fb5c6cf71524a9cd6cdd96193d8`
and `eb55684aa889931f457412412b1b7693d549cd8eafd70cb462d93fc812ff7a89`.

- The saved cargo and carrier assignments agreed with the displays.
  Selecting the ship and donkey located their current map tiles. Delivery
  moved the stone objective from 3/8 to 6/8 and gold from 4/6 to 5/6.
  Restoring the new save retained the delivered stone.
- The second settlement was imported through Saved games. Its sawmill
  had no logs despite two free logs nearby. The log inventory led to the
  sawmill at (30, 42), and the missing input linked back to the inventory.
  Enabling deliveries let the sawmill produce planks. The saved settings,
  log consumption, plank production and economy audit all checked out.
- `tests/unit/inventory.test.ts` compares the two simulations through
  loading and delivery. It checks that uncollected reservations leave
  available supply, cycles visible piles, skips hidden and foreign
  locations and excludes another player's objectives. Map lookup uses
  current positions and requires the player to own the goods and vehicle.

All 98 tests in 16 focused unit suites passed with 6,112 assertions.
The 90 browser trade checks passed, as did the tutorial through victory
and replay, the production and save check, and the control frame checks
at six viewport sizes from 320 by 568 to 1440 by 960. The inventory
test itself used 390 by 844. The general layout checks cover navigation
and controls. They do not establish that every inventory translation
fits every screen. Lint, type checks, the eight-page views build and
guest woodcutter placement on the refreshed local server passed.

## Graphics startup and recovery

The local offline conversion used the existing pinned demo archive and Git
objects. The SHA-256 values for all 138 previously recorded outputs stayed
the same. The added `atlas-index.json` has SHA-256
`846593d23ab0dca55d93aa6d3ba05a1168d31951548952af42c38bff716078c7`.
The full manifest retains source selectors. The runtime index keeps all
12,689 frames, anchors, torso and shadow references and player slots.
The verifier checked 139 converted files, 52 interface images and six PCM
sounds. All 120 tests in 20 focused suites passed with 67,342 assertions.
An offline run with a missing archive made zero requests to a loopback
server and left the installed bundle intact. The demo still lacks the
requested Amazon small temple frame at file 43, sequence 35, frame 2.

`tests/browser/startup.ts` checks one index and one atlas per guest visit.
It records Resource Timing sizes and the elapsed time when the starting
goods and construction controls are ready, allowing two more animation
frames. The first navigation disables the browser cache. Two further
visits enable it. The time includes page load and polling. These samples
do not establish native or large-world performance.

| Local Chrome on port 3000 | Decoded metadata bytes | Transferred metadata bytes | Cache disabled | Repeat 1 | Repeat 2 |
| --- | ---: | ---: | ---: | ---: | ---: |
| Full manifest | 20,893,310 | 199,793 | 1,653 ms | 1,730 ms | 1,844 ms |
| Runtime index | 1,597,999 | 116,375 | 1,660 ms | 1,347 ms | 1,312 ms |

Each local visit still transferred 11,193,526 bytes for the sprite PNG.
The 92% reduction concerns decoded metadata. The first visit took about
the same time. This small local sample cannot predict network performance.

`tests/browser/play-recovery.ts` passed 18 checks at 390 by 844 in Chrome.
It interrupted the first index request, retried by touch, interrupted the
first sprite request and retried by pressing Enter. The checkpoint stayed
byte-identical after each failure. Its original save payload had SHA-256
`0d95bfb685b50ca1e93fa36fbcc1fb7a7faa235a5901eac452713d5a1592a3f8`.
The browser made three index requests and two sprite requests. Focus
returned to the map. One recruitment and a new save left 12 settlers
including one thief in the west and six planks in the east. The restored
world passed the economy audit. The four browser diagnostics were the
two expected disconnected requests and their resource errors.

The isolated QA views process exited with status 137 on several runs,
including one without Chrome after four successful rounds of login,
Play, home, index and sprite requests. The cause remains open. With
`BUN_JSC_forceRAMSize=268435456`, `BUN_JSC_useConcurrentGC=false`,
`BUN_JSC_useJIT=false` and `MIMALLOC_PURGE_DELAY=0` on the QA views
process, recovery, multiplayer, production and home passed consecutively.
Both players verified 20 server turns without resync. The test covered a
dropped connection, a reload, victory and defeat. These QA process
settings are separate from the local play server.

The views build generated eight static pages and copied 140 game files
including provenance byte for byte. Protected routes require live
services. Static generation still warns about the dynamic blog route
and skips three unreadable marketing images. On local port 3000 a guest
placed a woodcutter's hut and a signed-out Play request led to login.

## Thief orders, pursuit and delivery

Roman 0.29.0, Egyptian, Asian and Amazon 0.12.0 and shared Gold 0.7.0
add recall and evaluate relations when taking goods. All 66 earlier
rules identities and digests remain in the catalog of 71 profiles.
A restored Roman 0.28.0 save still uses the position where the raid
started as its destination and rejects the new recall command.

- Before the fix, a thief sent to scout on foreign land returned to
  that spot and still held the plank 1,400 ticks later. A raid ordered
  before peace or alliance also took a plank after the agreement.
  Other regressions included pursuing a concealed pile and walking
  repeatedly to and from a pile where a carrier stood.
- The seed 8 check starts with 12 carriers at the west castle and six
  planks at (74, 46). A thief scouts to (69, 46), takes one plank,
  walks back to reachable territory and puts the good down. A save
  during the return produces the same ending checksum. Another test
  recalls a thief in mid-step without cancelling the step or sending
  a different person back to work.
- A river on seed 17 cuts the return route. The stranded thief keeps
  the plank and raises a single warning across a save and 300 ticks.
  With six enemy swordsmen, some staff the castle and the field patrol
  spots and kills the thief. The dead thief's player owns the dropped
  plank. The other player retains the remaining plank. Neither side
  gains or loses goods a second time.
- The rules for the search, the return destination and diplomacy are
  engineering choices. The manual reference pinned in `rules.ts`
  supports the disguise, pursuit, pilfer command and slower return.
  These checks do not establish original timing or balance.

The mobile check at 390 by 844 passed 41 steps including an interrupted
raid, the scouting route, a save during the return and inspection of the
delivered stack at home. The browser save SHA-256 was
`0d95bfb685b50ca1e93fa36fbcc1fb7a7faa235a5901eac452713d5a1592a3f8`.
The local captures are `thief-orders-cargo.png` and `thief-orders-home.png`.
The CI report is `thief-orders.json`. The selection check and all 92 field
order checks passed. Two focused unit batches passed 153 and 156 tests,
respectively, across 35 distinct files.

The SHA-256 of `tests/fixtures/thieves.ts` was
`1f70c048cce41f8e9f06cf046efdb2e888ac8a027edff58e1e625458bdda4d28`.
The SHA-256 of `tests/unit/thief-orders.test.ts` was
`de617f421eec98b46b7fc82eefef11aa6de165ea2269afba544d9a7a11299b75`.

## Loading historical rules

The original browser catalog compiled all 63 frozen JSON files as
separate literals. `bun scripts/pack-profiles.ts` stores repeated values
once. The unpacker creates independent objects for each use. The complete
ordered JSON serialization of all 71 published profiles before and after
packing was identical. `tests/unit/profile-archive.test.ts` compares
each reconstructed profile to its source and checks archive freshness.

- Building `resources/game/engine/catalog.ts` alone with `Bun.build`,
  browser target and no minification, produced 9,911,882 bytes before
  packing and 964,092 bytes after. The archive is 629,359 bytes, SHA-256
  `d6a89bdd44b031757fdd53c650e7ffc5e05d37967fd613ed8dac193f92d87bfc`.
  These are local file sizes. They do not measure compressed traffic or
  time to first frame.
- After packing, the mobile thief run passed again. In multiplayer, the
  host had verified 21 turns and the guest 20 at the first checkpoint,
  with zero resyncs. Both clients recovered the match after a disconnect
  and reload and saw the final outcome.
- The last focused rerun after packing passed 143 tests in 13 files,
  including checks already counted in the earlier batches. Restoring
  the 73 saved victories across nine generated series reproduced the
  earlier report byte for byte. These were existing saves.
- Lint, application and tools type checks and the template checks passed.
  The final production build generated eight public pages. All 139 files
  under `dist/assets/settlers-original` matched the source directory.
  The build skipped three unrelated background JPEGs and the dynamic blog
  route. Play and multiplayer require their live authenticated routes.
  The guest demo at the local root accepted a woodcutter's hut order.
- Several local server processes exited with status 137 during earlier
  attempts, including after packing. The successful rerun used a fresh
  server and an isolated test database. The bundle reduction is verified.
  It does not establish that every cause of the exits was addressed.

## Priests and offerings

Roman 0.28.0, Egyptian, Asian and Amazon 0.11.0 and shared Gold 0.6.0
use diplomacy at the moment a priest casts. A truce can protect the
other settlement's gold while the priest walks. Carriers take only
their own civilization's offering to the temple. The catalog retains
all 61 previous identities with unchanged digests among 66 profiles.
Older games retain their original targeting and delivery rules.

- In the mobile browser check at 390 by 844, the seed 43 settlement
  earned 20 manna from 12 wines and a large temple. The player opened
  the eight choices through the temple. Conversion required 40.
  The Magic Eye cost 10, lasted six seconds and raised its next cost
  to 11. The player cancelled a journey, sent the priest again and
  saved en route with 10 manna. After loading, the priest reached
  casting range, changed 19 desert tiles to grass around (66, 55)
  and spent the last 10 manna. The restored economy passed its audit.
  See `priest-orders.json`, `priest-orders-panel.png` and
  `priest-orders-outcome.png` in the local browser reports.
- On seed 59 each computer player built both temples, offered 12
  drinks, earned a promotion and recruited a priest. Separate runs
  started with ingredients and no drinks. Each computer built its
  production chain, made and offered its own drink and earned a promotion.
  All 12 temple tests passed after adding assertions that the Romans
  and Amazons spent their remaining 10 manna on one scouting cast.
- The full unit run passed 929 tests across 150 files. After tightening
  mixed-faction save validation and adding three checks, a focused rerun
  passed 129 tests in 13 files. The mobile siege run passed 51 checks.
  The priest run passed 36 checks including the selection lock while
  aiming. The save menu passed 156 checks including a file round trip.
  Two browsers agreed with the server for 20 turns including recovery
  from a dropped connection and rejoining after reload.
- `bun run test:campaigns --verify-series` restored 73 victories across
  nine generated series and reproduced the stored report byte for byte.
  Separately, fresh automated runs covered the tutorial, Base Roman
  missions 1 through 4 and mission 4 in the other seven campaigns.
  These 12 missions used all five new profiles and 124 commands.
  Their checkpoints, ending ticks and winning checksums matched the
  earlier report. This checks progression and determinism. It does
  not measure spell balance or establish historical fidelity.

The production build generated eight public pages. All 139 files in
the game asset directory matched their sources byte for byte. Two
interrupted attempts preceded the successful standalone build with
`BUN_JSC_forceRAMSize=268435456` and `BUN_JSC_useConcurrentGC=false`.
Authenticated routes require the live server. The refreshed local
guest demo accepted a woodcutter's hut construction order.

The browser save SHA-256 was
`e47016107242552289b3938bf2232f2ef76972cde051121f9d94e5bce813b3af`.
The SHA-256 of `tests/fixtures/priests.ts` was
`1c68f278948dd692781db3ce33c98401b394087f384948af87c8618a481a6122`.
The SHA-256 of `tests/unit/priest-orders.test.ts` was
`faad993cbfba25f6833afd4c826bffce308f08f6ebcbd8ee6afc582b700db849`.
The SHA-256 of `tests/unit/ai-temples.test.ts` was
`d9d53fb1d65833d1f718001882072d4c42984c8dfae5b13e51d973357aa15d84`.

## Siege production and combat

The Roman 0.27.0, Egyptian, Asian and Amazon 0.10.0 and shared Gold 0.5.0
engineering profiles request supplies for queued engines. They apply
damage when a projectile arrives, provided its target is still hostile.
The 56 prior profile identities and digests remain available among 61
profiles. Those profiles retain their earlier timing. After this change,
`bun run test:campaigns --verify-series` restored the 73 saved victories
and reproduced the nine-series report byte for byte. This check reused
the completed games.

I also played 12 missions from their openings with the automated runner.
These included the tutorial, Base Roman 1 through 4 and mission 4 of
each of the other seven campaigns. The 124 orders exercised all five new
profiles. For each mission, the starting checksum, checkpoint, final tick,
winning checksum and triggers matched the earlier report. The runner
restored the checkpoint and repeated the remaining orders to the same win.

- Two final batches of `./buddy test` passed 219 tests in 26 files and
  135 in 19 files. Both included the seven siege operations tests, for
  347 tests across 44 distinct files. The second batch included the
  expanded legacy test and a corrected scene test. Its earlier assertion
  had expected a damage bar at launch. The new check observes an intact
  tower during flight and 65% health on impact after restoring the save.
- `tests/unit/engine-siege.test.ts` covers all four weapons, delivery,
  movement around obstructed ground, single-shot exhaustion, saving during
  flight and exact damage on arrival. `tests/unit/siege-operations.test.ts`
  covers stopping, order cancellation, surplus stock, unreachable supply,
  shared target destruction, a negotiated peace during flight and an older
  save. The seed 11 fixture in `tests/fixtures/siege.ts` had SHA-256
  `d150cc6d82ea725b14f33e254884b0dace7e785a4992c98799c58033efae784d`.
- In `tests/unit/ai-siege.test.ts` each faction started on seed 19 with a
  castle, workers, supplies and a scout near a hostile tower. The computer
  built its own workshop, equipped its engine and destroyed the tower
  within 8,500 ticks. The same opening with the scout farther away
  produced no initial workshop order. The test file had SHA-256
  `d29dd7f637259c768a407d1b9ecfaa5092ca86d83edf7dd3428a3031b7c3fdf8`.
- At 390 by 844, `tests/browser/siege-operations.ts` passed 51 touch and
  keyboard checks without browser errors. The initial save had SHA-256
  `1973e96ed1e48d4a3af48b460263d7801cbb107fdd4212316851601d778889d2`.
  Two orders became one after cancellation. The catapult loaded ten stones,
  restored its attack from a save, destroyed a visible tower and retained
  seven stones. A castle beyond sight stayed out of the target list.
- `tests/browser/siege-art.ts` checked 28 distinct sprites, four menu
  images, player colors, construction artwork, eviction and disposal.
  Local screenshots include `siege-art.png`, `siege-operations-workshop.png`
  and `siege-operations-fire.png`. The workshops and engines are newly drawn
  substitutes for missing atlas entries. Original artwork, timing and
  balance remain unverified.

## Results

- All 856 tests across 139 unit files passed in batches before adding the
  named save menu. After that change, 54 checks across six relevant files
  passed, including six new tests in `tests/unit/saved-games.test.ts`.
  After adding recording and playback, all 42 tests across the engine
  replay, local replay, local game and saved games suites passed.
  The minimap, controller, inspection, localization, fog, diplomacy,
  troop and military checks passed 63 tests across nine files.
  The construction and inspection rerun passed 175 tests across 20
  files with 7,517 assertions. The shared landscape and order helpers
  in `tests/fixtures/engine.ts` had SHA-256
  `feb0b235f1f4b97dd970f4e563102daf8975ae9525bf7368463560feaaad8745`.
- With trade planning enabled, all 884 tests across 144 unit files passed in
  24 batches with 111,613 assertions. A focused rerun passed 63 tests across
  nine files with 1,728 assertions. After the order helper began checking
  the command tick on restore, the SHA-256 of `tests/fixtures/engine.ts` was
  `45cba7572a195b7d17e3d80342ae0308d7b4ffa643bfd6517963bdb2701a99b0`.
  The SHA-256 of `tests/fixtures/trade-network.ts` was
  `29605cc122804e41492a8962dfdec051a9506202a29953d105f3e157c1f8c38e`.
- With shared camera gestures and field orders, 146 tests across 21
  relevant unit files passed with 18,217 assertions. These included the
  camera, troop groups, military, navigation, orders, saves, localization,
  multiplayer, scene and replay tests.
- `./buddy lint`, `./buddy typecheck`, `bun run typecheck` and
  `bun run assets:verify` passed. The template check covered 1,557 expressions.
- The editor run passed 75 tests across 14 unit files with 2,874 assertions.
  It covered the editor and its bounds, engine missions, local play, replay,
  control state, saves, progress, translations, player colors, skirmish
  generation and malformed data. All four templates accepted four players
  with changed teams, starting supplies and civilizations. A restored
  checkpoint and a recording reached the same winning state as live play.
  A holdout succeeded exactly at its time limit. An unfinished stock goal
  failed on expiry without reversing a completed population milestone.
- The final views build produced eight public pages. All 139 files under
  `public/assets/settlers-original` matched their build output byte for byte.
  The atlas SHA-256 was
  `2e357d230bf6bc1ffb1fc2ff56158652dfde6b368403abb39bfa009dda287665`.
  Authenticated routes require the running views server and API.
- Chrome 155.0.8059.84 passed 86 campaign progression steps, 60 army steps,
  71 skirmish steps, 89 tutorial and preference steps, 15 editor steps and 56 quick-play steps.
  These six reports recorded no console errors. The first audio activation
  exceeded the two-second assertion once. The unchanged test passed on rerun.
  At 390 by 844, the army priority button accepted clicks below the speed
  controls with no horizontal page overflow. The guest page also accepted
  a woodcutter site on the local server.
  The two-browser multiplayer run passed 54 steps. Both clients verified
  20 turns against the server with no resync before the disconnect test.
  The host verified at least four turns with the chronicle open, then
  selected the reported site and regained map focus. The test checks
  that the closed dialog is hidden and its button reports it closed.
- The named save and replay run passed 156 steps, including reading the downloaded
  campaign file after removing the browser copy. The first runs reached
  the last step but failed on asset requests after the server stopped.
  The rerun recorded no console errors. The phone tutorial passed again.
- At 390 by 844 the tutorial put the sawmill ahead of the woodcutter
  and selected both by their positions in the queue. A separate imported
  settlement had all seven materials on site, no builders allowed and
  log deliveries disabled. Opening the alert kept the inspector on screen.
  Allowing one builder and restoring log deliveries produced a plank and
  cleared the alert. In another settlement a temple led to the army panel,
  a promotion spent 10 manna and the first swordsman joined.
- Storage inspection passed 87 steps, working areas passed 57 and
  production passed 21. The full sawmill let the player mark surplus
  planks for storage. Demolition and cancellation passed at 1280 by 720,
  812 by 375 and 320 by 568.
- Chrome recorded a survey in Base Roman 1. Bun verified the downloaded
  file over 22 ticks with checksum `0c31b257`. Desktop playback, playback
  after file import at 390 by 844 and the live settlement saved after
  playback agreed. This recording depends on input timing, so the test
  checks agreement within each run. An altered first checksum stopped the
  viewer at the recorded starting tick.
- The fixed `tests/fixtures/native-retained-probe.ts` bundle had SHA-256
  `b1a3883a235a578ef152affb161572827fcbec7dd39c8614c4c8ecb5124b1c82`.
  Bun and Chrome both returned `b413c661` for the live, restored and
  replayed worlds after 5,000 ticks and 10,002 callbacks. Chrome yielded
  312 times with no failed requests or console errors.
- `tests/browser/control-frame.ts` passed at 812 by 375, 1024 by 600,
  1280 by 720, 1280 by 850, 1440 by 960 and 320 by 568. The guide's
  close button received pointer input after keyboard scrolling. The
  separate file import check also verified the 390 by 844 header.
  Each of the six layouts passed 59 steps, including a keyboard visit
  from the chronicle to a restored building and a paused camera move.
- The border scenario in `tests/fixtures/border-watch.ts` had SHA-256
  `744bfba2be589b8abb77590ec535cfa4cc49fc1b83ccf66aac9dc14848e411f7`.
  Loading the settlement at checksum `77251e03` showed two visible
  enemy soldiers. The warning cycled from tile (30, 42) to (52, 38)
  and back, then cleared when the campaign was loaded. A check on
  the text bounds guards against clipping the warning on a phone.
- From saved settlements, `ferry-crossing.ts`, `shore-landing.ts` and
  `vehicle-orders.ts` under `tests/browser` exercised embarkation, landing,
  cargo, shipyard, siege and marketplace orders. `checkpoints.ts` exercised
  competing browser contexts, stale saves, explicit reload and disposal.
- `tests/browser/trade-planner.ts` passed 90 checks at 1280 by 800 and
  390 by 844 with no console errors. The starting settlement had SHA-256
  `6336c4208c4a25da92119fd1cd6656b12fbcce06c7e7b67fb98c9d84599b2c74`.
  The second settlement, imported through Saved games, had SHA-256
  `8d47cd66bfb0806274c62ddc311285f994e570c29db4cfa300016e112d416f9a`
  before wrapping it as a named copy. Dock 4 had been demolished. The
  stranded ship unloaded three stone at Dock 5 while paused. Restoring
  the resulting checkpoint confirmed an empty ship, all three stone
  on the receiving island and no economy audit errors.
  Earlier runs clicked during a viewport change or recalled a ship while
  still within unloading distance of its dock. The test now checks the
  sidebar position and waits for the ship to reach open water. It uses
  the Transport panel to center the live map on the ship.
- `tests/browser/editor.ts` passed 15 steps. `tests/browser/editor-mission.ts`
  passed 67 checks at 390 by 844 and 1280 by 920 with no browser errors.
  It generated Riverlands with seed 41 and four players, changed player 4
  to Asian on team 1 with 28 planks, and checked the exported settings.
  On a fresh 48 by 48 map it placed a tree at (28, 14), a woodcutter site
  at (22, 12) and two milestones with a three-minute deadline. The browser
  export, import, second export and built-in Forest watch example matched.
  The scenario JSON had SHA-256
  `d8312f542dc4974a6075c2c8efab50d7562be6508063dae0539317e97cdba1d9`.
  After confirmation, Play showed the countdown and objectives. At 4x the
  settlement completed the hut, gathered a log and won. Returning to the
  editor reopened the reviewed file on request.
- `tests/browser/field-orders.ts` passed 92 steps in Chrome at 390 by 844
  and 812 by 375 with emulated touch input and keyboard events. The fixture source
  `tests/fixtures/field-orders.ts` had SHA-256
  `819351e5436356e48ddb42ad1b03ac9d442c392cbf59d767f14a0f7b866d8b83`.
  Its opening settlement had SHA-256
  `5db840469a47ac5ecabff781d8f0633a4895066ae8ea10fba518d17996fd8164`.
  Two swordsmen received a forced march, waypoint and patrol. A bowman
  remained in place. A cancelled move preserved the patrol. The test
  restored each checkpoint and inspected all three soldiers. It checked
  keyboard focus, German and French layouts with enlarged text, and
  preferences after reloading. In landscape, both rows of menu tabs
  measured at least 44 CSS pixels in each dimension. The trade panel
  opened above the sidebar. Closing it restored focus and the full
  map height. No console errors were recorded.
- The mouse selection run passed 33 steps. The guest browser test
  passed 53 steps after one navigation timeout during the second
  simulated asset outage. A paused replay responded to a pinch without
  advancing the tick, then played to the expected checksum.

The standard views build and server were intermittently killed with status
137 on the test machine. The build and latest browser checks used these
process-local settings.
The game does not require changes to the framework or the project's environment files.

```sh
BUN_JSC_forceRAMSize=402653184 BUN_JSC_useConcurrentGC=false ./buddy build views
BUN_JSC_forceRAMSize=268435456 BUN_JSC_useConcurrentGC=false PORT_API=3478 API_URL=http://127.0.0.1:3478 ./buddy serve --port 3450
```

## Coverage

| Coverage | Reproducible check | Observed behavior |
| --- | --- | --- |
| S3-055, S3-084, S3-090 | `tests/unit/healer-orders.test.ts`, `tests/browser/healer-orders.ts` | Wounds from combat, retreat, treatment, interrupted orders and save continuity. |
| S3-054, S3-084, S3-090 | `tests/unit/garrison-orders.test.ts`, `tests/browser/garrison-orders.ts` | Call and release guards, reserve places on the march, restore and defend island forts. |
| S3-084, S3-089 | `tests/browser/settlement-art.ts`, `tests/browser/amazons.ts` | Check the browser catalog, construction art and faction-specific map silhouettes. Original and native comparisons are open. |
| S3-069, S3-067, S3-068, S3-096 | `tests/unit/negotiation.test.ts`, `tests/browser/skirmish.ts`, `tests/browser/multiplayer.ts` | Reply to offers, recall cargo on war and protect the recipient when land changes hands. |
| S3-030, S3-084 | `tests/unit/delivery-routing.test.ts` | Match reachable stock and carriers, explain blocked deliveries and resume trade after claiming a link. |
| S3-038, S3-066, S3-073 | `tests/unit/site-claim.test.ts`, `tests/unit/ai-colony.test.ts`, `tests/browser/colony.ts` | Plan a pioneer site, ship its materials and establish island timber production. Check that computer players can reach their shipyards. |
| S3-066, S3-048, S3-068 | `tests/browser/colony.ts`, `tests/unit/colony.test.ts` | Land a civilian crew, claim an island, deliver tools and supplies and finish a store. |
| S3-049, S3-047 | `tests/browser/inventory.ts`, `tests/unit/inventory.test.ts`, `tests/unit/workplace.test.ts` | Track stock, freight, mission totals and assignments. Inspect and restart a sawmill with blocked deliveries. |
| S3-104, S3-091, S3-088 | `tests/browser/startup.ts`, `tests/browser/play-recovery.ts` | Measure guest startup and recover from two interrupted downloads without replacing a checkpoint. |
| S3-048, S3-055 | `tests/browser/thief-orders.ts`, `tests/browser/selection.ts` | Recruit, mark, scout, recall, pilfer, save in transit, reload, deliver and return a specific thief to carrying. |
| S3-055, S3-085 | `tests/unit/thief-orders.test.ts`, `tests/unit/engine-thieves.test.ts` | Check concealed or occupied piles, diplomacy, exposure, pursuit, loss of cargo, recall, an unreachable border and interrupted treatment. |
| S3-057 | `tests/browser/priest-orders.ts`, `tests/fixtures/priests.ts` | Choose, aim, cancel, dispatch, save and restore a priest. Inspect a timed effect, cost changes and terrain on arrival. |
| S3-058, S3-059, S3-060, S3-061, S3-064 | `tests/unit/priest-orders.test.ts`, `tests/unit/engine-interventions.test.ts`, `tests/unit/faction-interventions.test.ts` | Check faction spell lists, diplomacy, travel, duration, visibility, effects, and save validation. |
| S3-057, S3-072 | `tests/unit/ai-temples.test.ts` | Exercise the four offering chains, temple construction, recruitment and promotion with physical supplies. |
| S3-062 | `tests/browser/siege-operations.ts`, `tests/browser/siege-art.ts` | Order, cancel, load, aim, save during approach, restore and bombard. Check the four workshops and all six facings per engine. |
| S3-064 | `tests/unit/warfare-religion-proof.test.ts` | Combine religious interventions, mixed armies, a tower capture and a supplied siege in the simulation. |
| S3-062, S3-072 | `tests/unit/ai-siege.test.ts`, `tests/unit/engine-siege.test.ts`, `tests/unit/siege-operations.test.ts` | Fight with each faction, route around obstacles, exhaust ammunition, interrupt orders, resolve impacts and restore with matching checksums. |
| S3-067 | `tests/browser/trade-planner.ts`, `tests/unit/trade-planner.test.ts` | Schedule recurring overland goods through a waypoint. Save the orders, pause, resume and end the caravan. Restore a donkey mid-step after losing its marketplace. |
| S3-068 | `tests/browser/trade-planner.ts`, `tests/unit/trade-planner.test.ts` | Reject a zero quantity, prioritize stone above gold, verify delivery across water and restore the dock's dispatch counts. Recall a loaded ship from a repeating route and verify its replay. |
| S3-069 | `tests/unit/engine-trade-diplomacy.test.ts`, `tests/unit/trade-planner.test.ts` | Check partner eligibility and reject hostile route resumption. Restore a loaded ship after losing its dock and unload at a surviving dock with no goods lost. |
| S3-032 | `tests/unit/construction-priority.test.ts`, `tests/unit/multiplayer-room.test.ts` | Route a single plank to the chosen site. Preserve assigned deliveries and workers, tied orders, saves and replay checksums. Compare the server and client after accepting a change and rejecting a rival's order. |
| S3-084 | `tests/unit/workplace.test.ts`, `tests/browser/tutorial.ts`, `tests/browser/saved-games.ts`, `tests/browser/production.ts` | Inspect work crews, materials, blocked shares, tools, output, offerings and enlistment. Change priority, restart production and reach recruitment through a temple. |
| S3-085 | `tests/unit/minimap.test.ts` | Suppress hidden claims, disguised thieves, missing vehicles and unavailable inspection targets. Check current diplomatic status and retain distinct warnings at the same tick. |
| S3-085 | `tests/browser/control-frame.ts`, `tests/browser/tutorial.ts`, `tests/browser/saved-games.ts` | Filter recent events, inspect the reported site, preserve prior speed and map focus, navigate with the keyboard while paused and cycle through visible threats on a phone. |
| S3-090 | `tests/browser/saved-games.ts` | Keep Base Roman 1 and an Egyptian settlement through a reload. Reject a duplicate name, cancel a load, restore each game, remove a named copy, reject a malformed file and reopen the downloaded game paused at phone width. |
| S3-090 | `tests/unit/saved-games.test.ts` | Preserve computer settings and prior campaign victories. Reject conflicting edits, altered copies, online duels, unsupported campaigns and oversized files. Cancel a read and recover after storage refuses a write. |
| S3-092 | `tests/browser/saved-games.ts`, `tests/browser/replay.ts` | Download a single-player recording, check the file in Bun, step, rewind, seek, replay at different speeds, pinpoint a damaged transition and verify that the live game stayed paused. Run the fixed 5,000-tick construction scenario separately. |
| S3-092 | `tests/unit/local-replay.test.ts` | Reproduce a campaign victory with computer orders, alter a command after restoring a save, interrupt a long seek, reject invalid files and stop at the first rejected order. |
| S3-052 | `tests/unit/troops.test.ts` | Right-clicking a hidden or allied fort issues a move. A visible enemy fort can be attacked. A blocked march is distinguished from a slow one. |
| S3-076 | `tests/browser/campaign-army.ts` | Start with the first five Roman victories recorded in a test profile. Launch Base Roman 6, survey, set army priorities, build the five military supply buildings and recruit automatically. Mobilize the spare soldiers, issue a march using the keyboard and exit the tool. |
| S3-076 to S3-082 | `scripts/campaign-playthrough.ts` | Check the generated tutorial, economic objectives, land and island expeditions, coalition victories and timed defenses with active opponents where assigned. |
| S3-074 | `tests/browser/skirmish.ts` | After a Roman duel, launch a medium Riverlands 2v2 match as the Amazons with seed 78123. Verify the roster, alliance, difficulty and territory target before and after a document reload. |
| S3-074 | `tests/unit/skirmish-generator.test.ts` | Check productive mine sites for four seats across four templates, three sizes and five civilization combinations. Run production from low starting stock to at least 20 bars. Check ties, surviving teams and mutual elimination. |
| S3-072, S3-073 | `tests/unit/ai-gold.test.ts` | Restore an Asian opponent's survey at tick 600 on island seed 77. The opponent mines and smelts gold, wins and finishes with the same checksum as uninterrupted play. |
| S3-076 to S3-080 | `tests/unit/campaigns.test.ts` | Check the 73 generated mission definitions, series progression, legacy saves, replay and a simulated loss on defense. Completion records are scoped to the browser. |
| S3-076 | `tests/browser/tutorial.ts` | At 390 by 844, place the timber works while paused, verify immediate inspection and overview updates, place storage, mark planks for storage, save, reload, reach 57 planks, replay and verify completion. |
| S3-037, S3-043, S3-044 | `tests/unit/gold-playthrough.test.ts` | Restore a survey, build mines from visible signs, produce and store gold and win in all eight generated gold missions. |
| S3-075, S3-076 | `tests/browser/campaign-progression.ts` | At 1440 by 960, choose Base Roman, survey two ridges, build the gold chain, save and reload, win gold and territory, confirm the next briefing and rally four soldiers onto the ferry. |
| S3-066, S3-082 | `tests/unit/campaign-openings.test.ts` | Win all ten generated territory missions and board four soldiers on each of the 26 generated island maps. Opponents run throughout. |
| S3-066, S3-076 | `tests/unit/island-playthrough.test.ts`, `tests/unit/ferry-rally.test.ts` | Save at sea in Base Roman 3, restore, land and capture the opposing castle and tower. Separately check garrison reserves, marked soldiers and passengers. |
| S3-072, S3-073, S3-074 | `tests/unit/ai-territory.test.ts`, `tests/unit/ai-invasion.test.ts`, `tests/unit/skirmish-guidance.test.ts` | Verify computer expansion across a save, a naval invasion against an idle opponent, and player wins in low-stock gold and territory races. |
| S3-081 | `tests/browser/editor-mission.ts`, `tests/unit/editor-mission.test.ts` | Author timed missions, preserve advanced scripts, reject invalid edits, undo, reimport, review, play and restore. |
| S3-081 | `tests/browser/editor.ts` and `tests/unit/editor-ui.test.ts` | Review the edited map in Play, cancel, launch it explicitly and reject bad JSON. Reject incompatible seats or missing starting items before adoption. Check tile picking on a 256-tile map. |
| Saved games | `tests/unit/local-game.test.ts`, `tests/unit/checkpoint.test.ts` | Check computer decisions, sequence numbers, legacy defaults and failed restores. Protect unreadable checkpoints from automatic writes. |
| Session changes | `tests/unit/setup.test.ts`, `tests/unit/audio-scheduler.test.ts` | Cancel stale reads, reject oversized inputs before allocation and reset cue timing on a new session. |
| S3-088 | `tests/unit/i18n.test.ts` | Check language keys, unavailable storage and motion preferences. |
| S3-052, S3-088 | `tests/browser/field-orders.ts`, `tests/unit/troops.test.ts`, `tests/unit/troop-roster.test.ts` | Pinch, mark by dragging, add with two corners, recall groups and issue orders through the same command queue as mouse users. Check keyboard cancellation and restored soldier orders. |
| S3-088, S3-092 | `tests/unit/map-gestures.test.ts`, `tests/browser/saved-games.ts` | Keep the map anchored under the pinch midpoint, reject accidental taps on cancellation or release and zoom a paused replay. |
| Multiplayer | `tests/browser/multiplayer.ts` | Two signed-in browser contexts follow the same match through live history inspection, disconnection, catch-up and opposite results. |

## Limits

Generated campaigns use engineering objectives. Their inventory and
progression checks do not establish that a human has won every mission.
Original campaign maps, briefings, cinematics, faction artwork and timing
remain incomplete. The generated tutorial and the separate demo tutorial
map have different goals. German and French cover the campaign guide,
briefings and objectives, live mission tips, inventory, construction,
transport, priest controls and spell descriptions. Some setup screens,
worker names, spell names, orders and simulation messages remain English.
The editor supports the version 1 scenario format. Its opening check covers
placement and save integrity. It cannot guarantee that user-defined goals
are achievable. The last reviewed file depends on tab storage. The editor
has English controls and has not been verified in a native client.
Chrome touch emulation does not establish physical device support. Native clients,
store releases and rights to redistribute original media were outside these
checks.
