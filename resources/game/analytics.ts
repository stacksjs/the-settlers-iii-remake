import type { Session } from './engine'
import { combatStrengthBonusFor } from './engine/hardcore'
import { strength } from './engine/military'
import { statistics } from './engine/statistics'
import { computeSettlementScore } from './highscore'

export interface FightingPower {
  homePercent: number
  foreignPercent: number
  basePercent: number
  goldBonusPercent: number
  homeGroundBonusPercent: number
  priestBonusPercent: number
  goldAvailable: number
  gemsAvailable: number
  gemWealthActive: boolean
  good: string
  nextMilestoneGold: number | null
  formula: string
}

export type ChainAction =
  | { kind: 'build', building: string, label: string }
  | { kind: 'locate', buildingId: number, label: string }
  | { kind: 'craft', good: string, label: string }

export interface SupplyChainDiagnosis {
  id: string
  title: string
  status: 'healthy' | 'attention' | 'missing'
  summary: string
  action: ChainAction | null
}

export interface TimelineSample {
  seconds: number
  population: number
  buildings: number
  soldiers: number
  territory: number
  gold: number
  score: number
}

/**
 * Real Settlers III Fighting Power (Kampfkraft) derived directly from the
 * engine's `strength()` wealth curve so the HUD always matches live combat math.
 */
export function computeFightingPower(session: Session, player: number): FightingPower {
  const { state, rules, context } = session
  const wealth = rules.military?.wealth
  const good = wealth?.good ?? 'gold'
  const civ = state.players[player - 1]?.civilization
  const gemWealthActive = !!state.combatRules?.gemWealth && civ === 'egyptian'
  let goldAvailable = 0
  let gemsAvailable = 0
  for (const st of state.stacks.values()) {
    if (st.owner !== player || st.role === 'input' || st.role === 'construction') continue
    if (st.good === good) goldAvailable += st.amount - st.reservedOut
    else if (st.good === 'gems') gemsAvailable += st.amount - st.reservedOut
  }
  const ownerArr = state.map.owner
  let ownTile = -1
  let foreignTile = -1
  for (let i = 0; i < ownerArr.length; i++) {
    if (ownTile < 0 && ownerArr[i] === player) ownTile = i
    else if (foreignTile < 0 && ownerArr[i] !== player) foreignTile = i
    if (ownTile >= 0 && foreignTile >= 0) break
  }
  const homeRaw = ownTile >= 0 ? strength(context, player, ownTile) : (wealth?.ownGround ?? 1000)
  const foreignRaw = foreignTile >= 0 ? strength(context, player, foreignTile) : homeRaw
  const priestRaw = combatStrengthBonusFor(context, player)
  const homePercent = Math.round(homeRaw / 10)
  const foreignPercent = Math.round(foreignRaw / 10)
  const basePercent = Math.round((wealth?.ownGround ?? 1000) / 10)
  const priestBonusPercent = Math.round(priestRaw / 10)
  const goldBonusPercent = Math.max(0, homePercent - basePercent - priestBonusPercent)
  const homeGroundBonusPercent = Math.max(0, homePercent - foreignPercent)
  const nextMilestoneGold = wealth && foreignPercent < 150 ? Math.max(1, goldAvailable + 4) : null
  const parts = [`Base ${basePercent}%`, `Gold +${goldBonusPercent}%`]
  if (gemWealthActive && gemsAvailable > 0) parts.push(`Gems ${gemsAvailable} (1.5×)`)
  if (homeGroundBonusPercent > 0) parts.push(`Home +${homeGroundBonusPercent}%`)
  if (priestBonusPercent !== 0) parts.push(`Blessing ${priestBonusPercent > 0 ? '+' : ''}${priestBonusPercent}%`)
  const formula = `${parts.join(' · ')} = ${homePercent}% home / ${foreignPercent}% attack`
  return {
    homePercent,
    foreignPercent,
    basePercent,
    goldBonusPercent,
    homeGroundBonusPercent,
    priestBonusPercent,
    goldAvailable,
    gemsAvailable,
    gemWealthActive,
    good,
    nextMilestoneGold,
    formula,
  }
}

/**
 * Inspects core production chains directly against live buildings, stacks, and
 * shortages to surface the exact bottleneck and a one-click remedy.
 */
export function diagnoseSupplyChains(session: Session, player: number): SupplyChainDiagnosis[] {
  const { state, rules, context } = session
  const civ = state.players[player - 1]?.civilization ?? 'roman'
  const own = [...state.buildings.values()].filter(b => b.owner === player)
  const byType = (type: string) => own.filter(b => b.type === type)
  const activeOf = (type: string) => own.filter(b => b.type === type && b.phase === 'active')
  const stalledOf = (types: string[]) => own.find(b => types.includes(b.type) && b.phase === 'active' && !b.suspended && !!b.shortage)
  const hasRule = (type: string) => {
    const r = context.building.get(type)
    return !!r && (!r.civilizations || r.civilizations.includes(civ))
  }
  const stats = statistics(session, player)

  const chains: SupplyChainDiagnosis[] = []

  // 1. Timber & Planks
  {
    const woods = byType('woodcutter')
    const saws = byType('sawmill')
    const stalled = stalledOf(['woodcutter', 'sawmill', 'forester'])
    if (!woods.length) {
      chains.push({ id: 'timber', title: 'Timber & Planks', status: 'missing', summary: 'No woodcutter yet. Logs are needed for planks.', action: { kind: 'build', building: 'woodcutter', label: 'Build Woodcutter' } })
    }
    else if (!saws.length) {
      chains.push({ id: 'timber', title: 'Timber & Planks', status: 'missing', summary: 'Woodcutters are felling logs, but no sawmill converts them.', action: { kind: 'build', building: 'sawmill', label: 'Build Sawmill' } })
    }
    else if (stalled) {
      chains.push({
        id: 'timber',
        title: 'Timber & Planks',
        status: 'attention',
        summary: `${context.building.get(stalled.type)?.name ?? stalled.type}: ${stalled.shortage?.replace(/^tool:/, 'needs ') ?? 'stalled'}.`,
        action: stalled.shortage?.startsWith('tool:')
          ? { kind: 'craft', good: stalled.shortage.slice(5), label: `Order ${stalled.shortage.slice(5)}` }
          : { kind: 'locate', buildingId: stalled.id, label: 'Locate' },
      })
    }
    else {
      chains.push({ id: 'timber', title: 'Timber & Planks', status: 'healthy', summary: `${activeOf('woodcutter').length} woodcutter, ${activeOf('sawmill').length} sawmill (${stats.total.plank ?? 0} planks).`, action: null })
    }
  }

  // 2. Tools & Smiths
  {
    const shops = byType('toolsmith')
    const stalled = own.find(b => !b.suspended && b.shortage?.startsWith('tool:'))
    if (stalled) {
      const tool = stalled.shortage!.slice(5)
      const haveTool = (stats.free[tool] ?? 0) > 0
      chains.push({
        id: 'tools',
        title: 'Tools & Craftsmen',
        status: 'attention',
        summary: `${context.building.get(stalled.type)?.name ?? stalled.type} needs a ${tool}${haveTool ? ' (carrier en route)' : ''}.`,
        action: !shops.length && hasRule('toolsmith')
          ? { kind: 'build', building: 'toolsmith', label: 'Build Toolsmith' }
          : { kind: 'craft', good: tool, label: `Order ${tool}` },
      })
    }
    else if (!shops.length && hasRule('toolsmith')) {
      chains.push({ id: 'tools', title: 'Tools & Craftsmen', status: 'missing', summary: 'No toolsmith yet. Build one before starting tools run out.', action: { kind: 'build', building: 'toolsmith', label: 'Build Toolsmith' } })
    }
    else {
      chains.push({ id: 'tools', title: 'Tools & Craftsmen', status: 'healthy', summary: `${activeOf('toolsmith').length} toolsmith active. All workplaces have tools.`, action: null })
    }
  }

  // 3. Iron & Weapons
  {
    const smelter = byType('iron-smelter')
    const smith = byType('weaponsmith')
    const barracks = byType('barracks')
    const stalled = stalledOf(['iron-mine', 'coal-mine', 'iron-smelter', 'weaponsmith', 'barracks'])
    if (!smelter.length && hasRule('iron-smelter')) {
      chains.push({ id: 'weapons', title: 'Iron & Army', status: 'missing', summary: 'No iron smelter yet. Iron bars fuel both tools and weapons.', action: { kind: 'build', building: 'iron-smelter', label: 'Build Iron Smelter' } })
    }
    else if (!smith.length && hasRule('weaponsmith')) {
      chains.push({ id: 'weapons', title: 'Iron & Army', status: 'missing', summary: 'No weaponsmith yet to forge swords, spears, and bows.', action: { kind: 'build', building: 'weaponsmith', label: 'Build Weaponsmith' } })
    }
    else if (!barracks.length && hasRule('barracks')) {
      chains.push({ id: 'weapons', title: 'Iron & Army', status: 'missing', summary: 'No barracks yet to recruit trained soldiers.', action: { kind: 'build', building: 'barracks', label: 'Build Barracks' } })
    }
    else if (stalled) {
      chains.push({
        id: 'weapons',
        title: 'Iron & Army',
        status: 'attention',
        summary: `${context.building.get(stalled.type)?.name ?? stalled.type}: ${stalled.shortage?.replace(/^tool:/, 'needs ') ?? 'waiting for ore/coal'}.`,
        action: { kind: 'locate', buildingId: stalled.id, label: 'Locate' },
      })
    }
    else {
      const weapons = (stats.total.sword ?? 0) + (stats.total.spear ?? 0) + (stats.total.bow ?? 0)
      chains.push({ id: 'weapons', title: 'Iron & Army', status: 'healthy', summary: `${activeOf('weaponsmith').length} smith, ${activeOf('barracks').length} barracks (${weapons} weapons ready).`, action: null })
    }
  }

  // 4. Food & Mines
  {
    const farm = byType('grain-farm')
    const mill = byType('windmill')
    const bakery = byType('bakery')
    const foodTotal = (stats.total.bread ?? 0) + (stats.total.meat ?? 0) + (stats.total.fish ?? 0)
    const stalled = stalledOf(['grain-farm', 'windmill', 'bakery', 'waterworks', 'fishery'])
    if (!farm.length && foodTotal < 12 && hasRule('grain-farm')) {
      chains.push({ id: 'food', title: 'Bread & Food', status: 'missing', summary: `Food stock is low (${foodTotal}). Miners need steady bread, meat, or fish.`, action: { kind: 'build', building: 'grain-farm', label: 'Build Grain Farm' } })
    }
    else if (farm.length && !mill.length && hasRule('windmill')) {
      chains.push({ id: 'food', title: 'Bread & Food', status: 'missing', summary: 'Grain farm built; add a windmill to grind flour.', action: { kind: 'build', building: 'windmill', label: 'Build Windmill' } })
    }
    else if (mill.length && !bakery.length && hasRule('bakery')) {
      chains.push({ id: 'food', title: 'Bread & Food', status: 'missing', summary: 'Windmill grinding flour; add a bakery for bread.', action: { kind: 'build', building: 'bakery', label: 'Build Bakery' } })
    }
    else if (stalled) {
      chains.push({ id: 'food', title: 'Bread & Food', status: 'attention', summary: `${context.building.get(stalled.type)?.name ?? stalled.type}: ${stalled.shortage ?? 'stalled'}.`, action: { kind: 'locate', buildingId: stalled.id, label: 'Locate' } })
    }
    else {
      chains.push({ id: 'food', title: 'Bread & Food', status: 'healthy', summary: `${foodTotal} rations available (bread ${stats.total.bread ?? 0}, meat ${stats.total.meat ?? 0}, fish ${stats.total.fish ?? 0}).`, action: null })
    }
  }

  // 5. Gold & Temple Faith
  {
    const offering = rules.religion?.offerings?.[civ] ?? rules.religion?.offering ?? 'wine'
    const temple = byType('small-temple')
    const goldSmelter = byType('gold-smelter')
    const stalled = stalledOf(['gold-mine', 'gold-smelter', 'small-temple', 'big-temple'])
    if (!goldSmelter.length && hasRule('gold-smelter')) {
      chains.push({ id: 'gold', title: 'Gold & Faith', status: 'missing', summary: 'Smelt gold bars to raise fighting power (Kampfkraft) above 100%.', action: { kind: 'build', building: 'gold-smelter', label: 'Build Gold Smelter' } })
    }
    else if (!temple.length && hasRule('small-temple')) {
      chains.push({ id: 'gold', title: 'Gold & Faith', status: 'missing', summary: `Build a small temple to offer ${offering} for manna & promotions.`, action: { kind: 'build', building: 'small-temple', label: 'Build Temple' } })
    }
    else if (stalled) {
      chains.push({ id: 'gold', title: 'Gold & Faith', status: 'attention', summary: `${context.building.get(stalled.type)?.name ?? stalled.type}: ${stalled.shortage ?? 'waiting'}.`, action: { kind: 'locate', buildingId: stalled.id, label: 'Locate' } })
    }
    else {
      chains.push({ id: 'gold', title: 'Gold & Faith', status: 'healthy', summary: `${stats.total.gold ?? 0} gold bars · ${state.players[player - 1]?.religion?.manna ?? 0} manna stored.`, action: null })
    }
  }

  return chains
}

/**
 * Bounded per-session economy timeline for live & post-game SVG line graphs.
 */
export class EconomyTimeline {
  private samples: TimelineSample[] = []
  private lastBucket = -1
  private readonly intervalSeconds: number
  private readonly maxSamples: number

  constructor(intervalSeconds = 15, maxSamples = 60) {
    this.intervalSeconds = intervalSeconds
    this.maxSamples = maxSamples
  }

  reset(): void {
    this.samples = []
    this.lastBucket = -1
  }

  record(session: Session, player: number): void {
    const seconds = Math.floor(session.state.tick / Math.max(1, session.rules.tickRate))
    const bucket = Math.floor(seconds / this.intervalSeconds)
    if (bucket === this.lastBucket && this.samples.length > 0) return
    this.lastBucket = bucket
    const breakdown = computeSettlementScore(session, player, false)
    const entry: TimelineSample = {
      seconds,
      population: breakdown.population,
      buildings: breakdown.activeBuildings,
      soldiers: breakdown.soldiers,
      territory: breakdown.ownedTiles,
      gold: breakdown.goldBars,
      score: breakdown.total,
    }
    this.samples.push(entry)
    if (this.samples.length > this.maxSamples) {
      // Compact every second sample when full so full-match trends stay visible.
      const compacted: TimelineSample[] = []
      for (let i = 0; i < this.samples.length; i += 2) compacted.push(this.samples[i]!)
      if (compacted.at(-1) !== entry) compacted.push(entry)
      this.samples = compacted
    }
  }

  list(): TimelineSample[] {
    return this.samples.slice()
  }
}

/** Builds normalized SVG polyline coordinates (`"x,y x,y ..."`) for a metric series. */
export function sparklinePoints(values: readonly number[], width = 180, height = 52, pad = 4): string {
  if (!values.length) return ''
  const max = Math.max(1, ...values)
  const min = Math.min(0, ...values)
  const span = Math.max(1, max - min)
  const innerW = Math.max(1, width - pad * 2)
  const innerH = Math.max(1, height - pad * 2)
  if (values.length === 1) {
    const y = pad + innerH - ((values[0]! - min) / span) * innerH
    return `${pad},${y.toFixed(1)} ${(width - pad).toFixed(1)},${y.toFixed(1)}`
  }
  return values.map((v, i) => {
    const x = pad + (i / (values.length - 1)) * innerW
    const y = pad + innerH - ((v - min) / span) * innerH
    return `${x.toFixed(1)},${y.toFixed(1)}`
  }).join(' ')
}

export interface WorkforceLedger {
  carriersIdle: number
  carriersBusy: number
  diggers: number
  builders: number
  specialists: number
  priests: number
  ranks: [number, number, number]
}

/** Detailed Settlers III workforce & army rank breakdown from live world state. */
export function computeWorkforceLedger(session: Session, player: number): WorkforceLedger {
  const priestProf = session.rules.religion?.priest
  let carriersIdle = 0, carriersBusy = 0, diggers = 0, builders = 0, specialists = 0, priests = 0
  const ranks: [number, number, number] = [0, 0, 0]
  for (const s of session.state.settlers.values()) {
    if (s.owner !== player) continue
    if (s.soldier) {
      const idx = Math.max(0, Math.min(2, (s.soldier.rank ?? 1) - 1)) as 0 | 1 | 2
      ranks[idx]++
    }
    else if (priestProf && s.profession === priestProf) priests++
    else if (s.profession === 'carrier') {
      if (s.action === 'idle' && !s.cargo) carriersIdle++
      else carriersBusy++
    }
    else if (s.profession === 'digger') diggers++
    else if (s.profession === 'builder') builders++
    else if (s.profession === 'pioneer' || s.profession === 'geologist' || s.profession === 'thief') specialists++
  }
  return { carriersIdle, carriersBusy, diggers, builders, specialists, priests, ranks }
}

export interface EconomyRateRow {
  good: string
  netPerMin: number
  producedPerMin: number
  consumedPerMin: number
}

const KEY_RATE_GOODS = ['plank', 'stone', 'log', 'coal', 'iron', 'gold', 'bread', 'fish', 'meat', 'sword', 'bow', 'spear'] as const

/** Computes average per-minute net production rates for core economy goods. */
export function computeEconomyRates(session: Session, player: number): EconomyRateRow[] {
  const minutes = Math.max(1, session.state.tick / (Math.max(1, session.rules.tickRate) * 60))
  const stats = statistics(session, player)
  const rows: EconomyRateRow[] = []
  for (const good of KEY_RATE_GOODS) {
    const prod = stats.produced[good] ?? 0
    const cons = stats.consumed[good] ?? 0
    if (!prod && !cons) continue
    const producedPerMin = Math.round((prod / minutes) * 10) / 10
    const consumedPerMin = Math.round((cons / minutes) * 10) / 10
    const netPerMin = Math.round(((prod - cons) / minutes) * 10) / 10
    rows.push({ good, netPerMin, producedPerMin, consumedPerMin })
  }
  return rows.sort((a, b) => Math.abs(b.netPerMin) - Math.abs(a.netPerMin)).slice(0, 8)
}

export interface GoldParPoint {
  seconds: number
  population: number
  buildings: number
  soldiers: number
  score: number
}

/** Reference Gold-medal progression pacing benchmarks for 5m–30m Settlers III play. */
export const GOLD_PAR_BENCHMARKS: readonly GoldParPoint[] = Object.freeze([
  { seconds: 0, population: 38, buildings: 1, soldiers: 6, score: 500 },
  { seconds: 300, population: 52, buildings: 7, soldiers: 8, score: 2400 },
  { seconds: 600, population: 78, buildings: 14, soldiers: 14, score: 5600 },
  { seconds: 900, population: 110, buildings: 22, soldiers: 24, score: 9800 },
  { seconds: 1200, population: 145, buildings: 30, soldiers: 36, score: 14500 },
  { seconds: 1800, population: 200, buildings: 44, soldiers: 55, score: 22000 },
])

/** Interpolates the Gold-medal par value for a given elapsed match time in seconds. */
export function goldParAt(seconds: number, metric: 'population' | 'buildings' | 'soldiers' | 'score'): number {
  const s = Math.max(0, seconds)
  for (let i = 1; i < GOLD_PAR_BENCHMARKS.length; i++) {
    const prev = GOLD_PAR_BENCHMARKS[i - 1]!
    const next = GOLD_PAR_BENCHMARKS[i]!
    if (s <= next.seconds) {
      const t = (s - prev.seconds) / Math.max(1, next.seconds - prev.seconds)
      return Math.round(prev[metric] + (next[metric] - prev[metric]) * t)
    }
  }
  return GOLD_PAR_BENCHMARKS[GOLD_PAR_BENCHMARKS.length - 1]![metric]
}

/** Generates a dashed SVG polyline of Gold-par benchmark values aligned to the player's live timeline. */
export function goldParSparkline(
  samples: readonly TimelineSample[],
  metric: 'population' | 'buildings' | 'soldiers' | 'score',
  width = 240,
  height = 56,
): string {
  if (samples.length < 2) return ''
  const pad = 4
  const liveMax = Math.max(1, ...samples.map(s => s[metric]))
  const parValues = samples.map(s => goldParAt(s.seconds, metric))
  const maxVal = Math.max(liveMax, ...parValues, 1)
  return parValues.map((v, i) => {
    const x = pad + (i / (parValues.length - 1)) * (width - pad * 2)
    const y = height - pad - (v / maxVal) * (height - pad * 2)
    return `${x.toFixed(1)},${y.toFixed(1)}`
  }).join(' ')
}

/** Picks the single highest-priority actionable supply chain bottleneck for one-click HUD remediation. */
export function topBottleneckFix(chains: readonly SupplyChainDiagnosis[]): SupplyChainDiagnosis | null {
  const urgent = chains.find(c => c.status === 'attention' && c.action !== null)
  if (urgent) return urgent
  return chains.find(c => c.status === 'missing' && c.action !== null) ?? null
}
