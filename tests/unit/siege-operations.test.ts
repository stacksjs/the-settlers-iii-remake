import { expect, test } from 'bun:test'
import { snapshot } from '../../resources/game/controller'
import { audit, observe, PUBLISHED_RULES, restore, save, verify } from '@stacksjs/ts-game-engine/simulation'
import { decideWarfareAndReligion, DIFFICULTY_PROFILES } from '@stacksjs/ts-game-engine/simulation/ai-advanced'
import { createLocalGame } from '../../resources/game/local-game'
import { conserved, order, until } from '../fixtures/engine'
import { siegeField } from '../fixtures/siege'

test('queue and cancel only unstarted engines, track supplies, and halt a rolling catapult without losing its ammunition', () => {
  const { s, hall } = siegeField()
  const game = createLocalGame(s)
  const hud = () => snapshot(s, hall.id, '', 1)
  try {
    game.startRecording()
    expect(game.send('build-siege', { building: hall.id, count: 2 })).toBeNull()
    expect(hud().selected?.siege?.queued).toBe(2)
    expect(s.view(1).buildings.find(b => b.id === hall.id)?.siegeQueue).toBe(2)
    expect(game.send('cancel-siege', { building: hall.id })).toBeNull()
    for (let i = 0; i < 2500 && !hall.cycle; i++) game.advance(1)
    expect(hall.cycle).toBeGreaterThan(0)
    expect(game.send('cancel-siege', { building: hall.id })).toContain('started')
    expect(hud().selected?.siege).toMatchObject({ queued: 1, waiting: 0, ammoGood: 'stone' })
    expect(hud().selected?.supplies.some(row => row.missing > 0)).toBe(false)
    game.advance(hall.cycle)
    const cat = s.state.siege![0]!
    expect(hud().siege[0]).toMatchObject({ id: cat.id, ammo: 0, maxAmmo: 10, stock: 12, status: 'empty' })
    expect(game.send('resupply-siege', { siege: cat.id })).toBeNull()
    expect(hud().siege[0]?.status).toBe('resupply')
    game.advance(500)
    expect(hud().siege[0]).toMatchObject({ ammo: 10, stock: 2, status: 'ready' })
    expect(game.send('move-siege', { siege: [cat.id], x: 50, y: 24 })).toBeNull()
    game.advance(18)
    expect(hud().siege[0]?.status).toBe('moving')
    expect(game.send('halt-siege', { siege: [cat.id] })).toBeNull()
    game.advance(20)
    const stopped = [cat.x, cat.y]
    game.advance(400)
    expect([cat.x, cat.y]).toEqual(stopped)
    expect(cat.x).toBeLessThan(50)
    expect(hud().siege[0]?.status).toBe('ready')
    expect(verify(game.stopRecording()!, PUBLISHED_RULES)).toMatchObject({ ok: true, checksum: s.checksum() })
    expect(audit(s.context)).toEqual([])
  }
  finally { s.dispose() }
})

test('an AI waits for deliveries and a full resupply instead of duplicating its own work', () => {
  const { s, hall } = siegeField()
  const orders = () => decideWarfareAndReligion(observe(s, 1), DIFFICULTY_PROFILES.hard)
  try {
    expect(orders().some(o => o.type === 'build-siege')).toBe(true)
    order(s, 'build-siege', { building: hall.id })
    expect(orders().some(o => o.type === 'build-siege')).toBe(false)
    until(s, () => !!s.state.siege?.length, 3000, false)
    const cat = s.state.siege![0]!
    order(s, 'resupply-siege', { siege: cat.id })
    expect(orders().some(o => o.type === 'resupply-siege')).toBe(false)
    until(s, () => cat.ammo === 1, 1000, false)
    expect(orders().some(o => o.type === 'attack-siege')).toBe(false)
    until(s, () => !cat.resupply, 1000, false)
    expect(orders().some(o => o.type === 'attack-siege')).toBe(true)
  }
  finally { s.dispose() }
})

test('a second engine destroying a shared target clears the first order before any save can see a dangling target', () => {
  const { s, hall, tower } = siegeField()
  try {
    order(s, 'build-siege', { building: hall.id, count: 2 })
    until(s, () => s.state.siege?.length === 2, 5000, false)
    const [a, b] = s.state.siege!
    order(s, 'resupply-siege', { siege: b!.id })
    until(s, () => b!.ammo >= 4, 2000, false)
    order(s, 'attack-siege', { siege: [a!.id, b!.id], building: tower.id })
    expect(snapshot(s, null, '', 1).siegeTargets.map(t => t.id)).toEqual([tower.id])
    while (s.state.buildings.has(tower.id) && s.state.tick < 10000) s.advance(1)
    expect(s.state.buildings.has(tower.id)).toBe(false)
    const restored = restore(save(s), PUBLISHED_RULES)
    try {
      expect(a!.attack).toBe(0)
      expect(restored.checksum()).toBe(s.checksum())
      expect(conserved(s, 1)).toBe(true)
      expect(conserved(s, 2)).toBe(true)
    }
    finally { restored.dispose() }
  }
  finally { s.dispose() }
})

test('a cancelled second order returns surplus iron to loose stock without refunding the first engine', () => {
  const { s, hall } = siegeField()
  try {
    order(s, 'build-siege', { building: hall.id, count: 2 })
    until(s, () => hall.cycle > 0 && [...s.state.stacks.values()].some(p => p.building === hall.id && p.good === 'iron' && p.amount > 0), 2000, false)
    order(s, 'cancel-siege', { building: hall.id })
    s.advance(500)
    expect(s.state.siege?.length).toBe(1)
    expect([...s.state.stacks.values()].filter(p => p.building === hall.id && p.amount)).toEqual([])
    expect(s.view(1).goods.iron).toBe(4)
    expect(s.view(1).goods.plank).toBe(4)
    expect(conserved(s, 1)).toBe(true)
    expect(audit(s.context)).toEqual([])
  }
  finally { s.dispose() }
})

test('a blocked nearest pile does not strand the engine, and other players cannot see or interrupt its orders', () => {
  const { s, hall } = siegeField()
  try {
    order(s, 'build-siege', { building: hall.id })
    until(s, () => !!s.state.siege?.length, 2000, false)
    const engine = s.state.siege![0]!
    const mountain = s.rules.terrain.findIndex(t => t.id === 'mountain')
    const stones = [...s.state.stacks.values()].filter(p => p.good === 'stone')
    const blocked = stones[0]!
    const x = blocked.tile % 96, y = Math.floor(blocked.tile / 96)
    for (let dx = -2; dx <= 2; dx++) for (let dy = -2; dy <= 2; dy++) s.state.map.terrain[(y + dy) * 96 + x + dx] = mountain
    const viewer = s.state.players[1]!
    viewer.visible.fill(1)
    order(s, 'resupply-siege', { siege: engine.id })
    expect(engine.resupply).toBe(true)
    const seen = s.view(2).siege?.find(e => e.id === engine.id)
    expect(seen).toBeDefined()
    expect(seen?.resupply).toBeUndefined()
    expect(seen?.order).toBeUndefined()
    expect(() => order(s, 'halt-siege', { siege: [engine.id] }, 2)).toThrow('not all your siege engines')
    expect(engine.resupply).toBe(true)
    until(s, () => !engine.resupply, 3000, false)
    expect(engine.ammo).toBe(4)
    expect(blocked.amount).toBe(8)
    expect(conserved(s, 1)).toBe(true)
  }
  finally { s.dispose() }
})

test('a peace agreement before impact protects the building without refunding the shot', () => {
  const { s, hall, tower } = siegeField()
  try {
    order(s, 'build-siege', { building: hall.id })
    until(s, () => s.state.siege?.length === 1, 5000, false)
    const cat = s.state.siege![0]!
    order(s, 'resupply-siege', { siege: cat.id })
    until(s, () => cat.ammo === 10, 2000, false)
    order(s, 'attack-siege', { siege: [cat.id], building: tower.id })
    until(s, () => cat.ammo === 9, 3000, false)
    order(s, 'diplomacy', { target: 2, status: 'peace' })
    order(s, 'diplomacy', { target: 1, status: 'peace' }, 2)
    s.advance(100)
    expect(tower.health ?? 100).toBe(100)
    expect(cat.attack).toBe(0)
    expect(cat.ammo).toBe(9)
    expect(s.state.projectiles).toEqual([])
    expect(conserved(s, 1)).toBe(true)
  }
  finally { s.dispose() }
})

test('published Roman 0.26 saves retain workshop stock and immediate siege damage', () => {
  const old = PUBLISHED_RULES.find(r => r.id === 'roman-engineering' && r.version === '0.26.0')!
  const { s, hall, tower } = siegeField(old)
  try {
    order(s, 'build-siege', { building: hall.id })
    const copy = restore(save(s), PUBLISHED_RULES)
    try {
      s.advance(1600)
      copy.advance(1600)
      expect(copy.checksum()).toBe(s.checksum())
      expect(copy.rules.siegeSupply).toBeUndefined()
      const engine = copy.state.siege![0]!
      order(copy, 'resupply-siege', { siege: engine.id })
      until(copy, () => engine.ammo > 0, 2000, false)
      order(copy, 'attack-siege', { siege: [engine.id], building: tower.id })
      until(copy, () => !!copy.state.projectiles?.some(p => p.target === tower.id), 3000, false)
      expect(copy.state.buildings.get(tower.id)?.health).toBe(65)
      copy.advance(40)
      expect(copy.state.buildings.get(tower.id)?.health).toBe(65)
      expect([...s.state.stacks.values()].some(p => p.building === hall.id && p.role === 'input' && p.amount > 0)).toBe(true)
    }
    finally { copy.dispose() }
  }
  finally { s.dispose() }
})
