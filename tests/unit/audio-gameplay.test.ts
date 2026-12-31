import { expect, test } from 'bun:test'
import { Room } from '../../app/Multiplayer/Room'
import { suggestedSite } from '../../resources/game/controller'
import { SeatReader } from '@stacksjs/ts-game-engine/netcode/seat-frame'
import { DEFAULT_ACCESSIBILITY, normalizeAccessibility, readAccessibility, saveAccessibility } from '../../resources/game/i18n'
import { ambienceAt, AudioScheduler, cueForEvent, RecordingAudioBackend } from '@stacksjs/ts-game-engine/audio/audio-scheduler'
import { anchors, place, session, until } from '../fixtures/engine'

test('the soundscape reads explored terrain without revealing a hidden coast', () => {
  const s = session()
  try {
    expect(ambienceAt(s, 1, anchors.castle)).toBe('meadow')
    expect(ambienceAt(s, 1, anchors.water)).toBe('coast')
    expect(ambienceAt(s, 1, anchors.mountain)).toBe('mountain')
    const desertId = s.context.terrain.findIndex(t => t.id === 'desert')
    if (desertId >= 0) {
      const tile = anchors.east.y * s.state.map.width + anchors.east.x
      s.state.map.terrain[tile] = desertId
      if (s.state.players[0]!.memory) s.state.players[0]!.memory.terrain[tile] = desertId
      expect(ambienceAt(s, 1, anchors.east)).toBe('desert')
      s.state.map.terrain[tile] = 0
      if (s.state.players[0]!.memory) s.state.players[0]!.memory.terrain[tile] = 0
    }
    const player = s.state.players[0]!
    player.explored.fill(0)
    player.visible.fill(0)
    expect(ambienceAt(s, 1, anchors.water)).toBe('meadow')
    player.explored[anchors.east.y * s.state.map.width + anchors.east.x] = 1
    expect(ambienceAt(s, 1, anchors.east)).toBe('meadow')
  }
  finally { s.dispose() }
})

test('device preferences retain valid volumes and normalize each invalid field independently', () => {
  let saved = ''
  const prefs = normalizeAccessibility({ spokenAlerts: true, volumes: { music: -10, ambience: 125, sfx: 32.5, voice: NaN } })
  expect(prefs.volumes).toEqual({ music: 0, ambience: 100, sfx: 33, voice: DEFAULT_ACCESSIBILITY.volumes.voice })
  expect(saveAccessibility(prefs, { setItem: (key, value) => { saved = value } })).toBe(true)
  expect(readAccessibility({ getItem: () => saved })).toEqual(prefs)
  expect(readAccessibility({ getItem: () => '{"volumes":{"music":"85"},"spokenAlerts":"yes"}' })).toEqual(DEFAULT_ACCESSIBILITY)
})

test('one warning per incursion, no enemy audio from cooldowns, and locale changes stop speech', () => {
  const backend = new RecordingAudioBackend()
  const audio = new AudioScheduler(backend, { locale: 'fr' })
  const s = session({ players: [1, 2].map(n => ({
    name: String(n), civilization: 'roman', start: anchors.castle,
    scenario: { buildings: [], settlers: [{ profession: 'swordsman', x: n * 15, y: 65 }] },
  })) })
  try {
    const listen = (tick: number, seen: number) => audio.updateBattle(s.state.settlers.values(), 1, seen, tick)
    listen(0, 0)
    const enemy = [...s.state.settlers.values()].find(p => p.owner === 2 && p.soldier)!
    enemy.soldier!.cooldown = 10
    listen(1, 0)
    expect(backend.played).toHaveLength(0)
    listen(2, 1)
    listen(3, 2)
    expect(backend.played.map(c => c.asset)).toEqual(['audio/voice/fr/under-attack'])
    audio.setLocale('de')
    expect(backend.active.size).toBe(0)
    listen(4, 0)
    listen(5, 1)
    expect(backend.played.at(-1)?.locale).toBe('de')
    audio.setVolume('voice', 0)
    expect(backend.active.size).toBe(0)
  }
  finally { audio.dispose(); s.dispose() }
})

test('the construction log plays a placement and a completion once, without changing the settlement', () => {
  const s = session({ goods: { stone: 10, plank: 8, hammer: 2, axe: 1 }, settlers: { carrier: 12 } })
  const backend = new RecordingAudioBackend()
  const audio = new AudioScheduler(backend)
  try {
    audio.resetSession(s.state.events)
    const id = place(s, 'woodcutter', anchors.west)
    audio.updateSession(s.state.events, 1)
    until(s, () => s.state.buildings.get(id)?.phase === 'active', 1200)
    const before = s.checksum()
    audio.updateSession(s.state.events, 1)
    audio.updateSession(s.view(1).events, 1)
    expect(backend.played.map(c => c.id)).toEqual(['sfx.hammer', 'sfx.building-complete'])
    expect(s.checksum()).toBe(before)
  }
  finally { audio.dispose(); s.dispose() }
})

test('a network seat hears its own accepted order once, including after reconnect', () => {
  const host = { id: 101, name: 'West' }, guest = { id: 202, name: 'East' }
  const room = new Room('ABCDE', host, 0)
  const backend = new RecordingAudioBackend()
  const audio = new AudioScheduler(backend)
  const reader = new SeatReader(1)
  try {
    room.join(guest)
    room.start(host.id)
    const copy = reader.open(room.snapshotFor(host.id).envelope)
    const castle = [...copy.state.buildings.values()].find(b => b.type === 'castle')!
    const site = suggestedSite(copy, 1, 'woodcutter', castle)!
    audio.resetSession(copy.state.events)
    copy.dispose()
    room.submit(guest.id, 'build', { building: 'woodcutter', ...site })
    room.submit(host.id, 'build', { building: 'woodcutter', ...site })
    for (let turn = 0; turn < 4; turn++) {
      room.step()
      const next = reader.open(room.turnFor(host.id))
      audio.updateSession(next.state.events, 1)
      next.dispose()
    }
    const recovery = reader.open(room.snapshotFor(host.id).envelope)
    expect(recovery.state.events.some(e => e.type === 'site')).toBe(true)
    audio.resetSession(recovery.state.events)
    recovery.dispose()
    room.step()
    const next = reader.open(room.turnFor(host.id))
    audio.updateSession(next.state.events, 1)
    next.dispose()
    expect(backend.played.map(c => c.id)).toEqual(['sfx.hammer'])
  }
  finally { audio.dispose(); room.close() }
})

test('private event windows survive cloning, truncation, same-tick additions and hidden tabs', () => {
  const backend = new RecordingAudioBackend()
  const audio = new AudioScheduler(backend)
  const at = (type: string, tick: number, player = 1) => ({ type, tick, player, text: '...' })
  const log = [at('intervention', 0), at('diplomacy', 1)]
  audio.resetSession(log)
  audio.updateSession(structuredClone(log), 1)
  log.push(at('ship-built', 1), at('ship-sunk', 1, 2))
  audio.updateSession(structuredClone(log.slice(1)), 1)
  log.push(at('siege-hit', 50))
  audio.updateSession(structuredClone(log.slice(2)), 1)
  audio.suspend()
  log.push(at('capture', 55))
  audio.updateSession(structuredClone(log.slice(3)), 1)
  audio.resume()
  log.push(at('captured', 70))
  audio.updateSession(structuredClone(log.slice(4)), 1)
  audio.updateSession(structuredClone(log.slice(4)), 1)
  expect(backend.played.map(c => c.id)).toEqual(['sfx.ship-launch', 'sfx.siege-impact', 'voice.under-attack'])
  audio.dispose()
})

test('the sound of a duel follows our soldiers in combat, never an unseen rival', () => {
  const s = session({ players: [40, 43].map((x, i) => ({
    name: String(i), civilization: 'roman', start: anchors.castle,
    scenario: { buildings: [], settlers: [{ profession: 'swordsman', x, y: 70 }] },
  })) })
  const backend = new RecordingAudioBackend()
  const audio = new AudioScheduler(backend)
  const listen = () => audio.updateBattle(s.state.settlers.values(), 1, 0, s.state.tick)
  try {
    listen()
    expect(backend.played).toHaveLength(0)
    until(s, () => [...s.state.settlers.values()].some(p => p.owner === 1 && p.soldier?.cooldown), 500)
    const before = s.checksum()
    listen()
    listen()
    expect(backend.played.map(c => c.id)).toEqual(['sfx.combat-clash'])
    audio.resetSession(s.state.events)
    listen()
    expect(backend.played).toHaveLength(1)
    expect(s.checksum()).toBe(before)
    // 250ms at 4x is one full attack cycle for this swordsman. Successive
    // frames show identical cooldowns despite a new strike every cycle.
    for (let i = 0; i < 3; i++) {
      s.advance(20)
      listen()
      s.advance(1)
      listen()
      s.advance(19)
      listen()
    }
    expect(backend.played.filter(c => c.id === 'sfx.combat-clash')).toHaveLength(7)
  }
  finally { audio.dispose(); s.dispose() }
})

test('the real event vocabulary drives cues independently of the displayed description', () => {
  const cases = {
    'building-complete': 'sfx.building-complete', 'ship-sunk': 'sfx.ship-sink',
    'siege-destroyed-target': 'sfx.siege-impact', intervention: 'sfx.divine-intervention',
    'donkey-bred': 'sfx.donkey-bell', 'trade-interrupted': 'sfx.donkey-bell',
    'spell-failed': 'sfx.ui-reject', death: 'sfx.combat-clash', capture: 'sfx.combat-clash',
    demolished: 'sfx.demolish', geologist: 'sfx.geologist', healer: 'sfx.healer',
  }
  for (const [type, id] of Object.entries(cases))
    expect(cueForEvent({ type, tick: 1, text: '...', player: 1 }, 'fr')?.id).toBe(id)
  expect(cueForEvent({ type: 'mission', tick: 1, text: 'Attack the castle when preparations are complete.', player: 1 }, 'en')).toBeNull()
})
