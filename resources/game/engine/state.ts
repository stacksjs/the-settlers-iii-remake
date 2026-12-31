import type { Direction, Point } from './geometry'
import type { MissionState } from './mission'
import type { RandomState } from './random'
import type { Goods } from './rules'

export interface MapState {
  width: number, height: number
  /** Index into rules.terrain. */
  terrain: Uint8Array
  elevation: Uint8Array
  /** 0 or 1 + index into rules.goods, with remaining quantity. */
  resource: Uint8Array, resourceAmount: Uint16Array
  /** 0 or 1 + index into rules.objects, with quantity and the tick it last changed. */
  object: Uint8Array, objectAmount: Uint16Array, objectSince: Uint32Array
  /** 0 for unowned, otherwise the owning player id. */
  owner: Uint8Array
  /** Original map object id of drawn-only scenery, 0 for none. The simulation and its checksums never read it. */
  scenery?: Uint8Array
}

export interface PlayerSettings {
  carrierRatio: number, builderLimit: number, diggerLimit: number
  /** Goods earlier in this list are transported first. */
  transportPriority: string[]
  /** Relative tool-smith weights and urgent single orders (S3-045). */
  toolWeights: Record<string, number>, urgentTools: string[]
  /** Goods carriers move from doorsteps into storage areas. */
  stored: string[]
  /** Barracks orders: recruit whenever weapons and carriers allow, or work through a queue per class. */
  recruit?: {
    automatic: boolean
    queue: Record<string, number>
    /** Optional target recruitment mix shares (0..100 per class) used when automatic recruitment is active. */
    ratios?: Record<string, number>
    /** When true, holds barracks recruitment for any class not yet promoted to maximum rank (Rank 3). */
    waitForRank3?: boolean
  }
  /** Global tower auto-fill policy: 'balanced' (default), 'border-first', or 'manual'. */
  garrisonPolicy?: 'balanced' | 'border-first' | 'manual'
  /** Optional HP threshold percentage (0 = off, 30, or 50) at which wounded field soldiers auto-retreat toward healers/forts. */
  autoRetreatPercent?: number
  /** Rank given to soldiers recruited from now on; existing soldiers keep theirs. */
  rank?: number
  /** Distribution of goods: per good, how large a share each consuming building type receives (0 to 10, default 1). */
  distribution?: Record<string, Record<string, number>>
}
export interface Sign { tile: number, good: string | null, amount: number, until: number }
/** Frozen presentation only. Hidden inventories, jobs and diagnostics are never retained. */
export interface RememberedBuilding { id: number, owner: number, type: string, x: number, y: number, phase: Building['phase'], workRemaining: number, elevation: number }
export interface RememberedStack { id: number, owner: number, tile: number, good: string, amount: number, elevation: number }
export interface RememberedSign { tile: number, good: string | null, amount: number, elevation: number }
export interface WorldMemory {
  terrain: Uint8Array, elevation: Uint8Array, object: Uint8Array, amount: Uint16Array, age: Uint32Array
  buildings: RememberedBuilding[], stacks: RememberedStack[], signs: RememberedSign[]
}
export interface Player {
  id: number, name: string, civilization: string, controller: 'human' | 'computer' | 'observer'
  hardcore?: boolean
  settings: PlayerSettings
  explored: Uint8Array, visible: Uint8Array
  /** Only populated while explored land is outside sight. Absent in earlier profiles. */
  memory?: WorldMemory
  signs: Sign[]
  craftCursor: number
  craftCursors?: Record<string, number>
  /** Manna and promotion progress, once a rules profile has religion. Levels count promotions per soldier class. */
  religion?: Religion
  /** Input deliveries per good and type. Current rules count consumer assignments since the last change of shares for that good. */
  delivered?: Record<string, Record<string, number>>
}
export interface Religion {
  manna: number, produced: number, promotions: number, levels: Record<string, number>, templeLost: boolean
  /** How often each intervention has been cast; each use raises the next cost. */
  casts?: Record<string, number>
}
/** A timed effect an intervention left on a settler, cast by a player. */
export interface Effect { kind: 'growth' | 'fear' | 'morale' | 'shield' | 'motivate' | 'frozen' | 'no-arrows', until: number, caster: number }
/** Land a Magic Eye keeps visible to a player until a tick. */
export interface Eye { player: number, tile: number, radius: number, until: number }

export type Op =
  | { op: 'go', tile: number, adjacent?: boolean }
  | { op: 'work', ticks: number }
  | { op: 'do', effect: string, args?: Record<string, number | string> }
  | { op: 'enter', building: number }
  | { op: 'leave' }
export interface Program { kind: string, ref: number, steps: Op[], pc: number }

export type Action = 'idle' | 'walking' | 'waiting' | 'working' | 'inside'
/** Present only on soldiers. Order is a target tile, -1 for none or -2 while holding a chosen position; attack and garrison are building ids or 0. */
export interface Soldier {
  rank: number, health: number, cooldown: number, order: number, attack: number, garrison: number
  /** Further destinations after the current order, at most three waypoints in all. */
  route?: number[]
  /** The two ends of a patrol: where the soldier started and the turn-around point. */
  patrol?: [number, number]
  /** A forced move ignores enemies until the soldier arrives. */
  forced?: boolean
  /** The healer's hut that called this wounded soldier for treatment. */
  treatment?: number
  /** Combat stance: aggressive (default) pursues spotted foes; hold fights in range without breaking rank. */
  stance?: 'aggressive' | 'hold'
}
/**
 * Present only on thieves: remaining health, the players whose soldiers have seen
 * through the disguise, and the current order: a target tile, the tile to bring
 * loot back to, and whether to pilfer there or only go.
 */
export interface Thief { health: number, uncovered: number[], target: number, home: number, steal: boolean }
/** An arrow or siege shot in flight. Legacy siege arcs carry zero damage because their hit already resolved. */
export interface Projectile { id: number, owner: number, from: number, to: number, target: number, damage: number, fired: number, arrives: number, kind?: 'arrow' | 'boulder' | 'bolt' | 'cannonball' | 'wave' }
/** A siege engine (catapult, ballista, cannon, or war gong). Moves on open ground only and consumes physical ammunition. */
export interface SiegeEngine {
  id: number, owner: number, kind: 'catapult' | 'ballista' | 'cannon' | 'war-gong'
  x: number, y: number, dir: Direction
  health: number, ammo: number, cooldown: number
  next: number, path: number[], step: number, stepTicks: number
  order: number, attack: number, resupply?: boolean, outOfAmmoReported?: boolean
}
/** Diplomatic standing between two players. Absent entries default to 'war'. */
export type DiplomaticStatus = 'war' | 'peace' | 'ally'
/** A vessel built at a shipyard: ferries transport settlers; cargo ships haul physical goods between harbors. */
export interface Ship {
  id: number, owner: number, kind: 'ferry' | 'cargo'
  x: number, y: number, dir: Direction, health: number
  next: number, path: number[], step: number, stepTicks: number
  order: number
  /** Settler ids physically embarked aboard a ferry. */
  passengers: number[]
  /** Goods physically carried aboard a cargo ship. */
  cargo: { good: string, owner: number, counted?: true }[]
  /** Assigned sea cargo route between two harbors. */
  /** With `toTile`, the ship unloads on its owner's shore at that land tile and `toHarbor` is 0. */
  route?: { fromHarbor: number, toHarbor: number, recipient?: number, toTile?: number, orders: { good: string, remaining: number }[], leg: 'load' | 'to-dest' | 'unload' | 'to-origin' }
}
/** A bred transport animal carrying physical goods along overland marketplace routes, including outside borders. */
export interface Donkey {
  id: number, owner: number, x: number, y: number, dir: Direction, health: number
  next: number, path: number[], step: number, stepTicks: number
  cargo: string | null, cargoOwner?: number
  /** The carried good was counted against a quantity order when it was loaded, and counts again if it comes home undelivered. */
  counted?: true
  marketplace: number, leg: 'idle' | 'to-load' | 'to-dest' | 'to-home', waypointIndex?: number
}
/** One overland trade route managed by a marketplace (manual: one route per marketplace). */
export interface TradeRoute {
  target: number
  targetBuilding?: number
  /** Intended owner of the delivered goods, including ground drops. */
  recipient?: number
  waypoints?: number[]
  orders: { good: string, remaining: number }[]
  paused?: boolean
}
export interface PioneerPlot extends Point { building: string }

export interface Settler {
  id: number, owner: number, profession: string, tool: string | null
  x: number, y: number, dir: Direction
  action: Action
  /** Tile being entered and remaining lattice path, both as tile indices. */
  next: number, path: number[], step: number, stepTicks: number
  waited: number, retries: number
  /** True while this settler holds its resting tile; walkers pass through others. */
  holding: boolean
  cargo: string | null
  program: Program | null
  workplace: number, inside: number
  diagnostic: string | null
  /** Remains a proposal after the border closes. Only a build command starts construction. */
  plot?: PioneerPlot
  soldier?: Soldier
  thief?: Thief
  /** Interventions acting on this settler. */
  effects?: Effect[]
  /** A priest's ordered intervention and its target tile. */
  cast?: { spell: string, tile: number }
  /** Ship id while embarked aboard a ferry. */
  aboard?: number
}

export type StackRole = 'ground' | 'input' | 'output' | 'construction' | 'storage'
export interface Stack { id: number, owner: number, tile: number, building: number, role: StackRole, good: string, amount: number, capacity: number, reservedOut: number, reservedIn: number }

export type Phase = 'leveling' | 'building' | 'active'
export interface Building {
  id: number, owner: number, type: string, x: number, y: number
  phase: Phase, suspended: boolean, order: number
  /** Leveling target and remaining elevation units to move. */
  target: number, levelRemaining: number
  /** Construction units consumed by builders. */
  used: Goods, workRemaining: number
  worker: number, workers: number[]
  workArea: Point
  /** Production state: current cycle progress and the goods it has committed. */
  cycle: number, cycleGoods: Goods, meals: number, shortage: string | null
  residents: number
  /** Arrival deadline, or remaining ticks while a pause-arrivals residence is suspended. */
  nextResident: number
  /** Remaining structural health once damaged by siege fire. */
  health?: number
  /** Remaining wooden gatehouse door HP when gatehouse doors are enabled. */
  doorHealth?: number
  /** Last simulation tick the gatehouse door was struck (for 5s out-of-combat regen). */
  doorHitTick?: number
  /** Queued siege engines waiting to be constructed at a siege hall. */
  siegeQueue?: number
  /** Queued vessels waiting to be constructed at a shipyard. */
  shipQueue?: ('ferry' | 'cargo')[]
  /** Active overland trade route configured on a marketplace. */
  tradeRoute?: TradeRoute
  /** Optional rally flag point on a barracks where freshly recruited soldiers assemble. */
  rally?: Point
  /** Optional single-good specialization on a storage building, overriding player.settings.stored. */
  specializedGood?: string
}

export type Job =
  | { id: number, kind: 'deliver', owner: number, good: string, source: number, target: number, carrier: number, picked: boolean }
  | { id: number, kind: 'equip', owner: number, tool: string | null, source: number, settler: number, profession: string, building: number, picked: boolean }

/** Goods accounting per player: end stock = created + produced + recovered + gained - consumed - destroyed - equipped - lost. */
export interface Ledger {
  created: Goods, produced: Goods, recovered: Goods, consumed: Goods, destroyed: Goods, equipped: Goods, births: number, deaths: number, transitions: number
  /** Goods that changed owner through capture, received and lost. Absent until the first capture. */
  gained?: Goods, lost?: Goods
  /** People won over from other players and lost to them. */
  joined?: number, left?: number
  /** Cumulative military buildings captured from and lost to enemies. */
  captures?: number, buildingsLost?: number
}
export interface GameEvent { tick: number, player: number, type: string, text: string, tile?: number, entity?: number }

export interface Command { tick: number, player: number, seq: number, type: string, [key: string]: unknown }
export interface CommandResult { tick: number, player: number, seq: number, type: string, ok: boolean, reason?: string }

export interface State {
  schema: 1
  tick: number
  random: RandomState
  nextId: number
  map: MapState
  players: Player[]
  settlers: Map<number, Settler>
  buildings: Map<number, Building>
  stacks: Map<number, Stack>
  jobs: Map<number, Job>
  /** Object tiles claimed by a worker program, mapped to the settler id. */
  claims: Map<number, number>
  /** Scheduled object growth as [tick, tile], ordered by tick then tile. */
  growth: [number, number][]
  /** Player accounts and, when present, account 0 for unclaimed supplies. */
  ledger: Record<number, Ledger>
  events: GameEvent[]
  results: CommandResult[]
  /** Failed source/target pairings and other retries suppressed until a tick, so unreachable work cannot spin. */
  cooldowns: Map<string, number>
  /** Commands accepted for future ticks, executed in (tick, player, seq) order. */
  pending: Command[]
  /** Objective and trigger progress for a scenario mission, saved with the world. */
  mission: MissionState | null
  /** Arrows in flight. Absent in saves made before soldiers existed. */
  projectiles?: Projectile[]
  /** Magic Eyes still open. */
  eyes?: Eye[]
  /** Active siege engines on the map. Absent until the first siege engine is constructed. */
  siege?: SiegeEngine[]
  /** Active ships on water. Absent until the first ship is constructed. */
  ships?: Ship[]
  /** Active transport donkeys. Absent until the first donkey is bred. */
  donkeys?: Donkey[]
  /** Diplomatic relations keyed by "minId:maxId". Absent pairs default to 'war'. */
  diplomacy?: Record<string, DiplomaticStatus>
  /** Optional resource depletion mode ('scarce' 0.5x deposits, 'normal' default, 'rich' 2x deposits, 'infinite' inexhaustible deposits). */
  depletion?: 'scarce' | 'normal' | 'rich' | 'infinite'
  /** Optional per-tile carrier wear counters; worn tiles (>= 6) grant +20% footpath movement speed. */
  trails?: Uint8Array
  /** Optional combat fidelity rules (gatehouse doors, pikeman 50% armor, high-ground bonus, Egyptian gem wealth, 4-faction siege effects). */
  combatRules?: { gatehouseDoors?: boolean, pikemanArmor?: boolean, elevationBonus?: boolean, gemWealth?: boolean, factionSiegeEffects?: boolean }
  /** Optional compound spell cost escalation percentage per cast (0, 10, 25, or 50). */
  spellCostIncrease?: number
  /** Optional simulation tick until which all hostile combat and siege actions are blocked. */
  peacetimeUntil?: number
  /** Standing offers of peace or alliance keyed by "from>to", where the rules ask for mutual consent. */
  diplomacyOffers?: Record<string, 'peace' | 'ally'>
  /** Increments whenever static traversal changes, so cached paths can be revalidated. */
  navigation: number
}

export const emptyLedger = (): Ledger => ({ created: {}, produced: {}, recovered: {}, consumed: {}, destroyed: {}, equipped: {}, births: 0, deaths: 0, transitions: 0 })
export const add = (goods: Goods, good: string, amount: number): void => { goods[good] = (goods[good] ?? 0) + amount; if (goods[good] === 0) delete goods[good] }
