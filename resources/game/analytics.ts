import type { Session } from './engine'
import type { Building } from './engine/state'
import { combatStrengthBonusFor } from './engine/hardcore'
import { strength } from './engine/military'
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
  const width = state.map.width
  let ownTile = -1
  let foreignTile = ownerArr.length > 0 && ownerArr[0] !== player ? 0 : -1
  if (foreignTile < 0 && ownerArr.length > 1 && ownerArr[ownerArr.length - 1] !== player) foreignTile = ownerArr.length - 1
  for (const b of state.buildings.values()) {
    const bt = b.y * width + b.x
    const bo = ownerArr[bt]
    if (ownTile < 0 && bo === player) ownTile = bt
    else if (foreignTile < 0 && bo !== player) foreignTile = bt
    if (ownTile >= 0 && foreignTile >= 0) break
  }
  if (ownTile < 0 || foreignTile < 0) {
    for (let i = 0; i < ownerArr.length; i++) {
      if (ownTile < 0 && ownerArr[i] === player) ownTile = i
      else if (foreignTile < 0 && ownerArr[i] !== player) foreignTile = i
      if (ownTile >= 0 && foreignTile >= 0) break
    }
  }
  const priestRaw = combatStrengthBonusFor(context, player)
  let homeRaw: number
  let foreignRaw: number
  if (foreignTile >= 0) {
    foreignRaw = strength(context, player, foreignTile)
    homeRaw = ownTile >= 0
      ? (wealth ? Math.max(foreignRaw - priestRaw, wealth.ownGround) + priestRaw : foreignRaw)
      : (wealth?.ownGround ?? 1000)
  }
  else {
    homeRaw = ownTile >= 0 ? strength(context, player, ownTile) : (wealth?.ownGround ?? 1000)
    foreignRaw = homeRaw
  }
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
  const buildingRecord = context.buildingRecord
  const hasRule = (type: string) => {
    const r = buildingRecord[type]
    return !!r && (!r.civilizations || r.civilizations.includes(civ))
  }

  // Single pass over buildings: count total & active per chain type and capture
  // the first active non-suspended bottleneck per chain.
  let woodTotal = 0, woodActive = 0
  let sawTotal = 0, sawActive = 0
  let toolsmithTotal = 0, toolsmithActive = 0
  let smelterTotal = 0
  let weaponsmithTotal = 0, weaponsmithActive = 0
  let barracksTotal = 0, barracksActive = 0
  let farmTotal = 0, millTotal = 0, bakeryTotal = 0
  let goldSmelterTotal = 0, templeTotal = 0

  let stalledTimber: Building | undefined
  let stalledTool: Building | undefined
  let stalledWeapons: Building | undefined
  let stalledFood: Building | undefined
  let stalledGold: Building | undefined

  for (const b of state.buildings.values()) {
    if (b.owner !== player) continue
    const active = b.phase === 'active'
    const type = b.type
    if (type === 'woodcutter') { woodTotal++; if (active) woodActive++ }
    else if (type === 'sawmill') { sawTotal++; if (active) sawActive++ }
    else if (type === 'toolsmith') { toolsmithTotal++; if (active) toolsmithActive++ }
    else if (type === 'iron-smelter') smelterTotal++
    else if (type === 'weaponsmith') { weaponsmithTotal++; if (active) weaponsmithActive++ }
    else if (type === 'barracks') { barracksTotal++; if (active) barracksActive++ }
    else if (type === 'grain-farm') farmTotal++
    else if (type === 'windmill') millTotal++
    else if (type === 'bakery') bakeryTotal++
    else if (type === 'gold-smelter') goldSmelterTotal++
    else if (type === 'small-temple') templeTotal++

    if (!b.suspended && b.shortage) {
      if (!stalledTool && b.shortage.startsWith('tool:')) stalledTool = b
      if (active) {
        if (!stalledTimber && (type === 'woodcutter' || type === 'sawmill' || type === 'forester')) stalledTimber = b
        else if (!stalledWeapons && (type === 'iron-mine' || type === 'coal-mine' || type === 'iron-smelter' || type === 'weaponsmith' || type === 'barracks')) stalledWeapons = b
        else if (!stalledFood && (type === 'grain-farm' || type === 'windmill' || type === 'bakery' || type === 'waterworks' || type === 'fishery')) stalledFood = b
        else if (!stalledGold && (type === 'gold-mine' || type === 'gold-smelter' || type === 'small-temple' || type === 'big-temple')) stalledGold = b
      }
    }
  }

  // Targeted single-pass stock count for only the 8 goods referenced by the 5 chains
  // plus any stalled tool's free stock (matches statistics(session, player) exactly
  // without allocating full stock/occupations/goals records).
  const neededTool = stalledTool ? stalledTool.shortage!.slice(5) : ''
  let planks = 0, weapons = 0, bread = 0, meat = 0, fish = 0, gold = 0, freeNeededTool = 0
  const addGood = (g: string, n: number) => {
    if (g === 'plank') planks += n
    else if (g === 'sword' || g === 'spear' || g === 'bow') weapons += n
    else if (g === 'bread') bread += n
    else if (g === 'meat') meat += n
    else if (g === 'fish') fish += n
    else if (g === 'gold') gold += n
  }
  for (const st of state.stacks.values()) {
    if (st.owner !== player || !st.amount) continue
    addGood(st.good, st.amount)
    if (neededTool && st.good === neededTool && (st.role === 'ground' || st.role === 'output' || st.role === 'storage')) {
      freeNeededTool += st.amount - st.reservedOut
    }
  }
  for (const s of state.settlers.values()) {
    if (s.owner === player && s.cargo) addGood(s.cargo, 1)
  }
  if (state.ships?.length) {
    for (let i = 0; i < state.ships.length; i++) {
      const cargo = state.ships[i]!.cargo
      for (let j = 0; j < cargo.length; j++) {
        const item = cargo[j]!
        if (item.owner === player) addGood(item.good, 1)
      }
    }
  }
  if (state.donkeys?.length) {
    for (let i = 0; i < state.donkeys.length; i++) {
      const d = state.donkeys[i]!
      if (d.cargo && (d.cargoOwner ?? d.owner) === player) addGood(d.cargo, 1)
    }
  }

  const chains: SupplyChainDiagnosis[] = []

  // 1. Timber & Planks
  {
    if (!woodTotal) {
      chains.push({ id: 'timber', title: 'Timber & Planks', status: 'missing', summary: 'No woodcutter yet. Logs are needed for planks.', action: { kind: 'build', building: 'woodcutter', label: 'Build Woodcutter' } })
    }
    else if (!sawTotal) {
      chains.push({ id: 'timber', title: 'Timber & Planks', status: 'missing', summary: 'Woodcutters are felling logs, but no sawmill converts them.', action: { kind: 'build', building: 'sawmill', label: 'Build Sawmill' } })
    }
    else if (stalledTimber) {
      chains.push({
        id: 'timber',
        title: 'Timber & Planks',
        status: 'attention',
        summary: `${buildingRecord[stalledTimber.type]?.name ?? stalledTimber.type}: ${stalledTimber.shortage?.replace(/^tool:/, 'needs ') ?? 'stalled'}.`,
        action: stalledTimber.shortage?.startsWith('tool:')
          ? { kind: 'craft', good: stalledTimber.shortage.slice(5), label: `Order ${stalledTimber.shortage.slice(5)}` }
          : { kind: 'locate', buildingId: stalledTimber.id, label: 'Locate' },
      })
    }
    else {
      chains.push({ id: 'timber', title: 'Timber & Planks', status: 'healthy', summary: `${woodActive} woodcutter, ${sawActive} sawmill (${planks} planks).`, action: null })
    }
  }

  // 2. Tools & Smiths
  {
    if (stalledTool) {
      const haveTool = freeNeededTool > 0
      chains.push({
        id: 'tools',
        title: 'Tools & Craftsmen',
        status: 'attention',
        summary: `${buildingRecord[stalledTool.type]?.name ?? stalledTool.type} needs a ${neededTool}${haveTool ? ' (carrier en route)' : ''}.`,
        action: !toolsmithTotal && hasRule('toolsmith')
          ? { kind: 'build', building: 'toolsmith', label: 'Build Toolsmith' }
          : { kind: 'craft', good: neededTool, label: `Order ${neededTool}` },
      })
    }
    else if (!toolsmithTotal && hasRule('toolsmith')) {
      chains.push({ id: 'tools', title: 'Tools & Craftsmen', status: 'missing', summary: 'No toolsmith yet. Build one before starting tools run out.', action: { kind: 'build', building: 'toolsmith', label: 'Build Toolsmith' } })
    }
    else {
      chains.push({ id: 'tools', title: 'Tools & Craftsmen', status: 'healthy', summary: `${toolsmithActive} toolsmith active. All workplaces have tools.`, action: null })
    }
  }

  // 3. Iron & Weapons
  {
    if (!smelterTotal && hasRule('iron-smelter')) {
      chains.push({ id: 'weapons', title: 'Iron & Army', status: 'missing', summary: 'No iron smelter yet. Iron bars fuel both tools and weapons.', action: { kind: 'build', building: 'iron-smelter', label: 'Build Iron Smelter' } })
    }
    else if (!weaponsmithTotal && hasRule('weaponsmith')) {
      chains.push({ id: 'weapons', title: 'Iron & Army', status: 'missing', summary: 'No weaponsmith yet to forge swords, spears, and bows.', action: { kind: 'build', building: 'weaponsmith', label: 'Build Weaponsmith' } })
    }
    else if (!barracksTotal && hasRule('barracks')) {
      chains.push({ id: 'weapons', title: 'Iron & Army', status: 'missing', summary: 'No barracks yet to recruit trained soldiers.', action: { kind: 'build', building: 'barracks', label: 'Build Barracks' } })
    }
    else if (stalledWeapons) {
      chains.push({
        id: 'weapons',
        title: 'Iron & Army',
        status: 'attention',
        summary: `${buildingRecord[stalledWeapons.type]?.name ?? stalledWeapons.type}: ${stalledWeapons.shortage?.replace(/^tool:/, 'needs ') ?? 'waiting for ore/coal'}.`,
        action: { kind: 'locate', buildingId: stalledWeapons.id, label: 'Locate' },
      })
    }
    else {
      chains.push({ id: 'weapons', title: 'Iron & Army', status: 'healthy', summary: `${weaponsmithActive} smith, ${barracksActive} barracks (${weapons} weapons ready).`, action: null })
    }
  }

  // 4. Food & Mines
  {
    const foodTotal = bread + meat + fish
    if (!farmTotal && foodTotal < 12 && hasRule('grain-farm')) {
      chains.push({ id: 'food', title: 'Bread & Food', status: 'missing', summary: `Food stock is low (${foodTotal}). Miners need steady bread, meat, or fish.`, action: { kind: 'build', building: 'grain-farm', label: 'Build Grain Farm' } })
    }
    else if (farmTotal && !millTotal && hasRule('windmill')) {
      chains.push({ id: 'food', title: 'Bread & Food', status: 'missing', summary: 'Grain farm built; add a windmill to grind flour.', action: { kind: 'build', building: 'windmill', label: 'Build Windmill' } })
    }
    else if (millTotal && !bakeryTotal && hasRule('bakery')) {
      chains.push({ id: 'food', title: 'Bread & Food', status: 'missing', summary: 'Windmill grinding flour; add a bakery for bread.', action: { kind: 'build', building: 'bakery', label: 'Build Bakery' } })
    }
    else if (stalledFood) {
      chains.push({ id: 'food', title: 'Bread & Food', status: 'attention', summary: `${buildingRecord[stalledFood.type]?.name ?? stalledFood.type}: ${stalledFood.shortage ?? 'stalled'}.`, action: { kind: 'locate', buildingId: stalledFood.id, label: 'Locate' } })
    }
    else {
      chains.push({ id: 'food', title: 'Bread & Food', status: 'healthy', summary: `${foodTotal} rations available (bread ${bread}, meat ${meat}, fish ${fish}).`, action: null })
    }
  }

  // 5. Gold & Temple Faith
  {
    const offering = rules.religion?.offerings?.[civ] ?? rules.religion?.offering ?? 'wine'
    if (!goldSmelterTotal && hasRule('gold-smelter')) {
      chains.push({ id: 'gold', title: 'Gold & Faith', status: 'missing', summary: 'Smelt gold bars to raise fighting power (Kampfkraft) above 100%.', action: { kind: 'build', building: 'gold-smelter', label: 'Build Gold Smelter' } })
    }
    else if (!templeTotal && hasRule('small-temple')) {
      chains.push({ id: 'gold', title: 'Gold & Faith', status: 'missing', summary: `Build a small temple to offer ${offering} for manna & promotions.`, action: { kind: 'build', building: 'small-temple', label: 'Build Temple' } })
    }
    else if (stalledGold) {
      chains.push({ id: 'gold', title: 'Gold & Faith', status: 'attention', summary: `${buildingRecord[stalledGold.type]?.name ?? stalledGold.type}: ${stalledGold.shortage ?? 'waiting'}.`, action: { kind: 'locate', buildingId: stalledGold.id, label: 'Locate' } })
    }
    else {
      chains.push({ id: 'gold', title: 'Gold & Faith', status: 'healthy', summary: `${gold} gold bars · ${state.players[player - 1]?.religion?.manna ?? 0} manna stored.`, action: null })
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
  const ledger = session.state.ledger[player]
  if (!ledger) return []
  const produced = ledger.produced
  const consumed = ledger.consumed
  const rows: EconomyRateRow[] = []
  for (let i = 0; i < KEY_RATE_GOODS.length; i++) {
    const good = KEY_RATE_GOODS[i]!
    const prod = produced[good] ?? 0
    const cons = consumed[good] ?? 0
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
