<p align="center">
  <img src="public/images/logo-512.png" alt="The Settlers III Remake" width="220">
</p>

# The Settlers III Remake

A deterministic web, macOS, iOS, and Android settlement strategy game built
with Stacks, stx, and Craft, working toward a faithful remake of The Settlers
III Gold Edition.

The game runs on a deterministic simulation in which every settler, tool and good
is real. Carriers fetch each plank and stone from where it lies, diggers level
sites, builders build from delivered material, and a workplace opens only when a
settler has walked there with the right tool. Soldiers are recruited from
carriers with real weapons, garrison towers, fight and capture buildings. You can
play four civilizations, promote soldiers, move troops and cargo by sea,
and compete in team skirmishes. The 73 campaign missions use generated maps
and objectives. Original campaign content, artwork coverage and timing remain
incomplete. See the [fidelity audit](docs/fidelity-audit.md) for evidence.

The [Gold Edition roadmap](docs/roadmap/README.md) tracks the original game,
Mission CD and Amazons, true native rendering, multiplayer and automated store
delivery through 12 epics and 107 implementation issues. The
[master issue](https://github.com/stacksjs/the-settlers-iii-remake/issues/4)
links the work across the game and its owning framework repositories.

## Play locally

Use Bun 1.3 or later and SQLite 3.47.2 or later. For a fresh checkout,
configure the local environment from `.env.example` and prepare the local
assets as described under [Original material](#original-material).

```sh
bun install --frozen-lockfile
bun run assets:verify
./buddy migrate
./buddy dev
```

Open [the guest settlement](http://localhost:3000/) for a short, unsaved
game. Register or sign in to [play](http://localhost:3000/play) with device
saves. Leave both the frontend and API running for sign-in and multiplayer.
If the graphics fail to load, restore your connection and select **Try again**.
Play keeps the existing checkpoint and loads it once the graphics are ready.

### First settlement

Choose **New settlement > Campaigns > Tutorial > Start Mission**. This is
the guided Roman campaign. The original tutorial map in Quick play is a
separate sandbox. For a longer guided mission using the supplied demo,
see [Roman training on T1](#roman-training-on-t1).

1. Place a woodcutter's hut and a sawmill. Click the suggested site button
   or press Enter after choosing each building.
2. Open **Misc.** and place a storage area. In **Goods > Transport**,
   choose **Store** for planks so the sawmill can keep producing.
3. Let the settlement run to 57 planks. Try **4x** to speed it up.
   Each campaign series unlocks in order. You can replay completed missions.

Right-drag or drag with one finger to pan. Pinch to zoom, use the mouse
wheel, or press + and - on the map. The same controls work in replays.
Use the arrow keys to choose a tile and Enter to build or inspect. Shift keeps a building selected for
repeated placement. Space pauses a local game, H centers the map, S saves,
and Escape cancels. Open the **Guide** to change language, enlarge the
text in the panels, increase contrast or reduce motion. The browser
remembers these choices across settlements. German and French cover the
guide, campaign briefings and objectives, live mission tips, construction
catalog, supply warnings, transport and inventories. Switching languages
keeps your progress. Some setup screens, unit orders and simulation
messages still use English.

### Choose an exact tile

For a direct order, tap the map as usual. To preview a building site,
a working area or a destination, choose **Fine aim** first. Tap the map
to move the ring. The six arrows move it one tile at a time. Check the
coordinates, then choose **Build** or **Confirm**. A red ring marks a
blocked building site. The message below the map explains what to change.

Press **G**, choose **Go to tile** below the minimap, or tap the
coordinates in Fine aim. Enter X and Y and choose **Preview**. For
example, on the training map, enter 157 and 149 to check the northern
survey site. Previewing a destination keeps your order pending.

To mark a location, enter a name and choose **Save place**. Tap a saved
place to return there, or enter a new name at the same coordinates to
rename it. Up to 12 places appear as gold dots on the minimap. Local
saves and restarts keep your places. In multiplayer they are private
and last until you leave the match.

With the map focused, the arrow keys move the cursor and the camera
follows it. Press Enter to confirm. **Cancel order** or Escape discards
the pending target. When choosing a trade waypoint, cancelling returns
to the route planner with the previous stops intact.

### Sound and spoken alerts

Choose **Sound off** in the header to turn sound on. Open **Guide > Sound
levels** to adjust music, ambience, effects and alerts separately. Use
**Test alert** to check your settings. **Speak alerts** uses an installed
voice in the selected language when available. A tone or the supplied
raid sound plays otherwise. Volume and speech preferences stay on the
device. Opening a new page waits for you to turn sound on again.

The background follows the terrain you have explored near the middle
of the map. Construction and combat sounds follow actual orders and
fighting. Hiding the page suspends playback. Online games can continue.

### Find trouble on the map

Choose **History** beside the dispatch or press **L** for up to 32 recent
events. Filter by warnings, settlement, military or transport. The number
beside History counts recent warnings, including problems you may have
already solved. **Inspect** selects a building you still own. **Show on
map** centers on a known location or a visible unit. Reading history pauses
single-player games. Online matches continue.

When enemy soldiers, exposed thieves or siege engines are visible on your land, select the
warning to center the map on one. Select it again to cycle through the
others. Your marked soldiers stay selected. Click the overview map to
move the camera or focus it and use the arrow keys. Hold Shift to move
eight tiles. Home returns to your settlement and Enter returns keyboard
control to the main map.

### Your first campaign

Choose **New settlement > Campaigns > Base Roman**. The briefing gives the
target, starting stock and opposing forces. After a victory, choose **Next
Mission**. Opening Campaigns later selects your next unfinished mission.

A completed castle or guard tower keeps your campaign alive. If your
castle falls, keep the last tower until its replacement is finished.
An unfinished site cannot defend the settlement. The game saves the
mission result when it appears. After defeat, choose **Play Again** to
restart the same mission. **Continue Playing** leaves the result in place.
Retrying a completed mission preserves its earlier unlocks.

1. **Gold production.** In **Settlers > Occupations**, choose Geologist and
   survey the suggested mountain. Repeat for another ridge. Run the clock
   until you have gold and coal signs. In **Buildings > Resources**, place
   the two mines and gold smelting works. Add a storage area under **Misc.**
   Keep the mines supplied with fish and bread until you have ten bars.
2. **Territory.** In **Buildings > Military**, place a small guard tower.
   The land counter updates when construction finishes.
3. **Channel crossing.** Build barracks and a shipyard. In **Settlers >
   Military**, recruit five swordsmen. Select the completed shipyard and
   choose **Build ferry**. Under **Fleet**, choose **Find** to locate the
   ferry, then **Rally**. When four soldiers are ready, choose **Embark**.
   One soldier stays behind to guard the castle. Sail toward the southeast,
   land on the far shore and send the landing party inland to capture the
   enemy castle and towers. If everyone enters the captured castle, use
   **Mobilize army** and click the next visible tower. One defender stays
   at the castle. On larger islands, claim the coast with a small guard
   tower before building the shipyard.

### Founding an island settlement

Start a new game on a map with a separate stretch of unclaimed coast.
Earlier saves keep their existing rules and ferry controls.

1. Build a shipyard and a landing dock. Launch a ferry and a cargo ship.
   Stop the ferry beside your own shore.
2. Open **Settlers > Military > Fleet**. Choose **Gather pioneer**.
   An idle pioneer will come, or a spare carrier will fetch a shovel.
   Choose **Call carrier** once per worker. Five carriers and one pioneer
   can build a store on flat land. Wait for the carriers to board, then
   choose **Board pioneers**. Sailing cancels outstanding carrier calls.
3. Choose **Sail**, click water beside the new island and wait for the
   ferry to stop. **Land nearby** uses the nearest open shore. To pick a
   specific tile, choose **Land** and click the beach.
4. In **Settlers > Occupations**, find the landed pioneer and choose
   **Claim here**. Wait for the first patch of land. Pick **Storage area**
   under **Building to plan**, then choose **Plan site**. Use **Claim
   suggested site** or pick a spot touching your border. Green tiles are
   yours, gold tiles are unclaimed, gray tiles are unexplored and red
   tiles belong to another player.
5. The pioneer works across the site one tile at a time. Follow the
   count in **Occupations**. If work stops, use **Find site**, check the
   remaining ground and try **Resume claim**. To change the site, use
   **Cancel plan**, then **Choose land** to close any gaps. You keep
   the territory already claimed.
6. While the pioneer works, use the cargo ship's trade planner to **Mark
   own shore** inside the new border. With an empty cargo list, select
   **New crew supplies** for the planned store. For a Roman store on flat
   grass, check that the mainland can spare a hammer, a shovel, two planks
   and two stones. Edit the list as needed, then choose **Start route**.
   When the site is ready, choose **Build here**.
7. For local plank production, plan a woodcutter near trees and then a
   sawmill. Use **Crew already equipped** to leave off the hammer and
   shovel. On the same flat Roman shore, ship an axe, two stones and two
   planks for the first building, then a saw, four stones and three planks
   for the second. If a site reports **No land route**, ship the missing
   goods to that bank or connect your territory. If it reports **No local
   carrier**, ferry in more workers. When you no longer need to claim land,
   **Return to carrying** puts a pioneer to work and leaves the shovel
   on the ground.

### Arming your settlement

- **Land battles.** Send two geologists to opposite ends of the northern
   ridge. Choose **Set army priorities** to reserve a hammer for the
   weaponsmith, split meals between the mines and recruit automatically.
   Follow the map tips for timber and stone if supplies are low. Build coal
   and iron mines, iron smelting works, a weaponsmith and barracks.
   When construction finishes, you can lower the builder and digger limits
   in **Occupations** to free workers for recruitment. Raise the limits
   again before building more sites.
- **Orders.** Under **Settlers > Military**, choose **Mobilize army** to
   send all available troops on land, including spare guards. Each garrison
   keeps its last defender. Click open ground to scout or a visible enemy
   fort to attack. **Find enemy fort** cycles through forts your troops
   can see. It keeps a pending march or mobilization ready. Use **Fine aim**
   and **Confirm** to attack the centered fort, or press Enter.
   To send just one group, mark soldiers on the map and
   right-click their destination or use **Orders**.
- **Defense.** One geologist is enough here. Use the same military supply
   chain and keep defenders at home until the 35-minute countdown ends.

### Bringing wounded soldiers home

Build a **Healer's hut** under **Buildings > Military**. Once a healer
arrives, the hut calls idle wounded soldiers within 20 tiles. The healer
can treat one patient every four seconds of game time.

Open **Settlers > Military > Wounded soldiers** to see injuries and huts.
**Locate** selects the soldier and centers the map. **Send to healer**
replaces their field orders with a retreat to the nearest available hut
they can reach by land. The soldier can still take damage on the way.
Resume play if paused. A new move or attack order interrupts the retreat.

A guard stays on duty until released from the garrison. A passenger
needs to disembark first. Select a hut to see whether a healer has
arrived, who is expected and how long until the next treatment.
Earlier rules keep automatic healing and manual movement to the hut.

Computer opponents also bring wounded patrols home. They look for a
staffed hut along an explored land route. Near an enemy soldier or fort,
they keep fighting until they have at most a third of their health left.
A retreating soldier sits out scouting trips and ferry departures until
treatment ends. An opponent with enough spare supplies can build a hut
for a casualty who can reach home.

To practice a retreat, open **New settlement > Quick play** and choose
**Play High Meadow**. This starts a fixed battle against an Egyptian computer.
You can cancel during preparation to keep your current settlement.

The map opens paused over two Roman pikemen. Choose **Send #58 to healer**
on the map, then **Play**. His partner is already retreating. In **Orders**,
recall Group 1 twice to center on the patrol. Group 2 covers their retreat.
Group 3 includes both groups and leaves one bowman guarding your castle.
Once the wounded recover, scout the enemy settlement and capture its forts.

For a worked example, run `bun scripts/high-meadow.ts`. It writes a save
and two replays to a new folder under `storage/framework/runtime/settlements`.
Open them in **Saved games**. The first replay shows the ambush and retreat.
The **Victory** replay starts at the rescue and follows the counterattack to
the last tower.

### Staffing a border tower

Open **Settlers > Military > Garrisons**. The list puts the least defended
forts first. Select a castle or guard tower to center the map on it and
inspect its guards.

- **Call infantry** and **Call bowman** each reserve one place. The game
  looks for a field soldier who is free or holding position, then a spare
  guard in another fort. A soldier needs a land route to reach the post.
  Use a ferry to bring troops to an island first.
- **Inside** counts defenders already in the building. The buttons also
  count places reserved by guards on the way or fighting outside. Each
  guard's line shows their rank, health and current duty.
- **Cancel call** stops an incoming guard. **Release** sends a guard
  outside to hold position. The last soldier inside stays on duty.
  If you paused the game, resume play to let reinforcements arrive.

Earlier saves keep automatic staffing and show a read-only roster.

### Directing troops

Open **Orders** beside the map speeds or press **O**. Local games pause
while the menu is open. Online matches keep running.

1. Choose **Draw a box** and drag around the soldiers. You can also tap
   two corners or move the cursor with the arrow keys and press Enter at
   each corner. **Add to selection** keeps previously marked soldiers.
   When soldiers overlap, use **Army roster** to mark individual soldiers
   by name or filter by profession. **Locate** centers the map without
   changing your selection. **Select field troops** selects the matching
   soldiers outside. Guards, passengers and soldiers heading for
   treatment keep their orders.
2. Open **Orders** again. Choose **Move or attack**, then tap open ground
   or a visible enemy fort. **Ignore enemies** sends soldiers past fights.
   **Patrol** sends them back and forth. **Add waypoint** extends a march.
   For a move, patrol or waypoint, tapping a visible building aims at its
   entrance. Check **Army roster** for destinations and current duty.
   Use **Cancel order** or Escape before picking a destination to keep
   the current orders.
3. For a group you want to reuse, choose **Assign group** and a number
   from 1 to 9. Choose that number under **Recall group** to select the
   soldiers again. Recall twice to center the map. The keyboard shortcuts
   are Alt plus a number to assign, then the number alone to recall.
   Local saves keep each settlement's numbered groups. Loading clears
   the active selection. Choose a number to recall the survivors.
   Online groups stay in the current browser tab during the match.

### Scout and steal supplies

Open **Settlers > Occupations** and choose **Thief**. Recruitment takes
one idle carrier and respects the carrier minimum. Each thief has a
number, position, health and disguise status. **Find** marks that thief
on the map. Tapping a thief also reveals **Move thief** and **Steal** in
the Orders menu.

1. Choose **Move thief** to scout. Tap a destination or move the map
   cursor with the arrow keys and press Enter. Escape cancels aiming.
2. Choose **Steal** near a visible unclaimed pile, enemy pile or enemy
   workshop output. The thief brings one good home at half speed. Enemy
   soldiers can recognize and pursue the thief up close.
3. **Recall thief** ends the raid and sends the thief to your territory.
   If the thief already carries something, it comes home too. Once home
   and idle, choose **Thief to carrier** to return that person to work.

New games protect goods during peace and alliances. Older saves retain
their original rules. For saves without **Recall thief**, use **Move
thief** to send the thief to a tile on your land.

### Send a priest

Build a small temple to turn drinks delivered by carriers into manna.
Each civilization has its own supply chain.

| Civilization | Offering | How to make it |
| --- | --- | --- |
| Romans | Wine | Place a winery near grassy slopes. |
| Egyptians | Beer keg | Supply a brewery with grain and water. |
| Asians | Liquor | Grow rice and deliver rice and coal to a distillery. |
| Amazons | Mead | Supply a mead maker's works with honey from a beekeeper and water. |

1. Build a large temple to attract priests. Open **Divine interventions**
   in either completed temple or **Settlers > Military**. You can read
   about all eight interventions before your first priest arrives.
2. Select a priest and an intervention. The panel shows the current
   cost, reach, duration and any shortfall. **Find** centers the map
   on your priest. **Choose target** starts aiming.
3. Tap a tile or use the arrow keys and press Enter. **Cast** confirms
   the tile under the cursor. For spells that send goods or banish foes,
   the ring shows what the priest can gather at the starting point.
   For other local effects, it shows the target area.
4. Manna is spent when the spell takes effect. **Stop priest** calls off
   a journey before casting. If you spend the manna on promotions while
   the priest walks, the spell can fail. Check **Last intervention** for
   the result. Select a timed effect to visit its location.

Promotions raise the rank of future recruits. Promote each soldier class
once before promoting any class a second time.

### Operate siege engines

1. Open **Buildings > Military** and place your faction's workshop on
   open ground. Select the completed building to see the cost per engine.
   Choose **Build siege engine**. Carriers bring the materials for your
   orders. **Cancel last** removes one order that has yet to start.
2. Choose **Siege engines** in the workshop or open **Settlers > Military**.
   **Find** centers the map on an engine. Choose **Resupply** to collect
   ammunition. Keep a clear path to loose supplies.

   | Faction | Engine | Ammunition |
   | --- | --- | --- |
   | Romans | Catapult | Stone |
   | Egyptians | Ballista | Iron |
   | Asians | Cannon | Gunpowder |
   | Amazons | War gong | Gems |

3. Use **Move** to cross open ground. Scout an enemy building, then
   choose **Bombard**. Confirm the suggested target below the map or tap
   another visible enemy building. You can also aim with the arrow keys
   and press Enter. Escape cancels aiming.
4. The engine moves into range and fires until its ammunition runs out
   or the target falls. Watch the reload timer and the target's health.
   **Stop** ends the order after the current movement step. A shot already
   in flight can still hit if the building remains hostile.

On the single-player Amazons demo map, one Roman guard tower stands on
an island in a lake. To reach it in a new game, build a storage area on
open ground and choose **Goods > Transport > Store** for gems. Carriers
can bring them down from the mountain where the gong cannot go. Load
at least two gem charges, use **Disperse Fog**, then pause with Space
and aim **Bombard** at the island tower while it is visible. The gong
will move into range when you resume.

Amazon 0.23.0 and Gold 0.18.0 let a gong fire from 3 to 17 tiles away.
Earlier saves keep the 12-tile maximum. The 17-tile reach is an
engineering choice based on the lake. Original ranges remain unverified.

### Roman training on T1

Open **New settlement > Custom map > Amazons demo maps**. Choose the local
US `s3a_demo_us.exe`, then **Tutorial terrain > Guided training > Start map**.
You can also select the matching `T1.MAP` directly. Starting a map replaces
the active autosave. Save a named copy first to keep your current game.

Tap the objective on the map to see its instructions. Choose a suggested
building, then confirm its site. Keep time running for construction,
deliveries and production. A blocked site can clear when a worker moves
or a tree falls. You can also place buildings yourself.

Send five geologists to the mountains, supply the mines and build a
weapons industry. Use **Set working area** to reach the river. Keep
at least one tower while expanding west for gold. Recruit ten new soldiers
and take the northern tower. Tasks finished early stay complete.

For practice, run `bun scripts/demo-training.ts` with the demo archive
available. Open a local copy in **Saved games** to start at the opening,
the survey or the final attack. The same folder contains a victory replay.
See the [training checks](docs/roadmap/receipts/playable-sessions.md#guided-training-on-t1)
for the source and playthrough details.

### Finish the Amazons demo mission

To play from the beginning, open **New settlement > Custom map**.
Under **Amazons demo maps**, select your local US `s3a_demo_us.exe`.
Choose **Amazons against Rome**, review the briefing and opponent, then
choose **Start map**. Starting replaces the active game and its autosave.
Cancel returns to your settlement. The picker also offers a four-player
team game and a Roman duel on the tutorial terrain. Enable **Guided
training** on that terrain to play through the 15 objectives.

The browser checks the archive and reads just the three maps locally.
It never runs or uploads the installer. The maps stay available until
reload. **Keep maps** stores them in this browser for another session.
**Remove maps** clears those copies and leaves your saved games intact.
If your archive is a different edition, you can still select a supported
`.map` or `.s3m` file individually.

The mission briefing and hint follow the language you choose in **Guide**.
Open **Mission hint > Original map text** to see the supplied wording.
The [map library checks](docs/roadmap/receipts/playable-sessions.md#local-demo-map-library)
cover the browser import and device storage.

If the verified local demo archive is available, run
`bun --smol scripts/demo-practice.ts`. It creates a private folder under
`storage/framework/runtime/settlements`. In **Saved games**, open a
`.settlers.json` file to play from the opening, the crossing after the
lake siege, or the approach to the last tower. The folder also contains
a replay of the final attack. Keep these map-derived files local.

To watch the assault, open **Saved games**, choose **Replays** and use
**Watch a replay file** to select `04-Victory.replay.json`. Choose
**Next order** to find the tower, then **Play** to watch the result.
See the [replay and timing checks](docs/roadmap/receipts/playable-sessions.md#following-orders-on-the-supplied-map) for verification steps.

After the lake siege, scout the southeastern crossing. Use the remaining
gong charges against a defended fort. Mobilize the troops to scout west
and then north. If the attacking party is shrinking, dismantle a captured
tower after the fighting ends to free its last guard. Keep at least one
completed fort of your own.

<details>
<summary>Show the tested route and coordinates for seed 1</summary>

1. Select the woodcutter and set its working area to (59, 373).
   Send the stonecutter to (104, 410). Place a small tower at (132, 360),
   an iron smelter at (88, 369) and a gold smelter at (97, 369).
2. Once the eastern tower claims the ridge, build the gem mine at
   (137, 339) and set its working area to (140, 336). Place the gold
   mine at (148, 349) and the Gong Hall at (77, 376). Order a war gong.
   Move the woodcutter's working area to (54, 362) and the stonecutter's
   to (101, 404).
3. When the gong rolls out, store gems at (73, 371). In this run we
   dismantled both smelters, the gold mine and the hall for materials.
   Build large temples at (92, 363) and (71, 381). Wait for a priest,
   at least ten manna and six charges in the gong.
4. Cast **Disperse Fog** and target the isolated tower at (186, 146).
   Once it falls, use **Mobilize army** to scout (211, 194). Capture
   the tower at (210, 190). Scout (225, 171) and use the gong against
   the stronghold at (226, 167).
5. Scout the next positions in order. Use **Find enemy fort** once
   a target is visible. Free the guards from each captured outpost
   before leaving. Keep your home towers.

| Scout here | Attack here |
| --- | --- |
| 167, 183 | 165, 184 |
| 129, 171 | 127, 168 |
| 81, 156 | 79, 153 |
| 90, 115 | 88, 111 |
| 155, 135 | 152, 131 |
| 172, 109 | 170, 105 |
| 191, 77 | 189, 73 |
| 140, 39 | 138, 35 |

The Roman computer can react differently if you change the timing.

</details>

### Other ways to play

- **Quick play** starts a free settlement or a Roman duel against a computer
  rival. Seed `2` is a tested duel. Capture the opponent's last castle or
  tower to win.
- **Skirmish** lets you choose a landscape, size, stock, seed and up to
  three computer allies or opponents. Pick each player's civilization and
  difficulty. **Starting army** defaults to workers only. Choose **Workers
  and 7 soldiers per player** to add three swordsmen, two pikemen and two
  bowmen to each side's workforce. Use **Orders** to select troops.
  A surviving player can win for the starting team by holding
  the territory target, storing 20 gold bars in a gold race, or defeating
  all opposing teams. For gold, send geologists to survey mountains, then
  build a coal mine, gold mine, gold smelter and storage area.
- **Custom map** accepts scenario JSON or supported local map files.
  In the [editor](http://localhost:3000/editor), choose **Review in Play**
  to preview your scenario. **Play Custom Scenario** replaces the active
  settlement. Cancel keeps it.
  For a local `.map` or `.s3m`, select the file to review your starting
  civilization, fleet, briefing, hint and goals. Open **Import details** for
  skipped records. **Start map** replaces the settlement. **Discard map**
  lets you choose another file. Reopen the briefing in **Guide** during play.
  You control player 1. Choose a civilization for each open seat, including
  your own. Open seats default to Romans. **Set by map** marks a fixed
  civilization. Set each computer to **Easy**, **Normal** or **Hard**,
  including allies. The default is **Normal**.
  On maps with no placed buildings, settlers or goods, choose
  **Starting resources** and **Starting army** for all players. Medium supplies and
  workers only are the defaults. A patrol adds three swordsmen, two
  pikemen and two bowmen per player and opens the military roster.
  If the settlement does not fit, reduce the supplies or remove the patrol
  and try again in the same review. The presets use the generated skirmish
  rules. The original map's numeric resource setting remains unverified.
  When there are placed settlers but no base, the game adds a castle and
  supplies. Placed workers count toward the starting workforce. Soldiers
  keep their ranks and specialists keep their equipment.

  Select a visible unclaimed pile to check its contents. Claim the tile
  with a pioneer or expand your border with a tower to gain the entire
  pile. A thief can bring home one item without claiming the land.
  Recovered goods do not count toward production goals.

  If the map offers team layouts, choose **Starting teams** before launch.
  For example, **Crosswise** on the four-player demo teams you with player 4
  against players 2 and 3. Allies share sight. The **Guide** keeps the
  starting lineup even if diplomacy changes.

  Maps without custom goals use team conquest when opponents exist. A team
  survives as long as one member holds an active tower or castle. If a
  custom goal names a starting ally as a defeat or destruction target,
  choose a compatible layout or use **Play as sandbox** for unscored play.
  Unsupported goals also offer sandbox play.
  Newly imported production goals count goods made by your settlement.
  Opening an older save keeps the goals recorded when you started it.
- **[Multiplayer](http://localhost:3000/multiplayer)** supports two to four
  signed-in players. Share the code or invite link. Two Romans on Automatic
  play a west versus east duel. Choose a specific landscape to set the map
  size, seed, resources, starting army and victory condition. Each player
  can change civilization and team in the lobby. Pick the same number to
  start as allies. The host can start as soon as two teams are present.
  Allies share sight. After an alliance ends, the map retains the last
  known buildings. Leave the seed blank to keep the random seed private.
  The host can allow chat with everyone, restrict chat to starting teams
  or turn it off. **Chat** lists the recipients before you send.
  To let friends watch, enable **Spectators** and copy the spectator
  link. Each guest chooses whether to share their own map. A signed-in
  viewer can also enter the match code and select **Watch**.
  Rejoin by code after a disconnect. See [online matches](docs/multiplayer.md).

## Make a scenario

Open the [map editor](http://localhost:3000/editor) and select **Files**.
Choose **Forest watch** and **Create map**, then confirm replacement.
The example starts with a woodcutter’s hut under construction. Builders
must finish the hut and a woodcutter must gather a log within three minutes.
Use **Review in Play** and **Play Custom Scenario** to run it. The clock
uses simulation time, so pausing also pauses the deadline.

- **Files** also offers four seeded landscapes with resources for two to
  four players. Download a scenario before replacing it. In the same tab,
  **Reopen last review** can recover the last map transferred to Play.
- **Land** paints terrain, elevation, objects and deposits. Set the radius
  to zero to change one tile. Use the arrow keys on the map to inspect a
  tile and Enter to apply the brush. You can also enter X and Y directly.
- **Players** sets starts, civilizations, teams, supplies and construction
  sites. The numbers mark castles. Tinted tiles show building footprints.
  Player 1 is human and the other seats use computer controllers.
- **Goals** adds milestones for buildings, stock, production, population,
  territory, a specific tile, defeating a rival or holding out. A milestone
  stays complete once reached. Without goals, play is open-ended.
  **Stock goods** counts supplies you already have. **Produce goods** counts
  what your settlement makes during the mission. For example, if you start
  with four logs and need to produce one, a woodcutter must still fell a tree.
  Imported trigger scripts are preserved until explicitly cleared.
- **Check opening** tests placement, advances the simulation and checks a
  save and restore. Play through the scenario to check that it can be won.

## The settlement

- Sites are levelled by diggers and built by builders from materials carriers
  deliver one at a time. A new site waits for crossing settlers to clear its
  footprint. Construction deliveries come before storage.
- Select a site on the map or in **Construction**. **Build first** sends
  the next available crew and gives that site priority for each material.
  A carrier already assigned to another site finishes that trip. The
  inspector separates supplies awaiting collection, in transit, on site
  and already used.
- Choose a building under **Needs attention** to find it on the map.
  The inspector can raise a zero crew limit, restore deliveries of a
  missing input or request a tool from the smithy. Crew limits apply
  across the settlement. Delivery shares apply to every building of
  that type. **Store surplus** needs a storage area with space.
- Inspect a temple or barracks to open **Recruitment and promotions**.
  Promotions spend manna and affect new recruits. Check the barracks
  for weapons and soldiers in training.
- Workers need a tool: woodcutters an axe, stonecutters and miners a pick,
  sawyers a saw, farmers a scythe, fishermen a rod. A workplace without its tool
  says so instead of hiring a phantom worker.
- Woodcutters and stonecutters walk to the nearest tree or granite in their
  working area; foresters replant; farmers sow fields that ripen; fishermen
  empty their waters; miners dig finite deposits and work longer after their
  favourite meal.
- Eight goods at a doorstep stop production. Mark goods for storage and carriers
  take them to storage areas, six piles of eight.
- Residences add settlers one at a time. The carrier ratio keeps a share of the
  population as carriers. Pioneers push the border; geologists survey mountains.
- Tearing a building down puts its stored goods and half its construction
  material on the ground.

### Free a carrier for another job

Open **Settlers > Occupations**. In new games, **Free to change jobs**
counts idle carriers who can take another job without dropping below
your minimum. The minimum rounds up. For example, at 75% with four
people, three must remain carriers. A settler collecting a tool already
counts toward the new job. Someone delivering a plank still counts as a
carrier and finishes that trip.

Select a stalled workplace under **Needs attention**. If the reserve
blocks a hire, the inspector can offer a lower percentage for the whole
settlement. The shortcut leaves at least one carrier. The next eligible
workplace can take the new worker. Use **Build first** to give an
unfinished site priority. You can also build or resume a residence,
or return an idle specialist to carrying. Raising the minimum leaves
existing assignments in place.

### Find a good and fix stalled deliveries

Select a good in the resource strip or open **Goods > Inventory**.
The total includes goods in workshops, on building sites, with settlers,
aboard ships and on donkeys. **Free for pickup** counts unreserved
goods on the ground, at workplace exits and in storage. Carriers still
need a route to the destination.

Select a location to center the map on a pile or a moving load. Select
the same location again to cycle through the available matches. For a
stock objective, cargo on ships and donkeys counts once it is delivered.
For a production objective, starting supplies and imports earn no credit.
The production meter keeps counting goods you made even after you spend
them or send them away.

If a workplace appears under **Needs attention**, select it to inspect
its supplies. For example, a sawmill with logs in stock and deliveries
turned off can restart with **Enable deliveries to all**. The setting
applies to all sawmills. Select the missing good in the inspector to
return to its inventory.

### Keep a full workplace running

In a new game, choose **Store surplus** at a full workplace or in the
good's inventory. If storage is already on, **Check storage** opens that
inventory. Under **Storage space**, select a building to inspect it.

A storage area has six piles. Each pile holds up to eight of one good.
If every pile is in use and one holds a single log, that pile can
still take seven logs. It cannot take stone. Incoming deliveries reserve space immediately. A pickup frees
space when the carrier collects the goods. The castle uses the same
limits in this simulation.

**Pause deliveries** stops new deposits at one storage area. Carriers
can still collect goods there. Choose **Resume deliveries** to accept
more. **Stop storing** affects one good across the settlement. In both
cases, assigned carriers finish their trips. Construction and workplace
supplies take priority over storage. If there is no room, use some of
the stored goods or build another storage area under **Misc.**

### Send a geologist back to work

Open **Settlers > Occupations**. Choose **Geologist** and pick a spot
on the map. A carrier needs a hammer to start. Use **Cancel survey**
before pickup to free the hammer for another job.

In new games you can also give orders to a particular geologist.
Choose **Find** to see where they are. Use **Survey area** beside their
number and tap a new spot, or move the map cursor and press Enter.
If the route is blocked, the geologist keeps the previous order.

Choose **Recall** to bring the geologist back onto your land. Once
they are idle there, **Return to carrying** releases the hammer.
Older saves keep the orders available under their original rules.

### Feed a mine and change its working area

Select a hungry mine under **Needs attention**. One food is enough.
Bread gives coal and sulfur miners ten descents. Iron and gem miners
prefer meat, and gold miners prefer fish. The other two foods give two
descents each. Select a food to find it in the inventory.

An inland settlement can feed its mines without a fishing hut. Build
waterworks by a river and a grain farm on open grass. The mill turns
grain into flour. A bakery needs both flour and water. Leave room for
the farmer to sow, and give green fields time to ripen before moving
the working area. Computer players can follow this same route.

Use **+** or **-** beside a meal to change deliveries for every mine of
that type. **Goods > Distribution** shows all the destinations for a
good. A share of zero stops new assignments. Carriers already on the
way finish their deliveries. In new games, changing shares starts a fresh
split of future loads. Paused and exhausted mines stop requesting food.

In new games, select **Use survey sign** to work a nearby marked vein,
or **Set working area** to pick a location yourself. A shifted area only
draws ore from your territory. The current load finishes first. Choose
**Return to shaft** to work the original deposit again. Earlier saves
keep their fixed mining areas.

### Order tools and weapons

Open **Goods > Tools and weapons**. Select a smithy to inspect its worker,
incoming iron and coal, or full output piles. Each finished item costs one
iron and one coal. Both must reach the workshop before work can start.

- Choose **1**, **5** or **10**, then select **Order** beside an item.
  Up to 64 individual items can wait. Each smith starts the first order
  it can make with room at its doorstep. A tool request can wait while
  the weaponsmith starts a bow.
- Choose **First** to move one waiting item to the front. **Cancel** removes
  one waiting item. A smith who has already started an item finishes it.
- Use **+** and **-** to change the normal mix. For example, set axes to
  three, saws to one and other tools to zero for three axes per saw when
  supplies and space allow. Priority orders work even at weight zero.

New settlements track normal tool and weapon production independently.
Older saves retain their original rotation and single-item orders.

### Negotiate with another settlement

Open **Diplomacy** under **Settlers > Military** or **Goods > Transport**.
An incoming offer also appears in the dispatch beside the map. Local
play pauses in this panel. An online match keeps running.

- **Offer peace** or **Propose alliance** sends a proposal. The current
  relationship stays in force until the other player accepts. Use
  **Withdraw offer** to take it back.
- **Accept** agrees to the proposal. If an opponent proposes an alliance
  during war, **Peace only** stops fighting without sharing sight.
  **Decline** keeps the relationship you already have.
- Allies see each other's territory and units. **End alliance** returns
  both sides to peace. **Declare war** requires a second click to confirm.
  A treaty leaves the victory conditions in place.
- A computer player can answer offers. It considers peace when its army
  is small and an alliance when already at peace with you and facing
  another visible enemy. Only human players can trade with each other.

Earlier saves use the War, Peace and Alliance buttons and retain the
rules in effect when the match started.

### Moving goods by land and sea

Open **Goods > Transport > Trade routes**, or choose **Trade routes**
at a completed marketplace or landing dock. The planner pauses local
games. Online matches continue while it is open.

1. Pick a loading point. A marketplace needs donkeys bred with grain
   and water. A landing dock needs a free cargo ship built at a shipyard.
2. Choose a destination of the same kind. Visible friendly human
   settlements can receive goods. A caravan can also deliver to a tile
   and follow up to eight waypoints. For sea deliveries without a second
   dock, use **Mark own shore** on supported maps. Choose open land you
   own beside connected water. Click the map or use arrows and Enter.
3. Check the **Recipient** before sending. A drop on neutral or unknown
   ground keeps the goods yours. Select a good and a quantity, then
   choose **Add goods**. Turn on
   **Repeat** for ongoing deliveries. **Move up** raises loading priority.
   **Ready near origin** counts available goods in loading range. A dock
   can request supplies from carriers as well.
4. Choose **Start route**. Watch the Transport tab to see what is still
   waiting to load and what is already in transit. **Show on map**
   centers the view on a ship or the originating market. Reopen the planner
   to pause, resume or end a caravan. **Stop and return cargo** ends
   ship orders and brings any cargo back to the original dock. If that
   dock was lost, select another connected dock and use **Unload ship**
   once the ship has stopped.

War pauses market routes between the two sides and cancels their sea
orders. Loaded vehicles bring goods home. If a destination changes hands,
end the paused route and choose the new recipient before sending again.
Peace allows you to resume a valid market route or assign a new sea route.

### Restart the same game

For a new local skirmish, quick game, imported map or editor scenario,
choose **New settlement > Restart this game**. After victory or defeat,
choose **Play Again**. Confirm to replace the active autosave and return
to the original map, players, teams, difficulty and objectives. The clock
stays paused until you choose **Play**. Choose **Cancel** to keep playing
or save a named copy first to keep this attempt.

New local saves can carry the opening with them, including exported files.
You can retry an imported map after removing the map library. Older games
already in progress without a starting position can still be loaded.
Campaigns use the mission selector and their existing **Play Again** action.
A live multiplayer match cannot be restarted by one player.

### Keep more than one settlement

**Save** updates the current checkpoint. **Load** restores that checkpoint.
The game also saves every 30 seconds of running play and when the page is
hidden. Starting a new settlement replaces the checkpoint.
On supported browsers the game compresses large checkpoints and named
copies. Opening the list leaves compressed copies packed until you choose
**Load** or **Download**. Downloaded settlements still use plain JSON.

If a checkpoint runs out of space, the game tries to fit both the latest
and previous saves together using compression. If necessary it tries again
without the optional restart position in the new checkpoint and reports
the omission. If progress still won't fit, the last successful checkpoint
stays intact. Choose **Saved games** then
**Download current game** to keep your latest changes before leaving play.

1. Choose **Saved games** to pause play. Enter a name and choose **Save a
   copy**. A named copy stays on this browser when the checkpoint changes.
2. Use **Download** beside a copy or **Download current game** to keep a
   `.settlers.json` file. Browser data is local to this device and browser
   profile. Download your games before clearing site data.
3. To switch games, choose **Load** beside a copy or select a downloaded
   file under **Open a settlement file**. Check the preview before choosing
   **Load settlement**. The restored game opens paused. Choose **1x** or
   **4x** to continue.

Files carry completed campaign missions, computer settings and the whole
settlement. Loading adds those victories to existing progress. Each save
restores with its published rule profile. The earlier Riverlands prototype
save is kept untouched. Online matches use **Multiplayer** for recovery.

### Record and watch a game

In single-player Play, open **Saved games**, choose **Replays**, then
**Start recording**. The recording starts at the current tick and includes
computer orders. Return to **Replays** to watch, stop or download it.
Switching settlements stops recording. Only the latest recording stays
in memory, so download it before recording again, reloading or leaving Play.

Use **Watch a replay file** to open a downloaded `.replay.json` file.
Playback pauses the live game and opens a separate map. **Next order**
and **Previous order** jump to the moment just after your orders take
effect. Orders on the same tick share a stop. **Follow orders** centers
the map on your last successful target. Drag, use the arrow keys or
choose **Center** to take control of the camera. Turn **Follow orders**
back on to return to the action. The zoom buttons and mouse wheel work
in either mode.

Step one tick at a time, play at 1x, 2x or 4x, or seek with the slider.
Even when jumping ahead, the viewer checks each tick against the recording
and stops at the first difference. **Close replay** returns to the menu.
**Back to game** restores your previous game speed.

## Implementation

`resources/game/engine` is a browser-independent simulation. It advances integer
ticks from ordered commands with seeded randomness, and offers a player view that
withholds what that player cannot see, versioned saves and replays that report the
first divergent tick. A goods ledger proves conservation: every good is always in a
pile or a carrier's hands. Rules are a versioned profile in which every value names
its evidence: manual candidates, reference-remake geometry, engineering decisions,
or unverified placeholders owned by a roadmap issue. The current profile cannot
qualify a release.

New engineering sessions also start growth timers for immature objects already
in their map. Scenario building sites are cleared first; saved growth deadlines
are retained on restore. This lifecycle behavior does not verify original Gold
growth timing or object classifications.

A completed small guard tower holds a round area: every tile whose squared
lattice distance `dx*dx - dx*dy + dy*dy` from it is at most 966, a radius just
over 31 tiles. That is the land the Amazons demo maps store around their small
towers. It is decoded map data, not an observation of a tower completed in
play, and the castle and large tower radii remain unobserved. Saves and replays
made with earlier profiles keep the smaller six-sided area.

Building footprints, doors, pile positions and builder spots come from the pinned
reference remake's Roman definitions (`bun scripts/reference-geometry.ts`). Its
Egyptian, Asian and Amazon definitions are generated the same way
(`bun scripts/reference-factions.ts`). The construction ledger at
`docs/content/faction-construction-ledger.json` compares the reference
geometry and the preserved manual's costs. The faction profiles include
Roman wine, Egyptian kegs, Asian liquor and Amazon mead as offerings.
Mixed matches use a shared engineering profile with civilization-specific
buildings and offerings. The renderer uses stand-in geometry where sprites
are missing, including Egyptian and Asian buildings.

The browser loads historical rules from `resources/game/engine/profile-archive.json`.
Each identical value is stored once. Starting a game expands the current
profiles. Opening an older save or replay expands the requested version
and checks its digest. Run `bun scripts/profile-startup.ts` in a fresh process
to measure engine startup, save loading and replay opening.
The frozen JSON files in `profiles/`
remain the source for old saves and replays. `bun scripts/faction-profile.ts`
regenerates the archive along with the faction profiles. To rebuild only the
archive, run `bun scripts/pack-profiles.ts`. The profile tests compare every
expanded snapshot with its source, including key order.

The Canvas 2D renderer draws the lattice terrain with elevation shading, fog of war,
borders and the actual settlers, cargo, piles and construction stages from the
session. stx's `useAnimationFrame` supplies the clock and Craft's browser platform
supplies storage and lifecycle events.

Framework defects are repaired in their owning source repositories, released and
installed as packages. Do not patch node_modules, duplicate platform runtimes or
add application shims for framework failures.

## Verify

```sh
./buddy lint
bun run typecheck
./buddy test --unit
# Play all generated missions with live opponents and verify saved victories
bun run test:campaigns
bun run test:campaigns --verify-series
./buddy build views
# In separate terminals with the same local configuration
PORT=3478 HOST=127.0.0.1 bun node_modules/@stacksjs/actions/dist/serve/api.js
PORT_API=3478 API_URL=http://127.0.0.1:3478 ./buddy serve --port 3450
# Run browser checks against the two servers
bun run test:browser http://127.0.0.1:3450/
bun tests/browser/tutorial.ts http://127.0.0.1:3450/
bun tests/browser/storage-capacity.ts http://127.0.0.1:3450/
bun tests/browser/campaign-progression.ts http://127.0.0.1:3450/
bun tests/browser/campaign-defeat.ts http://127.0.0.1:3450/
bun tests/browser/campaign-army.ts http://127.0.0.1:3450/
bun tests/browser/saved-games.ts http://127.0.0.1:3450/
bun tests/browser/field-orders.ts http://127.0.0.1:3450/
bun tests/browser/map-target.ts http://127.0.0.1:3450/
bun tests/browser/inventory.ts http://127.0.0.1:3450/
bun tests/browser/carrier-reserve.ts http://127.0.0.1:3450/
bun tests/browser/mine-supply.ts http://127.0.0.1:3450/
bun tests/browser/geologist-orders.ts http://127.0.0.1:3450/
bun tests/browser/smithies.ts http://127.0.0.1:3450/
bun tests/browser/colony.ts http://127.0.0.1:3450/
bun tests/browser/trade-planner.ts http://127.0.0.1:3450/
bun tests/browser/battle-starts.ts http://127.0.0.1:3450/
bun tests/browser/skirmish.ts http://127.0.0.1:3450/
bun tests/browser/original-map.ts http://127.0.0.1:3450/
# With the verified local US demo archive
bun tests/browser/demo-library.ts http://127.0.0.1:3450/
bun tests/browser/editor.ts http://127.0.0.1:3450/
bun tests/browser/editor-mission.ts http://127.0.0.1:3450/
bun tests/browser/startup.ts http://127.0.0.1:3450/
bun tests/browser/play-recovery.ts http://127.0.0.1:3450/
bun tests/browser/thief-orders.ts http://127.0.0.1:3450/
bun tests/browser/priest-orders.ts http://127.0.0.1:3450/
bun tests/browser/siege-operations.ts http://127.0.0.1:3450/
bun tests/browser/siege-art.ts
bun tests/browser/watch.ts http://127.0.0.1:3450/
bun tests/browser/team-lobby.ts http://127.0.0.1:3450/
bun tests/browser/multiplayer.ts http://127.0.0.1:3450/
bun tests/browser/rival-battle.ts http://127.0.0.1:3450/
```

If the views worker exits with status 137, see the
[local two-player test results and server settings](docs/roadmap/receipts/playable-sessions.md#two-player-stability).
Two consecutive matches completed with those settings on the test machine.
The cause of the intermittent shutdowns remains open.

The engine suites check conservation every tick through construction,
demolition in every phase, production, depletion and restore, and cover routing,
determinism, saves, replays and player views. The browser check places a building
with the keyboard, changes speed, pauses, saves, reloads and verifies the restored
settlement, activates audio and checks background saves. The rival battle check
uses ten real minutes at the ordinary 4x speed, then verifies defeat persists
through save/reload. It qualifies one passive-player battle, not all seeds or
original Gold Edition balance.

## Original material

The asset pipeline follows [paulwedeck/settlers-remake](https://github.com/paulwedeck/settlers-remake),
which reads graphics and sounds from the original game or its Amazons demo.
`bun run assets:import` downloads the public demo from the Internet Archive,
verifies a pinned SHA-256, extracts its data without running the installer, and
converts the DAT files into an RGBA PNG atlas, JSON frame metadata and mono PCM
WAV audio. Anchors and animation directions are retained. Player-color torso
layers are composited in settlement gold.

The conversion uses JSettlers' pinned Roman building and demo-version mappings.
Its MIT notice is in `third-party/settlers-remake-LICENSE.txt`. The original game
art and sound have their own ownership; downloads and converted original assets
are local, ignored files. GitHub contains the importer and source provenance.
Run the importer after cloning the project to create the browser assets.
Rebuild older conversions once to get the compact `atlas-index.json`
and a sprite sheet that fits within 4096 by 4096 pixels. Identical frames
share pixels and retain separate anchors, layer links and source records.
With the pinned demo archive at `storage/reference/s3a_demo_us.exe` and
the pinned Git objects in `storage/reference/settlers-remake`, run
`bun scripts/import-assets.ts --offline` to rebuild from local files.
Then run `bun run assets:verify` to compare the index with the full
conversion manifest and check the decoded pixels, order and anchors of
all 12,689 frames against the previous conversion.

Every converted file now has exact byte, input-file and conversion-selector
provenance. The [content inventory and evidence](docs/content/provenance.md)
separate source-code licensing from original media. Redistribution permission
for the demo artwork and sounds remains unverified, with no authorized public
channels recorded. `bun run content:verify` checks local conversion provenance;
`bun run publication:check --channel web` and the corresponding native/release
channels block bundled publication until reviewed evidence covers it. Local
builds and regression tests establish behavior and do not grant distribution
rights.

The importer converts all 24 Roman buildings with their construction stages,
goods piles, carriers walking in six directions with each good, saplings, crops,
seven tree types, stone deposits and landscape textures. The browser sound
scheduler uses six converted samples with Web Audio. Faction music and other
missing effects are synthesized. Spoken alerts use the device's local voice.
`bun run maps:inventory` decodes the demo's original maps without converting
or publishing them.
