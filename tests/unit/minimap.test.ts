import { describe, expect, test } from 'bun:test'
import { createSession, observe } from '../../resources/game/engine'
import { alertTarget, fromMinimap, minimapPixels, minimapSize, PLAYER_RGB, settlementHistory, toMinimap, visibleInvaders } from '../../resources/game/minimap'
import { borderWatch } from '../fixtures/border-watch'
import { anchors, landscape, rules } from '../fixtures/engine'

function rivals() {
  return createSession({
    rules, map: landscape(), seed: 1,
    players: [
      { name: 'Rome', civilization: 'roman', start: anchors.castle },
      { name: 'Enemy', civilization: 'roman', start: { x: 82, y: 82 }, scenario: { buildings: [{ type: 'small-tower', x: 82, y: 82 }], settlers: [{ profession: 'swordsman', x: 85, y: 86 }] } },
    ],
  })
}
const pixel = (pixels: Uint8ClampedArray, width: number, height: number, x: number, y: number): number[] => {
  const p = toMinimap({ x, y }, height), size = minimapSize(width, height), i = (p.y * size.width + p.x) * 4
  return [pixels[i]!, pixels[i + 1]!, pixels[i + 2]!]
}

describe('overview map', () => {
  test('maps tiles onto the sheared overview and back', () => {
    for (const p of [{ x: 0, y: 0 }, { x: 95, y: 95 }, { x: 40, y: 13 }]) expect(fromMinimap(toMinimap(p, 96), 96)).toEqual(p)
    expect(minimapSize(96, 96)).toEqual({ width: 144, height: 96 })
  })

  test('shows only explored land, and other players only where this player can see them', () => {
    const s = rivals(), o = observe(s, 1)
    const pixels = minimapPixels(o, { territory: 'players', settlers: 'all', buildings: true })
    // The enemy tower and its soldier lie in unexplored land: nothing of theirs reaches the map.
    expect(pixel(pixels, 96, 96, 82, 82)).toEqual([10, 16, 14])
    expect(pixel(pixels, 96, 96, 85, 86)).toEqual([10, 16, 14])
    const enemy = PLAYER_RGB[2]!
    for (let i = 0; i < pixels.length; i += 4) expect([pixels[i], pixels[i + 1], pixels[i + 2]]).not.toEqual(enemy)
    // Rome's own castle is drawn.
    expect(pixel(pixels, 96, 96, anchors.castle.x, anchors.castle.y)).toEqual([247, 16, 0])
  })

  test('switches between player colours, land and sea, and terrain, and between settler displays', () => {
    const s = rivals(), o = observe(s, 1)
    const water = { x: 55, y: 42 }
    expect(pixel(minimapPixels(o, { territory: 'simple', settlers: 'none', buildings: false }), 96, 96, water.x, water.y)).toEqual([46, 86, 140])
    const topo = minimapPixels(o, { territory: 'topographic', settlers: 'none', buildings: false })
    expect(pixel(topo, 96, 96, anchors.mountain.x, anchors.mountain.y)).toEqual([92, 92, 92])
    const carrier = [...s.state.settlers.values()].find(p => p.owner === 1 && p.profession === 'carrier' && !p.inside)!
    const all = minimapPixels(o, { territory: 'simple', settlers: 'all', buildings: false })
    const military = minimapPixels(o, { territory: 'simple', settlers: 'military', buildings: false })
    expect(pixel(all, 96, 96, carrier.x, carrier.y)).toEqual([247, 16, 0])
    expect(pixel(military, 96, 96, carrier.x, carrier.y)).not.toEqual([247, 16, 0])
  })

  test('alerts point at their place only when the player may look there', () => {
    const s = rivals(), o = observe(s, 1), castle = [...s.state.buildings.values()].find(b => b.owner === 1)!
    const tower = [...s.state.buildings.values()].find(b => b.owner === 2)!
    expect(alertTarget(o, { tile: 40 * 96 + 40 })).toEqual({ x: 40, y: 40 })
    expect(alertTarget(o, { tile: 82 * 96 + 82 })).toBeNull()
    expect(alertTarget(o, { entity: castle.id })).toEqual({ x: castle.x, y: castle.y })
    expect(alertTarget(o, { entity: tower.id })).toBeNull()
    expect(alertTarget(o, {})).toBeNull()
  })
})

test('player identity uses the reference red and blue palette, rather than prototype minimap colors', () => {
  const s = rivals(), o = observe(s, 1)
  expect(pixel(minimapPixels(o, { territory: 'players', settlers: 'all', buildings: true }), 96, 96, anchors.castle.x, anchors.castle.y)).toEqual([247, 16, 0])
})

test('overview does not show a new rival claim through fog or paint a marker into unexplored land', () => {
  const session = rivals()
  try {
    const o = observe(session, 1), tile = 40 * o.width + 40
    const options = { territory: 'players', buildings: false, settlers: 'none' } as const
    o.view.visible[tile] = 0
    o.view.owner[tile] = 0
    const before = pixel(minimapPixels(o, options), 96, 96, 40, 40)
    o.view.owner[tile] = 2
    expect(pixel(minimapPixels(o, options), 96, 96, 40, 40)).toEqual(before)
    o.view.visible[tile] = 1
    expect(pixel(minimapPixels(o, options), 96, 96, 40, 40)).not.toEqual(before)
    const castle = o.view.buildings.find(b => b.owner === 1)!
    o.view.explored[castle.y * 96 + castle.x + 1] = 0
    expect(pixel(minimapPixels(o, { ...options, buildings: true }), 96, 96, castle.x + 1, castle.y)).toEqual([10, 16, 14])
  }
  finally { session.dispose() }
})

test('blocked ship, siege and donkey routes follow visible units only', () => {
  const session = rivals()
  try {
    const o = observe(session, 1)
    o.view.ships = [{ id: 10001, owner: 1, kind: 'ferry', x: 41, y: 40, dir: 1, health: 20, cargo: [], passengers: [] }]
    o.view.siege = [{ id: 10002, owner: 1, kind: 'catapult', x: 42, y: 40, dir: 1, health: 20, ammo: 1, next: -1, step: 0, stepTicks: 0 }]
    o.view.donkeys = [{ id: 10003, owner: 1, x: 43, y: 40, dir: 1, cargo: null }]
    expect(alertTarget(o, { entity: 10001 })).toEqual({ x: 41, y: 40 })
    expect(alertTarget(o, { entity: 10002 })).toEqual({ x: 42, y: 40 })
    expect(alertTarget(o, { entity: 10003 })).toEqual({ x: 43, y: 40 })
    o.view.ships = []
    expect(alertTarget(o, { entity: 10001 })).toBeNull()
    expect(alertTarget(o, { entity: 10001, tile: 40 * 96 + 40 })).toEqual({ x: 40, y: 40 })
  }
  finally { session.dispose() }
})

test('history keeps the full player event window, including repeated warnings, without leaking a hidden enemy', () => {
  const s = rivals()
  try {
    const tower = [...s.state.buildings.values()].find(b => b.owner === 2)!
    const castle = [...s.state.buildings.values()].find(b => b.owner === 1)!
    s.state.events.length = 0
    for (let i = 0; i < 30; i++) s.state.events.push({ tick: i, player: 1, type: 'territory', text: `Claim ${i}` })
    s.state.events.push(
      { tick: 40, player: 1, type: 'ship-blocked', text: 'Blocked' },
      { tick: 40, player: 1, type: 'ship-blocked', text: 'Blocked' },
      { tick: 41, player: 1, type: 'captured', text: 'Tower lost', entity: tower.id, tile: 82 * 96 + 82 },
      { tick: 42, player: 1, type: 'shortage', text: 'No tool', entity: castle.id },
      { tick: 44, player: 2, type: 'site', text: 'Private construction' },
    )
    const recent = settlementHistory(s.view(1), 20)
    expect(recent).toHaveLength(32)
    expect(recent.at(-1)?.text).toBe('Claim 2')
    expect(recent[0]).toMatchObject({ text: 'No tool', time: '0:02', building: castle.id, at: anchors.castle, category: 'settlement', warning: true })
    expect(recent[1]).toMatchObject({ text: 'Tower lost', building: null, at: null, category: 'military', warning: true })
    expect(recent[2]).toMatchObject({ text: 'Blocked', category: 'transport', warning: true })
    expect(recent[3]!.key).not.toBe(recent[2]!.key)
    expect(recent.filter(e => e.warning)).toHaveLength(4)
    s.state.events.push({ tick: 46, player: 1, type: 'territory', text: 'New claim' })
    const updated = settlementHistory(s.view(1), 20)
    expect(updated[3]).toEqual(recent[2]!)
    expect(updated[4]).toEqual(recent[3]!)
    expect(updated.some(entry => entry.key === recent.at(-1)!.key)).toBe(false)
    // Recheck ownership on click even if a different building now occupies the location.
    const view = s.view(1)
    view.buildings.find(b => b.id === castle.id)!.owner = 2
    const changed = settlementHistory(view, 20).find(e => e.key === recent[0]!.key)!
    expect(changed.building).toBeNull()
    expect(changed.at).toEqual(anchors.castle)
    expect(view.events.at(-1)?.text).toBe('New claim')
  }
  finally { s.dispose() }
})

test('the live warning counts only visible hostile military units currently on the player’s land', () => {
  const s = borderWatch()
  try {
    const view = s.view(1)
    expect(view.settlers.map(unit => unit.profession)).toEqual(['swordsman', 'bowman', 'carrier'])
    expect(visibleInvaders(view).map(({ x, y }) => ({ x, y }))).toEqual([anchors.west, anchors.east])
    expect(visibleInvaders(s.view(2))).toHaveLength(0)
    view.diplomacy = { '1:2': 'ally' }
    expect(visibleInvaders(view)).toHaveLength(0)
    view.diplomacy = { '1:2': 'peace' }
    expect(visibleInvaders(view)).toHaveLength(0)
    view.diplomacy = { '1:2': 'war' }
    view.owner[anchors.west.y * view.width + anchors.west.x] = 0
    view.visible[anchors.east.y * view.width + anchors.east.x] = 0
    expect(visibleInvaders(view)).toHaveLength(0)
    view.siege = [{ id: 10002, owner: 2, kind: 'catapult', x: 43, y: 40, dir: 1, health: 20, ammo: 1, next: -1, step: 0, stepTicks: 0 }]
    expect(visibleInvaders(view)).toEqual([{ id: 10002, x: 43, y: 40 }])
    view.visible[40 * 96 + 43] = 0
    expect(visibleInvaders(view)).toHaveLength(0)
  }
  finally { s.dispose() }
})
