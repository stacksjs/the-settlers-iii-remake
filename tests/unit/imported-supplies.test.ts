import { existsSync } from 'node:fs'
import { expect, test } from 'bun:test'
import { unclaimedAt } from '../../resources/game/controller'
import { audit, PUBLISHED_RULES, restore, save, verify } from '@stacksjs/ts-game-engine/simulation'
import { createLocalGame, restoreLocalGame } from '../../resources/game/local-game'
import { loadUserS3Map } from '../../resources/game/original-map-loader'
import { decodeOriginalMap } from '../../scripts/lib/s3-map'
import { DEMO_ARCHIVE, loadDemoMaps } from '../../scripts/maps'
import { order, site, until } from '../fixtures/engine'
import { makeFrontierMap } from '../fixtures/original-map'

const frontier = () => loadUserS3Map(makeFrontierMap(), 'Frontier.map', 12)
const gold = 38 * 80 + 50

test('an advance party keeps its positions, equipment and ranks alongside the fallback castle', () => {
  const { session: s, diagnostics, warnings } = frontier()
  try {
    expect(diagnostics).toEqual({})
    expect(warnings.join(' ')).toContain('castle')
    const people = [...s.state.settlers.values()]
    expect(people.filter(p => p.profession === 'carrier')).toHaveLength(30)
    expect(people.find(p => p.x === 46 && p.y === 37)?.profession).toBe('carrier')
    expect(people.find(p => p.profession === 'pioneer')).toMatchObject({ x: 46, y: 38, tool: 'shovel' })
    expect(people.find(p => p.profession === 'swordsman')?.soldier?.rank).toBe(3)
    expect(people.find(p => p.profession === 'thief')?.thief?.steal).toBe(false)
    expect(s.view(1).goods.plank).toBe(30)
    expect(audit(s.context)).toEqual([])
  }
  finally { s.dispose() }
})

test('a pioneer brings a visible unclaimed pile into the economy once, across a save and replay', () => {
  const loaded = frontier()
  const game = createLocalGame(loaded.session, loaded.seats, loaded.briefing)
  const s = game.session
  try {
    const pile = s.view(1).stacks.find(p => p.tile === gold)
    expect(pile).toMatchObject({ owner: 0, good: 'gold', amount: 8 })
    expect(pile?.available).toBeUndefined()
    expect(s.view(1).stacks.some(p => p.tile === gold + 10)).toBe(false)
    expect(s.state.ledger[0]?.created).toEqual({ gold: 8, bread: 8 })
    expect(s.view(1).goods.gold ?? 0).toBe(0)
    game.startRecording()
    expect(game.send('specialists', { profession: 'pioneer', count: 1, x: 50, y: 38 })).toBeNull()
    game.advance(1)
    const resumed = restoreLocalGame(game.save())
    try {
      game.advance(400)
      resumed.advance(400)
      expect(s.state.stacks.get(pile!.id)).toMatchObject({ owner: 1, amount: 8 })
      expect(s.state.ledger[0]?.lost).toEqual({ gold: 8 })
      expect(s.state.ledger[1]?.gained).toEqual({ gold: 8 })
      expect(s.state.ledger[1]?.produced.gold).toBeUndefined()
      expect(s.view(1).goods.gold).toBe(8)
      expect(audit(s.context)).toEqual([])
      expect(resumed.session.checksum()).toBe(s.checksum())
      expect(verify(game.stopRecording()!, PUBLISHED_RULES)).toMatchObject({ ok: true, checksum: s.checksum() })
    }
    finally { resumed.session.dispose() }
  }
  finally { s.dispose() }
})

test('a thief retrieves one unowned good and leaves the rest in place without a victim', () => {
  const { session: s } = frontier()
  try {
    const thief = [...s.state.settlers.values()].find(p => p.thief)!
    expect(thief).toBeDefined()
    order(s, 'thief', { thief: thief.id, x: 50, y: 38, steal: true })
    until(s, () => thief.cargo === 'gold', 1000)
    expect(s.state.events.some(e => e.type === 'theft' || e.player === 0)).toBe(false)
    expect(s.state.ledger[0]?.lost).toEqual({ gold: 1 })
    expect(s.view(1).stacks.find(p => p.tile === gold)).toMatchObject({ owner: 0, amount: 7 })
    const copy = restore(save(s), PUBLISHED_RULES)
    try {
      s.advance(300)
      copy.advance(300)
      expect(s.state.events.some(e => e.type === 'thief-delivered')).toBe(true)
      expect(s.view(1).goods.gold).toBe(1)
      expect(copy.checksum()).toBe(s.checksum())
      expect(audit(copy.context)).toEqual([])
    }
    finally { copy.dispose() }
  }
  finally { s.dispose() }
})

test('a completed border tower claims both piles without producing any of their contents', () => {
  const { session: s } = frontier()
  try {
    const point = site(s, 'small-tower', { x: 42, y: 36 })
    order(s, 'build', { building: 'small-tower', ...point })
    until(s, () => !!s.state.ledger[1]?.gained?.gold, 6000)
    expect(s.state.ledger[1]?.gained).toEqual({ gold: 8, bread: 8 })
    expect(s.state.ledger[0]?.lost).toEqual({ gold: 8, bread: 8 })
    expect(s.state.ledger[1]?.produced).toEqual({})
    expect(audit(s.context)).toEqual([])
    const copy = restore(save(s), PUBLISHED_RULES)
    expect(copy.checksum()).toBe(s.checksum())
    copy.dispose()
  }
  finally { s.dispose() }
})

test('the map names only visible caches and keeps last sight on a scouting round trip', () => {
  const { session: s } = frontier()
  const point = { x: 60, y: 38 }
  try {
    expect(unclaimedAt(s, 1, point, 'en')).toBe('')
    expect(unclaimedAt(s, 1, { x: 50, y: 38 }, 'de')).toContain('Gold')
    const thief = [...s.state.settlers.values()].find(p => p.thief)!
    order(s, 'thief', { thief: thief.id, ...point })
    until(s, () => !!unclaimedAt(s, 1, point, 'en'), 1000)
    expect(unclaimedAt(s, 1, point, 'en')).toContain('bread')
    order(s, 'recall-thief', { thief: thief.id })
    until(s, () => !!s.view(1).remembered?.stacks.some(p => p.tile === gold + 10), 1000)
    expect(unclaimedAt(s, 1, point, 'en')).toBe('')
    const copy = restore(save(s), PUBLISHED_RULES)
    expect(copy.view(1).remembered?.stacks.find(p => p.tile === gold + 10)).toMatchObject({ good: 'bread', amount: 8, owner: 0 })
    copy.dispose()
  }
  finally { s.dispose() }
})

test('unclaimed goods cannot be reserved, put inside a building or removed from the ledger in a save', () => {
  const { session: s } = frontier()
  try {
    for (const change of [{ reservedOut: 1 }, { role: 'storage' }, { building: 1 }, { amount: 9 }]) {
      const data = save(s)
      Object.assign(data.state.stacks.find(p => p.owner === 0)!, change)
      expect(() => restore(data, PUBLISHED_RULES)).toThrow(/unclaimed stack/)
    }
    const pile = [...s.state.stacks.values()].find(p => p.owner === 0)!
    pile.amount--
    expect(audit(s.context).join()).toContain('ledger expects')
    expect(() => restore(save(s), PUBLISHED_RULES)).toThrow(/unclaimed goods ledger/)
  }
  finally { s.dispose() }
})

test.skipIf(!existsSync(DEMO_ARCHIVE))('both supplied scenarios retain every neutral pile on its original tile', async () => {
  for (const m of (await loadDemoMaps()).maps.slice(1)) {
    const d = decodeOriginalMap(m.bytes)
    const expected = d.stacks.filter(p => d.area.owner[p.y * d.area.size + p.x] === 255)
    const { session: s, diagnostics } = loadUserS3Map(m.bytes, m.path)
    try {
      expect(diagnostics['pile on unowned land']).toBeUndefined()
      const piles = [...s.state.stacks.values()].filter(p => p.owner === 0)
      expect(piles).toHaveLength(m.path.includes('SINGLE') ? 15 : 11)
      expect(piles.map(p => [p.tile, p.amount])).toEqual(expected.map(p => [p.y * d.area.size + p.x, p.amount]))
      expect(s.state.ledger[0]?.created).toEqual(m.path.includes('SINGLE') ? { bread: 64, fish: 24, gold: 24, grain: 8 } : { gold: 88 })
      expect(audit(s.context)).toEqual([])
    }
    finally { s.dispose() }
  }
}, 30000)
