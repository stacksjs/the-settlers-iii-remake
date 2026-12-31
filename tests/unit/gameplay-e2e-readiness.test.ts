import { describe, expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import desktopConfig from '../../config/desktop'
import mobileConfig from '../../config/mobile'
import { Rooms } from '../../app/Multiplayer/Rooms'
import { audit, restore, save, stepAI } from '@stacksjs/ts-game-engine/simulation'
import { createFullAI } from '@stacksjs/ts-game-engine/simulation/ai-advanced'
import { createNativeSettlement } from '../../resources/game/native-surface'
import { SeatReader } from '@stacksjs/ts-game-engine/netcode/seat-frame'
import { createSkirmishSession } from '@stacksjs/ts-game-engine/generation/skirmish-generator'

const ROOT = resolve(import.meta.dir, '../..')

describe('Gameplay Readiness — Skirmish vs Computer, Online Friends + AI, Desktop & Mobile Native', () => {
  test('1v1 and 2v2 Co-op Skirmish vs Computer run cleanly with active AI construction, zero audit errors, and deterministic save/restore', () => {
    const session = createSkirmishSession({
      seed: 202604,
      template: 'continent',
      size: 'small',
      resources: 'medium',
      army: 'patrol',
      victory: 'elimination',
      players: [
        { name: 'Chris', civilization: 'roman', controller: 'human', team: 1 },
        { name: 'Allied Amazon', civilization: 'amazon', controller: 'computer', team: 1, difficulty: 'normal' },
        { name: 'Rival Egypt', civilization: 'egyptian', controller: 'computer', team: 2, difficulty: 'normal' },
        { name: 'Rival Asia', civilization: 'asian', controller: 'computer', team: 2, difficulty: 'hard' },
      ],
    })
    const initialBuildings = session.state.buildings.size
    const ais = [2, 3, 4].map(player => ({
      player,
      ai: createFullAI(player, { difficulty: player === 4 ? 'hard' : 'normal' }),
      seq: { next: 0 },
    }))
    for (let t = 0; t < 240; t++) {
      for (const bot of ais) stepAI(session, bot.ai, bot.seq)
      session.advance(1)
    }
    expect(session.state.buildings.size).toBeGreaterThan(initialBuildings)
    expect(audit(session.context)).toEqual([])
    expect(session.state.mission?.outcome['1']).toBe('playing')

    const beforeChecksum = session.checksum()
    const restored = restore(JSON.parse(JSON.stringify(save(session))), session.rules)
    expect(restored.checksum()).toBe(beforeChecksum)
    restored.dispose()
    session.dispose()
  })

  test('Online Multiplayer 2v2 Co-op with Friends + AI runs turns, fog packets, pause/reconnect, and preserves AI bots on rematch', () => {
    const events: Array<{ code: string, event: string }> = []
    const registry = new Rooms((code, event) => { events.push({ code, event }) })
    try {
      const host = { id: 101, name: 'Chris' }
      const friend = { id: 202, name: 'Alex' }
      const room = registry.create(host, 4242, {
        maxPlayers: 4,
        civilization: 'roman',
        team: 1,
        template: 'continent',
        size: 'small',
        resources: 'high',
        army: 'patrol',
        victory: 'elimination',
      })
      registry.join(room.code, friend, { civilization: 'egyptian', team: 1 })
      registry.addBot(room.code, host.id, { civilization: 'asian', team: 2, difficulty: 'normal' })
      registry.addBot(room.code, host.id, { civilization: 'amazon', team: 2, difficulty: 'hard' })
      expect(room.seats.length).toBe(4)

      registry.start(room.code, host.id)
      expect(room.status).toBe('running')

      const hostSnap = room.snapshotFor(host.id)
      const friendSnap = room.snapshotFor(friend.id)
      const hostReader = new SeatReader(1)
      const friendReader = new SeatReader(2)
      const hostView = hostReader.open(hostSnap.envelope)
      const friendView = friendReader.open(friendSnap.envelope)
      expect(hostView.state.players.length).toBe(4)
      expect(friendView.state.players.length).toBe(4)

      // Advance 6 server turns with AI + fog-filtered per-seat turn delivery
      for (let i = 0; i < 6; i++) {
        const turn = registry.tick(room)
        expect(turn).not.toBeNull()
        const hNext = hostReader.open(room.turnFor(host.id))
        const fNext = friendReader.open(room.turnFor(friend.id))
        expect(hNext.state.tick).toBe(room.tick)
        expect(fNext.state.tick).toBe(room.tick)
        hNext.dispose()
        fNext.dispose()
      }

      // Disconnect pauses cleanly and reconnect resumes
      registry.disconnect(room.code, friend.id)
      expect(room.status).toBe('paused')
      const reconnected = registry.reconnect(room.code, friend.id, 2)
      expect(room.status).toBe('running')
      expect(reconnected.payload.mode === 'turns' || reconnected.payload.mode === 'snapshot').toBe(true)

      // Rematch automatically restores prior AI bots & Best-of-3 series metadata
      const nextRoom = registry.rematch(room.code, host)
      const restoredBots = nextRoom.seats.filter(s => !!s.bot)
      expect(restoredBots.length).toBe(2)
      expect(restoredBots.map(b => b.civilization)).toEqual(['asian', 'amazon'])
      expect(restoredBots.map(b => b.bot?.difficulty)).toEqual(['normal', 'hard'])
      expect(nextRoom.describe().series?.game).toBe(2)

      hostView.dispose()
      friendView.dispose()
    }
    finally {
      registry.dispose()
    }
  })

  test('Native Desktop/Mobile controller runs authentic multi-faction 1v1 and 2v2 Co-op skirmishes with mission outcomes and dynamic march targeting', () => {
    const native = createNativeSettlement({ presetId: 'roman-heartland' })
    try {
      const s1 = native.startSkirmish({
        civilization: 'roman',
        opponentCiv: 'egyptian',
        difficulty: 'normal',
        seed: 777,
      })
      expect(s1.skirmishActive).toBe(true)
      expect(s1.outcome).toBe('playing')
      expect(native.session.state.mission).toBeDefined()
      expect(s1.soldiers).toBeGreaterThan(0)

      const afterMarch = native.marchArmy()
      expect(afterMarch.lastAction).toContain('Marched')
      const afterAdvance = native.advance(30)
      expect(afterAdvance.tick).toBeGreaterThanOrEqual(30)
      expect(afterAdvance.auditIssues).toBe(0)

      const coop = native.startSkirmish({
        civilization: 'asian',
        opponentCiv: 'amazon',
        difficulty: 'hard',
        coop: true,
        seed: 888,
      })
      expect(coop.skirmishActive).toBe(true)
      expect(native.session.state.players.length).toBe(4)
      expect(native.advance(20).auditIssues).toBe(0)
    }
    finally {
      native.dispose()
    }
  })

  test('Desktop & Mobile Craft configs, Desktop bundler/agent, and Web online wiring cover cross-platform friend & AI play', () => {
    expect(desktopConfig.macos?.permissions?.network).toBe(true)
    expect(mobileConfig.ios?.tabs?.some(t => t.id === '/multiplayer')).toBe(true)
    expect(mobileConfig.android?.tabs?.some(t => t.id === '/multiplayer')).toBe(true)

    const desktopBuild = readFileSync(resolve(ROOT, 'app/Desktop/build-views.ts'), 'utf8')
    expect(desktopBuild).toContain('public/audio/herald')
    expect(desktopBuild).toContain('logo-helm.webp')
    expect(desktopBuild).toContain('highscores.stx')

    const desktopAgent = readFileSync(resolve(ROOT, 'app/Desktop/Agent.ts'), 'utf8')
    expect(desktopAgent).toContain('/api/voices/manifest')
    expect(desktopAgent).toContain('/api/highscores')

    const playView = readFileSync(resolve(ROOT, 'resources/views/play.stx'), 'utf8')
    expect(playView).toContain("if (info.status === 'lobby')")

    const controller = readFileSync(resolve(ROOT, 'resources/game/controller.ts'), 'utf8')
    expect(controller).toContain('if (live && sound) audioScheduler.updateWorkerSounds')

    const nativeMp = readFileSync(resolve(ROOT, 'resources/native/Multiplayer.stx'), 'utf8')
    expect(nativeMp).toContain('input-native-room-code')
    expect(nativeMp).toContain('btn-native-1v1-ai')
    expect(nativeMp).toContain('btn-native-2v2-coop')
    expect(nativeMp).toContain('https://settlers-remake.app')
  })
})
