import type { LocalGame } from '../resources/game/local-game'
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, writeFile } from 'node:fs/promises'
import { CampaignProgress } from '../resources/game/campaigns'
import { audit, PUBLISHED_RULES, verify } from '@stacksjs/ts-game-engine/simulation'
import { marchingParty, visibleEnemyForts } from '@stacksjs/ts-game-engine/command/troops'
import { healing } from '@stacksjs/ts-game-engine/command/healing'
import { prepareHighMeadow } from '../resources/game/high-meadow'
import { createSaveCopy, openSaveCopy } from '../resources/game/saved-games'

function at(game: LocalGame, tick: number) {
  game.advance(tick - game.session.state.tick)
  assert.equal(game.session.state.tick, tick)
}
function order(game: LocalGame, type: string, fields: Record<string, unknown>) {
  assert.equal(game.send(type, fields), null, `${type} at tick ${game.session.state.tick}`)
}
function recording(game: LocalGame, expected: string) {
  const tape = game.stopRecording()!
  assert.deepEqual(audit(game.session.context), [])
  assert.equal(game.session.checksum(), expected)
  const result = verify(tape, PUBLISHED_RULES)
  assert.ok(result.ok)
  assert.equal(result.checksum, expected)
  console.log(`Verified ${tape.submissions.length} orders through tick ${tape.end} at ${expected}`)
  return JSON.stringify(tape)
}

const opening = await prepareHighMeadow({ record: true })
assert.ok(opening)
const { session } = opening
assert.deepEqual(session.skipped, {})
assert.equal(session.checksum(), '549f5e92')
assert.deepEqual(healing(session, 1).wounded.map(p => [p.id, p.health]), [[58, 190]])
assert.deepEqual(opening.troops.groupSizes().slice(0, 3), [2, 4, 6])
const progress = new CampaignProgress()
const save = createSaveCopy('High Meadow', 'Send wounded pikeman #58 to the healer before you resume. Group 1 is the patrol, Group 2 covers the retreat and Group 3 includes both. One bowman guards your castle.', opening.save(), progress)
const resumed = openSaveCopy(save, progress).game
assert.deepEqual(resumed.troops.selected(), [])
assert.deepEqual(resumed.troops.groupSizes().slice(0, 3), [2, 4, 6])
resumed.startRecording()
for (const game of [opening, resumed]) {
  order(game, 'seek-healing', { soldier: 58 })
  at(game, 2900)
  assert.equal(game.session.checksum(), '1a987de7')
  assert.ok(healing(game.session, 2).huts.some(h => h.staffed))
  const clinic = healing(game.session, 1)
  assert.deepEqual(clinic.wounded.map(p => p.id), [57, 59])
  assert.equal(clinic.huts[0]?.patient, 57)
  // The hut calls the next patient on its own after treating the first.
  at(game, 3262)
  assert.deepEqual(healing(game.session, 1).wounded, [])
}
const rescue = recording(opening, '2b09192e')
session.dispose()

resumed.troops.key(3)
const soldiers = resumed.troops.selected()
const { map } = resumed.session.state
assert.deepEqual(soldiers, [56, 57, 58, 59, 60])
assert.deepEqual(resumed.troops.groupSizes().slice(0, 3), [2, 3, 5])
order(resumed, 'move-soldiers', { soldiers, x: 74, y: 78, mode: 'forced' })
at(resumed, 3515)
// Use the same visible forts and movable group as the player. A fight may
// draw the party away from a tower. Regroup at its door if it still stands.
for (let attempt = 0; attempt < 6 && resumed.session.view(1).mission?.outcome === 'playing'; attempt++) {
  const fort = visibleEnemyForts(resumed.session, 1)[0]
  assert.ok(fort, 'No enemy fort in sight')
  const target = resumed.session.view(1).buildings.find(b => b.id === fort.id)!
  const party = () => marchingParty(resumed.session, 1, soldiers)
  const march = resumed.session.state.tick
  order(resumed, 'move-soldiers', { soldiers: party(), x: target.door % map.width, y: Math.floor(target.door / map.width), mode: 'forced' })
  at(resumed, march + (attempt ? 300 : 325))
  assert.ok(visibleEnemyForts(resumed.session, 1).some(b => b.id === fort.id))
  order(resumed, 'attack', { building: fort.id, soldiers: party() })
  for (let seconds = 0; seconds < 60; seconds++) {
    if (resumed.session.view(1).buildings.some(b => b.id === fort.id && b.owner === 1)) break
    resumed.advance(resumed.session.rules.tickRate)
  }
}
assert.equal(resumed.session.view(1).mission?.outcome, 'won')
assert.equal(resumed.session.view(2).mission?.outcome, 'lost')
const victory = recording(resumed, '41c7d680')
resumed.session.dispose()

const folder = 'storage/framework/runtime/settlements'
await mkdir(folder, { recursive: true })
const path = await mkdtemp(folder + '/high-meadow-')
await writeFile(path + '/High-Meadow.settlers.json', JSON.stringify(save))
await writeFile(path + '/High-Meadow.replay.json', rescue)
await writeFile(path + '/High-Meadow-Victory.replay.json', victory)
console.log(`Open the settlement or a replay from ${path}`)
