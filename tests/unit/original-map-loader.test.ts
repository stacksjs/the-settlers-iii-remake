import { existsSync } from 'node:fs'
import { describe, expect, test } from 'bun:test'
import { snapshot } from '../../resources/game/controller'
import { GOLD_ENGINEERING, audit, checksum, PUBLISHED_RULES, restore, save, verify } from '@stacksjs/ts-game-engine/simulation'
import { startMission } from '@stacksjs/ts-game-engine/simulation/mission'
import { createLocalGame, restoreLocalGame } from '../../resources/game/local-game'
import { loadUserS3Map, originalTeamLayouts, prepareUserS3Map } from '../../resources/game/original-map-loader'
import { decodeOriginalMap, encodeOriginalMap, MAP_PART, REFERENCE_NAMES } from '../../scripts/lib/s3-map'
import { DEMO_ARCHIVE, loadDemoMaps } from '../../scripts/maps'
import { RESOURCE_PRESETS } from '@stacksjs/ts-game-engine/generation/skirmish-generator'
import { order } from '../fixtures/engine'
import { makeCrowdedIsland, makeMultiFactionMapBytes, teamPresets } from '../fixtures/original-map'

describe('browser original Settlers III .map / .s3m loader', () => {
  const emptyStart = () => makeMultiFactionMapBytes(undefined, false, teamPresets, [1, 2], [])

  for (const resources of ['low', 'medium', 'high'] as const) {
    test(`empty starts give every seat ${resources} supplies and a patrol, including after save and replay`, () => {
      const pending = prepareUserS3Map(emptyStart(), 'Teams.map')
      const first = pending.review()
      pending.configureOpening('resources', resources)
      pending.configureOpening('army', 'patrol')
      pending.configure(1, 'civilization', 'amazon')
      pending.configure(2, 'difficulty', 'hard')
      expect(first.opening).toEqual({ resources: 'medium', army: 'none' })
      expect(pending.review(1).opening).toEqual({ resources, army: 'patrol' })
      const loaded = pending.start(3)
      expect(() => pending.configureOpening('army', 'none')).toThrow(/closed/)
      const game = createLocalGame(loaded.session, loaded.seats, loaded.briefing)
      try {
        expect(game.session.skipped).toEqual({})
        expect(game.session.state.players[0]!.civilization).toBe('amazon')
        for (const { id } of game.session.state.players) {
          const population: Record<string, number> = {}
          for (const s of game.session.state.settlers.values()) {
            if (s.owner === id) population[s.profession] = (population[s.profession] ?? 0) + 1
          }
          expect(population).toEqual({ ...RESOURCE_PRESETS[resources].settlers, swordsman: 3, pikeman: 2, bowman: 2 })
          expect(game.session.state.ledger[id]!.created).toEqual(RESOURCE_PRESETS[resources].goods)
        }
        game.startRecording()
        game.advance(60)
        const saved = game.save()
        const restored = restoreLocalGame(saved)
        try {
          expect(restored.briefing?.opening).toEqual({ resources, army: 'patrol' })
          game.advance(80)
          restored.advance(80)
          expect(restored.session.checksum()).toBe(game.session.checksum())
          expect(audit(restored.session.context)).toEqual([])
          expect(verify(game.stopRecording()!, PUBLISHED_RULES)).toMatchObject({ ok: true, checksum: game.session.checksum() })
        }
        finally { restored.session.dispose() }
        const invalid = JSON.parse(saved)
        invalid.local.briefing.opening.army = 'elite'
        expect(() => restoreLocalGame(JSON.stringify(invalid))).toThrow(/opening/)
        delete invalid.local.briefing.opening
        const legacy = restoreLocalGame(JSON.stringify(invalid))
        expect(legacy.briefing?.opening).toBeUndefined()
        legacy.session.dispose()
      }
      finally { game.session.dispose() }
    }, 15000)
  }

  test('changing only the supply level gives identical starts on repeated imports', () => {
    const start = () => {
      const pending = prepareUserS3Map(emptyStart(), 'Teams.map', 100)
      pending.configureOpening('resources', 'low')
      return pending.start().session
    }
    const first = start(), second = start()
    try {
      expect(first.checksum()).toBe(second.checksum())
      for (const { id } of first.state.players) expect(first.state.ledger[id]!.created).toEqual(RESOURCE_PRESETS.low.goods)
      expect([...first.state.settlers.values()].some(s => s.soldier)).toBe(false)
    }
    finally { first.dispose(); second.dispose() }
  })

  test('a crowded island refuses a partial patrol and keeps the review open for smaller starts', () => {
    const pending = prepareUserS3Map(makeCrowdedIsland(), 'Island.map')
    pending.configureOpening('resources', 'high')
    pending.configureOpening('army', 'patrol')
    expect(() => pending.start()).toThrow(/room/)
    pending.configureOpening('resources', 'low')
    const loaded = pending.start()
    expect(loaded.session.skipped).toEqual({})
    expect([...loaded.session.state.settlers.values()].filter(s => s.soldier)).toHaveLength(7)
    loaded.session.dispose()
  })

  test('default starts stay unchanged after an invalid edit or cancelled review', () => {
    const pending = prepareUserS3Map(emptyStart(), 'Teams.map')
    const before = pending.review()
    expect(() => pending.configureOpening('resources', 'constructor')).toThrow(/resource/)
    expect(() => pending.configureOpening('army', 'elite')).toThrow(/army/)
    expect(pending.review()).toEqual(before)
    pending.configureOpening('resources', 'low')
    pending.dispose()
    expect(() => pending.configureOpening('army', 'none')).toThrow(/closed/)
    const fresh = loadUserS3Map(emptyStart(), 'Teams.map')
    expect(fresh.opening).toEqual({ resources: 'medium', army: 'none' })
    expect(fresh.session.view(1).goods.plank).toBe(30)
    expect([...fresh.session.state.settlers.values()].some(s => s.soldier)).toBe(false)
    fresh.session.dispose()
  })

  test('any authored placement locks the opening, even if the engine omits it', () => {
    for (const section of ['buildings', 'settlers', 'stacks'] as const) {
      const pending = prepareUserS3Map(makeMultiFactionMapBytes(undefined, false, teamPresets, [1], [section]), 'Scenario.map')
      expect(pending.review().opening).toBeUndefined()
      expect(() => pending.configureOpening('army', 'patrol')).toThrow(/map/)
      expect(() => pending.configureOpening('resources', 'high')).toThrow(/map/)
      pending.dispose()
    }
  })

  test('open seats can change civilization and computer difficulty independently of teams', () => {
    const pending = prepareUserS3Map(makeMultiFactionMapBytes(undefined, false, teamPresets, [1, 2]), 'Open.map')
    const first = pending.review()
    expect(first.seats.map(p => p.open)).toEqual([true, true, false, false])
    pending.configure(1, 'civilization', 'egyptian')
    pending.configure(2, 'civilization', 'amazon')
    pending.configure(2, 'difficulty', 'hard')
    pending.configure(3, 'difficulty', 'easy')
    expect(pending.review(3).civilization).toBe('egyptian')
    expect(pending.review(3).seats.map(p => p.ally)).toEqual([false, false, false, true])
    expect(first.civilization).toBe('roman')
    const loaded = pending.start(1)
    expect(() => pending.configure(2, 'difficulty', 'normal')).toThrow(/closed/)
    const game = createLocalGame(loaded.session, loaded.seats, loaded.briefing)
    try {
      expect(game.session.state.players.map(p => p.civilization)).toEqual(['egyptian', 'amazon', 'asian', 'amazon'])
      expect(game.session.state.diplomacy?.['1:3']).toBe('ally')
      const blessings = game.session.state.events.filter(event => event.type === 'manna' && event.player === 1)
      expect(blessings).toHaveLength(1)
      expect(blessings[0]!.text).toContain('Horus')
      const buildings = snapshot(game.session, null, '', 1).catalog.map(b => b.id)
      expect(buildings).toContain('brewery')
      expect(buildings).not.toContain('winery')
      expect(game.session.placement(1, 'winery', 23, 23)).toContain('civilization')
      game.startRecording()
      game.advance(120)
      const restored = restoreLocalGame(game.save())
      try {
        expect(restored.lineup.map(p => p.policy)).toEqual(['human', 'hard', 'easy', 'normal'])
        game.advance(240)
        restored.advance(240)
        expect(restored.session.checksum()).toBe(game.session.checksum())
        expect(verify(game.stopRecording()!, PUBLISHED_RULES)).toMatchObject({ ok: true, checksum: game.session.checksum() })
        expect(audit(restored.session.context)).toEqual([])
      }
      finally { restored.session.dispose() }
    }
    finally { game.session.dispose() }
  })

  test('computer orders follow the selected difficulty even for an ally', () => {
    const pending = prepareUserS3Map(makeMultiFactionMapBytes(undefined, false, teamPresets, [1, 2, 3, 4]), 'Alliance.map')
    pending.configure(2, 'difficulty', 'hard')
    pending.configure(3, 'difficulty', 'easy')
    const loaded = pending.start()
    const game = createLocalGame(loaded.session, loaded.seats, loaded.briefing)
    try {
      expect(game.session.state.diplomacy?.['1:2']).toBe('ally')
      game.startRecording()
      game.advance(241)
      const replay = game.stopRecording()!
      const builds = (player: number) => replay.submissions
        .filter(({ command }) => command.player === player && command.type === 'build')
        .map(({ at }) => at)
      expect(builds(2)).toContain(60)
      expect(builds(3)).toEqual([0, 240])
      expect(builds(4)).toEqual([0, 120])
    }
    finally { game.session.dispose() }
  })

  test('fixed civilizations and the human seat cannot be overwritten by invalid map choices', () => {
    const pending = prepareUserS3Map(makeMultiFactionMapBytes(undefined, false, teamPresets, [1]), 'Mixed.map')
    const before = pending.review()
    expect(() => pending.configure(1, 'difficulty', 'hard')).toThrow(/human/)
    expect(() => pending.configure(1, 'civilization', 'unknown')).toThrow(/civilization/)
    expect(() => pending.configure(2, 'civilization', 'roman')).toThrow(/fixed/)
    expect(() => pending.configure(2, 'difficulty', 'unknown')).toThrow(/difficulty/)
    expect(() => pending.configure(0, 'difficulty', 'easy')).toThrow(/player/)
    expect(pending.review()).toEqual(before)
    pending.dispose()
  })

  test('default map teams share sight and only require defeating rivals', () => {
    const loaded = loadUserS3Map(makeMultiFactionMapBytes(undefined, false, teamPresets), 'Teams.map')
    const { session } = loaded
    try {
      expect(session.state.diplomacy?.['1:2']).toBe('ally')
      expect(session.state.diplomacy?.['3:4']).toBe('ally')
      expect(loaded.goals).toEqual(['Defeat team P3 + P4'])
      expect(session.view(1).buildings.some(b => b.owner === 2 && b.type === 'castle')).toBe(true)
      expect(session.view(1).buildings.some(b => b.owner === 4 && b.type === 'castle')).toBe(false)
    }
    finally { session.dispose() }
  })

  test('starting teams win and lose together after demolition orders and a reload', () => {
    for (const last of [2, 4, 0]) {
      const { session } = loadUserS3Map(makeMultiFactionMapBytes(undefined, false, teamPresets), 'Teams.map')
      const demolish = (s: typeof session, player: number) => {
        const castle = s.view(player).buildings.find(b => b.owner === player && b.type === 'castle')!
        expect(s.enqueue({ tick: s.state.tick, player, seq: 1, type: 'demolish', building: castle.id })).toBeNull()
      }
      demolish(session, 1)
      demolish(session, 3)
      session.advance(21)
      expect(session.view(1).mission?.outcome).toBe('playing')
      const resumed = restore(save(session), PUBLISHED_RULES)
      session.dispose()
      try {
        if (last !== 4) demolish(resumed, 2)
        if (last !== 2) demolish(resumed, 4)
        resumed.advance(41)
        const states = [1, 2, 3, 4].map(p => resumed.view(p).mission?.outcome)
        expect(states).toEqual(last === 2 ? ['lost', 'lost', 'won', 'won'] : last === 4 ? ['won', 'won', 'lost', 'lost'] : ['lost', 'lost', 'lost', 'lost'])
        expect(audit(resumed.context)).toEqual([])
      }
      finally { resumed.dispose() }
    }
  })

  test.skipIf(!existsSync(DEMO_ARCHIVE))('the supplied map pairs match the four named groups of starting locations', async () => {
    const { bytes } = (await loadDemoMaps()).maps.find(m => m.path === 'Map/MULTI/Demo.map')!
    const decoded = decodeOriginalMap(bytes)
    const north = decoded.players.map(p => Number(p.startY >= decoded.area.size / 2))
    const west = decoded.players.map(p => Number(p.startX >= decoded.area.size / 2))
    expect(originalTeamLayouts(decoded).map(l => [l.name, l.teams])).toEqual([
      ['North vs. South', north], ['West vs. East', west], ['4 Alone', [0, 1, 2, 3]],
      ['Crosswise', north.map((n, i) => n ^ west[i]!)],
    ])
  })

  test('previewing other sides never reveals their castles and the chosen teams survive save and replay', () => {
    const bytes = makeMultiFactionMapBytes(undefined, false, teamPresets)
    const pending = prepareUserS3Map(bytes, 'Teams.map')
    expect(pending.review(0).startingTeams).toContain('P1 + P2')
    expect(pending.review(1).goals).toEqual(['Defeat team P2 + P4'])
    expect(pending.review(2).goals).toHaveLength(3)
    for (const invalid of [-1, 1.5, 4, NaN]) expect(() => pending.start(invalid)).toThrow(/layout/)
    const { session, briefing } = pending.start(3)
    const game = createLocalGame(session, undefined, briefing)
    pending.dispose()
    try {
      expect(() => pending.start()).toThrow(/closed/)
      const direct = prepareUserS3Map(bytes, 'Teams.map').start(3)
      try { expect(session.checksum()).toBe(direct.session.checksum()) }
      finally { direct.session.dispose() }
      const player = session.state.players[0]!
      expect(player.explored[20 * 72 + 52]).toBe(0)
      expect(player.explored[52 * 72 + 20]).toBe(0)
      expect(player.visible[52 * 72 + 52]).toBe(1)
      game.startRecording()
      game.advance(40)
      const resumed = restoreLocalGame(game.save())
      try {
        expect(resumed.briefing?.startingTeams).toBe('Crosswise · P1 + P4 vs P2 + P3')
        expect(resumed.session.state.diplomacy).toEqual(session.state.diplomacy)
        game.advance(60)
        resumed.advance(60)
        expect(session.checksum()).toBe(resumed.session.checksum())
        expect(verify(game.stopRecording()!, PUBLISHED_RULES)).toMatchObject({ ok: true, checksum: session.checksum() })
        expect(audit(resumed.session.context)).toEqual([])
      }
      finally { resumed.session.dispose() }
    }
    finally { session.dispose() }
  })

  test('conflicting defeat targets have no score until a compatible team is chosen', () => {
    const victory = new Uint8Array(119)
    victory[0] = victory[2] = 1
    const pending = prepareUserS3Map(makeMultiFactionMapBytes(victory, false, teamPresets), 'Targets.map')
    expect(pending.review().mode).toBe('sandbox')
    expect(pending.review().warnings.join(' ')).toContain('starting ally')
    expect(pending.review(1).goals).toEqual(['Defeat player 2'])
    const ready = pending.start(1)
    expect(ready.session.state.mission?.definition.objectives[0]?.text).toBe('Defeat player 2')
    ready.session.dispose()
  })

  test('twenty independent seats and nineteen allies both resolve within the mission limits', () => {
    const size = 192, area = new Uint8Array(4 + size * size * 6)
    area[0] = size
    for (let i = 0; i < size * size; i++) {
      area[4 + 6 * i + 1] = 16
      area[4 + 6 * i + 3] = 255
    }
    const info = new Uint8Array(12), seats = new Uint8Array(20 * 45)
    info[4] = 20
    for (let i = 0; i < 20; i++) {
      seats[i * 45 + 4] = 20 + (i % 5) * 36
      seats[i * 45 + 8] = 20 + Math.floor(i / 5) * 36
    }
    for (const allied of [true, false]) {
      const data = new Uint8Array(33 + 40)
      for (let i = 0; i < 20; i++) data[33 + i * 2] = allied ? Number(i === 19) : i
      const bytes = encodeOriginalMap(10, [
        { type: MAP_PART.mapInfo, data: info }, { type: MAP_PART.playerInfo, data: seats },
        { type: MAP_PART.area, data: area }, { type: MAP_PART.teamInfo, data },
      ])
      const { session, goals } = loadUserS3Map(bytes, 'Twenty.map')
      try {
        expect(goals).toHaveLength(allied ? 1 : 19)
        for (const b of session.state.buildings.values()) {
          if (b.owner === 20) continue
          expect(session.enqueue({ tick: 0, player: b.owner, seq: 1, type: 'demolish', building: b.id })).toBeNull()
        }
        session.advance(2)
        expect(session.state.players.map(p => session.view(p.id).mission?.outcome)).toEqual([...Array(19).fill('lost'), 'won'])
        expect(session.view(1).mission?.objectives.every(o => o.status === 'failed')).toBe(true)
      }
      finally { session.dispose() }
    }
  })

  test('short or out-of-range team records cannot assign allies or hide rival goals', () => {
    const malformed = [{ name: 'Short', tail: [0, 1] }, { name: 'Bad', tail: [0, 1, 4, 0, 1, 0, 1, 0] }]
    const pending = prepareUserS3Map(makeMultiFactionMapBytes(undefined, false, malformed), 'Invalid.map')
    const review = pending.review()
    expect(review.teamOptions).toEqual([])
    expect(review.warnings.join(' ')).toContain('Skipped 2 invalid team layouts')
    expect(review.goals).toHaveLength(3)
    pending.dispose()
    expect(() => pending.start()).toThrow(/closed/)
  })

  test('decodes a 4-civilization Amazons-version binary map with Gold buildings, gunpowder, and save/restore parity', () => {
    const bytes = makeMultiFactionMapBytes()
    const loaded = loadUserS3Map(bytes, 'FourRealms.map', 7)

    expect(loaded.version).toBe('AMAZONS')
    expect(loaded.mapName).toBe('FourRealms')
    expect(loaded.playerCount).toBe(4)
    expect(loaded.questText).toBe('Unite all four realms!')

    const { session } = loaded
    expect(session.rules.id).toBe('gold-engineering')
    expect(session.state.players.map(p => p.civilization)).toEqual(['roman', 'egyptian', 'asian', 'amazon'])
    expect(session.state.players[0]!.controller).toBe('human')
    expect(session.state.players.slice(1).every(p => p.controller === 'computer')).toBe(true)

    const buildingTypes = [...session.state.buildings.values()].map(b => b.type)
    expect(buildingTypes).toContain('catapult-hall')
    expect(buildingTypes).toContain('ballista-hall')
    expect(buildingTypes).toContain('cannon-hall')
    expect(buildingTypes).toContain('gong-hall')
    expect(buildingTypes).toContain('gunpowder-maker')

    expect(session.state.ships).toHaveLength(1)
    expect(session.state.ships?.[0]).toMatchObject({ owner: 2, kind: 'cargo', x: 45, y: 12 })
    expect(session.skipped['ferry outside navigable water']).toBe(1)
    expect(session.state.ledger[1]!.created.wine).toBe(4)
    expect(session.state.ledger[3]!.created.gunpowder).toBe(3)
    expect(session.state.mission?.definition.objectives.length).toBe(3)

    session.advance(40)
    expect(audit(session.context)).toEqual([])

    const restored = restore(JSON.parse(JSON.stringify(save(session))), GOLD_ENGINEERING)
    restored.advance(20)
    session.advance(20)
    expect(checksum(restored.state)).toBe(checksum(session.state))
  })

  test.skipIf(!existsSync(DEMO_ARCHIVE))('the supplied single-player ferry can sail and resume the same voyage', async () => {
    const { bytes, path } = (await loadDemoMaps()).maps.find(m => m.path === 'Map/SINGLE/demo.map')!
    const { session } = loadUserS3Map(bytes, path)
    const ferry = session.state.ships?.[0]
    expect(ferry).toMatchObject({ owner: 1, kind: 'ferry', x: 83, y: 430 })
    order(session, 'move-ship', { ship: ferry!.id, x: 85, y: 430 })
    const resumed = restore(JSON.parse(JSON.stringify(save(session))), GOLD_ENGINEERING)
    session.advance(30)
    resumed.advance(30)
    expect(resumed.state.ships?.[0]).toMatchObject({ x: 85, y: 430 })
    expect(checksum(resumed.state)).toBe(checksum(session.state))
    expect(audit(resumed.context)).toEqual([])
    resumed.dispose()
    session.dispose()
  }, 20000)

  test('keeps separate survival clocks, specific building targets, supplies and territory', () => {
    const v = new Uint8Array(119)
    v[21] = 1
    v[22] = 1
    v[23] = REFERENCE_NAMES.buildings.indexOf('Ballistenwerkstatt')
    v[42] = v[43] = 1
    v[44] = v[46] = 20
    v[68] = v[69] = 1
    v[71] = 2
    v[109] = 1
    v[110] = 1
    v[112] = REFERENCE_NAMES.stacks.indexOf('TRUNK')
    const loaded = loadUserS3Map(makeMultiFactionMapBytes(v, true), 'FourRealms.map')
    expect(loaded.mode).toBe('objectives')
    const { session } = loaded
    const mission = session.state.mission!
    expect(mission.definition.objectives).toHaveLength(5)
    expect(snapshot(session, null, '', 1).goalProgress).toEqual({ label: 'hud.holdOut', value: '1:00' })
    session.advance(21)
    expect(mission.objectives).toMatchObject({ 'claim-1': 'complete', 'produce-1': 'open', 'destroy-1': 'open' })
    const hall = [...session.state.buildings.values()].find(b => b.type === 'ballista-hall')!
    hall.owner = 1
    session.advance(60 * session.rules.tickRate)
    expect(mission.objectives).toMatchObject({ 'survive-1': 'complete', 'survive-2': 'open', 'destroy-1': 'complete' })
    expect(mission.outcome[1]).toBe('playing')
    expect(snapshot(session, null, '', 1).goalProgress?.value).toMatch(/^0:5\d$/)
    session.advance(60 * session.rules.tickRate)
    expect(session.state.ledger[1]!.produced.log).toBe(1)
    expect(mission.objectives['produce-1']).toBe('complete')
    expect(mission.outcome[1]).toBe('won')
    session.dispose()
  })

  test('starting wine cannot win a production mission, even on reload', () => {
    const v = new Uint8Array(119)
    v[109] = 1
    v[110] = 4
    v[112] = REFERENCE_NAMES.stacks.indexOf('WINE')
    const loaded = loadUserS3Map(makeMultiFactionMapBytes(v), 'Vintage.map')
    const game = createLocalGame(loaded.session, undefined, loaded.briefing)
    try {
      game.advance(41)
      expect(game.session.view(1).goods.wine).toBe(4)
      expect(game.session.view(1).mission?.outcome).toBe('playing')
      const resumed = restoreLocalGame(game.save())
      try {
        resumed.advance(20)
        const panel = snapshot(resumed.session, null, '', 1)
        expect(panel.goalProgress).toEqual({ label: 'Produce wine × 4', value: '0 / 4' })
        expect(panel.stockGoals).toEqual([{ objective: 'produce-1', good: 'wine', production: true, have: 0, need: 4 }])
        expect(panel.outcome).toBe('playing')
      }
      finally { resumed.session.dispose() }
    }
    finally { game.session.dispose() }
  })

  test('preexisting imported stock missions still win from their saved starting goods', () => {
    const loaded = loadUserS3Map(makeMultiFactionMapBytes(), 'Vintage.map')
    const game = createLocalGame(loaded.session, undefined, loaded.briefing)
    // Reproduce the definition previously stored by the importer, before its first check.
    game.session.state.mission = startMission({
      id: 's3-vintage', version: 1,
      objectives: [{ id: 'stock-1', player: 1, text: 'Stockpile 4 wine' }],
      triggers: [
        { id: 'defeat', when: { kind: 'player-defeated', player: 1 }, then: [{ kind: 'defeat', player: 1 }] },
        { id: 'obj-stock-1', when: { kind: 'goods-at-least', player: 1, good: 'wine', amount: 4 }, then: [{ kind: 'complete-objective', objective: 'stock-1' }] },
        { id: 'victory', when: { kind: 'all', of: [{ kind: 'all', of: [{ kind: 'objective-complete', objective: 'stock-1' }] }] }, then: [{ kind: 'victory', player: 1 }] },
      ],
    }, loaded.playerCount)
    const resumed = restoreLocalGame(game.save())
    try {
      expect(snapshot(resumed.session, null, '', 1).stockGoals).toEqual([{ objective: 'stock-1', good: 'wine', have: 4, need: 4 }])
      resumed.advance(21)
      expect(resumed.session.view(1).mission?.outcome).toBe('won')
    }
    finally { game.session.dispose(); resumed.session.dispose() }
  })

  test('loses when the protected rival falls before its own deadline', () => {
    const v = new Uint8Array(119)
    v[68] = v[71] = 1
    const { session } = loadUserS3Map(makeMultiFactionMapBytes(v), 'Guard.map')
    const castle = [...session.state.buildings.values()].find(b => b.owner === 2 && b.type === 'castle')!
    castle.owner = 1
    session.advance(21)
    expect(session.state.mission?.outcome[1]).toBe('lost')
    expect(session.state.mission?.objectives['survive-2']).toBe('failed')
    session.dispose()
  })

  test('an unsupported objective never becomes an easier scored mission or default elimination', () => {
    for (const validTarget of [0, 1]) {
      const v = new Uint8Array(119)
      v[0] = v[2] = validTarget
      v[21] = v[22] = 1
      v[23] = 254
      const loaded = loadUserS3Map(makeMultiFactionMapBytes(v), 'Test.map')
      expect(loaded.mode).toBe('sandbox')
      expect(loaded.warnings.join(' ')).toContain('254')
      expect(loaded.session.state.mission).toBeFalsy()
      loaded.session.dispose()
    }
  })

  test('preserves the imported briefing in a local save and rejects invalid saved text', () => {
    const loaded = loadUserS3Map(makeMultiFactionMapBytes(), 'FourRealms.s3m')
    expect(loaded.mode).toBe('elimination')
    const game = createLocalGame(loaded.session, undefined, loaded.briefing)
    const saved = game.save()
    const restored = restoreLocalGame(saved)
    expect(restored.briefing).toEqual({ mapName: 'FourRealms', questText: 'Unite all four realms!', questTip: 'Watch the sea.' })
    const bad = JSON.parse(saved)
    bad.local.briefing.questTip = {}
    expect(() => restoreLocalGame(JSON.stringify(bad))).toThrow(/briefing/)
    restored.session.dispose()
    game.session.dispose()
  })

  test('rejects truncated or corrupted bytes with a clear decode error', () => {
    expect(() => loadUserS3Map(new Uint8Array([1, 2, 3, 4]), 'broken.map')).toThrow()
    const valid = makeMultiFactionMapBytes()
    valid[valid.length - 5] = (valid[valid.length - 5] ?? 0) ^ 0xFF
    expect(() => loadUserS3Map(valid, 'tampered.map')).toThrow(/checksum/i)
  })
})
