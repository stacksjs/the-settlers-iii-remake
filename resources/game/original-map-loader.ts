import type { Session } from './engine'
import type { Condition, MissionDefinition, Objective } from './engine/mission'
import { GOLD_ENGINEERING, createSession, worldFromOriginal } from './engine'
import { sha256 } from './engine/hash'
import { decodeOriginalMap, REFERENCE_NAMES, type MapVictory, type OriginalMap } from '../../scripts/lib/s3-map'

const STACK_TO_GOOD: Record<string, string> = {
  PLANK: 'plank', STONE: 'stone', TRUNK: 'log', BREAD: 'bread', COAL: 'coal', GOLDORE: 'goldore', IRONORE: 'ironore',
  FISH: 'fish', CROP: 'grain', GOLD: 'gold', IRON: 'iron', SPADE: 'shovel', HAMMER: 'hammer', AXE: 'axe', PICK: 'pickaxe',
  SAW: 'saw', FISHINGROD: 'fishingrod', SWORD: 'sword', BOW: 'bow', SPEAR: 'spear', FLOUR: 'flour', PIG: 'pig', MEAT: 'meat',
  WATER: 'water', SCYTHE: 'scythe', WINE: 'wine', SULFUR: 'sulfur', GEMS: 'gems', HONEY: 'honey', RICE: 'rice', KEG: 'keg',
  Met: 'mead', Reisschnaps: 'liquor', Schiesspulver: 'gunpowder',
}

export interface LoadedOriginalMap {
  session: Session
  mapName: string
  version: string
  questText: string | null
  questTip: string | null
  playerCount: number
  diagnostics: Record<string, number>
}

function buildVictoryMission(
  id: string,
  decoded: OriginalMap,
  playerCount: number,
  size: number,
): MissionDefinition | undefined {
  const victory: MapVictory | null = decoded.victory
  const objectives: Objective[] = []
  const conditions: Condition[] = []

  if (victory) {
    if (victory.killPlayers.enabled) {
      const targets = victory.killPlayers.players
        .map((enabled, idx) => (enabled && idx + 1 >= 2 && idx + 1 <= playerCount ? idx + 1 : 0))
        .filter(p => p > 0)
      for (const p of targets) {
        const oid = `defeat-p${p}`
        objectives.push({ id: oid, player: 1, text: `Defeat player ${p}` })
        conditions.push({ kind: 'player-defeated', player: p })
      }
    }
    if (victory.conquerPositions.enabled) {
      let n = 0
      for (const pos of victory.conquerPositions.positions) {
        if (!pos.enabled || pos.x < 0 || pos.y < 0 || pos.x >= size || pos.y >= size) continue
        n++
        const oid = `conquer-${n}`
        objectives.push({ id: oid, player: 1, text: `Claim territory at (${pos.x}, ${pos.y})` })
        conditions.push({ kind: 'tile-owned', player: 1, x: pos.x, y: pos.y })
      }
    }
    if (victory.produceGoods.enabled) {
      let n = 0
      for (const goal of victory.produceGoods.goals) {
        if (goal.amount <= 0) continue
        const ref = REFERENCE_NAMES.stacks[goal.good]
        const good = ref ? STACK_TO_GOOD[ref] : undefined
        if (!good || !GOLD_ENGINEERING.goods.includes(good)) continue
        n++
        const oid = `produce-${n}`
        objectives.push({ id: oid, player: 1, text: `Stockpile ${goal.amount} ${good}` })
        conditions.push({ kind: 'goods-at-least', player: 1, good, amount: Math.min(1_000_000, goal.amount) })
      }
    }
    if (victory.survive.enabled) {
      const minutes = victory.survive.durations.find(d => d > 0) ?? 0
      if (minutes > 0) {
        objectives.push({ id: 'survive', player: 1, text: `Survive for ${minutes} minutes` })
        conditions.push({ kind: 'tick-at-least', tick: minutes * 60 * GOLD_ENGINEERING.tickRate })
      }
    }
  }

  // Default to standard rival elimination when a multi-player map has no custom victory block.
  if (!conditions.length && playerCount > 1) {
    for (let p = 2; p <= playerCount; p++) {
      objectives.push({ id: `defeat-p${p}`, player: 1, text: `Defeat rival player ${p}` })
      conditions.push({ kind: 'player-defeated', player: p })
    }
  }

  if (!conditions.length) return undefined

  const triggers: MissionDefinition['triggers'] = [
    ...objectives.map((obj, idx) => ({
      id: `obj-${obj.id}`,
      when: conditions[idx]!,
      then: [{ kind: 'complete-objective' as const, objective: obj.id }],
    })),
    {
      id: 'victory',
      when: conditions.length === 1 ? conditions[0]! : { kind: 'all', of: conditions },
      then: [{ kind: 'victory', player: 1 }],
    },
    ...(playerCount > 1
      ? [{
          id: 'defeat',
          when: { kind: 'player-defeated' as const, player: 1 },
          then: [{ kind: 'defeat' as const, player: 1 }],
        }]
      : []),
  ]

  return { id, version: 1, objectives, triggers }
}

/**
 * Decodes a user-supplied original Settlers III / Quest of the Amazons `.map` or `.s3m` file
 * directly in the browser under the unified 4-civilization Gold rules profile.
 */
export function loadUserS3Map(bytes: Uint8Array, filename: string, seed = 1): LoadedOriginalMap {
  const decoded = decodeOriginalMap(bytes, { requireValidChecksum: true })
  const world = worldFromOriginal(GOLD_ENGINEERING, decoded)
  if (!world.players.length) throw new Error('This map contains no playable player seats.')

  const players = world.players.map((p, idx) => ({
    ...p,
    controller: idx === 0 ? ('human' as const) : ('computer' as const),
  }))

  const baseName = filename.replace(/^.*[\\/]/, '').replace(/\.(map|s3m)$/i, '') || 'original-map'
  const safeId = baseName.toLowerCase().replace(/[^a-z0-9-]+/g, '-').replace(/^-|-$/g, '').slice(0, 48) || 'original-map'
  const mission = buildVictoryMission(`s3-${safeId}`, decoded, players.length, world.map.width)
  const digest = sha256(bytes)

  const session = createSession({
    rules: GOLD_ENGINEERING,
    map: world.map,
    seed,
    players,
    piles: world.piles,
    mission,
    content: { id: `user-map:${safeId}`, digest },
  })

  return {
    session,
    mapName: baseName,
    version: decoded.format.versionReferenceName,
    questText: decoded.questText,
    questTip: decoded.questTip,
    playerCount: players.length,
    diagnostics: world.diagnostics,
  }
}
