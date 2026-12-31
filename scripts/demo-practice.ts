// Local-only practice saves from the user's verified demo archive.
// Keep the generated files in ignored runtime storage, outside the app bundle.
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, writeFile } from 'node:fs/promises'
import { CampaignProgress } from '../resources/game/campaigns'
import { audit, PUBLISHED_RULES, verify } from '@stacksjs/ts-game-engine/simulation'
import { createSaveCopy, openSaveCopy } from '../resources/game/saved-games'
import { visibleEnemyForts } from '@stacksjs/ts-game-engine/command/troops'
import { playDemo } from './demo-siege-playthrough'

const folder = 'storage/framework/runtime/settlements'
await mkdir(folder, { recursive: true })
const path = await mkdtemp(folder + '/amazons-')
const progress = new CampaignProgress()
const stages = {
  opening: ['01-Opening', 'Amazon settlement', 'Start from the supplied map with all eleven Roman towers standing.'],
  crossing: ['02-Crossing', 'After the lake siege', 'Mobilize your army and scout the crossing at 211, 194. Your war gong has four charges left.'],
  approach: ['03-Final-Approach', 'Final approach', 'Choose Settlers, Military, Mobilize army, then Find enemy fort. Use Fine aim and Confirm to attack the final tower.'],
} as const

async function saveStage(stage: keyof typeof stages, text: string) {
  const [filename, name, detail] = stages[stage]
  const file = path + '/' + filename + '.settlers.json'
  await writeFile(file, JSON.stringify(createSaveCopy(name, detail, text, progress)))
  const { game } = openSaveCopy(await Bun.file(file).json(), progress)
  assert.deepEqual(audit(game.session.context), [])
  assert.equal(game.session.view(1).mission?.outcome, 'playing')
  assert.equal(game.lineup[1]?.policy, 'normal')
  console.log(filename, game.session.state.tick, game.session.checksum())
  return game
}

const approach = await playDemo(async (stage, text) => {
  const game = await saveStage(stage, text)
  game.session.dispose()
})
const game = await saveStage('approach', approach)
const { session } = game
const targets = visibleEnemyForts(session, 1)
assert.equal(targets.length, 1)
const soldiers = [...session.state.settlers.values()].filter(p => p.owner === 1 && p.soldier && p.aboard === undefined).map(p => p.id)
game.startRecording()
assert.equal(game.send('attack', { soldiers, building: targets[0]!.id }), null)
game.advance(120)
assert.equal(session.view(1).mission?.outcome, 'won')
const checksum = session.checksum()
const tape = game.stopRecording()!
session.dispose()
const result = verify(tape, PUBLISHED_RULES)
assert.ok(result.ok)
assert.equal(result.checksum, checksum)
await writeFile(path + '/04-Victory.replay.json', JSON.stringify(tape))
console.log('Verified victory replay', tape.end, checksum)
console.log(`Open a practice save or replay from ${path}`)
