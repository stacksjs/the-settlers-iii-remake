import { describe, expect, test } from 'bun:test'
import { GOLD_ENGINEERING, audit, createSession, restore, save } from '../../resources/game/engine'
import { emptyMap } from '../../resources/game/engine/map'
import { scene } from '../../resources/game/scene'

function makeArena() {
  const map = emptyMap(36, 36)
  for (let y = 0; y < map.height; y++) {
    for (let x = 0; x < map.width; x++) {
      map.terrain[y * map.width + x] = 0
      map.owner[y * map.width + x] = x < 18 ? 1 : 2
    }
  }
  const session = createSession({
    rules: GOLD_ENGINEERING,
    content: { id: 'fx-arena', digest: 'fx-arena' },
    map,
    seed: 91,
    players: [
      {
        name: 'Romans',
        civilization: 'roman',
        start: { x: 8, y: 18 },
        scenario: {
          buildings: [
            { type: 'castle', x: 8, y: 18 },
            { type: 'bakery', x: 10, y: 8 },
          ],
          settlers: [{ profession: 'carrier', x: 10, y: 18 }],
        },
      },
      {
        name: 'Egyptians',
        civilization: 'egyptian',
        start: { x: 24, y: 18 },
        scenario: {
          buildings: [{ type: 'small-tower', x: 22, y: 18 }],
          settlers: [{ profession: 'carrier', x: 24, y: 18 }],
        },
      },
    ],
  })
  // Reveal entire map to player 1 so scene items are observable
  session.state.players[0]!.explored.fill(1)
  session.state.players[0]!.visible.fill(1)
  return session
}

describe('Scene visual FX (smoke, siege arcs, damage bars, Magic Eye)', () => {
  test('smoky workshops set working=true during active cycle and false when suspended', () => {
    const session = makeArena()
    const bakery = [...session.state.buildings.values()].find(b => b.type === 'bakery')!
    bakery.cycle = 25
    const workingItem = scene(session, { player: 1 }).find(i => i.kind === 'building' && i.entity === bakery.id)
    expect(workingItem?.working).toBe(true)

    bakery.suspended = true
    const suspendedItem = scene(session, { player: 1 }).find(i => i.kind === 'building' && i.entity === bakery.id)
    expect(suspendedItem?.working).toBeUndefined()
  })

  test('siege bombardment emits visible boulder projectile, survives save/restore, and exposes building health', () => {
    const session = makeArena()
    const enemyTower = [...session.state.buildings.values()].find(b => b.owner === 2)!
    ;(session.state.siege ??= []).push({
      id: session.state.nextId++,
      owner: 1,
      kind: 'catapult',
      x: 15,
      y: 18,
      dir: 1,
      health: 100,
      ammo: 4,
      cooldown: 0,
      next: -1,
      path: [],
      step: 0,
      stepTicks: 0,
      order: -1,
      attack: enemyTower.id,
    })

    session.advance(1)

    const proj = session.state.projectiles?.find(p => p.kind === 'boulder')
    expect(proj).toBeDefined()
    expect(enemyTower.health ?? 100).toBe(100)

    const items = scene(session, { player: 1 })
    const shotItem = items.find(i => i.kind === 'arrow' && i.variant === 'boulder')
    expect(shotItem).toBeDefined()
    const towerItem = items.find(i => i.kind === 'building' && i.entity === enemyTower.id)
    expect(towerItem).toBeDefined()
    expect(towerItem!.health).toBeUndefined()

    const roundtrip = restore(save(session), GOLD_ENGINEERING)
    expect(roundtrip.state.projectiles?.some(p => p.kind === 'boulder')).toBe(true)
    expect(audit(roundtrip.context)).toEqual([])

    // The tower's owner can see the impact even after the shooter's sight changes.
    roundtrip.advance(proj!.arrives - roundtrip.state.tick)
    const tower = () => scene(roundtrip, { player: 2 }).find(i => i.kind === 'building' && i.entity === enemyTower.id)
    expect(tower()!.health).toBeUndefined()
    roundtrip.advance(1)
    expect(roundtrip.state.projectiles?.some(p => p.id === proj!.id)).toBeFalsy()
    expect(tower()!.health).toBe(0.65)
    expect(roundtrip.state.buildings.get(enemyTower.id)?.health).toBe(65)
    roundtrip.dispose()
    session.dispose()
  })

  test('Magic Eye emits an owner-only glowing effect ring in scene()', () => {
    const session = makeArena()
    const tile = 18 * session.state.map.width + 20
    ;(session.state.eyes ??= []).push({ player: 1, tile, radius: 7, until: session.state.tick + 200 })

    const p1Effects = scene(session, { player: 1 }).filter(i => i.kind === 'effect' && i.variant === 'magic-eye')
    const p2Effects = scene(session, { player: 2 }).filter(i => i.kind === 'effect' && i.variant === 'magic-eye')
    expect(p1Effects.length).toBe(1)
    expect(p1Effects[0]!.tile).toBe(tile)
    expect(p2Effects.length).toBe(0)
  })
})
