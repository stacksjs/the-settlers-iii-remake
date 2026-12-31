# Online matches

Two to four signed-in players can play a duel or a custom skirmish. The
server runs the simulation. Each browser checks updates to its own map.

## Setting up a match

1. Open **Multiplayer** and choose a civilization and seat limit. Leave the
   landscape on **Automatic** for a classic two-player Roman duel. Each side
   gets four swordsmen and two bowmen. The host starts in the west.
   New duels give both players the same forest, stone, fishing water,
   river and ore deposits around their castle. The seed varies the land
   beyond those starting areas. Older saves keep their original maps.
2. For a custom game, choose a landscape. Set the size, starting resources,
   army and victory condition. Leave the seed blank for a random map. A
   patrol adds three swordsmen, two pikemen and two bowmen per player.
   Automatic uses Continent for a larger room or a different civilization.
3. Select **Host a match** and share the five-character code or invite link.
   Guests who enter a code can choose a civilization before joining.
   Anyone seated can change their own civilization or team in the lobby.
   Check the map description again after changes. A non-Roman civilization
   in an automatic duel changes the map to a skirmish.
4. Choose the same team number as a friend to start as allies. The host
   can start as soon as two different teams have joined. An unused seat
   stays empty. The game starts at `/play?room=CODE`.

The lobby lists each castle, player color and team. Skirmish seats start
in the northwest, southeast, northeast and southwest, in that order.
If someone leaves the lobby, players move up to fill the empty seat and
keep their teams. New arrivals get an unused team by default.

Capture the opposition's last forts to win. A gold race also ends when
a player stores 20 gold bars. A territory race ends when one player
controls at least 35% of the map. A surviving ally can win for the team.
Changing a treaty during play does not change the starting teams used
to decide victory.

## Fog of war

Your browser receives your own settlement and the land and units you
can see. Allies share sight. Their orders, routes, work assignments
and negotiations with other players stay private. After scouts leave
or an alliance ends, known buildings and resources remain as you last
saw them. Explore again to see changes. Sight refreshes twice a second.

Leave the seed blank to keep the random map seed on the server. Enter a
seed to share a reproducible landscape with everyone in the lobby.

## Watching a match

Spectators are off by default. A host who chooses **Share my map with
viewers** allows anyone signed in with the code to watch the host's
map. In that lobby, **Copy spectator link** gives friends a link to the
watch page. The ordinary invite still joins a player seat. Guests can
share their own maps or withdraw sharing before play starts. The lobby
marks each shared seat. Sharing choices stay fixed during play and
travel with a network save. Older saves default to private.

Use the spectator link or enter the match code and choose **Watch**.
The map opens when the host starts. Select a sharing player's name
to follow their perspective. Drag or use the arrow keys to pan. Pinch,
scroll or use plus and minus to zoom. **Center** or H returns to the
selected settlement.

Spectators see the player's explored land and the last observation of
places outside current sight. They can follow pauses and see the result
for each shared side. Watching takes no player seat and never pauses
play. Seated players cannot use the spectator endpoint. Spectators
cannot send commands, read chat or save the match.

## Match chat

When hosting, set **In-game chat** to **Everyone and starting teams**,
**Starting teams only** or **Off**. The lobby shows the rule to all
players. The default allows both conversations. A player without a
teammate can only use **Everyone** when the host allows it.

Select **Chat** during a match. Check the names above the conversation
before pressing **Send** or Enter. **Team** uses the original lobby
teams even after a treaty changes. Switching conversations keeps the
two drafts separate. The game keeps running while you type.

The badge counts unread messages from other players. **Mute players**
hides someone's messages and notifications in this tab until you unmute
them or reload the page. They can still read your messages.

Each conversation holds the last 50 messages in server memory. Rejoin
the same live match to see them. A finished match is read-only. Restoring
a saved match brings back the host's chat setting with empty conversations.
Messages never enter orders, saves or replays. Each player can send up
to five messages per ten seconds across both conversations, with a limit
of 240 characters each.

## Protocol

Everything is in `app/Multiplayer/` and `app/Actions/Multiplayer/`, mounted at `/api/multiplayer` behind the `auth` middleware by `routes/multiplayer.ts`.

| Route | Purpose |
|---|---|
| `POST /rooms` | Host a match |
| `GET /rooms/:code` | Read the roster, your seat, setup, rules, any shared seed and any reason the match cannot start |
| `POST /rooms/:code/join` | Take a seat or return to your existing one |
| `POST /rooms/:code/seat` | Change your own civilization or team before launch |
| `POST /rooms/:code/leave` | Guests free their seats. The host closes the lobby. |
| `POST /rooms/:code/start` | Host only, with at least two opposing teams |
| `GET /rooms/:code/chat` | Read the recent conversations available to the signed-in seat |
| `POST /rooms/:code/chat` | Send plain text with an audience of `team` or `all` |
| `POST /rooms/:code/orders` | Queue an order for the next turn |
| `GET /rooms/:code/watch/:player` | Read a shared map from a signed-in account without a seat |
| `GET /rooms/:code/view` | Read the signed-in player's view |
| `GET /rooms/:code/snapshot` | The signed-in player's current map and settlement |
| `POST /rooms/:code/reconnect` | Resume the seat with recent updates or a new snapshot |
| `GET /rooms/:code/stream` | The match as a live stream (SSE) from `createBroadcastResponse` |

The room chooses a single civilization's published rules when everyone
plays that civilization and the combined Gold profile for a mixed roster.
When a client supplies `rulesDigest`, the server refuses incompatible seat
choices. Joining an existing seat leaves the player's choices intact.
After a lobby event each browser requests its own updated seat number.

The room runs the authoritative `Session` from `@stacksjs/ts-game-engine`.
Every 250 ms it processes orders and advances five ticks. Room events
carry the roster and match status. Only the individual player's channel
receives their map updates. The stream checks membership on every event.
Lobby subscriptions never receive seat updates.

`app/Multiplayer/SeatView.ts` selects observations before serialization.
A snapshot contains all the observations for one seat. A turn replaces
only the groups that changed, including removal of units that left sight.
The browser subscribes before fetching its snapshot. `SeatReader` checks
the player, turn sequence and checksum of the reconstructed observation.
The checksum covers that player's view. Full simulation checksums and
order history stay on the server.

On a gap or checksum error the browser fetches a new seat snapshot. On
reconnect the server can also provide up to eight recent updates, subject
to a size limit. The browser keeps the camera, unit groups and current
tool while updating the map. Reduced motion skips movement between updates.

The server takes the player identity from the signed-in seat. It sets
the tick and sequence number, limits order size and frequency, and checks
costs, ownership and placement through the engine.

Chat events carry an empty change notice. The room sends team notices
on a separate channel for each starting team. Each browser fetches its
own authorized messages after a notice and on reconnection.

The observer requests a self-contained drawing frame roughly four times
a second during play and once a second while waiting. The server builds
one projection per shared player per turn on demand. A frame contains
only shared seat labels, rule identity, status, the selected player's
result, known terrain and the ordered sprites to draw. It omits the
world save, map seed, orders, player account IDs and all chat. The
viewer stops polling while hidden and on completion.

## Checks

- `tests/unit/seat-frame.test.ts` checks seat isolation, agreement with
  server observations, alliance changes, private seeds, missing and damaged
  updates, recovery and movement between observations.
- `tests/unit/match-watch.test.ts` checks consent, read-only access,
  terrain, borders, pauses and restoration. `tests/unit/fog-memory.test.ts`
  checks hidden changes after a scout leaves.
- `tests/browser/watch.ts` runs a duel and a third, phone-sized browser.
  It checks waiting, consent, camera switches, connection loss, added
  latency and both players' results.

- `tests/unit/match-chat.test.ts` checks team access, host settings,
  rate limits, retention, overlapping requests and recovery.

- `tests/unit/multiplayer-lobby.test.ts` checks invalid setup, seat changes,
  rules selection, skirmish defaults, duplicate seats and save recovery.
- `tests/unit/multiplayer-room.test.ts` checks server turn replay, orders
  and production from the suggested woodcutter and stonecutter sites.
- `tests/browser/team-lobby.ts` starts four browsers with different
  civilizations. Players change teams, leave and rejoin. The test checks
  starting soldiers, diplomacy and chat, then relinquishes two castles through
  the order API to verify team victory and defeat.
- `tests/browser/multiplayer.ts` plays a duel, checks construction and
  treaties, recovers a missed message after a disconnect and verifies both outcomes.

## Saved matches and pauses

- `GET /rooms/:code/save` gives a seated player the match sealed with a key only the server holds (AES-256-GCM, derived from `APP_KEY`). The player can keep it and hand it back, but cannot read the world in it or change it.
- `POST /rooms/restore` accepts only such a save, from one of its seated players, and only when the server no longer holds that match. A save a client wrote or altered is refused, and a live match is never replaced by a copy of itself.
- Without an `APP_KEY` the key lasts for one server process, so saves do not survive a restart.
- `POST /rooms/:code/disconnect` pauses a running match. If the player has not reconnected after two minutes (`PAUSE_LIMIT_MS`, an engineering value) the match goes on without them; they keep their seat and can reconnect at any time.
- A match ends when somebody has won or fewer than two teams still have a player in it. One defeat does not end a match that other teams still contest.
- `tests/unit/multiplayer-sealed-saves.test.ts` covers these.

## Limits

- The browser requests a pause when a player backgrounds the page.
  A broken connection alone does not trigger the server pause.
- A deliberately shared seed allows other players to regenerate the starting map.
- Matches live in one server process, which is the Stacks realtime contract; a restart ends them. Scaling out needs an application-provided fan-out.
- There are no computer substitutes. A player who leaves a running match keeps their seat and can rejoin.
