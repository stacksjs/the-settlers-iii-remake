import type { Context } from './context'
import type { RulesProfile } from './rules'
import type { State } from './state'
import { area, distance } from './geometry'
import { changed } from './context'
import { hostile } from './diplomacy'
import { recordObservation } from './perception'

const soldierWeaponsCache = new WeakMap<RulesProfile, string[]>()
function soldierWeaponsFor(rules: RulesProfile): string[] {
  let weapons = soldierWeaponsCache.get(rules)
  if (!weapons) {
    const seen = new Set<string>()
    weapons = []
    for (let i = 0; i < rules.professions.length; i++) {
      const w = rules.professions[i]!.soldier?.weapon
      if (!w || seen.has(w)) continue
      seen.add(w)
      weapons.push(w)
    }
    soldierWeaponsCache.set(rules, weapons)
  }
  return weapons
}

// Missions are data, never code. A definition names objectives and triggers built
// from a fixed vocabulary of conditions and actions; anything else is rejected
// before a session can use it. Triggers are evaluated in definition order on a
// fixed cadence, so mission progress is deterministic and saved with the world.

export type Condition =
  | { kind: 'tick-at-least', tick: number }
  | { kind: 'goods-at-least', player: number, good: string, amount: number }
  | { kind: 'goods-produced', player: number, good: string, amount: number }
  | { kind: 'buildings-at-least', player: number, building: string, count: number }
  | { kind: 'population-at-least', player: number, count: number }
  | { kind: 'geologists-at-least' | 'guarded-forts' | 'recruits-at-least', player: number, count: number }
  | { kind: 'surveyed', player: number, good: string }
  | { kind: 'thief-near', player: number, x: number, y: number, radius: number }
  | { kind: 'territory-at-least', player: number, tiles: number }
  | { kind: 'tile-owned', player: number, x: number, y: number }
  | { kind: 'manna-at-least', player: number, amount: number }
  | { kind: 'score-lead-at-tick', player: number, tick: number }
  | { kind: 'player-defeated', player: number }
  | { kind: 'trigger-fired', trigger: string }
  | { kind: 'objective-complete', objective: string }
  | { kind: 'all', of: Condition[] }
  | { kind: 'any', of: Condition[] }
  | { kind: 'not', of: Condition }
export type Action =
  | { kind: 'message', player: number, text: string }
  | { kind: 'complete-objective', objective: string }
  | { kind: 'fail-objective', objective: string }
  | { kind: 'reveal', player: number, x: number, y: number, radius: number }
  | { kind: 'victory', player: number }
  | { kind: 'defeat', player: number }
export interface Objective { id: string, player: number, text: string }
export interface Trigger { id: string, when: Condition, then: Action[], repeat?: boolean }
export interface MissionDefinition { id: string, version: 1, objectives: Objective[], triggers: Trigger[] }
export type Outcome = 'playing' | 'won' | 'lost'
export interface MissionState { definition: MissionDefinition, objectives: Record<string, 'open' | 'complete' | 'failed'>, fired: string[], outcome: Record<string, Outcome> }

export const MISSION_LIMITS = { triggers: 256, objectives: 64, actions: 16, depth: 8, nodes: 512, text: 300, interval: 20 }

export class MissionError extends Error {
  constructor(readonly problems: string[]) { super(`Invalid mission: ${problems.slice(0, 4).join('; ')}${problems.length > 4 ? ` (+${problems.length - 4} more)` : ''}`) }
}

const isObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v)
const id = (v: unknown): v is string => typeof v === 'string' && /^[\w-]{1,64}$/.test(v)
const int = (v: unknown, min = 0, max = 0xFFFFFFFF): v is number => Number.isInteger(v) && (v as number) >= min && (v as number) <= max

/** Validates untrusted mission data against the vocabulary, the rules and the world size. */
export function validateMission(value: unknown, world: { players: number, width: number, height: number, goods: string[], buildings: string[] }): MissionDefinition {
  const problems: string[] = []
  if (!isObject(value) || !id(value.id) || value.version !== 1 || !Array.isArray(value.objectives) || !Array.isArray(value.triggers)) throw new MissionError(['Mission needs an id, version 1, objectives and triggers'])
  const allowed = new Set(['id', 'version', 'objectives', 'triggers'])
  for (const key of Object.keys(value)) if (!allowed.has(key)) problems.push(`unknown field ${key}`)
  if (value.objectives.length > MISSION_LIMITS.objectives || value.triggers.length > MISSION_LIMITS.triggers) problems.push('too many objectives or triggers')
  const player = (v: unknown): boolean => int(v, 1, world.players)
  const objectiveIds = new Set<string>(), triggerIds = new Set<string>()
  for (const o of value.objectives as unknown[]) {
    if (!isObject(o) || !id(o.id) || !player(o.player) || typeof o.text !== 'string' || o.text.length > MISSION_LIMITS.text) { problems.push('malformed objective'); continue }
    if (objectiveIds.has(o.id)) problems.push(`objective ${o.id} is defined twice`)
    objectiveIds.add(o.id)
  }
  for (const t of value.triggers as unknown[]) if (isObject(t) && id(t.id)) { if (triggerIds.has(t.id)) problems.push(`trigger ${t.id} is defined twice`); triggerIds.add(t.id) }
  let nodes = 0
  const references = new Map<string, Set<string>>()
  const condition = (c: unknown, depth: number, owner: string): void => {
    if (++nodes > MISSION_LIMITS.nodes) { problems.push('conditions are too large'); return }
    if (depth > MISSION_LIMITS.depth) { problems.push(`trigger ${owner} nests conditions too deeply`); return }
    if (!isObject(c) || typeof c.kind !== 'string') { problems.push(`trigger ${owner} has a malformed condition`); return }
    const ok = (fields: string[], check: boolean): void => { if (!check || Object.keys(c).some(k => k !== 'kind' && !fields.includes(k))) problems.push(`trigger ${owner} has an invalid ${c.kind} condition`) }
    switch (c.kind) {
      case 'tick-at-least': ok(['tick'], int(c.tick)); break
      case 'goods-produced':
      case 'goods-at-least': ok(['player', 'good', 'amount'], player(c.player) && world.goods.includes(c.good as string) && int(c.amount, 1, 1e6)); break
      case 'buildings-at-least': ok(['player', 'building', 'count'], player(c.player) && world.buildings.includes(c.building as string) && int(c.count, 1, 1e4)); break
      case 'surveyed': ok(['player', 'good'], player(c.player) && world.goods.includes(c.good as string)); break
      case 'thief-near': ok(['player', 'x', 'y', 'radius'], player(c.player) && int(c.x, 0, world.width - 1) && int(c.y, 0, world.height - 1) && int(c.radius, 0, 64)); break
      case 'geologists-at-least': case 'guarded-forts': case 'recruits-at-least':
      case 'population-at-least': ok(['player', 'count'], player(c.player) && int(c.count, 1, 1e6)); break
      case 'territory-at-least': ok(['player', 'tiles'], player(c.player) && int(c.tiles, 1, world.width * world.height)); break
      case 'tile-owned': ok(['player', 'x', 'y'], player(c.player) && int(c.x, 0, world.width - 1) && int(c.y, 0, world.height - 1)); break
      case 'manna-at-least': ok(['player', 'amount'], player(c.player) && int(c.amount, 1, 1e6)); break
      case 'score-lead-at-tick': ok(['player', 'tick'], player(c.player) && int(c.tick, 1, 0xFFFFFFFF)); break
      case 'player-defeated': ok(['player'], player(c.player)); break
      case 'trigger-fired': ok(['trigger'], id(c.trigger) && triggerIds.has(c.trigger)); if (id(c.trigger)) references.get(owner)?.add(c.trigger); break
      case 'objective-complete': ok(['objective'], id(c.objective) && objectiveIds.has(c.objective)); break
      case 'all': case 'any':
        ok(['of'], Array.isArray(c.of) && c.of.length > 0 && c.of.length <= 32)
        if (Array.isArray(c.of)) for (const child of c.of) condition(child, depth + 1, owner)
        break
      case 'not': ok(['of'], isObject(c.of)); condition(c.of, depth + 1, owner); break
      default: problems.push(`trigger ${owner} uses unknown condition ${c.kind}`)
    }
  }
  const action = (a: unknown, owner: string): void => {
    if (!isObject(a) || typeof a.kind !== 'string') { problems.push(`trigger ${owner} has a malformed action`); return }
    const ok = (fields: string[], check: boolean): void => { if (!check || Object.keys(a).some(k => k !== 'kind' && !fields.includes(k))) problems.push(`trigger ${owner} has an invalid ${a.kind} action`) }
    switch (a.kind) {
      case 'message': ok(['player', 'text'], player(a.player) && typeof a.text === 'string' && a.text.length <= MISSION_LIMITS.text); break
      case 'complete-objective': case 'fail-objective': ok(['objective'], id(a.objective) && objectiveIds.has(a.objective)); break
      case 'reveal': ok(['player', 'x', 'y', 'radius'], player(a.player) && int(a.x, 0, world.width - 1) && int(a.y, 0, world.height - 1) && int(a.radius, 0, 64)); break
      case 'victory': case 'defeat': ok(['player'], player(a.player)); break
      default: problems.push(`trigger ${owner} uses unknown action ${a.kind}`)
    }
  }
  for (const t of value.triggers as unknown[]) {
    if (!isObject(t) || !id(t.id) || !Array.isArray(t.then) || t.then.length > MISSION_LIMITS.actions || (t.repeat !== undefined && typeof t.repeat !== 'boolean') || Object.keys(t).some(k => !['id', 'when', 'then', 'repeat'].includes(k))) { problems.push('malformed trigger'); continue }
    references.set(t.id, new Set())
    condition(t.when, 1, t.id)
    for (const a of t.then) action(a, t.id)
  }
  // A trigger waiting on itself, directly or through others, could never fire.
  const state = new Map<string, 'visiting' | 'done'>()
  const visit = (node: string, path: string[]): void => {
    if (state.get(node) === 'done') return
    if (state.get(node) === 'visiting') { problems.push(`triggers wait on each other: ${[...path, node].join(' -> ')}`); return }
    state.set(node, 'visiting')
    for (const next of references.get(node) ?? []) visit(next, [...path, node])
    state.set(node, 'done')
  }
  for (const t of references.keys()) visit(t, [])
  if (problems.length) throw new MissionError([...new Set(problems)])
  return structuredClone(value) as unknown as MissionDefinition
}

export function startMission(definition: MissionDefinition, players: number): MissionState {
  return {
    definition, fired: [],
    objectives: Object.fromEntries(definition.objectives.map(o => [o.id, 'open' as const])),
    outcome: Object.fromEntries(Array.from({ length: players }, (_, i) => [String(i + 1), 'playing' as Outcome])),
  }
}

/** Deterministic composite settlement score for Timed Score matches and leaderboards. */
export function computePlayerScore(state: State, player: number): number {
  let territory = 0
  const owner = state.map.owner
  for (let i = 0; i < owner.length; i++) if (owner[i] === player) territory++
  let buildings = 0
  for (const b of state.buildings.values()) if (b.owner === player && b.phase === 'active') buildings++
  let settlers = 0
  let soldiers = 0
  for (const s of state.settlers.values()) {
    if (s.owner !== player) continue
    settlers++
    if (s.soldier) soldiers++
  }
  let gold = 0
  for (const st of state.stacks.values()) if (st.owner === player && st.good === 'gold') gold += st.amount
  for (const s of state.settlers.values()) if (s.owner === player && s.cargo === 'gold') gold++
  const manna = state.players[player - 1]?.religion?.produced ?? 0
  return territory + buildings * 25 + settlers * 10 + soldiers * 15 + gold * 50 + manna * 2
}

function holds(ctx: Context, mission: MissionState, c: Condition): boolean {
  const { state } = ctx
  switch (c.kind) {
    case 'tick-at-least': return state.tick >= c.tick
    case 'goods-produced': return (state.ledger[c.player]?.produced[c.good] ?? 0) >= c.amount
    case 'goods-at-least': {
      let n = 0
      for (const s of state.stacks.values()) if (s.owner === c.player && s.good === c.good && (n += s.amount) >= c.amount) return true
      for (const s of state.settlers.values()) if (s.owner === c.player && s.cargo === c.good && ++n >= c.amount) return true
      return n >= c.amount
    }
    case 'buildings-at-least': {
      let n = 0
      for (const b of state.buildings.values()) {
        if (b.owner === c.player && b.type === c.building && b.phase === 'active' && ++n >= c.count) return true
      }
      return n >= c.count
    }
    case 'population-at-least': {
      let n = 0
      for (const s of state.settlers.values()) {
        if (s.owner === c.player && ++n >= c.count) return true
      }
      return n >= c.count
    }
    case 'surveyed': return state.players[c.player - 1]!.signs.some(s => s.good === c.good && s.amount > 0 && s.until > state.tick)
    case 'thief-near': {
      for (const s of state.settlers.values()) {
        if (s.owner === c.player && s.thief && !s.aboard && !s.inside && distance(s, c) <= c.radius) return true
      }
      return false
    }
    case 'geologists-at-least': {
      let n = 0
      for (const s of state.settlers.values()) {
        if (s.owner === c.player && s.profession === 'geologist' && ++n >= c.count) return true
      }
      return n >= c.count
    }
    case 'guarded-forts': {
      let forts: Set<number> | null = null
      for (const unit of state.settlers.values()) {
        if (unit.owner !== c.player || !unit.inside || unit.soldier?.garrison !== unit.inside) continue
        const fort = state.buildings.get(unit.inside)
        if (fort?.owner === c.player && fort.phase === 'active' && ctx.building.get(fort.type)?.military) {
          if (c.count <= 1) return true
          forts ??= new Set()
          forts.add(fort.id)
          if (forts.size >= c.count) return true
        }
      }
      return (forts?.size ?? 0) >= c.count
    }
    case 'recruits-at-least': {
      // Enlistment records the weapon only after its bearer reaches the
      // barracks. Starting soldiers, deliveries and pending jobs do not count.
      const equipped = state.ledger[c.player]!.equipped
      const weapons = soldierWeaponsFor(ctx.rules)
      let n = 0
      for (let i = 0; i < weapons.length; i++) n += equipped[weapons[i]!] ?? 0
      return n >= c.count
    }
    case 'territory-at-least': {
      const owner = state.map.owner, len = owner.length, target = c.tiles, player = c.player
      let n = 0
      for (let i = 0; i < len; i++) {
        if (owner[i] === player && ++n >= target) return true
      }
      return n >= target
    }
    case 'tile-owned': return state.map.owner[c.y * state.map.width + c.x] === c.player
    case 'manna-at-least': {
      const religion = state.players[c.player - 1]?.religion
      return Math.max(religion?.manna ?? 0, religion?.produced ?? 0) >= c.amount
    }
    case 'score-lead-at-tick': {
      if (state.tick < c.tick) return false
      const alive = state.players.filter(p => !holds(ctx, mission, { kind: 'player-defeated', player: p.id }))
      const pool = alive.length > 0 ? alive : state.players
      // Aggregate allied/team score totals so 2v2 / team Timed Score matches award the winning team cleanly (R11).
      const teamTotals = new Map<number, number>()
      for (const p of pool) {
        let total = 0
        for (const other of pool) {
          if (other.id === p.id || !hostile(state, p.id, other.id)) total += computePlayerScore(state, other.id)
        }
        teamTotals.set(p.id, total)
      }
      let bestScore = -1
      for (const v of teamTotals.values()) if (v > bestScore) bestScore = v
      return (teamTotals.get(c.player) ?? -1) === bestScore && bestScore >= 0
    }
    case 'player-defeated': {
      for (const b of state.buildings.values()) {
        if (b.owner === c.player && b.phase === 'active' && ctx.building.get(b.type)?.military) return false
      }
      return true
    }
    case 'trigger-fired': return mission.fired.includes(c.trigger)
    case 'objective-complete': return mission.objectives[c.objective] === 'complete'
    case 'all': return c.of.every(child => holds(ctx, mission, child))
    case 'any': return c.of.some(child => holds(ctx, mission, child))
    case 'not': return !holds(ctx, mission, c.of)
  }
}

function perform(ctx: Context, mission: MissionState, a: Action): void {
  const { state } = ctx
  const event = (player: number, type: string, text: string): void => { state.events.push({ tick: state.tick, player, type, text }); if (state.events.length > 256) state.events.splice(0, state.events.length - 256) }
  switch (a.kind) {
    case 'message': event(a.player, 'mission', a.text); break
    case 'complete-objective': case 'fail-objective': {
      if (mission.objectives[a.objective] !== 'open') break
      mission.objectives[a.objective] = a.kind === 'complete-objective' ? 'complete' : 'failed'
      const o = mission.definition.objectives.find(o => o.id === a.objective)!
      event(o.player, 'objective', `${a.kind === 'complete-objective' ? 'Objective complete' : 'Objective failed'}: ${o.text}`)
      break
    }
    case 'reveal': { const p = state.players[a.player - 1]!; for (const t of area(state.map, a, a.radius)) { if (!p.explored[t]) recordObservation(ctx, p, t); p.explored[t] = 1; changed(ctx, t) } break }
    case 'victory': case 'defeat':
      if (mission.outcome[a.player] === 'playing') { mission.outcome[a.player] = a.kind === 'victory' ? 'won' : 'lost'; event(a.player, 'outcome', a.kind === 'victory' ? 'Victory. The mission is won.' : 'Defeat. The mission is lost.') }
      break
  }
}

/** Evaluates triggers in order on the mission cadence. Each trigger fires once unless it repeats. */
export function advanceMission(ctx: Context): void {
  const mission = ctx.state.mission
  if (!mission || ctx.state.tick % MISSION_LIMITS.interval !== 0) return
  let fired = mission.fired.length ? new Set(mission.fired) : null
  for (let i = 0; i < mission.definition.triggers.length; i++) {
    const t = mission.definition.triggers[i]!
    if (!t.repeat && fired?.has(t.id)) continue
    if (!holds(ctx, mission, t.when)) continue
    if (!fired?.has(t.id)) {
      fired ??= new Set()
      fired.add(t.id)
      mission.fired.push(t.id)
    }
    for (let j = 0; j < t.then.length; j++) perform(ctx, mission, t.then[j]!)
  }
}

export interface OriginalVictory {
  killPlayers: { enabled: boolean, players: boolean[] }
  destroyBuildings: { enabled: boolean, targets: { player: number, building: number }[] }
  conquerPositions: { enabled: boolean, positions: { enabled: boolean, x: number, y: number }[] }
  survive: { enabled: boolean, durations: number[] }
  produceGoods: { enabled: boolean, goals: { amount: number, good: number }[] }
}

/**
 * Translates decoded original victory records for one player. Only records whose
 * meaning is supported become objectives; the rest are reported. The record
 * semantics follow the reference remake reader and remain unverified (S3-006).
 */
export function missionFromVictory(victory: OriginalVictory, player: number, numbering: Map<number, number>, goodNames: (code: number) => string | null): { definition: MissionDefinition, unsupported: string[] } {
  const objectives: Objective[] = [], triggers: Trigger[] = [], unsupported: string[] = []
  if (victory.killPlayers.enabled) {
    victory.killPlayers.players.forEach((target, original) => {
      if (!target) return
      const n = numbering.get(original)
      if (!n) { unsupported.push(`defeat original player ${original}, who is not in this session`); return }
      objectives.push({ id: `defeat-${n}`, player, text: `Defeat player ${n}` })
      triggers.push({ id: `defeat-${n}`, when: { kind: 'player-defeated', player: n }, then: [{ kind: 'complete-objective', objective: `defeat-${n}` }] })
    })
  }
  if (victory.conquerPositions.enabled) {
    victory.conquerPositions.positions.forEach((p, i) => {
      if (!p.enabled) return
      objectives.push({ id: `conquer-${i}`, player, text: `Take the position at ${p.x}, ${p.y}` })
      triggers.push({ id: `conquer-${i}`, when: { kind: 'tile-owned', player, x: p.x, y: p.y }, then: [{ kind: 'complete-objective', objective: `conquer-${i}` }] })
    })
  }
  if (victory.produceGoods.enabled) {
    victory.produceGoods.goals.forEach((g, i) => {
      if (g.amount === 0) return // unused slot in the original three-entry record
      const good = goodNames(g.good)
      if (!good || g.amount < 1) { unsupported.push(`produce goods goal ${i} uses good ${g.good}`); return }
      objectives.push({ id: `produce-${i}`, player, text: `Produce ${good} × ${g.amount}` })
      triggers.push({ id: `produce-${i}`, when: { kind: 'goods-produced', player, good, amount: g.amount }, then: [{ kind: 'complete-objective', objective: `produce-${i}` }] })
    })
  }
  if (victory.destroyBuildings.enabled) unsupported.push('destroy-buildings goals need decoded building identities (S3-006)')
  if (victory.survive.enabled) unsupported.push('survive goals have unverified duration units (S3-006)')
  if (objectives.length) triggers.push({ id: 'victory', when: { kind: 'all', of: objectives.map(o => ({ kind: 'objective-complete' as const, objective: o.id })) }, then: [{ kind: 'victory', player }] })
  return { definition: { id: 'original-victory', version: 1, objectives, triggers }, unsupported }
}

export const missionOf = (state: State): MissionState | null => state.mission
