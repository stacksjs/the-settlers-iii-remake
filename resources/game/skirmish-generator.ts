import type { AIDifficulty, AIPersonality } from './engine/ai-advanced'
import type { Action, Condition, MapState, MissionDefinition, RulesProfile, Session, SessionSetup } from './engine/runtime'
import type { MapFeature } from './engine/map'
import type { Race } from './engine/faction-names'
import { createSession, DEFAULT_START, describeMap, ROMAN_ENGINEERING } from './engine/runtime'
import { AMAZON_ENGINEERING, ASIAN_ENGINEERING, EGYPTIAN_ENGINEERING, GOLD_ENGINEERING } from './engine/current-profiles'
import { diplomacyKey } from './engine/diplomacy'
import { record } from './engine/context'
import { HARDCORE_START_BONUS } from './engine/hardcore'
import { dropToGround } from './engine/logistics'
import { recordObservation } from './engine/perception'
import { randomInt, seedRandom } from './engine/random'
import { updateVisibility } from './engine/territory'
import { validateMapSeed } from './setup'

export const SKIRMISH_TEMPLATES = ['continent', 'archipelago', 'riverlands', 'highlands', 'mirror', 'oasis', 'twin-fjords', 'volcanic-ring', 'king-of-the-hill'] as const
export type SkirmishTemplate = typeof SKIRMISH_TEMPLATES[number]
export type SkirmishSize = 'small' | 'medium' | 'large'
export type SkirmishResources = 'low' | 'medium' | 'high'
export type SkirmishArmy = 'none' | 'patrol'
export type SkirmishVictory = 'elimination' | 'economic-gold' | 'territory' | 'timed-score' | 'temple-supremacy'
export type SkirmishFog = 'shroud' | 'explored' | 'revealed'
export type SkirmishTreasures = 'off' | 'normal' | 'many'
export type SkirmishDepletion = 'scarce' | 'normal' | 'rich' | 'infinite'

export const SKIRMISH_VICTORIES: readonly SkirmishVictory[] = ['elimination', 'economic-gold', 'territory', 'timed-score', 'temple-supremacy']
export const SKIRMISH_FOG_MODES: readonly SkirmishFog[] = ['shroud', 'explored', 'revealed']
export const SKIRMISH_TREASURES: readonly SkirmishTreasures[] = ['off', 'normal', 'many']
export const SKIRMISH_DEPLETIONS: readonly SkirmishDepletion[] = ['scarce', 'normal', 'rich', 'infinite']

export interface SkirmishPlayerConfig {
  name: string
  civilization: Race
  controller: 'human' | 'computer'
  team: number
  difficulty?: AIDifficulty
  personality?: AIPersonality
  hardcore?: boolean
}

export interface SkirmishConfig {
  seed: number
  template: SkirmishTemplate
  size: SkirmishSize
  resources: SkirmishResources
  army?: SkirmishArmy
  victory: SkirmishVictory
  fog?: SkirmishFog
  treasures?: SkirmishTreasures
  depletion?: SkirmishDepletion
  trails?: boolean
  combatRules?: { gatehouseDoors?: boolean, pikemanArmor?: boolean, elevationBonus?: boolean, gemWealth?: boolean, factionSiegeEffects?: boolean }
  spellCostIncrease?: number
  timeLimitMinutes?: number
  players: SkirmishPlayerConfig[]
}

export const STARTING_PATROL = { swordsman: 3, pikeman: 2, bowman: 2 } as const

const SIZE_DIMENSIONS: Record<SkirmishSize, number> = { small: 96, medium: 128, large: 160 }

/** Explicit starting stock presets (engineering choices, not original-executable observations). */
export const RESOURCE_PRESETS: Record<SkirmishResources, { settlers: Record<string, number>, goods: Record<string, number> }> = {
  low: {
    settlers: { carrier: 22, digger: 3, builder: 3 },
    goods: { plank: 20, stone: 18, log: 4, fish: 4, bread: 4, meat: 4, axe: 2, saw: 1, pickaxe: 2, shovel: 2, hammer: 3, scythe: 1, fishingrod: 1 },
  },
  medium: {
    settlers: { ...DEFAULT_START.settlers },
    goods: { ...DEFAULT_START.goods },
  },
  high: {
    settlers: { carrier: 40, digger: 6, builder: 6 },
    goods: { plank: 45, stone: 40, log: 12, fish: 12, bread: 12, meat: 12, iron: 6, coal: 6, axe: 4, saw: 3, pickaxe: 5, shovel: 3, hammer: 6, scythe: 3, fishingrod: 3 },
  },
}

export interface SkirmishOpening { resources: SkirmishResources, army: SkirmishArmy }

export function isResourcePreset(value: unknown): value is SkirmishResources {
  return value === 'low' || value === 'medium' || value === 'high'
}

export function isArmyPreset(value: unknown): value is SkirmishArmy {
  return value === 'none' || value === 'patrol'
}

export function startingSettlement({ resources, army }: SkirmishOpening) {
  const preset = RESOURCE_PRESETS[resources]
  return { settlers: { ...preset.settlers, ...(army === 'patrol' ? STARTING_PATROL : {}) }, goods: { ...preset.goods } }
}

/** Resolves the published engineering rules profile for a faction. */
export function profileForCivilization(race: Race): RulesProfile {
  switch (race) {
    case 'egyptian': return EGYPTIAN_ENGINEERING
    case 'asian': return ASIAN_ENGINEERING
    case 'amazon': return AMAZON_ENGINEERING
    default: return ROMAN_ENGINEERING
  }
}

export function skirmishRules(players: readonly { civilization?: Race }[]): RulesProfile {
  const races = new Set(players.map(p => p.civilization ?? 'roman'))
  return races.size > 1 ? GOLD_ENGINEERING : profileForCivilization(players[0]?.civilization ?? 'roman')
}

/** Validates a skirmish configuration before generating the map or session. */
export function validateSkirmishConfig(config: SkirmishConfig): SkirmishConfig {
  validateMapSeed(config.seed)
  if (!SKIRMISH_TEMPLATES.includes(config.template)) throw new RangeError(`Unknown map template ${config.template}`)
  if (!['small', 'medium', 'large'].includes(config.size)) throw new RangeError(`Unknown map size ${config.size}`)
  if (!isResourcePreset(config.resources)) throw new RangeError(`Unknown resource preset ${config.resources}`)
  if (config.army !== undefined && !isArmyPreset(config.army)) throw new RangeError('Unknown starting army preset.')
  if (!SKIRMISH_VICTORIES.includes(config.victory)) throw new RangeError(`Unknown victory mode ${config.victory}`)
  if (config.fog !== undefined && !SKIRMISH_FOG_MODES.includes(config.fog)) throw new RangeError(`Unknown fog of war mode ${config.fog}`)
  if (config.treasures !== undefined && !SKIRMISH_TREASURES.includes(config.treasures)) throw new RangeError(`Unknown treasure preset ${config.treasures}`)
  if (config.depletion !== undefined && !SKIRMISH_DEPLETIONS.includes(config.depletion)) throw new RangeError(`Unknown depletion mode ${config.depletion}`)
  if (config.timeLimitMinutes !== undefined && (!Number.isInteger(config.timeLimitMinutes) || config.timeLimitMinutes < 1 || config.timeLimitMinutes > 240)) throw new RangeError('Time limit must be between 1 and 240 minutes.')
  if (config.players.length < 2 || config.players.length > 4) throw new RangeError('Skirmish requires 2 to 4 players.')
  const teams = new Set(config.players.map(p => p.team))
  if (teams.size < 2) throw new RangeError('Skirmish requires at least two opposing teams.')
  return config
}

/** Deterministically computes well-spaced start coordinates for 2..4 players. */
function playerStarts(dim: number, config: SkirmishConfig): { x: number, y: number }[] {
  // The Asian coal mine extends eight tiles past its origin, 15 tiles from the castle.
  const wideMines = config.players.every(p => p.civilization === 'asian') || config.players.every(p => p.civilization === 'egyptian')
  const margin = Math.max(config.victory === 'economic-gold' || wideMines ? 23 : 20, Math.floor(dim * 0.22))
  const far = dim - margin
  const corners = [
    { x: margin, y: margin },
    { x: far, y: far },
    { x: far, y: margin },
    { x: margin, y: far },
  ]
  return corners.slice(0, config.players.length)
}

/** Starting terrain is shared between skirmish castles and new online duels. */
export function homelandFeatures(st: { x: number, y: number }, dx: number, dy: number, civilization: Race, victory: SkirmishVictory): MapFeature[] {
  const features: MapFeature[] = []
  const civOverlays: MapFeature[] = []
  const forest = { x: st.x + dx * 12, y: st.y + dy * 6 }
  const granite = { x: st.x - dx * 9, y: st.y + dy * 9 }
  // Room for a coal mine and an iron mine wherever the first is put: one mine's site is five tiles wide, and
  // a mountain of radius three with both ores at its middle held only one, so no settlement could smelt iron.
  // It lies where the starting border reaches furthest, so both ore fields are the player's from the start.
  const mtn = { x: st.x - dy * 5, y: st.y - dy * 15 }
  const river = { x: st.x + dx * 10, y: st.y + dy * 12 }
  const sea = { x: st.x - dx * 10, y: st.y - dy * 8 }

  // Keep the vineyard outside the castle pad and off the main hauling routes.
  if (civilization === 'roman') features.push({ kind: 'elevation', x: st.x + dy * 6, y: st.y - dy * 17, radius: 3, amount: 8 })

  // Use opposite ends of the ridge so both Amazon mines can work together
  // and an Asian sulfur mine leaves the coal face open for gunpowder.
  if (civilization === 'egyptian' || civilization === 'amazon') features.push({ kind: 'resource', id: 'gems', x: mtn.x - 4, y: mtn.y - 3, radius: 2, amount: 12 })
  if (civilization === 'asian' || civilization === 'amazon') features.push({ kind: 'resource', id: 'sulfur', x: mtn.x + 4, y: mtn.y + 3, radius: 2, amount: 12 })

  // Each island needs its own gold supply, with room for a coal mine at the same time.
  if (victory === 'economic-gold') {
    const gold = { x: st.x + dy * 2, y: st.y + dy * 16 }
    features.push(
      { kind: 'terrain', id: 'mountain', ...gold, radius: 3 },
      { kind: 'resource', id: 'goldore', ...gold, radius: 2, amount: 4 },
    )
  }
  features.push(
    { kind: 'terrain', id: 'grass', x: st.x, y: st.y, radius: 9 },
    { kind: 'terrain', id: 'mountain', ...mtn, radius: 6 },
    { kind: 'resource', id: 'coal', x: mtn.x - 4, y: mtn.y, radius: 2, amount: 4 },
    { kind: 'resource', id: 'ironore', x: mtn.x + 4, y: mtn.y, radius: 2, amount: 4 },
    { kind: 'terrain', id: 'river-1', ...river, radius: 1 },
    { kind: 'terrain', id: 'water', ...sea, radius: 2 },
    { kind: 'resource', id: 'fish', ...sea, radius: 2, amount: 4 },
    { kind: 'object', id: 'tree', ...forest, radius: 3, density: 0.75 },
    { kind: 'object', id: 'stone', ...granite, radius: 2 },
  )
  return features
}

/** Generates a deterministic seeded skirmish map with fair homeland resources around every start. */
export function generateSkirmishMap(rules: RulesProfile, config: SkirmishConfig): { map: MapState, starts: { x: number, y: number }[] } {
  validateSkirmishConfig(config)
  const dim = SIZE_DIMENSIONS[config.size]
  const starts = playerStarts(dim, config)
  const rng = seedRandom(config.seed)
  const features: MapFeature[] = []
  const civOverlays: MapFeature[] = []

  // Template geography.
  if (config.template === 'archipelago') {
    // Central ocean channel dividing the map into islands while preserving each start landmass. It runs from edge
    // to edge: stopping four tiles short left a strip of land along the bottom, and no island was an island.
    const mid = Math.floor(dim / 2)
    for (let y = 0; y < dim + 5; y += 5) features.push({ kind: 'terrain', id: 'water', x: mid, y: Math.min(y, dim - 1), radius: 5 })
  }
  else if (config.template === 'riverlands') {
    const mid = Math.floor(dim / 2)
    // Leave room for mine entrances and borders on both banks of a small gold map.
    const radius = config.size === 'small' && config.victory === 'economic-gold' ? 1 : 2
    for (let step = 10; step < dim - 10; step += 8) features.push({ kind: 'terrain', id: 'river-1', x: step, y: mid + randomInt(rng, 2 * radius + 1) - radius, radius })
  }
  else if (config.template === 'highlands') {
    const mid = Math.floor(dim / 2)
    features.push({ kind: 'terrain', id: 'mountain', x: mid, y: mid, radius: 7 })
    features.push({ kind: 'resource', id: 'goldore', x: mid, y: mid, radius: 6, amount: 4 })
  }
  else if (config.template === 'oasis') {
    const mid = Math.floor(dim / 2)
    // Desert basin surrounding a fertile central oasis and rich outer mountain veins.
    features.push(
      { kind: 'terrain', id: 'desert', x: mid, y: mid, radius: Math.floor(dim * 0.34) },
      { kind: 'terrain', id: 'grass', x: mid, y: mid, radius: Math.floor(dim * 0.14) },
      { kind: 'terrain', id: 'water', x: mid, y: mid, radius: 4 },
      { kind: 'resource', id: 'fish', x: mid, y: mid, radius: 4, amount: 6 },
      { kind: 'object', id: 'tree', x: mid - 6, y: mid, radius: 3, density: 0.7 },
      { kind: 'object', id: 'tree', x: mid + 6, y: mid, radius: 3, density: 0.7 },
      { kind: 'terrain', id: 'mountain', x: mid, y: Math.max(10, Math.floor(dim * 0.14)), radius: 5 },
      { kind: 'resource', id: 'goldore', x: mid, y: Math.max(10, Math.floor(dim * 0.14)), radius: 4, amount: 5 },
      { kind: 'terrain', id: 'mountain', x: mid, y: Math.min(dim - 11, Math.floor(dim * 0.86)), radius: 5 },
      { kind: 'resource', id: 'goldore', x: mid, y: Math.min(dim - 11, Math.floor(dim * 0.86)), radius: 4, amount: 5 },
    )
  }
  else if (config.template === 'twin-fjords') {
    const mid = Math.floor(dim / 2)
    // Deep northern and southern sea channels leaving tactical central land bridges.
    const bridgeGap = Math.max(10, Math.floor(dim * 0.13))
    for (let y = 0; y < mid - bridgeGap; y += 5) {
      features.push({ kind: 'terrain', id: 'water', x: mid, y, radius: 5 })
      features.push({ kind: 'resource', id: 'fish', x: mid, y, radius: 3, amount: 5 })
    }
    for (let y = mid + bridgeGap; y < dim; y += 5) {
      features.push({ kind: 'terrain', id: 'water', x: mid, y, radius: 5 })
      features.push({ kind: 'resource', id: 'fish', x: mid, y, radius: 3, amount: 5 })
    }
    features.push(
      { kind: 'terrain', id: 'mountain', x: mid, y: mid, radius: 4 },
      { kind: 'resource', id: 'ironore', x: mid, y: mid, radius: 3, amount: 5 },
      { kind: 'resource', id: 'coal', x: mid + 2, y: mid - 2, radius: 2, amount: 5 },
    )
  }
  else if (config.template === 'volcanic-ring') {
    const mid = Math.floor(dim / 2)
    const ringR = Math.max(10, Math.floor(dim * 0.15))
    // High-altitude central ring packed with gold, iron, and coal surrounding a lush valley.
    for (let step = 0; step < 12; step++) {
      const angle = (step / 12) * Math.PI * 2
      const rx = Math.round(mid + Math.cos(angle) * ringR)
      const ry = Math.round(mid + Math.sin(angle) * ringR)
      features.push({ kind: 'terrain', id: 'mountain', x: rx, y: ry, radius: 4 })
      const ore = step % 3 === 0 ? 'goldore' : step % 3 === 1 ? 'ironore' : 'coal'
      features.push({ kind: 'resource', id: ore, x: rx, y: ry, radius: 3, amount: 6 })
    }
    features.push(
      { kind: 'terrain', id: 'grass', x: mid, y: mid, radius: Math.max(5, ringR - 5) },
      { kind: 'object', id: 'stone', x: mid, y: mid, radius: 2 },
    )
  }
  else if (config.template === 'mirror') {
    const mid = Math.floor(dim / 2)
    // Tournament Mirror: rich central contested gold ridge + symmetric river flanks, mirrored 180 deg below.
    features.push(
      { kind: 'terrain', id: 'mountain', x: mid, y: mid, radius: 6 },
      { kind: 'resource', id: 'goldore', x: mid, y: mid, radius: 4, amount: 6 },
      { kind: 'terrain', id: 'river-1', x: Math.floor(dim * 0.35), y: mid, radius: 2 },
      { kind: 'object', id: 'tree', x: Math.floor(dim * 0.28), y: Math.floor(dim * 0.5), radius: 4, density: 0.72 },
      { kind: 'object', id: 'stone', x: Math.floor(dim * 0.42), y: Math.floor(dim * 0.32), radius: 2 },
    )
  }
  else if (config.template === 'king-of-the-hill') {
    const mid = Math.floor(dim / 2)
    const moatR = Math.max(14, Math.floor(dim * 0.17))
    const moatTerrain = rules.terrain.some(t => t.id === 'moor')
      ? 'moor'
      : rules.terrain.some(t => t.id === 'swamp') ? 'swamp' : 'water'
    const hasGems = rules.goods.includes('gems')
    // Impassable ring moat surrounding the contested hill.
    for (let step = 0; step < 36; step++) {
      const angle = (step / 36) * Math.PI * 2
      const mx = Math.round(mid + Math.cos(angle) * moatR)
      const my = Math.round(mid + Math.sin(angle) * moatR)
      features.push({ kind: 'terrain', id: moatTerrain, x: mx, y: my, radius: 2 })
    }
    // Rich mineral mountains inside the ring, offset between the player approaches.
    const mtnDist = Math.max(8, Math.floor(moatR * 0.62))
    const mtnAngles = [0, Math.PI / 2, Math.PI, (3 * Math.PI) / 2]
    for (const [idx, angle] of mtnAngles.entries()) {
      const rx = Math.round(mid + Math.cos(angle) * mtnDist)
      const ry = Math.round(mid + Math.sin(angle) * mtnDist)
      features.push({ kind: 'terrain', id: 'mountain', x: rx, y: ry, radius: 3 })
      const ore = idx % 3 === 0 ? 'goldore' : (idx % 3 === 1 && hasGems ? 'gems' : 'coal')
      features.push({ kind: 'resource', id: ore, x: rx, y: ry, radius: 3, amount: 12 })
    }
    // Elevated central hill plateau ready for the treasure hoard.
    features.push(
      { kind: 'terrain', id: 'grass', x: mid, y: mid, radius: 6 },
      { kind: 'elevation', x: mid, y: mid, radius: 6, amount: 12 },
    )
    // Carve one clean walkable land pass through the moat directly toward every start.
    for (const st of starts) {
      const vx = st.x - mid, vy = st.y - mid
      const len = Math.max(1, Math.hypot(vx, vy))
      for (let d = 5; d <= moatR + 4; d += 2) {
        features.push({
          kind: 'terrain',
          id: 'grass',
          x: Math.round(mid + (vx / len) * d),
          y: Math.round(mid + (vy / len) * d),
          radius: 2,
        })
      }
    }
  }

  // Fair per-player homeland resources: forest, granite, river, sea fish, coal+iron mountain.
  for (const [seat, st] of starts.entries()) {
    const dx = st.x < dim / 2 ? 1 : -1
    const dy = st.y < dim / 2 ? 1 : -1
    const civ = config.players[seat]!.civilization
    if (config.template === 'mirror') {
      // Base geography is identical across seats so 180-degree mirroring preserves fair layout,
      // while civ-specific veins (gems, sulfur, Roman vineyard) are stamped AFTER mirroring.
      const mtn = { x: st.x - dy * 5, y: st.y - dy * 15 }
      features.push(...homelandFeatures(st, dx, dy, 'roman', config.victory).filter(f => f.kind !== 'elevation'))
      if (civ === 'roman') civOverlays.push({ kind: 'elevation', x: st.x + dy * 6, y: st.y - dy * 17, radius: 3, amount: 8 })
      if (civ === 'egyptian' || civ === 'amazon') civOverlays.push({ kind: 'resource', id: 'gems', x: mtn.x - 4, y: mtn.y - 3, radius: 2, amount: 12 })
      if (civ === 'asian' || civ === 'amazon') civOverlays.push({ kind: 'resource', id: 'sulfur', x: mtn.x + 4, y: mtn.y + 3, radius: 2, amount: 12 })
    }
    else {
      features.push(...homelandFeatures(st, dx, dy, civ, config.victory))
    }
  }

  const map = describeMap(rules, { width: dim, height: dim, base: 'grass', seed: config.seed, features })
  if (config.depletion === 'rich') {
    for (let i = 0; i < map.resourceAmount.length; i++) {
      if (map.resourceAmount[i]! > 0) map.resourceAmount[i] = Math.min(65535, map.resourceAmount[i]! * 2)
    }
  }
  else if (config.depletion === 'scarce') {
    for (let i = 0; i < map.resourceAmount.length; i++) {
      if (map.resourceAmount[i]! > 0) map.resourceAmount[i] = Math.max(1, Math.floor(map.resourceAmount[i]! * 0.5))
    }
  }

  // Enforce exact 180-degree rotational symmetry on Tournament Mirror maps so every side has identical geography & veins.
  if (config.template === 'mirror') {
    const total = dim * dim
    const half = Math.floor(total / 2)
    for (let i = 0; i < half; i++) {
      const opp = total - 1 - i
      map.terrain[opp] = map.terrain[i]!
      map.elevation[opp] = map.elevation[i]!
      map.object[opp] = map.object[i]!
      map.objectAmount[opp] = map.objectAmount[i]!
      map.resource[opp] = map.resource[i]!
      map.resourceAmount[opp] = map.resourceAmount[i]!
    }
    // Re-apply civ-specific veins & vineyard slopes after mirroring so each seat gets its own faction resources.
    if (civOverlays.length) {
      const goodIndex = new Map(rules.goods.map((g, i) => [g, i + 1]))
      const mult = config.depletion === 'rich' ? 2 : config.depletion === 'scarce' ? 0.5 : 1
      for (const f of civOverlays) {
        for (let oy = -f.radius; oy <= f.radius; oy++) {
          for (let ox = -f.radius; ox <= f.radius; ox++) {
            if (ox * ox + oy * oy > f.radius * f.radius) continue
            const px = f.x + ox, py = f.y + oy
            if (px < 0 || py < 0 || px >= dim || py >= dim) continue
            const tile = py * dim + px
            if (f.kind === 'elevation') {
              map.elevation[tile] = Math.min(255, Math.max(map.elevation[tile]!, f.amount ?? 8))
            }
            else if (f.kind === 'resource' && f.id) {
              const gIdx = goodIndex.get(f.id)
              if (gIdx) {
                map.resource[tile] = gIdx
                map.resourceAmount[tile] = Math.min(65535, (f.amount ?? 12) * mult)
              }
            }
          }
        }
      }
    }
  }
  const grassIdx = rules.terrain.findIndex(t => t.id === 'grass')
  const castleRule = rules.buildings.find(b => b.id === 'castle')
  const clearTile = (px: number, py: number): void => {
    if (px < 0 || py < 0 || px >= dim || py >= dim) return
    const tile = py * dim + px
    map.terrain[tile] = grassIdx >= 0 ? grassIdx : 0
    map.elevation[tile] = 0
    map.object[tile] = 0
    map.objectAmount[tile] = 0
  }
  // Guarantee a clean, level, object-free buildable grass pad around every player start.
  for (const st of starts) {
    for (let dy = -8; dy <= 8; dy++) {
      for (let dx = -8; dx <= 8; dx++) {
        if (dx * dx + dy * dy <= 64) clearTile(st.x + dx, st.y + dy)
      }
    }
    if (castleRule) {
      for (const [dx, dy] of [...castleRule.footprint, ...castleRule.protected, castleRule.door]) clearTile(st.x + dx, st.y + dy)
    }
  }
  return { map, starts }
}

/** Builds a declarative MissionDefinition for the configured skirmish victory mode and teams. */
export function buildSkirmishMission(config: SkirmishConfig): MissionDefinition {
  const { players, victory, seed } = config
  const gold = victory === 'economic-gold'
  const temple = victory === 'temple-supremacy'
  const timed = victory === 'timed-score'
  const timeLimitMinutes = config.timeLimitMinutes ?? 30
  const timeLimitTicks = timeLimitMinutes * 60 * GOLD_ENGINEERING.tickRate
  const prefix = gold ? 'gold' : victory === 'territory' ? 'land' : temple ? 'manna' : timed ? 'score' : 'elim'
  const tiles = Math.ceil(SIZE_DIMENSIONS[config.size] ** 2 * 35 / 100)
  const target = gold
    ? 'Stockpile 20 gold bars'
    : temple
      ? 'Accumulate 150 divine manna'
      : timed
        ? `Hold the highest settlement score at ${timeLimitMinutes} min`
        : `Hold at least ${tiles} tiles of territory`
  const goal = victory === 'elimination' ? 'Defeat every opposing team.' : `${target} or defeat every opposing team.`
  const seats = players.map((p, i) => ({ ...p, player: i + 1, objective: `${prefix}-p${i + 1}` }))
  const teams = [...new Set(players.map(p => p.team))]
  const objectives = seats.map(({ team, player, objective }) => ({
    id: objective, player,
    text: seats.some(p => p.team === team && p.player !== player) ? `${goal} Any surviving teammate can win for the team.` : goal,
  }))
  const undecided: Condition = { kind: 'not', of: { kind: 'any', of: objectives.map(o => ({ kind: 'objective-complete', objective: o.id })) } }
  const eliminated = (team: number): Condition => ({ kind: 'trigger-fired', trigger: `team-${team}-eliminated` })
  const loss = ({ player, objective }: typeof seats[number]): Action[] => [{ kind: 'fail-objective', objective }, { kind: 'defeat', player }]
  const win = (team: number): Action[] => seats.flatMap((seat): Action[] => seat.team === team
    ? [{ kind: 'complete-objective', objective: seat.objective }, { kind: 'victory', player: seat.player }]
    : loss(seat))

  // Record losses first. A team cannot rejoin through a late tower completion,
  // and simultaneous elimination leaves every team defeated.
  const triggers: MissionDefinition['triggers'] = teams.map(team => {
    const allies = seats.filter(p => p.team === team)
    return {
      id: `team-${team}-eliminated`,
      when: { kind: 'all', of: [undecided, ...allies.map(p => ({ kind: 'player-defeated' as const, player: p.player }))] },
      then: allies.flatMap(loss),
    }
  })
  // The mission engine runs in order. The first qualifying seat breaks a tie
  // and completing its objective prevents any later trigger awarding a second win.
  if (victory !== 'elimination') {
    for (const { player, team } of seats) {
      const condition: Condition = gold
        ? { kind: 'goods-at-least', player, good: 'gold', amount: 20 }
        : temple
          ? { kind: 'manna-at-least', player, amount: 150 }
          : timed
            ? { kind: 'score-lead-at-tick', player, tick: timeLimitTicks }
            : { kind: 'territory-at-least', player, tiles }
      triggers.push({
        id: `win-${prefix}-p${player}`,
        when: { kind: 'all', of: [
          undecided, { kind: 'not', of: eliminated(team) }, { kind: 'not', of: { kind: 'player-defeated', player } },
          condition,
        ] },
        then: win(team),
      })
    }
  }
  for (const team of teams) {
    triggers.push({
      id: `team-${team}-wins`,
      when: { kind: 'all', of: [undecided, { kind: 'not', of: eliminated(team) }, ...teams.filter(t => t !== team).map(eliminated)] },
      then: win(team),
    })
  }
  return { id: `skirmish-${gold ? 'gold' : victory}-${seed}`, version: 1, objectives, triggers }
}

/** Creates a complete, validated, seeded skirmish Session with teams wired into diplomacy. */
export function createSkirmishSession(config: SkirmishConfig, startingGoods: Readonly<Record<string, number>> = {}): Session {
  validateSkirmishConfig(config)
  const rules = skirmishRules(config.players)
  const { map, starts } = generateSkirmishMap(rules, config)
  const opening = startingSettlement({ resources: config.resources, army: config.army ?? 'none' })
  const mission = buildSkirmishMission(config)
  const setup: SessionSetup = {
    rules, map, seed: config.seed, mission,
    ...(config.depletion && config.depletion !== 'normal' ? { depletion: config.depletion } : {}),
    ...(config.trails ? { trails: true } : {}),
    ...(config.combatRules ? { combatRules: { ...config.combatRules } } : {}),
    ...(config.spellCostIncrease !== undefined ? { spellCostIncrease: config.spellCostIncrease } : {}),
    players: config.players.map((p, i) => {
      const settlers: Record<string, number> = { ...opening.settlers }
      const goods: Record<string, number> = { ...opening.goods, ...startingGoods }
      if (p.hardcore) {
        for (const [prof, bonus] of Object.entries(HARDCORE_START_BONUS.settlers)) settlers[prof] = (settlers[prof] ?? 0) + bonus
        for (const [good, bonus] of Object.entries(HARDCORE_START_BONUS.goods)) goods[good] = (goods[good] ?? 0) + bonus
      }
      return {
        name: p.name, civilization: p.civilization, controller: p.controller,
        ...(p.hardcore ? { hardcore: true } : {}),
        // The first mine can take all the opening meals. Reserve each preferred food for
        // the other mine and store finished bars so the eight-bar doorstep stays clear.
        ...(config.victory === 'economic-gold' ? { settings: {
          stored: ['gold'],
          distribution: { fish: { 'coal-mine': 0 }, bread: { 'gold-mine': 0 } },
        } } : {}),
        start: starts[i]!, settlers, goods,
      }
    }),
  }
  const session = createSession(setup)
  // Place neutral treasure hoards (King of the Hill crown hoard and optional scattered map treasures).
  const treasureMode: SkirmishTreasures = config.treasures ?? 'off'
  const wantHoard = config.template === 'king-of-the-hill' || treasureMode === 'many'
  if (wantHoard || treasureMode !== 'off') {
    const tRng = seedRandom((config.seed ^ 0x5A3C9E21) >>> 0)
    const validGood = (id: string): boolean => rules.goods.includes(id)
    const mid = Math.floor(map.width / 2)
    if (wantHoard) {
      const hoardGoods = ['gold', 'sword', 'bow', 'spear', 'iron'].filter(validGood)
      const offsets: readonly [number, number][] = [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, -1]]
      for (let i = 0; i < offsets.length && hoardGoods.length > 0; i++) {
        const [ox, oy] = offsets[i]!
        const tile = (mid + oy) * map.width + (mid + ox)
        if (!rules.terrain[map.terrain[tile]!]?.walkable || map.object[tile] !== 0) continue
        const good = hoardGoods[i % hoardGoods.length]!
        const placed = 6 - dropToGround(session.context, 0, tile, good, 6)
        if (placed > 0) record(session.context, 0, 'created', good, placed)
      }
    }
    if (treasureMode !== 'off') {
      const pool = ['gold', 'iron', 'coal', 'stone', 'sword', 'bow', 'spear', 'hammer', 'axe', 'pickaxe', 'saw'].filter(validGood)
      const sites = config.players.length * (treasureMode === 'many' ? 5 : 2)
      let placed = 0
      for (let attempt = 0; attempt < sites * 24 && placed < sites && pool.length > 0; attempt++) {
        const tx = 8 + randomInt(tRng, Math.max(1, map.width - 16))
        const ty = 8 + randomInt(tRng, Math.max(1, map.height - 16))
        const tile = ty * map.width + tx
        if (!rules.terrain[map.terrain[tile]!]?.walkable || map.object[tile] !== 0) continue
        if (starts.some(st => Math.hypot(st.x - tx, st.y - ty) < 18)) continue
        const good = pool[randomInt(tRng, pool.length)]!
        const amt = 3 + randomInt(tRng, 5)
        const left = dropToGround(session.context, 0, tile, good, amt)
        const dropped = amt - left
        if (dropped > 0) {
          record(session.context, 0, 'created', good, dropped)
          placed++
        }
      }
    }
  }
  // Wire team diplomacy cleanly into initial state.
  let hasAlly = false
  for (let i = 0; i < config.players.length; i++) {
    for (let j = i + 1; j < config.players.length; j++) {
      const status = config.players[i]!.team === config.players[j]!.team ? 'ally' : 'war'
      if (status === 'ally') hasAlly = true
      ;(session.state.diplomacy ??= {})[diplomacyKey(i + 1, j + 1)] = status
    }
  }
  const fog = config.fog ?? 'shroud'
  if (fog === 'revealed') {
    const eyes = (session.state.eyes ??= [])
    const radius = Math.min(1024, Math.max(map.width, map.height))
    for (let i = 0; i < session.state.players.length; i++) {
      eyes.push({ player: i + 1, tile: 0, radius, until: 0xFFFFFFFF })
    }
    updateVisibility(session.context)
  }
  else {
    if (hasAlly) updateVisibility(session.context)
    if (fog === 'explored') {
      const size = map.width * map.height
      for (const player of session.state.players) {
        for (let t = 0; t < size; t++) {
          if (player.visible[t]) continue
          if (!player.explored[t]) recordObservation(session.context, player, t)
          player.explored[t] = 1
        }
      }
    }
  }
  return session
}
