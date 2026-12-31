import { landscapeId, referenceTerrain } from './landscapes'
import { DIRECTIONS } from './geometry'
import { REFERENCE_ROMAN_EXTRAS } from './reference-roman-extras'
import { REFERENCE_GEOMETRY } from './reference-geometry'
import { digest } from './hash'

/** Evidence classes defined by docs/fidelity/gold-edition-specification.md. */
export type EvidenceClass = 'M' | 'O' | 'E' | 'U'
export interface Evidence { class: EvidenceClass, source: string, note: string, owner?: string }
export type Goods = Record<string, number>
export type Offset = readonly [number, number]

export interface LandscapeRule {
  name: string, image: number, color: string, water: boolean, blocking: boolean, originalCode?: number
  continuous: boolean, period: number, groups: string[]
}
export interface TerrainRule { id: string, walkable: boolean, buildable: boolean, water: boolean, moveCost: number, landscape?: LandscapeRule }
export interface ObjectRule { id: string, blocks: boolean, amount: number, grows?: { into: string, ticks: number } }
/** Combat values per rank (index 0 is rank 1). Ranges are lattice steps; attackTicks is the time between blows or shots. */
export interface SoldierRule { weapon: string, health: number[], strength: number[], range: [number, number], attackTicks: number, ranged: boolean }
export interface ProfessionRule { id: string, tool: string | null, specialist: boolean, soldier?: SoldierRule }
export interface MineFood { preferred: string, accepted: string[], preferredCycles: number, otherCycles: number }
export type Workflow =
  | { kind: 'none' }
  | { kind: 'process', inputs: Goods, outputs: Goods, work: number }
  | { kind: 'harvest', object: string, output: string, work: number, radius: number }
  | { kind: 'plant', object: string, work: number, radius: number }
  | {
    kind: 'cultivate', plant: string, ripe: string, output: string, work: number, radius: number
    /** Plantings need a neighbour at least this many elevation units higher or lower, with no planting along that slope. */
    slope?: number
    /** Terrain the planted tile and its neighbours must all have. */
    ground?: string[], groundRadius?: number
  }
  | { kind: 'extract', resource: string, output: string, work: number, radius: number, food?: MineFood }
  | { kind: 'craft', inputs: Goods, choices: string[], work: number }
export interface Pile { role: 'construction' | 'input' | 'output' | 'storage', good: string | null, at: Offset }
export interface SiegeRule {
  /** Maximum nodes examined per route search. Earlier profiles use 12,000. */
  routeLimit?: number
  kind: 'catapult' | 'ballista' | 'cannon' | 'war-gong'
  buildInputs: Goods, buildWork: number
  ammoGood: string, ammoPerGood: number, maxAmmo: number
  health: number, damage: number, range: [number, number], reloadTicks: number, stepTicks: number
}
export interface ShipyardRule {
  ferryInputs: Goods, cargoInputs: Goods, buildWork: number
  ferryCapacity: number, cargoCapacity: number, health: number, stepTicks: number
}
export interface HarborRule { capacity: number }
export interface DonkeyBreedRule { inputs: Goods, work: number }
export interface MarketplaceRule { capacity: number }
export interface BuildingRule {
  id: string, name: string, category: string, cost: Goods
  /** Tiles the building blocks, tiles kept free around it, its entrance, pile positions and builder spots. */
  footprint: Offset[], protected: Offset[], door: Offset, piles: Pile[], builders: Offset[]
  levelWork: number, buildWork: number, worker: string | null, inputs: Goods, outputs: Goods, workflow: Workflow
  storage?: { piles: number, capacity: number }, residents?: { count: number, interval: number }, territory?: number, territoryReach?: number, vision: number, military?: boolean
  /** Required origin ground. Older profiles also use it to admit nonbuildable footprint tiles. */
  ground?: string[]
  /** General site and protected-border ground; absent in older profiles. Mines constrain their origin separately. */
  footprintGround?: string[]
  /** Outer edge of the complete source protected area, tested against general ground. */
  groundBorder?: Offset[]
  /** Soldiers a military building holds: infantry at the door, bowmen on the walls. */
  garrison?: { infantry: number, bowmen: number }
  /** A small temple turns delivered offerings into manna; a large temple brings priests. */
  temple?: 'small' | 'large'
  /** A healer calls wounded soldiers within radius of the work area to the heal spot and treats one every ticks. */
  heal?: { radius: number, spot: Offset, ticks: number }
  /** A siege hall builds physical siege engines from delivered inputs. */
  siege?: SiegeRule
  /** Requires coastal water nearby. */
  coastal?: boolean
  /**
   * How many tiles away that water may be, for placing the building and for
   * launching or docking at it alike. Earlier profiles placed within 12 tiles
   * but launched and docked within 8, so a building could stand where it never worked.
   */
  coast?: number
  /** A shipyard builds ferries and cargo ships from delivered materials. */
  shipyard?: ShipyardRule
  /** A landing dock stages sea cargo loading and unloading. */
  harbor?: HarborRule
  /** A donkey farm breeds transport donkeys from delivered grain and water. */
  donkeyBreed?: DonkeyBreedRule
  /** A marketplace manages one overland trade route. */
  marketplace?: MarketplaceRule
  /** Optional civilization restriction for mixed-faction profiles (e.g. gold-engineering). */
  civilizations?: string[]
}
/**
 * A divine intervention. Its manna cost rises by a tenth of the base for each
 * earlier use. Radius, limit, seconds and percent mean what the intervention's
 * effect says; from and to name goods or terrain it converts.
 */
export interface InterventionRule {
  id:
    | 'magic-eye' | 'grassland-galore' | 'gorgeous-growth' | 'festering-fear' | 'heavenly-presents' | 'midas-touch' | 'vanishing-resources' | 'conversion'
    | 'horus-heat' | 'siphon-swamp' | 'fish-to-meat' | 'forest-fire' | 'strengthen-soldiers' | 'banning-foes' | 'bowmen-to-bordermen'
    | 'melting-snow' | 'stone-curse' | 'flood-of-fish' | 'stone-to-iron' | 'chih-yus-shield' | 'motivate-swordsmen' | 'rushed-reinforcements'
    | 'disperse-fog' | 'forest-favor' | 'freeze-foes' | 'send-goods' | 'gold-to-stone' | 'call-goods' | 'destroy-arrows'
  name: string, manna: number, presence: boolean, radius: number
  limit?: number, seconds?: number, percent?: number, amount?: number, from?: string, to?: string
  /** Optional civilization restriction for mixed-faction profiles. */
  civilizations?: string[]
}
export interface RulesProfile {
  id: string, version: string, fidelity: 'engineering' | 'original', description: string
  tickRate: number, goods: string[], tools: string[], foods: string[]
  terrain: TerrainRule[], objects: ObjectRule[], professions: ProfessionRule[], buildings: BuildingRule[]
  movement: { ticksPerStep: number, slopeTicks: number, maxClimb: number, searchLimit: number, waitTicks: number, retries: number }
  logistics: { carrierCapacity: number, groundPileCapacity: number, assignmentInterval: number, assignmentsPerPass: number }
  population: { carrierRatio: number, builderLimit: number, diggerLimit: number }
  demolition: { refundFraction: [number, number] }
  territory: { pioneerWork: number, pioneerRadius: number }
  visibility: { settler: number, interval: number }
  /** Earlier profiles draw explored fields from the live world. */
  worldMemory?: 'last-seen'
  survey: { radius: number, work: number, signTicks: number }
  /** Absent in earlier profiles, whose duty loop chose the nearest tile even when blocked. */
  specialistRouting?: 'reachable'
  /** Earlier profiles accepted specialist orders before checking equipment and duty routes. */
  specialistDispatch?: 'reachable'
  /** Verify the carrier can reach the pile and carry it to the receiving slot. */
  deliveryRouting?: 'reachable'
  /** Earlier profiles let an in-progress site operation finish after suspension. */
  constructionSuspension?: 'pause-program'
  /** Earlier profiles let one player's order set any relation, alliance included, without the other's consent. */
  diplomacyConsent?: 'mutual'
  diplomacyReplies?: 'explicit'
  tradePartners?: 'fixed-recipient'
  garrisonOrders?: 'reinforce'
  healerOrders?: 'dispatch'
  /**
   * Earlier profiles let nothing harm a siege engine, ship or donkey. Under `soldiers` a soldier strikes one
   * that is already in his reach; under `soldiers-pursue` a soldier with nothing else to fight also goes to one he sees.
   */
  vehicleDamage?: 'soldiers' | 'soldiers-pursue'
  /** Earlier profiles counted a good against its trade order when it was loaded, and never gave it back when it came home undelivered. */
  tradeOrders?: 'restore-undelivered'
  /** Earlier profiles sent every donkey to the first marketplace with an order and left it there when that order was done. */
  donkeyDispatch?: 'open-orders'
  /** Fewest connected water tiles that count as coast. Earlier profiles let any water, a pond included, make a site coastal. */
  coastalWater?: number
  /** Earlier profiles had a cargo ship wait for the first open order's good, so one that had run out held back the orders behind it. */
  cargoLoading?: 'any-open-order'
  /** Earlier profiles let a cargo ship unload only at a landing dock, so land across the water could never receive the goods to build one. */
  seaLanding?: 'own-shore'
  /** Earlier profiles had nothing carried to a landing dock: a cargo ship loaded only what happened to lie within its reach. */
  dockSupply?: 'route-orders'
  /** Halls request materials only for outstanding orders. Engines can interrupt an order. */
  siegeSupply?: 'queued'
  /** Earlier engines damaged buildings immediately and left a cosmetic projectile. */
  siegeDamage?: 'impact'
  /** Earlier orders walked to the target itself and treated every other player as hostile. */
  priestOrders?: 'diplomatic'
  /** Earlier profiles spent manna and raised cast cost even when an intervention affected nothing. */
  interventionValidation?: 'require-effect'
  /** Site claims use normal pioneer work on the land a building needs. */
  pioneerSites?: 'claim-footprint'
  ferryCrews?: 'shore-parties'
  /** Earlier thieves could raid allies and returned to the last order's starting point. */
  thiefOrders?: 'hostile-raids'
  /** Equipped geologists can change surveys and return to owned land before dismissal. */
  geologistOrders?: 'recall'
  /** Earlier profiles left a player's survey sign showing ore after their own mine had dug the last of it. */
  spentSigns?: 'cleared-by-own-mine'
  /** Earlier profiles continued residence arrivals while the building was suspended. */
  residenceSuspension?: 'pause-arrivals'
  /** Earlier profiles only checked the resting occupancy index when placing a site. */
  constructionOccupancy?: 'current-and-next'
  /** Earlier profiles chose nearby resting tiles without checking the movement route. */
  restingRouting?: 'reachable'
  /** All conversions count pending tool assignments and leave active haulers on their routes. */
  carrierReserve?: 'shared'
  /** Reserve pile space at assignment time. Pausing stops new deposits. */
  storageOrders?: 'bounded'
  /** Mines sample the selected area between loads and pause requests when idle. */
  mineOperations?: 'working-area'
  /** Rebalance only future assignments when changing shares of a good. */
  deliveryShares?: 'current-weights'
  /** Independent weighted rotations for tools, weapons and alchemy. Older profiles shared one cursor. */
  craftRotation?: 'by-workshop'
  /** Earlier profiles kept surplus construction professions after their caps fell. */
  constructionReassignment?: 'surplus-idle'
  /** Earlier profiles kept builders waiting at material-starved sites while other sites had work. */
  constructionWaiting?: 'release-idle'
  /** Earlier ground drops could merge compatible goods from different players. */
  groundPileMerging?: 'same-owner'
  /** Earlier profiles selected idle workers and tool offers before checking their work routes. */
  staffingRouting?: 'reachable'
  /** Earlier profiles limited planting candidates before checking their routes. */
  plantingRouting?: 'reachable'
  /** Earlier profiles left immature objects in the starting map without growth timers. */
  initialGrowth?: 'scheduled'
  /** Absent in profiles published before soldiers existed. */
  military?: {
    searchRadius: number, recruitWork: number, defendRadius: number, towerRange: number, ranks: number
    /**
     * Fighting strength from wealth, absent before 0.4.0: blows and arrows deal
     * log2(stock + start) / doublings of their strength, where stock counts the
     * player's available good and start (hundredths, by number of players) is
     * the stock a player is assumed to begin with. On their own land soldiers
     * never fall below ownGround thousandths.
     */
    wealth?: { good: string, start: number[], doublings: number, ownGround: number }
  }
  /**
   * Offerings, manna and promotion, absent before 0.5.0. A small temple takes one
   * offering every offerTicks for one manna; promotions cost the listed manna in
   * order; a large temple gives completionManna once and a priest every
   * priestTicks up to priestLimit.
   */
  /**
   * Thieves, absent before 0.7.0: their health, how near an enemy soldier must come
   * to see through the disguise, how far from the target they look for goods, and
   * how much longer each step takes while they carry loot.
   */
  thieves?: { profession: string, health: number, uncover: number, search: number, slowdown: number }
  religion?: {
    offering: string, offerTicks: number, promotions: number[], completionManna: number, priestTicks: number, priestLimit: number, priest: string
    /** Per-civilization offerings in mixed-faction profiles (roman: wine, egyptian: keg, asian: liquor, amazon: mead). */
    offerings?: Record<string, string>
    /** Divine interventions and how near a priest must stand to cast those that need him present. Absent before 0.6.0. */
    interventions?: InterventionRule[], castDistance?: number
  }
  evidence: Record<string, Evidence>
}

export class RulesError extends Error {
  constructor(readonly problems: string[]) { super(`Invalid rules profile: ${problems.slice(0, 5).join('; ')}${problems.length > 5 ? ` (+${problems.length - 5} more)` : ''}`) }
}

const required = ['tickRate', 'goods', 'terrain', 'objects', 'professions', 'movement', 'logistics', 'population', 'demolition', 'territory', 'visibility', 'survey'] as const

/** Rejects missing, dangling or contradictory definitions before a session can use them. */
/** Recursively freezes an immutable rules profile so identity/validation caches stay guaranteed safe. */
export function deepFreezeRules<T>(value: T): T {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.freeze(value)
    if (Array.isArray(value)) {
      for (let i = 0; i < value.length; i++) deepFreezeRules(value[i])
    }
    else {
      const obj = value as Record<string, unknown>
      for (const k in obj) deepFreezeRules(obj[k])
    }
  }
  return value
}

const validatedFrozenRules = new WeakSet<RulesProfile>()
const frozenRulesIdentity = new WeakMap<RulesProfile, { id: string, version: string, digest: string }>()

export function validateRules(rules: RulesProfile): RulesProfile {
  if (Object.isFrozen(rules) && validatedFrozenRules.has(rules)) return rules
  const problems: string[] = []
  const positive = (value: unknown, label: string, zero = false): void => {
    const minimum = zero ? 0 : 1
    if (!Number.isInteger(value) || (value as number) < minimum) problems.push(`${label} must be a ${zero ? 'non-negative' : 'positive'} integer`)
  }
  const unique = (ids: string[], label: string): Set<string> => {
    const seen = new Set<string>()
    for (const id of ids) { if (!/^[a-z][a-z0-9-]*$/.test(id)) problems.push(`${label} id ${JSON.stringify(id)} is malformed`); if (seen.has(id)) problems.push(`${label} ${id} is defined more than once`); seen.add(id) }
    return seen
  }
  if (!rules.id || !/^\d+\.\d+\.\d+$/.test(rules.version)) problems.push('Profile needs an id and semantic version')
  const goods = unique(rules.goods, 'good'), terrain = unique(rules.terrain.map(t => t.id), 'terrain'), objects = unique(rules.objects.map(o => o.id), 'object')
  const professions = unique(rules.professions.map(p => p.id), 'profession'); unique(rules.buildings.map(b => b.id), 'building')
  const good = (id: string, label: string): void => { if (!goods.has(id)) problems.push(`${label} references unknown good ${id}`) }
  const amounts = (map: Goods, label: string): void => { for (const [id, n] of Object.entries(map)) { good(id, label); positive(n, `${label} ${id}`) } }
  for (const id of [...rules.tools, ...rules.foods]) good(id, 'tool/food list')
  if (!terrain.size || !rules.terrain.some(t => t.walkable) || !rules.terrain.some(t => t.buildable)) problems.push('Terrain needs walkable and buildable kinds')
  if (rules.terrain.length > 256) problems.push('Terrain exceeds the canonical byte-index capacity')
  const sourceCodes = new Set<number>(), sourceNames = new Set<string>()
  for (const t of rules.terrain) {
    positive(t.moveCost, `terrain ${t.id} move cost`)
    if (t.buildable && !t.walkable) problems.push(`terrain ${t.id} is buildable but not walkable`)
    const s = t.landscape
    if (!s) { if (rules.terrain.some(t => t.landscape)) problems.push(`terrain ${t.id} has no source identity`); continue }
    if (!/^[A-Z][A-Z_0-9]*$/.test(s.name) || sourceNames.has(s.name)) problems.push(`terrain ${t.id} has an invalid or duplicate source identity`)
    sourceNames.add(s.name)
    if (!/^#[a-f0-9]{6}$/.test(s.color)) problems.push(`terrain ${t.id} has an invalid source color`)
    positive(s.image, `terrain ${t.id} image`, true)
    if (s.originalCode !== undefined) {
      if (!Number.isInteger(s.originalCode) || s.originalCode < 0 || s.originalCode > 255 || sourceCodes.has(s.originalCode)) problems.push(`terrain ${t.id} has an invalid or duplicate original code`)
      sourceCodes.add(s.originalCode)
    }
    if (t.water !== s.water || t.walkable === s.blocking || (s.water && !s.blocking)) problems.push(`terrain ${t.id} contradicts its source partition`)
    if (![32, 64, 96, 128].includes(s.period) || (!s.continuous && s.period !== 32)) problems.push(`terrain ${t.id} has an invalid material phase`)
    if (new Set(s.groups).size !== s.groups.length || s.groups.some(g => !['grass', 'mountain', 'desert', 'river'].includes(g))) problems.push(`terrain ${t.id} has invalid source groups`)
  }
  for (const o of rules.objects) { positive(o.amount, `object ${o.id} amount`); if (o.grows) { positive(o.grows.ticks, `object ${o.id} growth`); if (!objects.has(o.grows.into) || o.grows.into === o.id) problems.push(`object ${o.id} grows into invalid ${o.grows.into}`) } }
  for (const p of rules.professions) if (p.tool !== null && !rules.tools.includes(p.tool)) problems.push(`profession ${p.id} needs unknown tool ${p.tool}`)
  for (const p of rules.professions) {
    const soldier = p.soldier
    if (!soldier) continue
    good(soldier.weapon, `soldier ${p.id}`)
    if (!rules.military) { problems.push(`soldier ${p.id} needs a military section`); continue }
    if (soldier.health.length !== rules.military.ranks || soldier.strength.length !== rules.military.ranks || ![...soldier.health, ...soldier.strength].every(n => Number.isFinite(n) && n > 0)) problems.push(`soldier ${p.id} needs positive health and strength for each rank`)
    if (!Number.isInteger(soldier.range[0]) || !Number.isInteger(soldier.range[1]) || soldier.range[0] < 0 || soldier.range[1] < Math.max(1, soldier.range[0])) problems.push(`soldier ${p.id} has an invalid range`)
    positive(soldier.attackTicks, `soldier ${p.id} attack`)
  }
  for (const id of ['carrier', 'builder', 'digger']) if (!professions.has(id)) problems.push(`profession ${id} is required`)
  for (const b of rules.buildings) {
    const label = `building ${b.id}`, cells = new Set<number>()
    for (let i = 0; i < b.footprint.length; i++) {
      const pt = b.footprint[i]!
      cells.add(((pt[0] + 128) << 8) | (pt[1] + 128))
    }
    if (!cells.size || cells.size !== b.footprint.length) problems.push(`${label} footprint must list each tile once`)
    let overlap = false
    for (let i = 0; i < b.protected.length && !overlap; i++) if (cells.has(((b.protected[i]![0] + 128) << 8) | (b.protected[i]![1] + 128))) overlap = true
    for (let i = 0; i < b.piles.length && !overlap; i++) if (cells.has(((b.piles[i]!.at[0] + 128) << 8) | (b.piles[i]!.at[1] + 128))) overlap = true
    for (let i = 0; i < b.builders.length && !overlap; i++) if (cells.has(((b.builders[i]![0] + 128) << 8) | (b.builders[i]![1] + 128))) overlap = true
    if (overlap) problems.push(`${label} protected tiles, piles and builder spots must lie outside the footprint`)
    for (const pile of b.piles) if (pile.good !== null && !goods.has(pile.good) && !pile.good.startsWith('reference:')) problems.push(`${label} pile uses unknown good ${pile.good}`)
    const doorKey = ((b.door[0] + 128) << 8) | (b.door[1] + 128)
    let doorBorders = false
    if (!cells.has(doorKey)) {
      for (let i = 0; i < b.footprint.length && !doorBorders; i++) {
        const fx = b.footprint[i]![0], fy = b.footprint[i]![1]
        for (let d = 0; d < DIRECTIONS.length; d++) {
          if (fx + DIRECTIONS[d]![0] === b.door[0] && fy + DIRECTIONS[d]![1] === b.door[1]) { doorBorders = true; break }
        }
      }
    }
    if (!doorBorders) problems.push(`${label} door must border its footprint`)
    amounts(b.cost, `${label} cost`); amounts(b.inputs, `${label} input capacity`); amounts(b.outputs, `${label} output capacity`)
    positive(b.levelWork, `${label} level work`); positive(b.buildWork, `${label} build work`); positive(b.vision, `${label} vision`, true)
    if (b.worker !== null && !professions.has(b.worker)) problems.push(`${label} needs unknown profession ${b.worker}`)
    const w = b.workflow
    if (w.kind !== 'none' && b.worker === null) problems.push(`${label} has a workflow without a worker`)
    if (w.kind === 'process' || w.kind === 'craft') { amounts(w.inputs, `${label} recipe`); for (const id of Object.keys(w.inputs)) if (!b.inputs[id]) problems.push(`${label} has no input capacity for ${id}`) }
    if (w.kind === 'process') { amounts(w.outputs, `${label} recipe`); for (const id of Object.keys(w.outputs)) if (!b.outputs[id]) problems.push(`${label} has no output capacity for ${id}`) }
    if (w.kind === 'craft') for (const id of w.choices) if (!b.outputs[id]) problems.push(`${label} cannot store crafted ${id}`)
    if ((w.kind === 'harvest' || w.kind === 'plant') && !objects.has(w.object)) problems.push(`${label} uses unknown object ${w.object}`)
    if (w.kind === 'cultivate' && (!objects.has(w.plant) || !objects.has(w.ripe))) problems.push(`${label} uses unknown crop objects`)
    if (w.kind === 'cultivate') { if (w.groundRadius !== undefined) positive(w.groundRadius, `${label} ground radius`); if (w.slope !== undefined) positive(w.slope, `${label} slope`); for (const id of w.ground ?? []) if (!terrain.has(id)) problems.push(`${label} requires unknown terrain ${id}`) }
    if (b.temple === 'small' && !b.inputs[rules.religion?.offering ?? '']) problems.push(`${label} needs a religion and an offering input`)
    if (b.heal) { positive(b.heal.radius, `${label} heal radius`); positive(b.heal.ticks, `${label} heal time`); if (cells.has(((b.heal.spot[0] + 128) << 8) | (b.heal.spot[1] + 128))) problems.push(`${label} heal spot lies in the footprint`) }
    if (b.siege) {
      const sg = b.siege
      if (!['catapult', 'ballista', 'cannon', 'war-gong'].includes(sg.kind)) problems.push(`${label} has unknown siege kind`)
      amounts(sg.buildInputs, `${label} siege build inputs`)
      for (const id of Object.keys(sg.buildInputs)) if (!b.inputs[id]) problems.push(`${label} has no input capacity for siege input ${id}`)
      good(sg.ammoGood, `${label} siege ammo`)
      for (const key of ['buildWork', 'ammoPerGood', 'maxAmmo', 'health', 'damage', 'reloadTicks', 'stepTicks'] as const) positive(sg[key], `${label} siege ${key}`)
      if (sg.routeLimit !== undefined && (!Number.isInteger(sg.routeLimit) || sg.routeLimit < 1 || sg.routeLimit > 65_536)) problems.push(`${label} siege has invalid route limit`)
      if (!Number.isInteger(sg.range[0]) || !Number.isInteger(sg.range[1]) || sg.range[0] < 1 || sg.range[1] < sg.range[0]) problems.push(`${label} siege has invalid range`)
    }
    if (b.shipyard) {
      const sy = b.shipyard
      amounts(sy.ferryInputs, `${label} ferry inputs`)
      amounts(sy.cargoInputs, `${label} cargo inputs`)
      for (const id of [...Object.keys(sy.ferryInputs), ...Object.keys(sy.cargoInputs)]) if (!b.inputs[id]) problems.push(`${label} has no input capacity for shipyard input ${id}`)
      for (const key of ['buildWork', 'ferryCapacity', 'cargoCapacity', 'health', 'stepTicks'] as const) positive(sy[key], `${label} shipyard ${key}`)
    }
    if (b.harbor) positive(b.harbor.capacity, `${label} harbor capacity`)
    if (b.donkeyBreed) {
      amounts(b.donkeyBreed.inputs, `${label} donkey inputs`)
      for (const id of Object.keys(b.donkeyBreed.inputs)) if (!b.inputs[id]) problems.push(`${label} has no input capacity for donkey input ${id}`)
      positive(b.donkeyBreed.work, `${label} donkey work`)
    }
    if (b.marketplace) positive(b.marketplace.capacity, `${label} marketplace capacity`)
    if ((w.kind === 'harvest' || w.kind === 'cultivate' || w.kind === 'extract') && !b.outputs[w.output]) problems.push(`${label} cannot store ${w.output}`)
    if (w.kind === 'extract') { if (!goods.has(w.resource) && w.resource !== 'water') problems.push(`${label} extracts unknown ${w.resource}`); if (w.food) { good(w.food.preferred, label); w.food.accepted.forEach(id => good(id, label)); positive(w.food.preferredCycles, `${label} meal`); positive(w.food.otherCycles, `${label} meal`); if (![w.food.preferred, ...w.food.accepted].every(id => b.inputs[id])) problems.push(`${label} has no input capacity for its food`) } }
    if (w.kind !== 'none') positive(w.work, `${label} work`)
    if (b.storage) { positive(b.storage.piles, `${label} storage piles`); positive(b.storage.capacity, `${label} storage capacity`) }
    if (b.residents) { positive(b.residents.count, `${label} residents`); positive(b.residents.interval, `${label} resident interval`) }
    if (b.territory !== undefined) positive(b.territory, `${label} territory`)
    // A reach makes the land a disc on the lattice: every tile whose squared distance dx*dx - dx*dy + dy*dy is within it. Earlier profiles held a six-sided area of `territory` steps.
    if (b.territoryReach !== undefined && (!Number.isInteger(b.territoryReach) || b.territoryReach < 1 || b.territory === undefined)) problems.push(`${label} territory reach must be a whole positive number beside a territory radius`)
    if (b.garrison && (!b.military || !Number.isInteger(b.garrison.infantry) || !Number.isInteger(b.garrison.bowmen) || b.garrison.infantry < 1 || b.garrison.bowmen < 0)) problems.push(`${label} garrison needs a military building with at least one infantry place`)
    for (const id of [...b.ground ?? [], ...b.footprintGround ?? []]) if (!terrain.has(id)) problems.push(`${label} requires unknown terrain ${id}`)
  }
  positive(rules.tickRate, 'tick rate')
  const { wealth, ...military } = rules.military ?? {}
  for (const [section, values] of Object.entries({ movement: rules.movement, logistics: rules.logistics, territory: rules.territory, visibility: rules.visibility, survey: rules.survey, ...(rules.military ? { military } : {}) })) for (const [key, value] of Object.entries(values)) positive(value, `${section}.${key}`, key === 'slopeTicks' || key === 'retries')
  if (rules.thieves) {
    const t = rules.thieves
    if (!professions.has(t.profession)) problems.push(`thief profession ${t.profession} is unknown`)
    for (const key of ['health', 'uncover', 'search', 'slowdown'] as const) positive(t[key], `thieves.${key}`)
  }
  if (rules.religion) {
    const r = rules.religion, classes = rules.professions.filter(p => p.soldier).length
    good(r.offering, 'religion offering')
    if (!professions.has(r.priest)) problems.push(`religion priest ${r.priest} is not a profession`)
    for (const key of ['offerTicks', 'completionManna', 'priestTicks', 'priestLimit'] as const) positive(r[key], `religion.${key}`)
    r.promotions.forEach(n => positive(n, 'religion promotion'))
    if (rules.military && r.promotions.length !== classes * (rules.military.ranks - 1)) problems.push('religion needs one promotion cost for each class and rank above the first')
    if (r.interventions) {
      if (r.castDistance === undefined) problems.push('religion interventions need a cast distance')
      else positive(r.castDistance, 'religion.castDistance')
      unique(r.interventions.map(i => i.id), 'intervention')
      for (const i of r.interventions) {
        for (const key of ['manna', 'radius'] as const) positive(i[key], `intervention ${i.id} ${key}`)
        for (const key of ['limit', 'seconds', 'percent', 'amount'] as const) if (i[key] !== undefined) positive(i[key], `intervention ${i.id} ${key}`)
        if (['midas-touch', 'fish-to-meat', 'stone-to-iron', 'gold-to-stone'].includes(i.id)) { good(i.from ?? '', `intervention ${i.id}`); good(i.to ?? '', `intervention ${i.id}`) }
        if (['grassland-galore', 'horus-heat', 'siphon-swamp', 'melting-snow'].includes(i.id) && (!terrain.has(i.from ?? '') || !terrain.has(i.to ?? ''))) problems.push(`intervention ${i.id} converts unknown terrain`)
      }
    }
  }
  if (wealth) {
    good(wealth.good, 'military wealth')
    if (!wealth.start.length || wealth.start.length > 32) problems.push('military wealth needs a start amount for each number of players')
    for (const n of wealth.start) positive(n, 'military wealth start')
    positive(wealth.doublings, 'military wealth doublings'); positive(wealth.ownGround, 'military wealth own ground')
  }
  if (rules.logistics.carrierCapacity !== 1) problems.push('Only single-good carrier loads are supported')
  if (rules.specialistRouting !== undefined && rules.specialistRouting !== 'reachable') problems.push('Unknown specialist routing policy')
  if (rules.deliveryRouting !== undefined && rules.deliveryRouting !== 'reachable') problems.push('Unknown delivery routing policy')
  if (rules.specialistDispatch !== undefined && rules.specialistDispatch !== 'reachable') problems.push('Unknown specialist dispatch policy')
  if (rules.constructionSuspension !== undefined && rules.constructionSuspension !== 'pause-program') problems.push('Unknown construction suspension policy')
  if (rules.residenceSuspension !== undefined && rules.residenceSuspension !== 'pause-arrivals') problems.push('Unknown residence suspension policy')
  if (rules.healerOrders !== undefined && (rules.healerOrders !== 'dispatch' || !rules.military)) problems.push('Healer orders require military rules')
  if (rules.garrisonOrders !== undefined && (rules.garrisonOrders !== 'reinforce' || !rules.military)) problems.push('Garrison orders require military rules')
  if (rules.tradePartners !== undefined && rules.tradePartners !== 'fixed-recipient') problems.push('Unknown trade partner policy')
  if (rules.diplomacyReplies !== undefined && (rules.diplomacyReplies !== 'explicit' || rules.diplomacyConsent !== 'mutual')) problems.push('Explicit diplomacy replies require mutual consent')
  if (rules.diplomacyConsent !== undefined && rules.diplomacyConsent !== 'mutual') problems.push('Unknown diplomacy consent policy')
  if (rules.vehicleDamage !== undefined && rules.vehicleDamage !== 'soldiers' && rules.vehicleDamage !== 'soldiers-pursue') problems.push('Unknown vehicle damage policy')
  if (rules.tradeOrders !== undefined && rules.tradeOrders !== 'restore-undelivered') problems.push('Unknown trade order policy')
  if (rules.donkeyDispatch !== undefined && rules.donkeyDispatch !== 'open-orders') problems.push('Unknown donkey dispatch policy')
  if (rules.coastalWater !== undefined && (!Number.isInteger(rules.coastalWater) || rules.coastalWater < 2 || rules.coastalWater > 4096)) problems.push('Coastal water needs a whole number of tiles from 2 to 4096')
  if (rules.cargoLoading !== undefined && rules.cargoLoading !== 'any-open-order') problems.push('Unknown cargo loading policy')
  if (rules.seaLanding !== undefined && rules.seaLanding !== 'own-shore') problems.push('Unknown sea landing policy')
  if (rules.pioneerSites !== undefined && rules.pioneerSites !== 'claim-footprint') problems.push('Unknown pioneer site policy')
  if (rules.ferryCrews !== undefined && rules.ferryCrews !== 'shore-parties') problems.push('Unknown ferry crew policy')
  if (rules.geologistOrders !== undefined && rules.geologistOrders !== 'recall') problems.push('Unknown geologist order policy')
  if (rules.thiefOrders !== undefined && rules.thiefOrders !== 'hostile-raids') problems.push('Unknown thief order policy')
  if (rules.priestOrders !== undefined && rules.priestOrders !== 'diplomatic') problems.push('Unknown priest order policy')
  if (rules.siegeDamage !== undefined && rules.siegeDamage !== 'impact') problems.push('Unknown siege damage policy')
  if (rules.siegeSupply !== undefined && rules.siegeSupply !== 'queued') problems.push('Unknown siege supply policy')
  if (rules.dockSupply !== undefined && rules.dockSupply !== 'route-orders') problems.push('Unknown dock supply policy')
  if (rules.spentSigns !== undefined && rules.spentSigns !== 'cleared-by-own-mine') problems.push('Unknown spent survey sign policy')
  for (const b of rules.buildings) if (b.coast !== undefined && (!b.coastal || !Number.isInteger(b.coast) || b.coast < 1 || b.coast > 12)) problems.push(`Building ${b.id} needs a coast distance from 1 to 12 and must be coastal`)
  if (rules.constructionOccupancy !== undefined && rules.constructionOccupancy !== 'current-and-next') problems.push('Unknown construction occupancy policy')
  if (rules.restingRouting !== undefined && rules.restingRouting !== 'reachable') problems.push('Unknown resting routing policy')
  if (rules.storageOrders !== undefined && rules.storageOrders !== 'bounded') problems.push('Unknown storage policy')
  if (rules.carrierReserve !== undefined && rules.carrierReserve !== 'shared') problems.push('Unknown carrier reserve policy')
  if (rules.mineOperations !== undefined && rules.mineOperations !== 'working-area') problems.push('Unknown mine operations policy')
  if (rules.deliveryShares !== undefined && rules.deliveryShares !== 'current-weights') problems.push('Unknown delivery share policy')
  if (rules.craftRotation !== undefined && rules.craftRotation !== 'by-workshop') problems.push('Unknown craft rotation policy')
  if (rules.constructionReassignment !== undefined && rules.constructionReassignment !== 'surplus-idle') problems.push('Unknown construction reassignment policy')
  if (rules.constructionWaiting !== undefined && rules.constructionWaiting !== 'release-idle') problems.push('Unknown construction waiting policy')
  if (rules.groundPileMerging !== undefined && rules.groundPileMerging !== 'same-owner') problems.push('Unknown ground pile merging policy')
  if (rules.staffingRouting !== undefined && rules.staffingRouting !== 'reachable') problems.push('Unknown staffing routing policy')
  if (rules.plantingRouting !== undefined && rules.plantingRouting !== 'reachable') problems.push('Unknown planting routing policy')
  if (rules.initialGrowth !== undefined && rules.initialGrowth !== 'scheduled') problems.push('Unknown initial growth policy')
  if (rules.worldMemory !== undefined && rules.worldMemory !== 'last-seen') problems.push('Unknown observed-world policy')
  if (!Number.isInteger(rules.population.carrierRatio) || rules.population.carrierRatio < 0 || rules.population.carrierRatio > 100) problems.push('Carrier ratio must be a percentage')
  const [refund, of] = rules.demolition.refundFraction
  if (!Number.isInteger(refund) || !Number.isInteger(of) || of < 1 || refund < 0 || refund > of) problems.push('Demolition refund must be a fraction between 0 and 1')
  const evidencePrefixes = new Set<string>()
  for (const path in rules.evidence) {
    evidencePrefixes.add(path)
    let dot = path.indexOf('.')
    while (dot >= 0) {
      evidencePrefixes.add(path.slice(0, dot))
      dot = path.indexOf('.', dot + 1)
    }
  }
  for (const key of [...required, ...(rules.specialistRouting ? ['specialistRouting'] : []), ...(rules.deliveryRouting ? ['deliveryRouting'] : []), ...(rules.specialistDispatch ? ['specialistDispatch'] : []), ...(rules.constructionSuspension ? ['constructionSuspension'] : []), ...(rules.residenceSuspension ? ['residenceSuspension'] : []), ...(rules.diplomacyConsent ? ['diplomacyConsent'] : []), ...(rules.diplomacyReplies ? ['diplomacyReplies'] : []), ...(rules.tradePartners ? ['tradePartners'] : []), ...(rules.healerOrders ? ['healerOrders'] : []), ...(rules.garrisonOrders ? ['garrisonOrders'] : []), ...(rules.vehicleDamage ? ['vehicleDamage'] : []), ...(rules.tradeOrders ? ['tradeOrders'] : []), ...(rules.donkeyDispatch ? ['donkeyDispatch'] : []), ...(rules.coastalWater ? ['coastalWater'] : []), ...(rules.seaLanding ? ['seaLanding'] : []), ...(rules.pioneerSites ? ['pioneerSites'] : []), ...(rules.ferryCrews ? ['ferryCrews'] : []), ...(rules.thiefOrders ? ['thiefOrders'] : []), ...(rules.geologistOrders ? ['geologistOrders'] : []), ...(rules.priestOrders ? ['priestOrders'] : []), ...(rules.siegeDamage ? ['siegeDamage'] : []), ...(rules.siegeSupply ? ['siegeSupply'] : []), ...(rules.dockSupply ? ['dockSupply'] : []), ...(rules.spentSigns ? ['spentSigns'] : []), ...(rules.cargoLoading ? ['cargoLoading'] : []), ...(rules.constructionOccupancy ? ['constructionOccupancy'] : []), ...(rules.restingRouting ? ['restingRouting'] : []), ...(rules.storageOrders ? ['storageOrders'] : []), ...(rules.carrierReserve ? ['carrierReserve'] : []), ...(rules.mineOperations ? ['mineOperations'] : []), ...(rules.deliveryShares ? ['deliveryShares'] : []), ...(rules.craftRotation ? ['craftRotation'] : []), ...(rules.constructionReassignment ? ['constructionReassignment'] : []), ...(rules.constructionWaiting ? ['constructionWaiting'] : []), ...(rules.groundPileMerging ? ['groundPileMerging'] : []), ...(rules.staffingRouting ? ['staffingRouting'] : []), ...(rules.plantingRouting ? ['plantingRouting'] : []), ...(rules.initialGrowth ? ['initialGrowth'] : []), ...(rules.worldMemory ? ['worldMemory'] : []), ...(rules.military ? ['military'] : []), ...rules.buildings.map(b => `buildings.${b.id}`)]) if (!evidencePrefixes.has(key)) problems.push(`${key} has no evidence record`)
  for (const [path, item] of Object.entries(rules.evidence)) {
    if (!['M', 'O', 'E', 'U'].includes(item.class) || !item.source || !item.note) problems.push(`evidence ${path} is incomplete`)
    if (item.class === 'U' && !item.owner) problems.push(`unverified ${path} must name its owning issue`)
  }
  if (rules.fidelity === 'original') for (const [path, item] of Object.entries(rules.evidence)) if (item.class === 'U' || item.class === 'E') problems.push(`original profile cannot rely on ${item.class} evidence at ${path}`)
  if (problems.length) throw new RulesError(problems)
  if (Object.isFrozen(rules)) validatedFrozenRules.add(rules)
  return rules
}

export const rulesDigest = (rules: RulesProfile): string => rulesIdentity(rules).digest
export const rulesIdentity = (rules: RulesProfile): { id: string, version: string, digest: string } => {
  if (Object.isFrozen(rules)) {
    let cached = frozenRulesIdentity.get(rules)
    if (!cached) {
      cached = { id: rules.id, version: rules.version, digest: digest(rules) }
      frozenRulesIdentity.set(rules, cached)
    }
    return { id: cached.id, version: cached.version, digest: cached.digest }
  }
  return { id: rules.id, version: rules.version, digest: digest(rules) }
}
export const building = (rules: RulesProfile, id: string): BuildingRule => { const found = rules.buildings.find(b => b.id === id); if (!found) throw new RangeError(`Unknown building ${id}`); return found }
/** Goods a smith makes to order: tools, and the weapons soldiers carry (manual: Goods menu, Tools and Weapons). */
export const CRAFT_QUEUE_LIMIT = 64
export function hasWorkingArea(rules: RulesProfile, work: Workflow): work is Extract<Workflow, { radius: number }> {
  return 'radius' in work && (work.kind !== 'extract' || !work.food || !!rules.mineOperations)
}

export const crafted = (rules: RulesProfile): string[] => [...rules.tools, ...rules.professions.flatMap(p => p.soldier ? [p.soldier.weapon] : [])]
export const profession = (rules: RulesProfile, id: string): ProfessionRule => { const found = rules.professions.find(p => p.id === id); if (!found) throw new RangeError(`Unknown profession ${id}`); return found }

/** Release qualification refuses profiles that still contain unverified or engineering-only values. */
export function qualificationGaps(rules: RulesProfile): string[] {
  return Object.entries(rules.evidence).filter(([, item]) => item.class === 'U' || item.class === 'E' || item.class === 'M').map(([path, item]) => `${path}: ${item.class} (${item.owner ?? item.source})`)
}

const MANUAL = 'https://github.com/JakeSteam/settlers/blob/8426388935b436e65b0697ac401c4247ab097364/en'
const sources = {
  military: `${MANUAL}/military/military.htm (sha256 1609d51c59a335194f10be6d2cf51c612f3b1fe28ae507c5e2a8aafa922911f7)`,
  table: `${MANUAL}/ec_build/building.htm#Table of Building Materials (sha256 10dcbad8d7c02a7873b263f1db81e7561368467f429c4b6b6113758122d65a9e)`,
  demolish: `${MANUAL}/ec_build/building.htm#General Comments on the Buildings (sha256 10dcbad8d7c02a7873b263f1db81e7561368467f429c4b6b6113758122d65a9e)`,
  economy: `${MANUAL}/ec_basic/basics.htm (sha256 a6a10487a4818f87e7d622d730190cb2077b12dcab99852d428f149c6d53c899)`,
  jobs: `${MANUAL}/ec_jobs/jops.htm (sha256 ae9aa52d18a480546cc36be74f10c61efd2e89dd24a78b6db98bb2d6b5b988f0)`,
  reference: 'https://github.com/paulwedeck/settlers-remake/tree/6ad8c4230a4aa4cd21840f8cb59a38344e41c3e0',
  spec: 'docs/roadmap/specification.md',
}
const U = (note: string, owner: string): Evidence => ({ class: 'U', source: 'engineering placeholder; not an original value', note, owner })
const M = (source: string, note: string, owner: string): Evidence => ({ class: 'M', source, note, owner })
const E = (source: string, note: string): Evidence => ({ class: 'E', source, note })

type Spec = Omit<BuildingRule, 'levelWork' | 'buildWork' | 'vision' | 'inputs' | 'outputs' | 'workflow' | 'footprint' | 'protected' | 'door' | 'piles' | 'builders'> & Partial<Pick<BuildingRule, 'inputs' | 'outputs' | 'workflow' | 'vision' | 'door'>>
/** One reference building definition, in the shape reference-geometry.ts and reference-factions.ts generate. */
export interface ReferenceSource {
  blocked: readonly (readonly number[])[], protected: readonly (readonly number[])[], door: readonly number[]
  construction: readonly { good: string, at: readonly number[] }[]
  piles: readonly { good: string, at: readonly number[], role: string }[]
  builders: readonly (readonly number[])[], ground: readonly string[], mine: boolean
}
/** Footprint, door, piles and builder spots of a reference definition. `goods` renames reference goods the engine calls something else. */
export const geometryFrom = (g: ReferenceSource, goods: Readonly<Record<string, string>> = {}): Pick<BuildingRule, 'footprint' | 'protected' | 'door' | 'piles' | 'builders' | 'groundBorder'> => {
  const named = (good: string): string => goods[good] ?? good
  const piles: Pile[] = [
    ...g.construction.map(c => ({ role: 'construction' as const, good: named(c.good), at: c.at as unknown as Offset })),
    ...g.piles.map(p => ({ role: p.good === '*' ? 'storage' as const : p.role === 'offer' ? 'output' as const : 'input' as const, good: p.good === '*' ? null : named(p.good), at: p.at as unknown as Offset })),
  ]
  // The reference coal mine lists builder spots on its own blocked tiles; those cannot be reached and are dropped.
  const blocked = new Set(g.blocked.map(([x, y]) => `${x},${y}`))
  const protectedArea = [...g.blocked, ...g.protected], area = new Set(protectedArea.map(([x, y]) => `${x},${y}`))
  const border = new Map<string, Offset>()
  for (const [x, y] of protectedArea) for (const [dx, dy] of DIRECTIONS) { const key = `${x! + dx},${y! + dy}`; if (!area.has(key)) border.set(key, [x! + dx, y! + dy]) }
  return { groundBorder: [...border.values()], footprint: g.blocked.map(o => o as unknown as Offset), protected: g.protected.map(o => o as unknown as Offset), door: g.door as unknown as Offset, piles, builders: g.builders.filter(([x, y]) => !blocked.has(`${x},${y}`)).map(o => o as unknown as Offset) }
}
// Footprints, doors, pile positions and builder spots come from the pinned reference remake definitions.
const geometry = (id: string): Pick<BuildingRule, 'footprint' | 'protected' | 'door' | 'piles' | 'builders' | 'groundBorder'> => {
  const g = (REFERENCE_GEOMETRY as Record<string, ReferenceSource>)[id]
  if (!g) throw new RangeError(`No reference geometry for ${id}`)
  return geometryFrom(g)
}
/** A building from its specification and a reference definition (the engine's own Roman one unless another is given). */
export const defineFrom = (spec: Spec, source: ReferenceSource, goods: Readonly<Record<string, string>> = {}): BuildingRule => {
  const ground = source.ground.map(landscapeId)
  return { ...geometryFrom(source, goods), levelWork: 20, buildWork: 30, vision: 6, inputs: {}, outputs: {}, workflow: { kind: 'none' }, ...spec,
    ground: source.mine ? ['mountain', 'mountain-border'] : ground, footprintGround: ground }
}
const define = (spec: Spec): BuildingRule => defineFrom(spec, REFERENCE_GEOMETRY[spec.id as keyof typeof REFERENCE_GEOMETRY] as unknown as ReferenceSource)
const cost = (plank: number, stone: number): Goods => Object.fromEntries(Object.entries({ plank, stone }).filter(([, n]) => n > 0))
const doorstep = (good: string): Goods => ({ [good]: 8 })
const meal = (preferred: string): MineFood => ({ preferred, accepted: ['bread', 'meat', 'fish'].filter(id => id !== preferred), preferredCycles: 10, otherCycles: 2 })

/**
 * Roman engineering profile. Construction costs, doorstep and storage capacities,
 * tool requirements, construction-first delivery, preferred meals and the half
 * demolition refund are manual candidates (M) transcribed from the pinned
 * manual. Every timing, radius, footprint, population and movement value is an
 * explicit engineering placeholder (U) owned by the issue that must observe it.
 * This profile never qualifies a release; see qualificationGaps().
 */
/** Compact 2x2 workshop footprint for buildings present in the original manual but absent from JSettlers XMLs. */
export const workshopSource = (inputs: string[], output?: string): ReferenceSource => ({
  blocked: [[0, 0], [1, 0], [0, 1], [1, 1]],
  protected: [[-1, -1], [0, -1], [1, -1], [2, -1], [-1, 0], [2, 0], [-1, 1], [2, 1], [-1, 2], [0, 2], [1, 2], [2, 2]],
  door: [1, 2],
  construction: [{ good: 'plank', at: [-1, 2] }, { good: 'stone', at: [0, 2] }],
  piles: [
    ...inputs.map((good, i) => ({ good, at: [2, i] as const, role: 'request' })),
    ...(output ? [{ good: output, at: [2, 2] as const, role: 'offer' }] : []),
  ],
  builders: [[-1, 1], [0, 2], [2, 1]],
  ground: ['GRASS', 'EARTH', 'FLATTENED'],
  mine: false,
})

export const ROMAN_ENGINEERING: RulesProfile = deepFreezeRules(validateRules({
  id: 'roman-engineering',
  version: '0.40.0',
  fidelity: 'engineering',
  description: 'Roman M1 economy mechanics with manual-candidate costs and explicit placeholders for unobserved values.',
  tickRate: 20,
  goods: ['log', 'plank', 'stone', 'grain', 'flour', 'water', 'bread', 'pig', 'meat', 'fish', 'coal', 'ironore', 'goldore', 'iron', 'gold', 'hammer', 'shovel', 'axe', 'saw', 'pickaxe', 'scythe', 'fishingrod', 'sword', 'spear', 'bow', 'wine'],
  tools: ['hammer', 'shovel', 'axe', 'saw', 'pickaxe', 'scythe', 'fishingrod'],
  foods: ['bread', 'meat', 'fish'],
  terrain: referenceTerrain(),
  objects: [
    { id: 'tree', blocks: true, amount: 1 },
    { id: 'sapling', blocks: true, amount: 1, grows: { into: 'tree', ticks: 2400 } },
    { id: 'stone', blocks: true, amount: 12 },
    { id: 'field', blocks: false, amount: 1, grows: { into: 'ripe-grain', ticks: 1600 } },
    { id: 'vine', blocks: false, amount: 1, grows: { into: 'ripe-vine', ticks: 10800 } },
    { id: 'ripe-vine', blocks: false, amount: 1 },
    { id: 'ripe-grain', blocks: false, amount: 1 },
    { id: 'sign', blocks: false, amount: 1 },
  ],
  professions: [
    { id: 'carrier', tool: null, specialist: false }, { id: 'digger', tool: 'shovel', specialist: false }, { id: 'builder', tool: 'hammer', specialist: false },
    { id: 'woodcutter', tool: 'axe', specialist: false }, { id: 'forester', tool: null, specialist: false }, { id: 'stonecutter', tool: 'pickaxe', specialist: false },
    { id: 'sawyer', tool: 'saw', specialist: false }, { id: 'fisher', tool: 'fishingrod', specialist: false }, { id: 'farmer', tool: 'scythe', specialist: false },
    { id: 'waterworker', tool: null, specialist: false }, { id: 'miller', tool: null, specialist: false }, { id: 'baker', tool: null, specialist: false },
    { id: 'pigfarmer', tool: null, specialist: false }, { id: 'butcher', tool: null, specialist: false }, { id: 'miner', tool: 'pickaxe', specialist: false },
    { id: 'smelter', tool: null, specialist: false }, { id: 'toolsmith', tool: 'hammer', specialist: false }, { id: 'weaponsmith', tool: 'hammer', specialist: false },
    { id: 'geologist', tool: 'hammer', specialist: true }, { id: 'pioneer', tool: 'shovel', specialist: true },
    // Reference-remake EMovableType health and strength by rank; attack timing and ranges from its Constants.
    { id: 'swordsman', tool: null, specialist: true, soldier: { weapon: 'sword', health: [100, 120, 150], strength: [10, 14, 20], range: [0, 1], attackTicks: 20, ranged: false } },
    { id: 'pikeman', tool: null, specialist: true, soldier: { weapon: 'spear', health: [200, 240, 300], strength: [4, 5, 6], range: [0, 2], attackTicks: 20, ranged: false } },
    { id: 'bowman', tool: null, specialist: true, soldier: { weapon: 'bow', health: [100, 120, 150], strength: [5, 6, 7], range: [7, 15], attackTicks: 24, ranged: true } },
    { id: 'winegrower', tool: null, specialist: false }, { id: 'charcoal-burner', tool: null, specialist: false }, { id: 'priest', tool: null, specialist: true },
    { id: 'thief', tool: null, specialist: true }, { id: 'healer', tool: null, specialist: false }, { id: 'donkey-breeder', tool: null, specialist: false },
  ],
  buildings: [
    define({ id: 'castle', name: 'Castle', category: 'Military', cost: cost(8, 12), worker: null, storage: { piles: 6, capacity: 8 }, territory: 24, vision: 24, military: true, garrison: { infantry: 5, bowmen: 6 } }),
    define({ id: 'storage', name: 'Storage area', category: 'Misc', cost: cost(2, 2), worker: null, storage: { piles: 6, capacity: 8 } }),
    define({ id: 'small-residence', name: 'Small residence', category: 'Misc', cost: cost(2, 3), worker: null, residents: { count: 6, interval: 200 } }),
    define({ id: 'medium-residence', name: 'Medium residence', category: 'Misc', cost: cost(5, 8), worker: null, residents: { count: 15, interval: 120 } }),
    define({ id: 'small-tower', name: 'Small guard tower', category: 'Military', cost: cost(2, 3), worker: null, territory: 31, territoryReach: 966, vision: 16, military: true, garrison: { infantry: 1, bowmen: 2 } }),
    define({ id: 'large-tower', name: 'Large guard tower', category: 'Military', cost: cost(5, 5), worker: null, territory: 20, vision: 20, military: true, garrison: { infantry: 3, bowmen: 3 } }),
    define({ id: 'lookout-tower', name: 'Lookout tower', category: 'Military', cost: cost(2, 4), worker: null, vision: 30 }),
    define({ id: 'large-residence', name: 'Large residence', category: 'Misc', cost: cost(15, 24), worker: null, residents: { count: 30, interval: 80 } }),
    define({ id: 'woodcutter', name: "Woodcutter's hut", category: 'Building', cost: cost(2, 2), worker: 'woodcutter', outputs: doorstep('log'), workflow: { kind: 'harvest', object: 'tree', output: 'log', work: 60, radius: 7 } }),
    define({ id: 'forester', name: "Forester's hut", category: 'Building', cost: cost(3, 1), worker: 'forester', workflow: { kind: 'plant', object: 'sapling', work: 40, radius: 6 } }),
    define({ id: 'stonecutter', name: "Stonecutter's hut", category: 'Building', cost: cost(2, 3), worker: 'stonecutter', outputs: doorstep('stone'), workflow: { kind: 'harvest', object: 'stone', output: 'stone', work: 80, radius: 7 } }),
    define({ id: 'sawmill', name: 'Sawmill', category: 'Building', cost: cost(3, 4), worker: 'sawyer', inputs: doorstep('log'), outputs: doorstep('plank'), workflow: { kind: 'process', inputs: { log: 1 }, outputs: { plank: 1 }, work: 50 } }),
    define({ id: 'fisher', name: "Fisherman's hut", category: 'Food', cost: cost(3, 2), worker: 'fisher', outputs: doorstep('fish'), workflow: { kind: 'extract', resource: 'fish', output: 'fish', work: 80, radius: 6 } }),
    define({ id: 'grain-farm', name: 'Grain farm', category: 'Food', cost: cost(6, 6), worker: 'farmer', outputs: doorstep('grain'), workflow: { kind: 'cultivate', plant: 'field', ripe: 'ripe-grain', output: 'grain', work: 40, radius: 5, ground: ['grass', 'earth'], groundRadius: 2 } }),
    define({ id: 'waterworks', name: 'Waterworks', category: 'Food', cost: cost(3, 4), worker: 'waterworker', outputs: doorstep('water'), workflow: { kind: 'extract', resource: 'water', output: 'water', work: 50, radius: 5 } }),
    define({ id: 'mill', name: 'Grain mill', category: 'Food', cost: cost(3, 3), worker: 'miller', inputs: doorstep('grain'), outputs: doorstep('flour'), workflow: { kind: 'process', inputs: { grain: 1 }, outputs: { flour: 1 }, work: 50 } }),
    define({ id: 'bakery', name: 'Bakery', category: 'Food', cost: cost(4, 5), worker: 'baker', inputs: { flour: 8, water: 8 }, outputs: doorstep('bread'), workflow: { kind: 'process', inputs: { flour: 1, water: 1 }, outputs: { bread: 1 }, work: 60 } }),
    define({ id: 'pig-farm', name: 'Pig farm', category: 'Food', cost: cost(6, 6), worker: 'pigfarmer', inputs: { grain: 8, water: 8 }, outputs: doorstep('pig'), workflow: { kind: 'process', inputs: { grain: 1, water: 1 }, outputs: { pig: 1 }, work: 120 } }),
    define({ id: 'slaughterhouse', name: 'Slaughterhouse', category: 'Food', cost: cost(4, 4), worker: 'butcher', inputs: doorstep('pig'), outputs: doorstep('meat'), workflow: { kind: 'process', inputs: { pig: 1 }, outputs: { meat: 1 }, work: 60 } }),
    define({ id: 'coal-mine', name: 'Coal mine', category: 'Metal', cost: cost(4, 1), worker: 'miner', inputs: { bread: 8, meat: 8, fish: 8 }, outputs: doorstep('coal'), workflow: { kind: 'extract', resource: 'coal', output: 'coal', work: 70, radius: 2, food: meal('bread') } }),
    define({ id: 'iron-mine', name: 'Iron mine', category: 'Metal', cost: cost(4, 1), worker: 'miner', inputs: { bread: 8, meat: 8, fish: 8 }, outputs: doorstep('ironore'), workflow: { kind: 'extract', resource: 'ironore', output: 'ironore', work: 70, radius: 2, food: meal('meat') } }),
    define({ id: 'gold-mine', name: 'Gold mine', category: 'Metal', cost: cost(5, 1), worker: 'miner', inputs: { bread: 8, meat: 8, fish: 8 }, outputs: doorstep('goldore'), workflow: { kind: 'extract', resource: 'goldore', output: 'goldore', work: 70, radius: 2, food: meal('fish') } }),
    define({ id: 'iron-smelter', name: 'Iron smelting works', category: 'Metal', cost: cost(4, 6), worker: 'smelter', inputs: { ironore: 8, coal: 8 }, outputs: doorstep('iron'), workflow: { kind: 'process', inputs: { ironore: 1, coal: 1 }, outputs: { iron: 1 }, work: 80 } }),
    define({ id: 'gold-smelter', name: 'Gold smelting works', category: 'Metal', cost: cost(4, 6), worker: 'smelter', inputs: { goldore: 8, coal: 8 }, outputs: doorstep('gold'), workflow: { kind: 'process', inputs: { goldore: 1, coal: 1 }, outputs: { gold: 1 }, work: 80 } }),
    define({ id: 'toolsmith', name: "Tool smith's works", category: 'Metal', cost: cost(3, 5), worker: 'toolsmith', inputs: { iron: 8, coal: 8 }, outputs: { hammer: 8, shovel: 8, axe: 8, saw: 8, pickaxe: 8, scythe: 8, fishingrod: 8 }, workflow: { kind: 'craft', inputs: { iron: 1, coal: 1 }, choices: ['hammer', 'shovel', 'axe', 'saw', 'pickaxe', 'scythe', 'fishingrod'], work: 90 } }),
    define({ id: 'weaponsmith', name: "Weapon smith's works", category: 'Metal', cost: cost(5, 7), worker: 'weaponsmith', inputs: { iron: 8, coal: 8 }, outputs: { sword: 8, spear: 8, bow: 8 }, workflow: { kind: 'craft', inputs: { iron: 1, coal: 1 }, choices: ['sword', 'spear', 'bow'], work: 90 } }),
    define({ id: 'barracks', name: 'Barracks', category: 'Military', cost: cost(4, 5), worker: null, inputs: { sword: 8, spear: 8, bow: 8 } }),
    define({ id: 'winery', name: 'Winery', category: 'Roman', cost: cost(4, 4), worker: 'winegrower', outputs: doorstep('wine'), workflow: { kind: 'cultivate', plant: 'vine', ripe: 'ripe-vine', output: 'wine', work: 40, radius: 4, slope: 2, ground: ['grass', 'earth'], groundRadius: 1 } }),
    define({ id: 'charcoal-maker', name: "Charcoal maker's hut", category: 'Roman', cost: cost(3, 4), worker: 'charcoal-burner', inputs: doorstep('plank'), outputs: doorstep('coal'), workflow: { kind: 'process', inputs: { plank: 5 }, outputs: { coal: 1 }, work: 100 } }),
    define({ id: 'small-temple', name: 'Small temple', category: 'Roman', cost: cost(5, 8), worker: null, inputs: doorstep('wine'), temple: 'small', door: [7, 5] }),
    define({ id: 'large-temple', name: 'Large temple', category: 'Roman', cost: cost(8, 14), worker: null, temple: 'large' }),
    define({ id: 'healers-hut', name: "Healer's hut", category: 'Military', cost: cost(3, 3), worker: 'healer', heal: { radius: 20, spot: [4, 4], ticks: 80 } }),
    defineFrom({ id: 'catapult-hall', name: 'Catapult hall', category: 'Military', cost: cost(5, 7), worker: null, inputs: { plank: 8, iron: 8 }, siege: { kind: 'catapult', buildInputs: { plank: 4, iron: 2 }, buildWork: 160, ammoGood: 'stone', ammoPerGood: 1, maxAmmo: 10, health: 160, damage: 35, range: [4, 14], reloadTicks: 60, stepTicks: 14 } }, workshopSource(['plank', 'iron'])),
    defineFrom({ id: 'shipyard', name: 'Shipyard', category: 'Misc', cost: cost(3, 5), worker: null, coastal: true, coast: 8, inputs: { plank: 8, iron: 8 }, shipyard: { ferryInputs: { plank: 4, iron: 2 }, cargoInputs: { plank: 6, iron: 2 }, buildWork: 160, ferryCapacity: 15, cargoCapacity: 8, health: 200, stepTicks: 10 } }, REFERENCE_ROMAN_EXTRAS.dockyard as unknown as ReferenceSource),
    defineFrom({ id: 'harbor', name: 'Landing dock', category: 'Misc', cost: cost(2, 4), worker: null, coastal: true, coast: 8, harbor: { capacity: 8 } }, REFERENCE_ROMAN_EXTRAS.harbor as unknown as ReferenceSource),
    defineFrom({ id: 'donkey-farm', name: 'Donkey farm', category: 'Food', cost: cost(6, 6), worker: 'donkey-breeder', inputs: { grain: 8, water: 8 }, donkeyBreed: { inputs: { grain: 1, water: 1 }, work: 120 } }, REFERENCE_ROMAN_EXTRAS.donkey_farm as unknown as ReferenceSource),
    defineFrom({ id: 'marketplace', name: 'Marketplace', category: 'Misc', cost: cost(1, 5), worker: null, door: [2, 1], marketplace: { capacity: 8 } }, REFERENCE_ROMAN_EXTRAS.market_place as unknown as ReferenceSource),
  ],
  movement: { ticksPerStep: 8, slopeTicks: 1, maxClimb: 4, searchLimit: 40000, waitTicks: 6, retries: 4 },
  logistics: { carrierCapacity: 1, groundPileCapacity: 8, assignmentInterval: 4, assignmentsPerPass: 16 },
  population: { carrierRatio: 30, builderLimit: 12, diggerLimit: 8 },
  demolition: { refundFraction: [1, 2] },
  territory: { pioneerWork: 30, pioneerRadius: 1 },
  visibility: { settler: 5, interval: 10 },
  worldMemory: 'last-seen',
  survey: { radius: 3, work: 30, signTicks: 6000 },
  specialistRouting: 'reachable',
  specialistDispatch: 'reachable',
  deliveryRouting: 'reachable',
  constructionSuspension: 'pause-program',
  residenceSuspension: 'pause-arrivals',
  diplomacyConsent: 'mutual',
  diplomacyReplies: 'explicit',
  tradePartners: 'fixed-recipient',
  healerOrders: 'dispatch',
  garrisonOrders: 'reinforce',
  vehicleDamage: 'soldiers-pursue',
  tradeOrders: 'restore-undelivered',
  donkeyDispatch: 'open-orders',
  coastalWater: 24,
  seaLanding: 'own-shore',
  siegeSupply: 'queued',
  siegeDamage: 'impact',
  priestOrders: 'diplomatic',
  interventionValidation: 'require-effect',
  pioneerSites: 'claim-footprint',
  ferryCrews: 'shore-parties',
  thiefOrders: 'hostile-raids',
  geologistOrders: 'recall',
  dockSupply: 'route-orders',
  spentSigns: 'cleared-by-own-mine',
  cargoLoading: 'any-open-order',
  constructionOccupancy: 'current-and-next',
  restingRouting: 'reachable',
  carrierReserve: 'shared',
  storageOrders: 'bounded',
  mineOperations: 'working-area',
  deliveryShares: 'current-weights',
  craftRotation: 'by-workshop',
  constructionReassignment: 'surplus-idle',
  constructionWaiting: 'release-idle',
  groundPileMerging: 'same-owner',
  staffingRouting: 'reachable',
  plantingRouting: 'reachable',
  initialGrowth: 'scheduled',
  military: {
    searchRadius: 30, recruitWork: 40, defendRadius: 2, towerRange: 25, ranks: 3,
    wealth: { good: 'gold', start: [2900, 2200, 1400, 1025, 800, 600, 500, 470, 420, 380, 330, 310, 290, 270, 260, 240, 230, 220, 210, 200, 190, 180, 170, 160, 150, 140, 130, 120, 110], doublings: 9, ownGround: 1000 },
  },
  thieves: { profession: 'thief', health: 100, uncover: 3, search: 30, slowdown: 2 },
  religion: {
    offering: 'wine', offerTicks: 600, promotions: [10, 20, 30, 50, 60, 30], completionManna: 8, priestTicks: 6000, priestLimit: 100, priest: 'priest', castDistance: 10,
    interventions: [
      { id: 'magic-eye', name: 'The Magic Eye', manna: 10, presence: false, radius: 10, seconds: 6 },
      { id: 'grassland-galore', name: 'Grassland Galore', manna: 10, presence: true, radius: 7, from: 'desert', to: 'grass' },
      { id: 'gorgeous-growth', name: 'Gorgeous Growth', manna: 15, presence: true, radius: 10, limit: 1, seconds: 300, percent: 50 },
      { id: 'festering-fear', name: 'Festering Fear', manna: 15, presence: true, radius: 10, limit: 20, seconds: 30, percent: 50 },
      { id: 'heavenly-presents', name: 'Heavenly Presents', manna: 20, presence: true, radius: 3, limit: 5, amount: 8 },
      { id: 'midas-touch', name: 'The Midas Touch', manna: 20, presence: true, radius: 10, limit: 40, from: 'iron', to: 'gold' },
      { id: 'vanishing-resources', name: 'Vanishing Resources', manna: 25, presence: true, radius: 5, percent: 50 },
      { id: 'conversion', name: 'Conversion of the Barbarians', manna: 40, presence: true, radius: 10, limit: 10 },
    ],
  },
  evidence: {
    'initialGrowth': E('https://github.com/stacksjs/the-settlers-iii-remake/issues/234', 'New sessions schedule surviving immature map objects once, after scenario sites are cleared, using their declared growth intervals. Restored sessions retain their saved timer queues. Original Gold initial-object classifications and growth timing remain unobserved.'),
    'plantingRouting': E('https://github.com/stacksjs/the-settlers-iii-remake/issues/233', 'Planting keeps the nearest eight eligible reachable tiles before seeded selection, using the ordinary worker router. This prevents disconnected nearby ground from hiding usable working-area tiles. Original Gold planting distribution and timing remain unobserved.'),
    'specialistRouting': E(sources.spec, 'Automatic specialist duties choose the nearest reachable candidate through the normal movement router. This is engineering recovery behavior, not a Gold executable observation.'),
    'deliveryRouting': U('A carrier must have a route to the pile and a route from the pile to the receiving slot. Distance and entity ID determine priority among reachable options.', 'S3-030'),
    'specialistDispatch': E('https://github.com/stacksjs/the-settlers-iii-remake/issues/230', 'Dispatch selects an idle specialist or a real carrier/tool pair with reachable equipment and duty routes before reserving tools. This is engineering recovery behavior, not a Gold executable observation.'),
    'constructionSuspension': E('https://github.com/stacksjs/the-settlers-iii-remake/issues/35', 'Suspending a construction site pauses its current work program, retaining its progress until resumed. This is engineering pause behavior, not a Gold executable timing observation.'),
    'residenceSuspension': E('https://github.com/stacksjs/the-settlers-iii-remake/issues/232', 'Paused residences retain their remaining arrival interval and add no settlers until resumed. This makes the authored pause control agree with population state; original Gold residence controls and timing remain unobserved.'),
    'constructionOccupancy': E('https://github.com/stacksjs/the-settlers-iii-remake/issues/193', 'Construction rejects outside settlers on the footprint or already stepping onto it. This prevents physical enclosure during movement; original Gold construction behavior remains unobserved.'),
    'restingRouting': E('https://github.com/stacksjs/the-settlers-iii-remake/issues/201', 'Resting settlers choose a free tile reachable through the ordinary movement edges and civilian territory constraints. This prevents impossible repeated resting orders; original Gold crowd behavior remains unobserved.'),
    'storageOrders': U('Reserve a pile as soon as a delivery is assigned. Pausing a storage area blocks new deposits and permits existing trips and withdrawals.', 'S3-034'),
    'carrierReserve': U('The reserve counts all carriers who will remain after current assignments. Haulers stay on their routes. A specialist collecting a tool has already left the reserve.', 'S3-035'),
    'mineOperations': U('A shifted mining area selects owned deposits on the next descent. Suspended and depleted mines stop requesting food. Current loads and reservations finish.', 'S3-043'),
    'deliveryShares': U('Changing a delivery weight starts a fresh split for that good among consumers. Previous assignments stand.', 'S3-047'),
    'craftRotation': U('Per-owner rotations by workshop type prevent one smith from advancing another trade. Urgent batches and queue edits affect waiting goods only.', 'S3-045'),
    'constructionReassignment': E('https://github.com/paulwedeck/settlers-remake/blob/6ad8c4230a4aa4cd21840f8cb59a38344e41c3e0/jsettlers.logic/src/main/java/jsettlers/logic/map/grid/partition/manager/PartitionManager.java', 'Return surplus jobless builders and diggers to carriers through physical tool recovery. The pinned remake reconciles profession caps periodically and drops the real tool; this engineering profile uses its existing staffing cadence and absolute limits. Exact original Gold timing and percentage behavior remain unobserved. See issue204.'),
    'groundPileMerging': E('https://github.com/stacksjs/the-settlers-iii-remake/issues/205', 'A physical ground drop merges only into a compatible pile owned by the dropping player. This protects per-player conservation without transferring or granting goods. Exact original Gold ground-pile behavior remains unobserved.'),
    'staffingRouting': E('https://github.com/stacksjs/the-settlers-iii-remake/issues/206', 'Choose idle skilled workers and real tool/carrier pairs whose routes to the actual work destination succeed through the ordinary movement router. Unreachable workers remain where they are. This is engineering staffing behavior, not an original Gold observation.'),
    'worldMemory': E('https://github.com/paulwedeck/settlers-remake/blob/6ad8c4230a4aa4cd21840f8cb59a38344e41c3e0/jsettlers.logic/src/main/java/jsettlers/algorithms/fogofwar/FogOfWar.java', 'Freeze landscape, height and persistent map-object poses on loss of sight, as recordHidden and HiddenMapObject do. Renewed sight clears the snapshot. Current building visibility still uses this engine\'s any-footprint policy. Supported objects are its trees, stone, growing plants, building poses, piles and survey-marker poses. Player forecasts use the same router with remembered terrain and obstruction inputs, while actual movement still reads the world. Fleeting settlers, effects and airborne arrows are not remembered. This is pinned remake evidence, not original Gold observations.'),
    'tickRate': U('Original clock rate and speed settings are unobserved; 20 ticks per second is an engineering choice.', 'S3-002'),
    'goods': M(sources.jobs, 'Roman goods named by the occupations and production chains; complete catalog requires decoded content.', 'S3-007'),
    'tools': M(sources.jobs, 'Tool requirements: builders hammer, diggers shovel, woodcutter axe, stonecutter and miner pick, farmer scythe, fisherman rod, smiths hammer.', 'S3-031'),
    'terrain': E(`${sources.reference}/jsettlers.common/src/main/java/jsettlers/common/landscape/ELandscapeType.java and OriginalLandscape.java`, 'All 37 source identities, 29 original codes, source partition flags, resource groups, material selectors and phase policies follow the pinned reference remake.'),
    'constructionWaiting': E(sources.spec, 'Builders without materials return to the available crew, allowing earlier supplied sites to reuse their real tools instead of deadlocking behind a starved site.'),
    'terrain.moveCost': U('Traversal costs are engineering placeholders, not original observations.', 'S3-026'),
    'buildings.ground': E(`${sources.reference}/jsettlers.common/src/main/resources/jsettlers/common/buildings/roman and BuildingVariant.java#getRequiredGroundTypeAt`, 'Roman XML ground sets apply to sites and their protected border; mine origins require mountain or inner mountain border.'),
    'production.ground': E(`${sources.reference}/jsettlers.logic/src/main/java/jsettlers/logic/map/grid/MainGrid.java`, 'Tree planting requires grass or flattened grass; corn requires grass or earth within two tiles and vines within one. Waterworkers collect rivers and fishers sea water.'),
    'objects': U('Tree regrowth, stone quantity and crop timing are unobserved.', 'S3-041'),
    'professions': M(sources.jobs, 'Occupation and tool pairing; specialist status follows the manual occupation descriptions.', 'S3-031'),
    'professions.geologist.tool': U('Geologist tool is not explicit in the manual text.', 'S3-048'),
    'professions.pioneer.tool': U('Pioneer tool requirement is not stated in the manual text.', 'S3-048'),
    'movement': U('Movement, slope and occupancy timings are placeholders; the reference remake documents changed movement speed.', 'S3-027'),
    'movement.searchLimit': E(sources.spec, 'Bounded routing search is an engineering safety limit.'),
    'logistics.groundPileCapacity': M(sources.economy, 'Craftsmen stop when eight goods lie before the door; storage areas hold six piles of eight.', 'S3-029'),
    'logistics.carrierCapacity': U('Single-good carrier loads match observed sprites but are not yet an admitted observation.', 'S3-030'),
    'logistics.assignmentInterval': E(sources.spec, 'Scheduling cadence is an engineering decision and is not original behavior.'),
    'logistics.constructionFirst': M(sources.economy, 'Delivery of goods to building sites has priority over delivery to storage areas.', 'S3-034'),
    'population': M(sources.economy, 'Minimum carrier ratio applies to newly added settlers; builder and digger ratios are player controls.', 'S3-035'),
    'population.values': U('Default ratios and limits are placeholders.', 'S3-035'),
    'demolition': M(sources.demolish, 'Half of the materials needed for construction become available after demolition.', 'S3-033'),
    'territory': U('Castle and large tower radii and the pioneer work rate are unobserved.', 'S3-038'),
    'buildings.small-tower.territory': E('https://github.com/stacksjs/the-settlers-iii-remake/blob/main/docs/content/map-decode-receipt.json', 'The Amazons demo maps Map/TUTORIAL/T1.MAP and Map/SINGLE/demo.map store tile ownership as the union of discs around their sixteen small towers: a tile is held when dx*dx - dx*dy + dy*dy from the tower is at most 966, with the tiles at exactly 967 held in some cases and not others. Decoded map bytes checked in tests/unit/engine-original.test.ts, not an observation of a tower completed in play.'),
    'visibility': U('Vision radii and refresh cadence are placeholders.', 'S3-036'),
    'survey': U('Geologist survey radius, timing and sign lifetime are unobserved.', 'S3-037'),
    'professions.soldiers': E(`${sources.reference}/jsettlers.common/src/main/java/jsettlers/common/movable/EMovableType.java and jsettlers.logic/src/main/java/jsettlers/logic/constants/Constants.java`, 'Soldier health and strength by rank, melee and pike reach, bow range 7 to 15 and 25 from towers, and one second between blows (1.2 for bows) follow the reference remake; not original observations.'),
    'military': U('Recruitment time, search radius in this engine and defence reach are placeholders; the search radius and tower bow range follow reference constants.', 'S3-053'),
    'military.wealth': E(`${sources.reference}/jsettlers.logic/src/main/java/jsettlers/logic/player/CombatStrengthInformation.java and SoldierMovable.java#getCombatStrength`, 'Damage scales with ln(gold + start) / (9 ln 2) by number of players, at least full strength on own ground, as the reference computes it; the manual confirms only that gold strengthens soldiers.'),
    'religion': E(`${sources.reference}/jsettlers.logic/src/main/java/jsettlers/logic/buildings/others/TempleBuilding.java, buildings/spawn/BigTemple.java and player/MannaInformation.java`, 'One wine every 30 seconds for one manna, promotion costs 10, 20, 30, 50, 60, 30 in order with no class more than a rank ahead of another, 8 manna once for a completed large temple and at most 100 priests per large temple follow the reference remake.'),
    'religion.interventions': M(`${sources.military} (Jupiter's Acts of Divine Intervention)`, 'Eight Roman interventions and what each does: the Magic Eye lifts fog and needs no priest nearby, Grassland Galore turns desert to grass, Gorgeous Growth speeds grain and grapes, Festering Fear halves enemy damage in your homeland for a short time, Heavenly Presents rains goods, the Midas Touch turns iron into gold, Vanishing Resources halves enemy mine resources, and Conversion wins enemy soldiers over.', 'S3-058'),
    'religion.interventions.values': E(`${sources.reference}/jsettlers.common/src/main/java/jsettlers/common/movable/ESpellType.java, EEffectType.java and jsettlers.logic/src/main/java/jsettlers/logic/movable/military/MageMovable.java`, 'Manna costs rising by a tenth per use, radii, limits, a 6 second eye, a 300 second growth effect at double speed, 30 seconds of half damage, up to 5 gift piles of up to 8 goods, up to 40 iron, half resources, up to 10 converted soldiers and a 10 tile casting distance follow the reference remake.'),
    'thieves': M(`${MANUAL}/in_menu/menu.htm#Moving and Using Thieves (sha256 6823c1be372ce3c6905d09753d867ecd637e6cd2c5bfa3e26ea5fd161be516bb)`, 'Thieves are converted from carriers, look like carriers to opponents until they come too near an enemy soldier, who then pursues them, pilfer goods when ordered with ALT, and are slow while carrying loot home.', 'S3-055'),
    'thieves.values': E(`${sources.reference}/jsettlers.logic/src/main/java/jsettlers/logic/movable/specialist/ThiefMovable.java and jsettlers.common/src/main/java/jsettlers/common/movable/EMovableType.java`, 'Health 100 and a 30 tile search for goods on foreign land follow the reference remake. The uncovering distance of 3 and the doubled step time while carrying are placeholders.'),
    'buildings.healers-hut.heal': E(`${sources.reference}/jsettlers.logic/src/main/java/jsettlers/logic/movable/civilian/HealerMovable.java and buildings/roman/hospital.xml`, 'The healer calls the most wounded soldier of his player within 20 tiles of the work area to the heal spot and restores full health, one treatment per four seconds; the manual confirms healers return wounded soldiers to health. Soldiers carrying out an order are not called, since the manual has the player send wounded soldiers to the healer.'),
    'religion.offerings': M(`${MANUAL}/ec_build/building.htm#Small Temple (sha256 10dcbad8d7c02a7873b263f1db81e7561368467f429c4b6b6113758122d65a9e)`, 'The small temple transforms wine offerings into manna; promotion needs manna, every promotion costing more than the one before.', 'S3-057'),
    'religion.priestTicks': M(`${MANUAL}/ec_build/building.htm#Large Temple (sha256 10dcbad8d7c02a7873b263f1db81e7561368467f429c4b6b6113758122d65a9e)`, 'A new priest every five minutes once a large temple stands; the reference remake uses ten minutes.', 'S3-057'),
    'objects.vine': E(`${sources.reference}/jsettlers.logic/src/main/java/jsettlers/logic/objects/growing/Wine.java and map/grid/MainGrid.java#isWinePlantable`, 'Vines ripen after nine minutes and are planted on grass beside a height difference of two, with no vine along that slope. Withering after three unharvested minutes is not modelled yet.'),
    'buildings.winery.workflow': M(`${MANUAL}/ec_build/building.htm#Winery (sha256 10dcbad8d7c02a7873b263f1db81e7561368467f429c4b6b6113758122d65a9e)`, 'Grapes grow on sloping terrain in the selected work area; the wine-grower needs no tool. The reference work radius is 4.', 'S3-056'),
    'buildings.small-temple.door': U('The reference places the small temple door inside its footprint, where it only marks the offering bowl; the engine uses the wine pile as the entrance until the original is observed.', 'S3-057'),
    'buildings.charcoal-maker.recipe': M(`${MANUAL}/ec_build/building.htm#Charcoal Maker's hut (sha256 10dcbad8d7c02a7873b263f1db81e7561368467f429c4b6b6113758122d65a9e)`, 'Five boards make one piece of charcoal, usable wherever coal is needed.', 'S3-056'),
    'military.promotion': M(sources.military, 'Promotion affects soldiers recruited afterwards; existing soldiers keep their rank.', 'S3-057'),
    'buildings.garrison': E(`${sources.reference}/jsettlers.common/src/main/resources/jsettlers/common/buildings/roman (occupyer entries)`, 'A small tower holds one infantry place and two bowman places, a large tower three and three, the castle five and six.'),
    'buildings.vision': U('Building sight is scaled from the reference view distances (tower 38, large tower 40, castle 40, lookout 50) to this engine\'s placeholder settler sight; territory radii of the towers are unobserved.', 'S3-036'),
    'buildings.large-residence.residents': U('Resident count and arrival interval are unobserved.', 'S3-035'),
    'buildings.barracks.cost-discrepancy': U('The manual table gives 4 planks and 5 stone; the reference definition gives 5 planks and 4 stone. The manual candidate is used until observed.', 'S3-007'),
    ...Object.fromEntries([
      'castle', 'storage', 'small-residence', 'medium-residence', 'small-tower', 'woodcutter', 'forester', 'stonecutter', 'sawmill', 'fisher', 'grain-farm', 'waterworks', 'mill', 'bakery', 'pig-farm', 'slaughterhouse',
      'coal-mine', 'iron-mine', 'gold-mine', 'iron-smelter', 'gold-smelter', 'toolsmith', 'weaponsmith', 'barracks', 'winery', 'charcoal-maker', 'small-temple', 'large-temple', 'healers-hut', 'large-tower', 'lookout-tower', 'large-residence',
    ].flatMap(id => [
      [`buildings.${id}.cost`, M(sources.table, 'Roman wood (planks) and stone columns of the building material table.', 'S3-032')],
      [`buildings.${id}.geometry`, E(`${sources.reference}/jsettlers.common/src/main/resources/jsettlers/common/buildings/roman (sha256 ${(REFERENCE_GEOMETRY as Record<string, { sha256: string }>)[id]!.sha256})`, 'Blocked and protected tiles, door, pile positions and builder spots from the reference remake definition; not yet compared with original building data.')],
      [`buildings.${id}.timing`, U('Levelling, construction and work-cycle durations are unobserved.', 'S3-032')],
    ])),
    'buildings.storage.storage': M(sources.economy, 'A storage area has six piles of eight pieces each.', 'S3-034'),
    'buildings.castle.storage': U('Castle storage behavior is unobserved; it reuses storage-area piles as a placeholder.', 'S3-034'),
    'buildings.small-residence.residents': U('Resident counts and arrival intervals are unobserved.', 'S3-035'),
    'buildings.medium-residence.residents': U('Resident counts and arrival intervals are unobserved.', 'S3-035'),
    'buildings.mines.food': M(sources.jobs, 'Preferred meals: iron miners meat, coal miners bread, gold miners fish; the economy page cites ten versus two descents for a gold miner.', 'S3-043'),
    'buildings.recipes': M(sources.economy, 'Production chains: farm, mill, waterworks, bakery; farm, pig farm, slaughterhouse; iron and coal mines, smelting, tool and weapon smiths. Quantities per cycle are unobserved.', 'S3-042'),
    'buildings.catapult-hall.cost': M(sources.table, 'Roman Catapult Hall manual construction cost: 5 planks, 7 stone.', 'S3-062'),
    'buildings.catapult-hall.geometry': U('The reference remake omits siege halls; engineering 2x2 workshop geometry is used until observed.', 'S3-062'),
    'buildings.catapult-hall.siege': M(sources.military, 'Catapults are built from delivered goods, fire stone ammunition, cannot cross forests, stone fields or mountains, and destroy enemy buildings; exact build costs, health, damage and timings are engineering placeholders.', 'S3-062'),
    'buildings.shipyard.cost': M(sources.table, 'Roman Shipyard manual construction cost: 3 planks, 5 stone.', 'S3-065'),
    'buildings.shipyard.geometry': E(`${sources.reference}/jsettlers.common/src/main/resources/jsettlers/common/buildings/roman/dockyard.xml (sha256 ${REFERENCE_ROMAN_EXTRAS.dockyard.sha256})`, 'Coastal shipyard footprint, door, piles and builder spots from the pinned reference remake.'),
    'diplomacyReplies': U('Replies check the current relation and both offers. Exact negotiation rules are unobserved.', 'S3-069'),
    'healerOrders': U('A wounded field soldier may withdraw to a reachable staffed hut. Automatic treatment respects other duties. Dispatch and interruption priorities are unobserved.', 'S3-055'),
    'garrisonOrders': U('A fort can call reachable infantry or bowmen and release a spare defender to hold ground. The last guard stays inside. Dispatch priorities are unobserved.', 'S3-054'),
    'tradePartners': U('Each route names its recipient. A change of owner or war pauses overland orders and cancels sea orders. Cargo returns to its sender. Exact return rules are unobserved.', 'S3-069'),
    'diplomacyConsent': U('Peace and alliance take both players: one side offers and the other answers; war needs one. The manual describes alliances between players but not how they are agreed.', 'S3-069'),
    'vehicleDamage': U('Soldiers strike enemy siege engines and donkeys beside them, and bowmen also ships in range, with their ordinary blows; a soldier with no enemy soldier to fight goes to one he sees. Whether and how the original lets these be destroyed is not observed.', 'S3-062'),
    'tradeOrders': U('A good that comes home undelivered counts toward its order again. How the original accounts for an interrupted delivery is not observed.', 'S3-069'),
    'donkeyDispatch': U('A donkey whose marketplace has no open order goes to the own marketplace with open orders and the fewest donkeys. How the original shares donkeys between marketplaces is not observed.', 'S3-067'),
    'coastalWater': U('Water counts as coast when at least 24 tiles of it are connected; an engineering value that excludes ponds.', 'S3-065'),
    'spentSigns': U('A player whose own mine digs the last ore from under one of their survey signs sees that sign read empty. The player watched the deposit run out, so nothing hidden is told; whether the original updates a sign this way is not observed.', 'S3-045'),
    'pioneerSites': U('An assigned pioneer expands the existing border one tile at a time to cover a planned building. Site selection and order timing are unverified.', 'S3-038'),
    'ferryCrews': U('Carriers walk to stationary ferries and pioneers can receive individual orders. Boarding and landing ranges remain unverified.', 'S3-066'),
    'geologistOrders': U('An individual geologist can change surveys or walk back to reachable owned ground before returning to carrying. Recall destination and timing await original observations.', 'S3-048'),
    'thiefOrders': U('Only hostile goods are eligible for theft. Thieves can be recalled and carry loot to reachable home territory. Exact diplomacy, detection and return behavior are unverified.', 'S3-055'),
    'priestOrders': U('Walk within casting range, respect peace and alliances at cast time and refresh repeated effects. Exact intervention movement, cancellation and stacking behavior are unverified.', 'S3-057'),
    'interventionValidation': U('An intervention that finds no eligible target or terrain in range fails without spending manna or raising its cast count. Exact original no-target behavior is unverified.', 'S3-058'),
    'siegeDamage': U('A shot spends ammunition on launch and damages its target on arrival only if the building is still hostile. Exact timing and ceasefire behavior are unverified.', 'S3-062'),
    'siegeSupply': U('Supply outstanding siege orders only, return unused goods, route to reachable ammunition and clear invalid targets before saving. Exact workshop, movement and cancellation behavior is unverified.', 'S3-062'),
    'dockSupply': U('Carriers bring a landing dock the goods its cargo ships still have on order, up to the dock\'s capacity of each, after every consumer and before storage. The manual has goods brought to the landing dock for shipping; amounts and priority are not observed.', 'S3-068'),
    'cargoLoading': U('A cargo ship loads the first open order that has goods waiting, as donkeys do. How the original orders its loading is not observed.', 'S3-068'),
    'seaLanding': U('A cargo ship may unload on its owner\'s own shore, which is how land across the water receives its first goods. The manual describes trade ships sailing to a set destination; the exact rule is not observed.', 'S3-068'),
    'buildings.shipyard.coast': U('Water within 8 tiles, the distance at which ships are launched and dock; an engineering value.', 'S3-065'),
    'buildings.harbor.coast': U('Water within 8 tiles, the distance at which ships dock; an engineering value.', 'S3-068'),
    'buildings.shipyard.rules': M(`${MANUAL}/ec_trade/trade.htm`, 'Shipyards stand on coasts and construct ferries and cargo vessels from delivered planks and iron; exact quantities, capacities and timings are engineering placeholders.', 'S3-065'),
    'buildings.harbor.cost': M(sources.table, 'Roman Landing Dock manual construction cost: 2 planks, 4 stone.', 'S3-068'),
    'buildings.harbor.geometry': E(`${sources.reference}/jsettlers.common/src/main/resources/jsettlers/common/buildings/roman/harbor.xml (sha256 ${REFERENCE_ROMAN_EXTRAS.harbor.sha256})`, 'Landing dock footprint, door, piles and builder spots from the pinned reference remake.'),
    'buildings.donkey-farm.cost': U('Donkey farm construction cost uses the pig farm manual cost placeholder until observed.', 'S3-067'),
    'buildings.donkey-farm.geometry': E(`${sources.reference}/jsettlers.common/src/main/resources/jsettlers/common/buildings/roman/donkey_farm.xml (sha256 ${REFERENCE_ROMAN_EXTRAS.donkey_farm.sha256})`, 'Donkey farm footprint, door, piles and builder spots from the pinned reference remake.'),
    'buildings.donkey-farm.recipe': M(`${MANUAL}/ec_trade/trade.htm#Goods Transport by Land`, 'Donkey farmers feed grain and water to breed physical transport donkeys that can cross outside borders; cycle timing is an engineering placeholder.', 'S3-067'),
    'buildings.marketplace.cost': M(sources.table, 'Roman Marketplace manual construction cost: 1 plank, 5 stone.', 'S3-067'),
    'buildings.marketplace.geometry': E(`${sources.reference}/jsettlers.common/src/main/resources/jsettlers/common/buildings/roman/market_place.xml (sha256 ${REFERENCE_ROMAN_EXTRAS.market_place.sha256})`, 'Marketplace footprint, door, piles and builder spots from the pinned reference remake.'),
  },
}))
