import { GOLD_ENGINEERING } from '@stacksjs/ts-game-engine/simulation'
import { encodeOriginalMap, MAP_PART, REFERENCE_NAMES } from '../../scripts/lib/s3-map'

export const teamPresets = [
  { name: 'North vs. South', tail: [0, 1, 0, 0, 1, 0, 1, 0] },
  { name: 'West vs. East', tail: [0, 1, 1, 0, 0, 0, 1, 0] },
  { name: '4 Alone', tail: [0, 0, 1, 0, 2, 0, 3, 0] },
  { name: 'Crosswise', tail: [0, 1, 1, 0, 1, 0, 0, 0] },
]

// Only the castle and its surrounding reserved tiles stand above water.
export function makeCrowdedIsland(): Uint8Array {
  const size = 32, area = new Uint8Array(4 + 6 * size * size)
  area[0] = size
  const castle = GOLD_ENGINEERING.buildings.find(b => b.id === 'castle')!
  for (const [x, y] of [...castle.footprint, ...castle.protected, castle.door])
    area[5 + ((16 + y) * size + 16 + x) * 6] = 16
  const info = new Uint8Array(12), seat = new Uint8Array(45)
  info[4] = 1
  seat[4] = seat[8] = 16
  return encodeOriginalMap(10, [
    { type: MAP_PART.mapInfo, data: info }, { type: MAP_PART.playerInfo, data: seat }, { type: MAP_PART.area, data: area },
  ])
}

export function makeMultiFactionMapBytes(victory?: Uint8Array, timber = false, presets: typeof teamPresets = [], openSlots: number[] = [], placements: ('buildings' | 'settlers' | 'stacks')[] = ['buildings', 'settlers', 'stacks']): Uint8Array {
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
    pView.setUint32(off, openSlots.includes(i + 1) ? 255 : i, true)
    pView.setUint32(off + 4, starts[i]![0], true)
    pView.setUint32(off + 8, starts[i]![1], true)
    if (openSlots.includes(i + 1)) continue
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

  area[4 + (12 * size + 45) * 6 + 1] = 6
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
  // Open computers use the standard opening. The human has a completed
  // temple so a change of civilization also changes the initial blessing.
  for (let i = bDefs.length - 1; i >= 0; i--) {
    if (openSlots.includes(bDefs[i]![0] + 1)) bDefs.splice(i, 1)
  }
  if (openSlots.includes(1)) bDefs.push([0, 'CASTLE', 20, 20], [0, 'BIG_TEMPLE', 8, 8])
  if (timber) {
    bDefs.push([0, 'LUMBERJACK', 28, 10])
    area[4 + (12 * size + 33) * 6 + 2] = 72 // oak
  }
  const buildings = new Uint8Array(4 + bDefs.length * 12)
  const bView = new DataView(buildings.buffer)
  bView.setUint32(0, bDefs.length, true)
  bDefs.forEach(([player, refName, x, y], idx) => {
    const off = 4 + idx * 12
    const type = REFERENCE_NAMES.buildings.indexOf(refName)
    if (type <= 0) throw new Error(refName)
    buildings[off] = player
    buildings[off + 1] = type
    bView.setUint16(off + 2, x, true)
    bView.setUint16(off + 4, y, true)
  })

  // Settlers: 1 carrier per player + Asian gunpowder maker
  const sDefs: [number, string, number, number][] = [
    [0, 'BEARER', 16, 20],
    [1, 'BEARER', 48, 20],
    [1, 'CARGO_SHIP', 45, 12],
    [2, 'FERRY', 15, 15],
    [2, 'BEARER', 16, 52],
    [2, 'Pulvermacher', 22, 46],
    [3, 'BEARER', 48, 52],
  ]
  for (let i = sDefs.length - 1; i >= 0; i--) {
    const player = sDefs[i]![0]
    if (player && openSlots.includes(player + 1)) sDefs.splice(i, 1)
  }
  if (timber) sDefs.push([0, 'LUMBERJACK', 26, 19])
  const settlers = new Uint8Array(4 + sDefs.length * 6)
  const sView = new DataView(settlers.buffer)
  sView.setUint32(0, sDefs.length, true)
  sDefs.forEach(([player, refName, x, y], idx) => {
    const off = 4 + idx * 6
    const type = REFERENCE_NAMES.settlers.indexOf(refName)
    if (type < 0) throw new Error(refName)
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
  if (timber) stDefs.push(['TRUNK', 15, 22, 4])
  const stacks = new Uint8Array(4 + stDefs.length * 8)
  const stView = new DataView(stacks.buffer)
  stView.setUint32(0, stDefs.length, true)
  stDefs.forEach(([refName, x, y, amount], idx) => {
    const off = 4 + idx * 8
    const type = REFERENCE_NAMES.stacks.indexOf(refName)
    if (type <= 0) throw new Error(refName)
    stView.setUint16(off, x, true)
    stView.setUint16(off + 2, y, true)
    stacks[off + 4] = type
    stacks[off + 5] = amount
  })

  const questBytes = new TextEncoder().encode('Unite all four realms!\0')

  return encodeOriginalMap(11, [
    { type: MAP_PART.mapInfo, data: mapInfo },
    { type: MAP_PART.playerInfo, data: playerInfo },
    ...presets.map(({ name, tail }, sub) => {
      const data = new Uint8Array(33 + tail.length)
      data.set(new TextEncoder().encode(name).slice(0, 32))
      data.set(tail, 33)
      return { type: MAP_PART.teamInfo, sub, data }
    }),
    { type: MAP_PART.area, data: area },
    ...placements.map(section => ({ type: MAP_PART[section], data: { buildings, settlers, stacks }[section] })),
    { type: MAP_PART.questText, data: questBytes },
    { type: MAP_PART.questTip, data: new TextEncoder().encode('Watch the sea.\0') },
    ...(victory ? [{ type: MAP_PART.victory, data: victory }] : []),
  ])
}

/** A leading party with no structures. Gold at the border, food beyond sight. */
export function makeFrontierMap(): Uint8Array {
  const size = 80, area = new Uint8Array(4 + 6 * size * size)
  area[0] = size
  for (let t = 0; t < size * size; t++) {
    area[5 + 6 * t] = 16
    area[7 + 6 * t] = 255
  }
  const info = new Uint8Array(12), seat = new Uint8Array(45)
  info[4] = 1
  seat[4] = 25
  seat[8] = 38
  const party = ['BEARER', 'PIONEER', 'THIEF', 'SWORDSMAN_L3']
  const settlers = new Uint8Array(4 + 6 * party.length)
  settlers[0] = party.length
  party.forEach((name, i) => {
    settlers[5 + 6 * i] = REFERENCE_NAMES.settlers.indexOf(name)
    settlers[6 + 6 * i] = 46
    settlers[8 + 6 * i] = 37 + i
  })
  const stacks = new Uint8Array(20)
  stacks[0] = 2
  for (const [i, name] of ['GOLD', 'BREAD'].entries()) {
    stacks[4 + 8 * i] = 50 + i * 10
    stacks[6 + 8 * i] = 38
    stacks[8 + 8 * i] = REFERENCE_NAMES.stacks.indexOf(name)
    stacks[9 + 8 * i] = 8
  }
  return encodeOriginalMap(10, [
    { type: MAP_PART.mapInfo, data: info }, { type: MAP_PART.playerInfo, data: seat }, { type: MAP_PART.area, data: area },
    { type: MAP_PART.settlers, data: settlers }, { type: MAP_PART.stacks, data: stacks },
  ])
}
