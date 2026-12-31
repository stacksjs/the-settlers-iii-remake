// Play T1 with local commands and ordinary AI. Only ignored runtime storage
// receives map data, so a practice copy never ships in the app bundle.
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, writeFile } from 'node:fs/promises'
import { CampaignProgress } from '../resources/game/campaigns'
import { TRAINING_MAP, trainingProgress, trainingSite } from '../resources/game/demo-training'
import { audit, PUBLISHED_RULES, verify } from '@stacksjs/ts-game-engine/simulation'
import { createLocalGame } from '../resources/game/local-game'
import { prepareUserS3Map } from '../resources/game/original-map-loader'
import { surveyTeam } from '../resources/game/prospecting'
import { createSaveCopy, openSaveCopy } from '../resources/game/saved-games'
import { loadDemoMaps } from './maps'

const raw = (await loadDemoMaps()).maps.find(map => map.sha256 === TRAINING_MAP)!
const review = prepareUserS3Map(raw.bytes, raw.path)
review.training(true)
const loaded = review.start()
let game = createLocalGame(loaded.session, loaded.seats, loaded.briefing)
const view = () => game.session.view(1)
const folder = 'storage/framework/runtime/settlements'
await mkdir(folder, { recursive: true })
const path = await mkdtemp(folder + '/training-')
const progress = new CampaignProgress()
async function stage(filename: string, name: string, detail: string) {
  const file = path + '/' + filename + '.settlers.json'
  await game.rememberOpening()
  const checksum = game.session.checksum()
  assert.deepEqual(audit(game.session.context), [])
  await writeFile(file, JSON.stringify(createSaveCopy(name, detail, game.save(), progress)))
  game.session.dispose()
  game = openSaveCopy(await Bun.file(file).json(), progress).game
  await game.rememberOpening()
  assert.ok(game.canRestart())
  assert.equal(game.session.checksum(), checksum)
  assert.equal(view().mission?.outcome, 'playing')
  assert.equal(game.lineup[1]?.policy, 'normal')
  console.log(filename, game.session.state.tick, checksum, view().mission?.objectives.filter(o => o.status === 'open').map(o => o.id))
}
function send(type: string, fields: Record<string, unknown>) {
  const error = game.send(type, fields)
  assert.equal(error, null, [game.session.state.tick, type, JSON.stringify(fields), error].join(' '))
}
const lesson = () => trainingProgress(game.session, view(), 'en')
await stage('01-Opening', 'Roman training', 'Establish a timber and stone supply on the tutorial map.')

// Read the same guide as the player. Let workers cross sites, towers expand
// the border and production finish before taking the next suggested step.
let current = ''
let elapsed = 0
const ordered = new Set<string>()
for (;;) {
  const step = lesson()
  assert.ok(step, 'Guide ended before the final assault')
  if (step.id !== current) {
    current = step.id
    elapsed = 0
    console.log(game.session.state.tick, current, step.completed)
    if (current === 'mines') await stage('02-Survey', 'Mountain survey', 'The geologists have marked coal and iron. Start mining.')
    if (current === 'attack') break
  }
  assert.ok(elapsed <= 12500, 'No progress in lesson ' + current)
  if (step.building && !step.blocked) {
    const point = trainingSite(game.session, 1, step.building)
    assert.ok(point)
    send('build', { building: step.building, ...point })
    game.advance(20)
    continue
  }
  if (step.work) send('work-area', step.work)
  if (!ordered.has(current)) {
    if (current === 'survey') {
      send('settings', { settings: { carrierRatio: 15 } })
      for (let i = 0; i < 5; i++) {
        const survey = lesson()?.survey
        assert.ok(survey)
        assert.equal(survey.count, i)
        assert.equal(survey.x, i < 3 ? 157 : 145)
        send('specialists', { profession: 'geologist', count: 1, x: survey.x, y: survey.y })
        game.advance(20)
      }
    }
    if (current === 'mines') {
      for (const p of surveyTeam(game.session, 1).filter(p => p.canRecall))
        send('geologist', { action: 'recall', settler: p.id })
    }
    if (current === 'bread' && step.east) send('demolish', { building: step.east })
    if (current === 'barracks') send('settings', { settings: { recruitAutomatic: true } })
    if (current === 'scout') {
      for (const p of surveyTeam(game.session, 1).filter(p => p.canDismiss))
        send('dismiss', { profession: 'geologist', count: 1, settler: p.id })
      send('thieves', { count: 1 })
      const spy = view().settlers.find(p => p.owner === 1 && p.profession === 'thief')!
      send('thief', { thief: spy.id, x: 122, y: 69, steal: false })
    }
    ordered.add(current)
  }
  elapsed += 100
  game.advance(100)
}
send('settings', { settings: { recruitAutomatic: false } })
const army = () => [...game.session.state.settlers.values()].filter(p => p.owner === 1 && p.soldier && p.aboard === undefined).map(p => p.id)
send('move-soldiers', { soldiers: army(), x: 109, y: 50 })
game.advance(3200)
send('move-soldiers', { soldiers: army(), x: 103, y: 44 })
game.advance(340)
await stage('03-Assault', 'Northern assault', 'Mobilize the army and attack the northern Amazon tower.')
assert.deepEqual(view().mission?.objectives.filter(o => o.status === 'open').map(o => o.id), ['attack'])
game.startRecording()
send('attack', { soldiers: army(), building: view().buildings.find(b => b.owner === 2)!.id })
game.advance(1500)
assert.equal(view().mission?.outcome, 'won')
assert.deepEqual(audit(game.session.context), [])
const checksum = game.session.checksum()
const tape = game.stopRecording()!
game.session.dispose()
const result = verify(tape, PUBLISHED_RULES)
assert.ok(result.ok)
assert.equal(result.checksum, checksum)
await writeFile(path + '/04-Victory.replay.json', JSON.stringify(tape))
console.log('Verified training victory', tape.end, checksum, path)
