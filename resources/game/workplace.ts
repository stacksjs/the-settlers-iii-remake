import type { Session } from '@stacksjs/ts-game-engine/simulation'
import { available, ruleOf, tileOf } from '@stacksjs/ts-game-engine/simulation/context'
import { distance, pointOf } from '@stacksjs/ts-game-engine/simulation/geometry'
import { deliveryReach, slotTile } from '@stacksjs/ts-game-engine/simulation/logistics'
import { CRAFT_QUEUE_LIMIT, type BuildingRule, type Goods, type RulesProfile } from '@stacksjs/ts-game-engine/simulation/rules'
import type { Building, Settler, Stack } from '@stacksjs/ts-game-engine/simulation/state'
import { assignedProfession, constructionQueue, freeForWork } from '@stacksjs/ts-game-engine/simulation/workforce'
import { t, type SupportedLocale } from './i18n'
import { goodName } from './good-icons'

const article = (word: string): string => `${/^[aeiou]/.test(word) ? 'an' : 'a'} ${word}`
export function status(phase: string, shortage: string | null, suspended: boolean, worker: boolean, needsWorker: boolean, locale: SupportedLocale = 'en'): string {
  if (suspended) return t('work.suspended', locale)
  if (shortage?.startsWith('tool:')) {
    const tool = shortage.slice(5)
    const good = locale === 'en' ? article(tool) : t('good.' + tool, locale)
    return t(phase === 'active' ? 'work.tool' : 'work.crewTool', locale, { good })
  }
  if (shortage) {
    const key = 'work.' + shortage
    const label = t(key, locale)
    if (label !== key) return label
    if (phase === 'active') return shortage
  }
  if (phase !== 'active') return t('work.' + phase, locale)
  return t(!needsWorker ? 'work.ready' : worker ? 'work.active' : 'work.wait', locale)
}

const isSmithy = (b: Building): boolean => b.type === 'toolsmith' || b.type === 'weaponsmith'

export function forgePanel(session: Session | null, me: number) {
  const queue = session?.state.players[me - 1]?.settings.urgentTools ?? []
  const orders = queue.map((good, index) => ({ good, index }))
  const shops: { id: number, type: string, active: string, percent: number, status: string }[] = []
  return { orders, shops, limit: CRAFT_QUEUE_LIMIT, editable: !!session?.rules.craftRotation }
}

/** A carrier fetching a tool is shown under training until the profession changes.
 * The remaining carriers are partitioned by activity, independent of the reserve. */
export function workforcePanel(session: Session | null, me: number) {
  if (!session?.rules.carrierReserve) return null
  const { context, state } = session
  const player = state.players[me - 1]!
  let total = 0, remaining = 0
  let idle = 0, delivering = 0, aboard = 0, training = 0, other = 0
  const crews = { builder: { assigned: 0, free: 0 }, digger: { assigned: 0, free: 0 } }
  for (const s of state.settlers.values()) {
    if (s.owner !== me) continue
    total++
    const role = assignedProfession(context, s)
    if (role === 'carrier') remaining++
    if (role === 'builder' || role === 'digger') {
      if (freeForWork(s)) crews[role].free++
      else crews[role].assigned++
    }
    if (s.profession !== 'carrier') continue
    if (role !== 'carrier') training++
    else if (s.aboard) aboard++
    else if (s.program?.kind === 'deliver') delivering++
    else if (freeForWork(s)) idle++
    else other++
  }
  const minimum = Math.ceil(total * player.settings.carrierRatio / 100)
  const ratio = total ? Math.floor((remaining - 1) * 100 / total) : 0
  const releaseRatio = remaining <= minimum && ratio > 0 ? ratio : null
  let expected = 0, paused = 0
  for (const b of state.buildings.values()) {
    if (b.owner !== me || b.phase !== 'active') continue
    const house = ruleOf(context, b).residents
    if (!house) continue
    const left = Math.max(0, house.count - b.residents)
    if (b.suspended) paused += left
    else expected += left
  }
  const available = Math.min(idle, Math.max(0, remaining - minimum))
  return { minimum, remaining, idle, delivering, aboard, training, other, available, crews, expected, paused, releaseRatio: idle ? releaseRatio : null }
}

function batch(b: Building, rule: BuildingRule): Goods {
  if (b.phase !== 'active') return rule.cost
  const w = rule.workflow
  if (w.kind === 'process' || w.kind === 'craft') return w.inputs
  if (rule.shipyard && b.shipQueue?.length) return b.shipQueue[0] === 'ferry' ? rule.shipyard.ferryInputs : rule.shipyard.cargoInputs
  if (rule.siege && (b.siegeQueue ?? 0) > Number(b.cycle > 0)) return rule.siege.buildInputs
  return rule.donkeyBreed?.inputs ?? {}
}

function cycleProgress(b: Building, rule: BuildingRule) {
  if (b.phase !== 'active') {
    let total = 0
    for (const k in rule.cost) total += rule.cost[k]!
    return total ? 1 - b.workRemaining / total : 0
  }
  const countdown = rule.shipyard?.buildWork ?? rule.siege?.buildWork ?? rule.donkeyBreed?.work
  if (countdown) return b.cycle > 0 ? Math.max(0, 1 - b.cycle / countdown) : 0
  const w = rule.workflow
  if (w.kind === 'process' || w.kind === 'craft' || (w.kind === 'extract' && w.food)) return b.cycle / w.work
  return null
}

type DistributionSchema = { good: string, types: { type: string, name: string, preferred: boolean }[] }[]
const distributionSchemas = new WeakMap<RulesProfile, Map<string, DistributionSchema>>()
const ruleToolSets = new WeakMap<RulesProfile, Set<string>>()

function toolSetFor(rules: RulesProfile): Set<string> {
  let cached = ruleToolSets.get(rules)
  if (!cached) { cached = new Set(rules.tools); ruleToolSets.set(rules, cached) }
  return cached
}

function firstKey(record: Goods): string {
  for (const key in record) return key
  return ''
}

function distributionSchemaFor(rules: RulesProfile, civilization: string): DistributionSchema {
  let byCiv = distributionSchemas.get(rules)
  if (!byCiv) { byCiv = new Map(); distributionSchemas.set(rules, byCiv) }
  const cached = byCiv.get(civilization)
  if (cached) return cached
  const religion = rules.religion
  const offering = religion?.offerings?.[civilization] ?? religion?.offering
  const rows: DistributionSchema = []
  for (const good of rules.goods) {
    const types: { type: string, name: string, preferred: boolean }[] = []
    for (const rule of rules.buildings) {
      if (!rule.inputs[good] || (rule.civilizations && !rule.civilizations.includes(civilization))) continue
      if (rules.priestOrders && offering && rule.temple === 'small' && good !== offering) continue
      types.push({
        type: rule.id, name: rule.name,
        preferred: rule.workflow.kind === 'extract' && rule.workflow.food?.preferred === good,
      })
    }
    if (types.length) rows.push({ good, types })
  }
  byCiv.set(civilization, rows)
  return rows
}

/** All figures come from this player's current jobs and physical piles.
 * Reading a building must never allocate slots or reserve a delivery. */
export function workplaces(session: Session, me: number, selected: number | null, locale: SupportedLocale = 'en') {
  const named = (id: string) => locale === 'en' ? goodName(id) : t('good.' + id, locale)
  const { state, context } = session
  const player = state.players[me - 1]!
  const settings = player.settings
  const storedSet = settings.stored.length ? new Set(settings.stored) : null
  const toolSet = toolSetFor(session.rules)
  let urgentToolCounts: Map<string, number> | null = null
  if (settings.urgentTools.length) {
    urgentToolCounts = new Map()
    for (let i = 0; i < settings.urgentTools.length; i++) {
      const key = settings.urgentTools[i]!
      urgentToolCounts.set(key, (urgentToolCounts.get(key) ?? 0) + 1)
    }
  }
  const religion = session.rules.religion
  const offering = religion?.offerings?.[player.civilization] ?? religion?.offering
  const queue = constructionQueue(context, me)
  const positions = new Map(queue.map((b, i) => [b.id, i + 1]))
  const offersByGood = new Map<string, Stack[]>()
  const stock = new Map<number, Stack[]>(), unreserved = new Map<string, number>()
  for (const pile of state.stacks.values()) {
    if (pile.owner !== me) continue
    if (pile.role === 'ground' || pile.role === 'output' || pile.role === 'storage') {
      const avail = available(pile)
      if (avail) {
        let list = offersByGood.get(pile.good)
        if (!list) { list = []; offersByGood.set(pile.good, list) }
        list.push(pile)
      }
      unreserved.set(pile.good, (unreserved.get(pile.good) ?? 0) + avail)
    }
    if (!pile.building) continue
    let piles = stock.get(pile.building)
    if (!piles) { piles = []; stock.set(pile.building, piles) }
    piles.push(pile)
  }
  const consumers = new Map<string, { count: number, inputs: Map<string, { here: number, incoming: number }> }>()
  for (const b of state.buildings.values()) {
    if (b.owner !== me || b.phase !== 'active') continue
    let group = consumers.get(b.type)
    if (!group) { group = { count: 0, inputs: new Map() }; consumers.set(b.type, group) }
    group.count++
    const bStock = stock.get(b.id)
    if (bStock) {
      for (let i = 0; i < bStock.length; i++) {
        const pile = bStock[i]!
        if (pile.role !== 'input') continue
        let totals = group.inputs.get(pile.good)
        if (!totals) { totals = { here: 0, incoming: 0 }; group.inputs.set(pile.good, totals) }
        totals.here += pile.amount
        totals.incoming += pile.reservedIn
      }
    }
  }
  const distSettings = settings.distribution
  const distribution = distributionSchemaFor(session.rules, player.civilization).map(row => ({
    good: row.good,
    types: row.types.map(entry => {
      const group = consumers.get(entry.type), totals = group?.inputs.get(row.good)
      return {
        type: entry.type, name: entry.name, weight: distSettings?.[row.good]?.[entry.type] ?? 1,
        count: group?.count ?? 0, here: totals?.here ?? 0, incoming: totals?.incoming ?? 0,
        preferred: entry.preferred,
      }
    }),
  }))
  const carried = new Map<number, number>()
  const recruits = new Map<number, string[]>()
  for (const job of state.jobs.values()) {
    if (job.owner !== me) continue
    if (job.kind === 'equip' && context.profession.get(job.profession)?.soldier) {
      let list = recruits.get(job.building)
      if (!list) { list = []; recruits.set(job.building, list) }
      list.push(job.profession)
    }
    if (job.kind === 'deliver' && job.picked)
      carried.set(job.target, (carried.get(job.target) ?? 0) + 1)
  }

  function person(s: Settler) {
    const job = s.program?.kind === 'equip' ? state.jobs.get(s.program.ref) : null
    const tool = job?.kind === 'equip' ? job.tool : null
    const activity = tool ? t('work.collect', locale, { good: locale === 'en' ? article(goodName(tool)) : named(tool) })
      : s.program?.kind === 'commute' ? t('work.commute', locale)
        : s.next >= 0 ? t('work.walk', locale) : s.action
    return { id: s.id, profession: assignedProfession(context, s), activity }
  }

  // Include busy carriers. Having to wait for one is different from being
  // on a shore where none of them can collect the available supplies.
  let reachable: ReturnType<typeof deliveryReach> | undefined
  let carriers: Settler[] | undefined
  function obstacle(b: Building, role: 'construction' | 'input', good: string, pile?: Stack): string | null {
    const sources = offersByGood.get(good)
    if (!sources?.length) return t('work.noRoute', locale, { good: named(good) })
    reachable ??= deliveryReach(context, me)
    const to = pile?.tile ?? slotTile(context, b, role, good)
    let local = false
    for (let i = 0; i < sources.length; i++) {
      const source = sources[i]!
      if (source.building === b.id || !reachable(source.tile, to)) continue
      local = true
      if (!carriers) {
        carriers = []
        for (const s of state.settlers.values()) {
          if (s.owner === me && s.profession === 'carrier' && !s.aboard && !s.inside) carriers.push(s)
        }
      }
      if (carriers.some(s => reachable!(s.next >= 0 ? s.next : tileOf(context, s), source.tile))) return null
    }
    return t(local ? 'work.noCarrier' : 'work.noRoute', locale, { good: named(good) })
  }

  function inspect(b: Building) {
    const rule = ruleOf(context, b), site = b.phase !== 'active'
    const piles = stock.get(b.id) ?? []
    const temple = !site && rule.temple && religion ? {
      kind: rule.temple,
      seconds: Math.ceil((rule.temple === 'small' ? b.cycle : Math.max(0, b.nextResident - state.tick)) / session.rules.tickRate),
      arrivals: b.residents,
      limit: religion.priestLimit,
    } : null
    const enlisting = recruits.get(b.id) ?? []
    const requiredGoods = temple?.kind === 'small' && offering ? { [offering]: 1 } : batch(b, rule)
    function supply(good: string) {
      let pile: Stack | undefined
      let ownOffers = 0
      const wantedRole = site ? 'construction' : 'input'
      for (let i = 0; i < piles.length; i++) {
        const p = piles[i]!
        if (p.good !== good) continue
        if (!pile && p.role === wantedRole) pile = p
        if (p.role === 'storage' || p.role === 'output') ownOffers += available(p)
      }
      const here = pile?.amount ?? 0, inbound = pile?.reservedIn ?? 0
      const carrying = pile ? carried.get(pile.id) ?? 0 : 0
      const used = site ? b.used[good] ?? 0 : 0
      const free = (unreserved.get(good) ?? 0) - ownOffers
      const share = site ? null : settings.distribution?.[good]?.[b.type] ?? 1
      return { good, used, here, collecting: inbound - carrying, carrying, free, share }
    }
    const mine = !site && rule.workflow.kind === 'extract' && rule.workflow.food ? rule.workflow : null
    const diet = mine?.food
    const survey = mine && selected === b.id && session.rules.mineOperations ? player.signs
      .filter(s => s.good === mine.resource && s.amount > 0 && s.until > state.tick && state.map.owner[s.tile] === me && player.explored[s.tile])
      .map(s => pointOf(state.map, s.tile))
      .filter(p => distance(b, p) <= mine.radius * 3 && distance(b.workArea, p) > mine.radius)
      .sort((a, c) => distance(b, a) - distance(b, c) || a.y - c.y || a.x - c.x)[0] ?? null : null
    const meal = diet ? {
      survey, shifted: b.workArea.x !== b.x || b.workArea.y !== b.y, remaining: b.meals,
      options: [diet.preferred, ...diet.accepted].map(good => ({
        ...supply(good), preferred: good === diet.preferred,
        cycles: good === diet.preferred ? diet.preferredCycles : diet.otherCycles,
      })),
    } : null
    const supplies = Object.entries(requiredGoods).map(([good, required]) => {
      const row = supply(good)
      return { ...row, required, missing: Math.max(0, required - row.used - row.here - row.collecting - row.carrying) }
    })
    const crew = b.workers.flatMap(id => {
      const s = state.settlers.get(id)
      return s?.owner === me ? [person(s)] : []
    })
    const assigned = state.settlers.get(b.worker)
    const worker = assigned?.owner === me ? person(assigned) : null
    const profession = b.phase === 'leveling' ? 'digger' : 'builder'
    const limit = site ? (b.phase === 'leveling' ? settings.diggerLimit : settings.builderLimit) : null
    const unstaffed = site && !crew.some(s => s.profession === profession)
    const waiting = b.phase === 'building' && !supplies.some(row => row.here)
    const missing = supplies.find(row => row.missing && row.free === 0)
    const disabled = supplies.find(row => row.missing && row.share === 0)
    const awaitingOffering = temple?.kind === 'small' && !b.cycle && !supplies.some(r => r.here)
    const tool = b.shortage?.startsWith('tool:') && !waiting && (unstaffed || (!site && !worker)) ? b.shortage.slice(5) : null
    let blocked: string | null = null
    if (session.rules.deliveryRouting && !b.suspended && !disabled && (waiting || awaitingOffering || b.shortage === 'inputs')) {
      const role = site ? 'construction' : 'input'
      for (const row of supplies) {
        if (!row.missing || !row.free) continue
        blocked = obstacle(b, role, row.good, piles.find(p => p.role === role && p.good === row.good))
        if (blocked) break
      }
    }
    function describe(): string {
      if (b.suspended) return t(!site && rule.storage && session.rules.storageOrders ? 'storage.paused' : 'work.suspended', locale)
      if (waiting) {
        if (supplies.some(r => r.carrying)) return t('work.moving', locale)
        if (supplies.some(r => r.collecting)) return t('work.pickup', locale)
        return blocked ?? t('work.materials', locale)
      }
      if (unstaffed) {
        if (!limit) return b.phase === 'leveling' ? t('work.diggerZero', locale) : t('work.builderZero', locale)
        if (b.shortage) return status(b.phase, b.shortage, false, false, false, locale)
        return b.phase === 'leveling' ? t('work.diggerWait', locale) : t('work.builderWait', locale)
      }
      if (site) return b.phase === 'leveling' ? t('work.digger', locale) : t('work.builder', locale)
      if (worker && (assigned?.program?.kind === 'equip' || assigned?.program?.kind === 'commute')) return worker.activity
      if (meal && b.shortage === 'food') {
        const options = meal.options
        if (options.some(r => r.carrying)) return t('work.moving', locale)
        if (options.some(r => r.collecting)) return t('work.pickup', locale)
        if (options.every(r => !r.share)) return t('mine.off', locale)
        const available = options.filter(r => r.free && r.share)
        const stopped = options.find(r => r.free && !r.share)
        if (!available.length && stopped) return t('work.disabled', locale, { good: named(stopped.good) })
        if (session.rules.deliveryRouting && available.length) {
          const obstacles = available.map(r => obstacle(b, 'input', r.good, piles.find(p => p.role === 'input' && p.good === r.good)))
          if (obstacles.every(Boolean)) return obstacles[0]!
        }
      }
      if (enlisting.length) return t('work.recruit', locale)
      if (temple?.kind === 'large' && temple.arrivals >= temple.limit) return t('work.priest', locale)
      if ((awaitingOffering || b.shortage === 'inputs') && disabled) return t('work.disabled', locale, { good: named(disabled.good) })
      if (blocked) return blocked
      if (awaitingOffering && offering) return t('work.offering', locale, { good: named(offering) })
      if (b.shortage === 'output-full' && rule.donkeyBreed) return t('work.donkey', locale)
      if (b.shortage === 'no-space' && (rule.siege || rule.donkeyBreed)) return t('work.exit', locale)
      if (b.shortage === 'no-water') return t('work.launch', locale)
      if (!b.shortage && b.cycle && (rule.siege || rule.shipyard || rule.donkeyBreed)) return t('work.production', locale)
      return status(b.phase, b.shortage, false, !!worker, !!rule.worker, locale)
    }
    const siteBlocked = blocked || missing || (unstaffed && (!limit || (!waiting && b.shortage)))
    const problem = !b.suspended && (site ? siteBlocked : awaitingOffering || (b.shortage && b.shortage !== 'suspended'))
    const summary = describe()
    return {
      status: summary, progress: cycleProgress(b, rule), worker: worker ? `${locale === 'en' ? worker.profession : t('profession.' + worker.profession, locale)} #${worker.id}` : rule.worker ? t('work.none', locale) : t('work.optional', locale),
      needsCarrier: !b.suspended && (b.shortage === 'carriers' || b.shortage === 'settlers'),
      temple, enlisting, meal, supplies, crew, limit,
      toolOrders: tool && urgentToolCounts ? urgentToolCounts.get(tool) ?? 0 : 0,
      tool: tool && toolSet.has(tool) ? tool : null, position: positions.get(b.id) ?? null, remainingLevel: b.levelRemaining,
      problem: problem ? blocked ?? (site && missing ? t('work.short', locale, { good: named(missing.good) }) : summary) : null,
      stocks: piles.filter(p => p.role !== 'construction').map(p => ({
        role: p.role, good: p.good, amount: p.amount, capacity: p.capacity,
        incoming: p.role === 'input' || p.role === 'storage' ? p.reservedIn : 0,
        reserved: p.reservedOut,
        canStore: p.role === 'output' && p.amount === p.capacity && (!storedSet || !storedSet.has(p.good)),
      })),
    }
  }
  type Entry = { id: number, type: string, name: string, x: number, y: number, status: string }
  type SiteEntry = Entry & { position: number, phase: string, percent: number, materials: string }
  const needs: (Entry & { goods: string[] })[] = [], sites: SiteEntry[] = []
  const forge = forgePanel(session, me)
  const current: { detail: ReturnType<typeof inspect> | null } = { detail: null }
  function include(b: Building) {
    const result = inspect(b)
    if (b.id === selected) current.detail = result
    if (isSmithy(b)) forge.shops.push({
      id: b.id, type: b.type, active: firstKey(b.cycleGoods),
      percent: b.cycle ? Math.floor((result.progress ?? 0) * 100) : 0, status: result.status,
    })
    const entry = { id: b.id, type: b.type, name: ruleOf(context, b).name, x: b.x, y: b.y }
    if (b.phase !== 'active') {
      const percent = b.phase === 'leveling'
        ? Math.round((b.levelRemaining <= 0 ? 1 : Math.max(0.05, 1 / (1 + b.levelRemaining * 0.14))) * 100)
        : Math.round(Math.max(0, Math.min(1, result.progress ?? 0)) * 100)
      const materials = result.supplies
        .map(row => `${named(row.good)} ${Math.min(row.required, row.used + row.here)}/${row.required}`)
        .join(' · ')
      sites.push({ ...entry, status: result.status, position: sites.length + 1, phase: b.phase, percent, materials })
    }
    if (result.problem) {
      const goods = new Set<string>()
      if (result.tool) goods.add(result.tool)
      if (b.shortage === 'food' && result.meal) for (const row of result.meal.options) goods.add(row.good)
      if (b.phase !== 'active' || b.shortage === 'inputs' || result.temple?.kind === 'small') {
        for (const row of result.supplies) if (row.missing) goods.add(row.good)
      }
      if (b.shortage === 'output-full') {
        for (const pile of result.stocks) {
          if (pile.role === 'output' && pile.amount && pile.amount === pile.capacity) goods.add(pile.good)
        }
      }
      needs.push({ ...entry, status: result.problem, goods: [...goods] })
    }
  }
  for (const b of queue) include(b)
  for (const b of state.buildings.values()) {
    if (b.owner !== me || b.phase !== 'active') continue
    if (b.shortage || b.id === selected || isSmithy(b) || ruleOf(context, b).temple === 'small') include(b)
  }
  return { sites, needs, forge, distribution, detail: current.detail }
}
