import { existsSync } from 'node:fs'
import { expect, test } from 'bun:test'
import { DEMO_MAPS } from '../../resources/game/demo-maps'
import { trainingMission, trainingProgress, trainingSite } from '../../resources/game/demo-training'
import { audit, createSession, validateMission } from '@stacksjs/ts-game-engine/simulation'
import { sha256 } from '@stacksjs/ts-game-engine/simulation/hash'
import type { Condition } from '@stacksjs/ts-game-engine/simulation/mission'
import { t } from '../../resources/game/i18n'
import { createLocalGame, restartLocalGame, restoreLocalGame } from '../../resources/game/local-game'
import { prepareUserS3Map } from '../../resources/game/original-map-loader'
import { DEMO_ARCHIVE, loadDemoMaps } from '../../scripts/maps'
import { anchors, landscape, rules } from '../fixtures/engine'
import { makeMultiFactionMapBytes } from '../fixtures/original-map'

test.skipIf(!existsSync(DEMO_ARCHIVE))('the supplied T1 instructions are the inspected 59 prompt block', () => {
  const data = Bun.spawnSync({ cmd: ['unzip', '-p', DEMO_ARCHIVE, 'Gfx/Siedler3_07.f8007e01f.dat'], stdout: 'pipe', stderr: 'pipe' })
  expect(data.exitCode).toBe(0)
  expect(sha256(data.stdout)).toBe('1f9a1477787fd8a5ed645d825f508a8e414b39fbfb5462a402bcfd2267e8610b')
  const block = data.stdout.subarray(207965, 217811)
  expect(sha256(block)).toBe('292b341c66d1622c635c5ed666bc52d0e685369539f80a49396b5551c3704ba5')
  expect(block.toString('latin1').split('\0').filter(Boolean)).toHaveLength(59)
})

test('each training objective and hint is available in all three languages', () => {
  const mission = trainingMission()
  expect(mission.objectives).toHaveLength(15)
  for (const goal of mission.objectives) {
    for (const key of ['training.' + goal.id, 'training.' + goal.id + '.help']) {
      const translations = new Set((['en', 'de', 'fr'] as const).map(locale => t(key, locale)))
      expect(translations.has(key)).toBe(false)
      expect(translations.size).toBe(3)
    }
  }
})

test('only the supplied tutorial can switch to the guided rules', () => {
  const review = prepareUserS3Map(makeMultiFactionMapBytes(), 'T1.MAP')
  try {
    expect(() => review.training(true)).toThrow()
    expect(review.review().training).toBe(false)
  }
  finally { review.dispose() }
})

test('lesson conditions validate limits before the mission starts', () => {
  const world = { players: 2, width: 256, height: 256, goods: rules.goods, buildings: rules.buildings.map(b => b.id) }
  const mission = trainingMission()
  expect(validateMission(mission, world)).toEqual(mission)
  for (const invalid of [
    { kind: 'guarded-forts', player: 0, count: 2 },
    { kind: 'recruits-at-least', player: 1, count: -1 },
    { kind: 'surveyed', player: 1, good: 'unknown' },
    { kind: 'geologists-at-least', player: 1, count: 0 },
    { kind: 'thief-near', player: 1, x: 256, y: 10, radius: 7 },
    { kind: 'thief-near', player: 1, x: 204, y: 10, radius: 10000 },
    { kind: 'guarded-forts', player: 1, count: 1, code: 'unexpected' },
  ]) {
    const copy = structuredClone(mission)
    copy.triggers[0]!.when = invalid as Condition
    expect(() => validateMission(copy, world)).toThrow()
  }
})

test('starting troops, weapons in stock and a large workforce never count as new recruits or geologists', () => {
  const session = createSession({ rules, seed: 1, map: landscape(), players: [
    { name: 'Rome', civilization: 'roman', start: anchors.castle, settlers: { carrier: 20, swordsman: 12 }, goods: { sword: 20 } },
  ], mission: {
    id: 'workforce', version: 1, objectives: [], triggers: [
      { id: 'recruit', when: { kind: 'recruits-at-least', player: 1, count: 10 }, then: [{ kind: 'victory', player: 1 }] },
      { id: 'survey', when: { kind: 'geologists-at-least', player: 1, count: 5 }, then: [{ kind: 'victory', player: 1 }] },
    ],
  } })
  session.advance(60)
  expect(session.state.mission?.fired).toEqual([])
  expect(trainingProgress(session, session.view(1), 'en')).toBeNull()
  session.dispose()
})

test.skipIf(!existsSync(DEMO_ARCHIVE))('ordinary selection, training, save and defeat stay distinct on the same supplied map', async () => {
  const map = (await loadDemoMaps()).maps.find(m => m.sha256 === DEMO_MAPS.find(entry => entry.id === 'tutorial')!.sha256)!
  const review = prepareUserS3Map(map.bytes, 'Custom.map')
  expect(review.review().mode).toBe('elimination')
  review.training(true)
  expect(review.review().mode).toBe('objectives')
  review.training(false)
  expect(review.review().mode).toBe('elimination')
  review.training(true)
  const loaded = review.start()
  const game = createLocalGame(loaded.session, loaded.seats, loaded.briefing)
  const s = game.session
  const initial = s.checksum()
  await game.rememberOpening()
  const progress = () => trainingProgress(s, s.view(1), 'en')
  expect(progress()).toMatchObject({ completed: 0, building: 'woodcutter' })
  expect(trainingSite(s, 1, 'woodcutter')).toEqual({ x: 157, y: 190 })
  expect(game.send('build', { building: 'woodcutter', x: 157, y: 190 })).toBeNull()
  expect(progress()?.building).toBe('sawmill')
  game.advance(2500)
  const copy = restoreLocalGame(game.save())
  expect(copy.session.checksum()).toBe(s.checksum())
  expect(trainingProgress(copy.session, copy.session.view(1), 'en')).toEqual(progress())
  expect(trainingProgress(copy.session, copy.session.view(1), 'fr')?.title).not.toBe(progress()?.title)
  const tower = s.view(1).buildings.find(b => b.owner === 1 && b.type === 'small-tower')!
  expect(game.send('demolish', { building: tower.id })).toBeNull()
  game.advance(40)
  expect(s.view(1).mission?.outcome).toBe('lost')
  const lost = restoreLocalGame(game.save())
  const retry = await restartLocalGame(lost, new AbortController().signal)
  expect(retry.session.checksum()).toBe(initial)
  expect(retry.session.view(1).mission?.outcome).toBe('playing')
  expect(trainingProgress(retry.session, retry.session.view(1), 'en')).toMatchObject({ completed: 0, building: 'woodcutter' })
  expect(lost.session.view(1).mission?.outcome).toBe('lost')
  retry.session.dispose()
  lost.session.dispose()
  expect(copy.session.view(1).mission?.outcome).toBe('playing')
  expect(audit(s.context)).toEqual([])
  s.dispose()
  copy.session.dispose()
}, 20000)
