import type { AIDifficulty } from './engine/ai-advanced'
import type { MapState, MissionDefinition, RulesProfile, Session, SessionSetup } from './engine'
import type { MapFeature } from './engine/map'
import type { Race } from './engine/faction-names'
import { AMAZON_ENGINEERING, ASIAN_ENGINEERING, createSession, DEFAULT_START, describeMap, EGYPTIAN_ENGINEERING, GOLD_ENGINEERING, ROMAN_ENGINEERING } from './engine'
import { diplomacyKey } from './engine/diplomacy'
import { randomInt, seedRandom } from './engine/random'
import { validateMapSeed } from './setup'

export type SkirmishTemplate = 'continent' | 'archipelago' | 'riverlands' | 'highlands'
export type SkirmishSize = 'small' | 'medium' | 'large'
export type SkirmishResources = 'low' | 'medium' | 'high'
export type SkirmishVictory = 'elimination' | 'economic-gold' | 'territory'

export interface SkirmishPlayerConfig {
  name: string
  civilization: Race
  controller: 'human' | 'computer'
  team: number
  difficulty?: AIDifficulty
}

export interface SkirmishConfig {
  seed: number
  template: SkirmishTemplate
  size: SkirmishSize
  resources: SkirmishResources
  victory: SkirmishVictory
  players: SkirmishPlayerConfig[]
}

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

/** Resolves the published engineering rules profile for a faction. */
export function profileForCivilization(race: Race): RulesProfile {
  switch (race) {
    case 'egyptian': return EGYPTIAN_ENGINEERING
    case 'asian': return ASIAN_ENGINEERING
    case 'amazon': return AMAZON_ENGINEERING
    default: return ROMAN_ENGINEERING
  }
}

/** Validates a skirmish configuration before generating the map or session. */
export function validateSkirmishConfig(config: SkirmishConfig): SkirmishConfig {
  validateMapSeed(config.seed)
  if (!['continent', 'archipelago', 'riverlands', 'highlands'].includes(config.template)) throw new RangeError(`Unknown map template ${config.template}`)
  if (!['small', 'medium', 'large'].includes(config.size)) throw new RangeError(`Unknown map size ${config.size}`)
  if (!['low', 'medium', 'high'].includes(config.resources)) throw new RangeError(`Unknown resource preset ${config.resources}`)
  if (!['elimination', 'economic-gold', 'territory'].includes(config.victory)) throw new RangeError(`Unknown victory mode ${config.victory}`)
  if (config.players.length < 2 || config.players.length > 4) throw new RangeError('Skirmish requires 2 to 4 players.')
  const teams = new Set(config.players.map(p => p.team))
  if (teams.size < 2) throw new RangeError('Skirmish requires at least two opposing teams.')
  return config
}

/** Deterministically computes well-spaced start coordinates for 2..4 players. */
function playerStarts(dim: number, count: number): { x: number, y: number }[] {
  const margin = Math.max(20, Math.floor(dim * 0.22))
  const far = dim - margin
  const corners = [
    { x: margin, y: margin },
    { x: far, y: far },
    { x: far, y: margin },
    { x: margin, y: far },
  ]
  return corners.slice(0, count)
}

/** Generates a deterministic seeded skirmish map with fair homeland resources around every start. */
export function generateSkirmishMap(rules: RulesProfile, config: SkirmishConfig): { map: MapState, starts: { x: number, y: number }[] } {
  validateSkirmishConfig(config)
  const dim = SIZE_DIMENSIONS[config.size]
  const starts = playerStarts(dim, config.players.length)
  const rng = seedRandom(config.seed)
  const features: MapFeature[] = []

  // Template geography.
  if (config.template === 'archipelago') {
    // Central ocean channel dividing the map into islands while preserving each start landmass. It runs from edge
    // to edge: stopping four tiles short left a strip of land along the bottom, and no island was an island.
    const mid = Math.floor(dim / 2)
    for (let y = 0; y < dim + 5; y += 5) features.push({ kind: 'terrain', id: 'water', x: mid, y: Math.min(y, dim - 1), radius: 5 })
  }
  else if (config.template === 'riverlands') {
    const mid = Math.floor(dim / 2)
    for (let step = 10; step < dim - 10; step += 8) features.push({ kind: 'terrain', id: 'river-1', x: step, y: mid + (randomInt(rng, 5) - 2), radius: 2 })
  }
  else if (config.template === 'highlands') {
    const mid = Math.floor(dim / 2)
    features.push({ kind: 'terrain', id: 'mountain', x: mid, y: mid, radius: 7 })
    features.push({ kind: 'resource', id: 'goldore', x: mid, y: mid, radius: 6, amount: 4 })
  }

  // Fair per-player homeland resources: forest, granite, river, sea fish, coal+iron mountain.
  for (const st of starts) {
    const dx = st.x < dim / 2 ? 1 : -1
    const dy = st.y < dim / 2 ? 1 : -1
    const forest = { x: st.x + dx * 12, y: st.y + dy * 6 }
    const granite = { x: st.x - dx * 9, y: st.y + dy * 9 }
    // Room for a coal mine and an iron mine wherever the first is put: one mine's site is five tiles wide, and
    // a mountain of radius three with both ores at its middle held only one, so no settlement could smelt iron.
    // It lies where the starting border reaches furthest, so both ore fields are the player's from the start.
    const mtn = { x: st.x - dy * 5, y: st.y - dy * 15 }
    const river = { x: st.x + dx * 10, y: st.y + dy * 12 }
    const sea = { x: st.x - dx * 10, y: st.y - dy * 8 }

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
  }

  const map = describeMap(rules, { width: dim, height: dim, base: 'grass', seed: config.seed, features })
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
  const players = config.players
  if (config.victory === 'economic-gold') {
    return {
      id: `skirmish-gold-${config.seed}`, version: 1,
      objectives: players.map((p, i) => ({ id: `gold-p${i + 1}`, player: i + 1, text: `${p.name}: stockpile 20 gold bars.` })),
      triggers: players.map((_, i) => ({
        id: `win-gold-p${i + 1}`,
        when: { kind: 'goods-at-least', player: i + 1, good: 'gold', amount: 20 },
        then: [
          { kind: 'complete-objective', objective: `gold-p${i + 1}` },
          { kind: 'victory', player: i + 1 },
          ...players.flatMap((__, j) => j === i ? [] : [{ kind: 'defeat' as const, player: j + 1 }]),
        ],
      })),
    }
  }
  if (config.victory === 'territory') {
    const dim = SIZE_DIMENSIONS[config.size]
    const targetTiles = Math.floor(dim * dim * 0.35)
    return {
      id: `skirmish-territory-${config.seed}`, version: 1,
      objectives: players.map((p, i) => ({ id: `land-p${i + 1}`, player: i + 1, text: `${p.name}: hold at least ${targetTiles} tiles of territory.` })),
      triggers: players.map((_, i) => ({
        id: `win-land-p${i + 1}`,
        when: { kind: 'territory-at-least', player: i + 1, tiles: targetTiles },
        then: [
          { kind: 'complete-objective', objective: `land-p${i + 1}` },
          { kind: 'victory', player: i + 1 },
          ...players.flatMap((__, j) => j === i ? [] : [{ kind: 'defeat' as const, player: j + 1 }]),
        ],
      })),
    }
  }
  // Elimination victory by team.
  const teamIds = [...new Set(players.map(p => p.team))]
  return {
    id: `skirmish-elimination-${config.seed}`, version: 1,
    objectives: players.map((p, i) => ({ id: `elim-p${i + 1}`, player: i + 1, text: `${p.name}: defeat every opposing team.` })),
    triggers: teamIds.map(team => {
      const allies = players.map((p, i) => ({ p, id: i + 1 })).filter(x => x.p.team === team)
      const foes = players.map((p, i) => ({ p, id: i + 1 })).filter(x => x.p.team !== team)
      return {
        id: `team-${team}-wins`,
        when: {
          kind: 'all' as const,
          of: [
            ...foes.map(f => ({ kind: 'player-defeated' as const, player: f.id })),
            { kind: 'any' as const, of: allies.map(a => ({ kind: 'not' as const, of: { kind: 'player-defeated' as const, player: a.id } })) },
          ],
        },
        then: [
          ...allies.flatMap(a => [{ kind: 'complete-objective' as const, objective: `elim-p${a.id}` }, { kind: 'victory' as const, player: a.id }]),
          ...foes.flatMap(f => [{ kind: 'fail-objective' as const, objective: `elim-p${f.id}` }, { kind: 'defeat' as const, player: f.id }]),
        ],
      }
    }),
  }
}

/** Creates a complete, validated, seeded skirmish Session with teams wired into diplomacy. */
export function createSkirmishSession(config: SkirmishConfig): Session {
  validateSkirmishConfig(config)
  const distinctCivs = new Set(config.players.map(p => p.civilization))
  const rules = distinctCivs.size > 1 ? GOLD_ENGINEERING : profileForCivilization(config.players[0]!.civilization)
  const { map, starts } = generateSkirmishMap(rules, config)
  const preset = RESOURCE_PRESETS[config.resources]
  const mission = buildSkirmishMission(config)
  const setup: SessionSetup = {
    rules, map, seed: config.seed, mission,
    players: config.players.map((p, i) => ({
      name: p.name, civilization: p.civilization, controller: p.controller,
      start: starts[i]!, settlers: { ...preset.settlers }, goods: { ...preset.goods },
    })),
  }
  const session = createSession(setup)
  // Wire team diplomacy cleanly into initial state.
  for (let i = 0; i < config.players.length; i++) {
    for (let j = i + 1; j < config.players.length; j++) {
      const status = config.players[i]!.team === config.players[j]!.team ? 'ally' : 'war'
      ;(session.state.diplomacy ??= {})[diplomacyKey(i + 1, j + 1)] = status
    }
  }
  return session
}
