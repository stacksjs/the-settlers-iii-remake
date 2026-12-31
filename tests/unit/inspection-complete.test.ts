import { describe, expect, test } from 'bun:test'
import { t } from '../../resources/game/i18n'
import { catalogFor, snapshot } from '../../resources/game/controller'
import { AMAZON_ENGINEERING, ASIAN_ENGINEERING, createSession, describeMap, EGYPTIAN_ENGINEERING, ROMAN_ENGINEERING } from '@stacksjs/ts-game-engine/simulation'

describe('complete building descriptions, faction temple offerings, and fleet/diplomacy inspection panels (S3-049, S3-083, S3-084)', () => {
  test('every placeable building across all four civilizations has a specific, accurate description', () => {
    const profiles = [
      { civ: 'roman', profile: ROMAN_ENGINEERING, deity: 'Jupiter', offering: 'wine', siege: 'catapult-hall' },
      { civ: 'egyptian', profile: EGYPTIAN_ENGINEERING, deity: 'Horus', offering: 'keg', siege: 'ballista-hall' },
      { civ: 'asian', profile: ASIAN_ENGINEERING, deity: 'Ch\'ih-Yu', offering: 'liquor', siege: 'cannon-hall' },
      { civ: 'amazon', profile: AMAZON_ENGINEERING, deity: 'Q\'nqüra', offering: 'mead', siege: 'gong-hall' },
    ] as const

    for (const { civ, profile, deity, offering, siege } of profiles) {
      const cat = catalogFor(profile, civ)
      const smallTemple = cat.find(b => b.id === 'small-temple')!
      const largeTemple = cat.find(b => b.id === 'large-temple')!
      const siegeHall = cat.find(b => b.id === siege)!
      const shipyard = cat.find(b => b.id === 'shipyard')!
      const harbor = cat.find(b => b.id === 'harbor')!
      const donkeyFarm = cat.find(b => b.id === 'donkey-farm')!
      const marketplace = cat.find(b => b.id === 'marketplace')!

      for (const locale of ['de', 'fr'] as const) {
        const localized = catalogFor(profile, civ, undefined, locale)
        expect(localized.find(b => b.id === 'small-temple')!.description).toContain(t('good.' + offering, locale))
        expect(localized.find(b => b.id === 'large-temple')!.description).toContain(deity)
        for (const [index, building] of localized.entries()) {
          expect(building.description).not.toBe(cat[index]!.description)
          expect(building.cost + building.description).not.toMatch(/good\.|buildingInfo\.|\{\w+\}/)
          expect(building.cost.match(/\d+/g)).toEqual(cat[index]!.cost.match(/\d+/g))
        }
      }

      expect(smallTemple.description).toContain(offering)
      expect(largeTemple.description).toContain(deity)
      expect(siegeHall.description).toContain('open ground')
      expect(shipyard.description).toContain('ferries')
      expect(harbor.description).toContain('cargo ships')
      expect(donkeyFarm.description).toContain('donkeys')
      expect(marketplace.description).toContain('overland trade routes')

      // No building falls back to repeating just its raw name.
      for (const entry of cat) {
        expect(entry.description.length).toBeGreaterThan(entry.name.length)
      }
    }
  })

  test('snapshot reports live siege, ships, donkeys, diplomacy, and marketplace/harbor inspection metadata', () => {
    const map = describeMap(ROMAN_ENGINEERING, {
      width: 64, height: 64, base: 'grass',
      features: [{ kind: 'terrain', id: 'water', x: 32, y: 32, radius: 3 }],
    })
    const session = createSession({
      rules: ROMAN_ENGINEERING, map, seed: 9,
      players: [
        { name: 'Rome', civilization: 'roman', controller: 'human', start: { x: 14, y: 14 }, settlers: { carrier: 10 }, goods: { plank: 20, stone: 20 } },
        { name: 'Egypt', civilization: 'egyptian', controller: 'computer', start: { x: 50, y: 50 }, settlers: { carrier: 10 }, goods: { plank: 20, stone: 20 } },
      ],
    })
    session.enqueue({ type: 'diplomacy', target: 2, status: 'peace', tick: 0, player: 1, seq: 1 })
    session.advance(1)

    session.state.siege = [{ id: 8001, owner: 1, kind: 'catapult', x: 16, y: 14, dir: 0, health: 90, ammo: 5, cooldown: 0, next: -1, path: [], step: 0, stepTicks: 0, order: -1, attack: 0 }]
    session.state.ships = [
      { id: 8002, owner: 1, kind: 'ferry', x: 32, y: 32, dir: 0, health: 120, next: -1, path: [], step: 0, stepTicks: 0, order: -1, passengers: [1], cargo: [] },
      { id: 8003, owner: 1, kind: 'cargo', x: 31, y: 32, dir: 0, health: 120, next: -1, path: [], step: 0, stepTicks: 0, order: -1, passengers: [], cargo: [{ good: 'iron', owner: 1 }] },
    ]
    session.state.donkeys = [{ id: 8004, owner: 1, x: 15, y: 15, dir: 0, health: 60, next: -1, path: [], step: 0, stepTicks: 0, cargo: 'gold', marketplace: 1, leg: 'to-dest' }]

    const castle = [...session.state.buildings.values()].find(b => b.owner === 1)!
    const snap = snapshot(session, castle.id, 'ready', 1, null, true, true, 0, 1)

    expect(snap.fleet).toEqual({ siege: 1, ferries: 1, cargoShips: 1, donkeys: 1 })
    expect(snap.siege[0]!.ammo).toBe(5)
    expect(snap.ships.find(s => s.kind === 'cargo')!.cargoCount).toBe(1)
    expect(snap.donkeys[0]!.cargo).toBe('gold')
    // Peace takes both players: until Egypt answers, the snapshot shows the offer and the relation as it stands.
    expect(snap.diplomacy).toMatchObject([{ player: 2, name: 'Egypt', civilization: 'egyptian', status: 'war', offered: 'peace', offer: null, actions: ['withdraw'] }])
    expect(snap.selected?.id).toBe(castle.id)

    session.dispose()
  })
})
