import { describe, expect, test } from 'bun:test'
import { GOLD_ENGINEERING, audit, checksum, restore, save } from '../../resources/game/engine'
import { loadUserS3Map } from '../../resources/game/original-map-loader'
import { encodeOriginalMap, MAP_PART, REFERENCE_NAMES } from '../../scripts/lib/s3-map'

function makeMultiFactionMapBytes(): Uint8Array {
  const size = 72
  const mapInfo = new Uint8Array(20)
  const infoView = new DataView(mapInfo.buffer)
  infoView.setUint32(0, 1, true) // singlePlayer
  infoView.setUint32(4, 4, true) // 4 players
  infoView.setUint32(8, 2, true) // startResources

  // 4 players: Roman (0), Egyptian (1), Asian (2), Amazon (3)
  const playerInfo = new Uint8Array(4 * 45)
  const pView = new DataView(playerInfo.buffer)
  const starts = [[20, 20], [52, 20], [20, 52], [52, 52]] as const
  const names = ['Rome', 'Egypt', 'Asia', 'Amazons']
  for (let i = 0; i < 4; i++) {
    const off = i * 45
    pView.setUint32(off, i, true)
    pView.setUint32(off + 4, starts[i]![0], true)
    pView.setUint32(off + 8, starts[i]![1], true)
    for (let c = 0; c < names[i]!.length; c++) playerInfo[off + 12 + c] = names[i]!.charCodeAt(c)
  }

  // Area: 4 byte size + 6 bytes/tile (elevation, landscape, object, owner, access, resource)
  const area = new Uint8Array(4 + size * size * 6)
  new DataView(area.buffer).setUint32(0, size, true)
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const idx = 4 + (y * size + x) * 6
      area[idx] = 60 // elevation
      area[idx + 1] = 16 // GRASS
      area[idx + 2] = 0 // no object
      area[idx + 3] = (y >= 36 ? 2 : 0) + (x >= 36 ? 1 : 0) // quadrant owner 0..3
      area[idx + 4] = 0
      area[idx + 5] = 0
    }
  }

  // Buildings: 1 castle per faction + faction siege hall + Asian gunpowder maker
  const bDefs: [number, string, number, number][] = [
    [0, 'CASTLE', 20, 20],
    [0, 'Katapultwerk', 8, 8],
    [1, 'CASTLE', 52, 20],
    [1, 'Ballistenwerkstatt', 62, 8],
    [2, 'CASTLE', 20, 52],
    [2, 'Kanonenwerkstatt', 8, 62],
    [2, 'Pulvermacherei', 28, 42],
    [3, 'CASTLE', 52, 52],
    [3, 'grosser_Gong', 62, 62],
  ]
  const buildings = new Uint8Array(4 + bDefs.length * 12)
  const bView = new DataView(buildings.buffer)
  bView.setUint32(0, bDefs.length, true)
  bDefs.forEach(([player, refName, x, y], idx) => {
    const off = 4 + idx * 12
    const type = REFERENCE_NAMES.buildings.indexOf(refName)
    expect(type).toBeGreaterThan(0)
    buildings[off] = player
    buildings[off + 1] = type
    bView.setUint16(off + 2, x, true)
    bView.setUint16(off + 4, y, true)
  })

  // Settlers: 1 carrier per player + Asian gunpowder maker
  const sDefs: [number, string, number, number][] = [
    [0, 'BEARER', 16, 20],
    [1, 'BEARER', 48, 20],
    [2, 'BEARER', 16, 52],
    [2, 'Pulvermacher', 22, 46],
    [3, 'BEARER', 48, 52],
  ]
  const settlers = new Uint8Array(4 + sDefs.length * 6)
  const sView = new DataView(settlers.buffer)
  sView.setUint32(0, sDefs.length, true)
  sDefs.forEach(([player, refName, x, y], idx) => {
    const off = 4 + idx * 6
    const type = REFERENCE_NAMES.settlers.indexOf(refName)
    expect(type).toBeGreaterThanOrEqual(0)
    settlers[off] = player
    settlers[off + 1] = type
    sView.setUint16(off + 2, x, true)
    sView.setUint16(off + 4, y, true)
  })

  // Stacks: Roman wine, Asian gunpowder
  const stDefs: [string, number, number, number][] = [
    ['WINE', 14, 20, 4],
    ['Schiesspulver', 18, 52, 3],
  ]
  const stacks = new Uint8Array(4 + stDefs.length * 8)
  const stView = new DataView(stacks.buffer)
  stView.setUint32(0, stDefs.length, true)
  stDefs.forEach(([refName, x, y, amount], idx) => {
    const off = 4 + idx * 8
    const type = REFERENCE_NAMES.stacks.indexOf(refName)
    expect(type).toBeGreaterThan(0)
    stView.setUint16(off, x, true)
    stView.setUint16(off + 2, y, true)
    stacks[off + 4] = type
    stacks[off + 5] = amount
  })

  const questBytes = new TextEncoder().encode('Unite all four realms!\0')

  return encodeOriginalMap(11, [
    { type: MAP_PART.mapInfo, data: mapInfo },
    { type: MAP_PART.playerInfo, data: playerInfo },
    { type: MAP_PART.area, data: area },
    { type: MAP_PART.buildings, data: buildings },
    { type: MAP_PART.settlers, data: settlers },
    { type: MAP_PART.stacks, data: stacks },
    { type: MAP_PART.questText, data: questBytes },
  ])
}

describe('browser original Settlers III .map / .s3m loader', () => {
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

  test('rejects truncated or corrupted bytes with a clear decode error', () => {
    expect(() => loadUserS3Map(new Uint8Array([1, 2, 3, 4]), 'broken.map')).toThrow()
    const valid = makeMultiFactionMapBytes()
    valid[valid.length - 5] = (valid[valid.length - 5] ?? 0) ^ 0xFF
    expect(() => loadUserS3Map(valid, 'tampered.map')).toThrow(/checksum/i)
  })
})
