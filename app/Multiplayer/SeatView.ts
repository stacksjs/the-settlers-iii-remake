import type { RulesProfile, Session, Command } from '@stacksjs/ts-game-engine/simulation'
import type { Building, DiplomaticStatus, Donkey, Eye, GameEvent, Job, Projectile, Settler, Ship, SiegeEngine, Stack } from '@stacksjs/ts-game-engine/simulation/state'
import type { SeatLayers } from '@stacksjs/ts-game-engine/netcode/seat-frame'
import { wordsOf } from '@stacksjs/ts-game-engine/simulation/perception'

const growsLuts = new WeakMap<RulesProfile, Uint8Array>()
function growsLutFor(rules: RulesProfile): Uint8Array {
  let lut = growsLuts.get(rules)
  if (!lut) {
    lut = new Uint8Array(rules.objects.length + 1)
    for (let i = 0; i < rules.objects.length; i++) if (rules.objects[i]!.grows) lut[i + 1] = 1
    growsLuts.set(rules, lut)
  }
  return lut
}

function keyInvolves(key: string, sep: string, playerStr: string): boolean {
  const idx = key.indexOf(sep)
  if (idx < 0) return false
  const pLen = playerStr.length
  return (idx === pLen && key.startsWith(playerStr))
    || (key.length - idx - 1 === pLen && key.endsWith(playerStr))
}

/** Foreign entities are built from the public fields individually. In
 * particular, a visible carrier does not disclose its destination or job. */
function visibleSettler(s: Settler, player: number, vis: Uint8Array): Settler {
  const disguised = s.thief && !s.thief.uncovered.includes(player)
  let visibleEffects: Settler['effects']
  if (s.effects?.length) {
    for (let i = 0; i < s.effects.length; i++) {
      const e = s.effects[i]!
      if (e.caster === player && e.until > 0) (visibleEffects ??= []).push(e)
    }
    visibleEffects ??= []
  }
  else if (s.effects) {
    visibleEffects = []
  }
  return {
    id: s.id, owner: s.owner, x: s.x, y: s.y, dir: s.dir, action: s.action, cargo: s.cargo,
    profession: disguised ? 'carrier' : s.profession, tool: disguised ? null : s.tool,
    step: s.step, stepTicks: s.stepTicks, next: s.next >= 0 && vis[s.next] === 1 ? s.next : -1,
    soldier: s.soldier && { health: s.soldier.health, rank: s.soldier.rank, cooldown: s.soldier.cooldown, order: -1, garrison: 0, attack: 0 },
    effects: visibleEffects,
    path: [], waited: 0, retries: 0, holding: false, program: null, workplace: 0, inside: 0, diagnostic: null,
  }
}

function visibleBuilding(b: Building): Building {
  return {
    id: b.id, owner: b.owner, type: b.type, x: b.x, y: b.y, phase: b.phase, health: b.health,
    levelRemaining: b.levelRemaining, workRemaining: b.workRemaining, workArea: { x: b.x, y: b.y },
    suspended: false, order: 0, target: 0, used: {}, worker: 0, workers: [], cycle: 0, cycleGoods: {},
    meals: 0, shortage: null, residents: 0, nextResident: 0,
  }
}

/** Project sight before serialization. Unknown tiles, underground resources,
 * opponent decisions and random state have no representation on the wire. */
export function projectSeat(session: Session, player: number, commands: Command[]): SeatLayers {
  const { state, rules, context } = session
  const { map, tick } = state
  const width = map.width
  const viewer = state.players[player - 1]!
  const vis = viewer.visible, exp = viewer.explored, mem = viewer.memory
  const mapOwner = map.owner, mapElev = map.elevation, mapTerr = map.terrain
  const mapObj = map.object, mapObjAmt = map.objectAmount, mapObjSince = map.objectSince
  const memElev = mem?.elevation, memTerr = mem?.terrain, memObj = mem?.object, memAmt = mem?.amount, memAge = mem?.age
  const growsLut = growsLutFor(rules)
  const land: number[][] = []
  const objects: SeatLayers['objects'] = []
  let strip: number[] | undefined
  const visWords = wordsOf(vis)
  const len = vis.length
  if (!mem) {
    for (let t = 0; t < len; t++) {
      if (visWords && (t & 3) === 0) {
        let skipped = false
        while (t + 8 <= len && (visWords[t >> 2]! | visWords[(t >> 2) + 1]!) === 0) { t += 8; skipped = true }
        while (t + 4 <= len && visWords[t >> 2] === 0) { t += 4; skipped = true }
        if (skipped) strip = undefined
        if (t >= len) break
      }
      if (vis[t] !== 1) { strip = undefined; continue }
      if (!strip) { strip = [t]; land.push(strip) }
      strip.push((1 << 24) | (mapOwner[t]! << 16) | (mapElev[t]! << 8) | mapTerr[t]!)
      const object = mapObj[t]!
      if (object !== 0) {
        const age = growsLut[object] ? Math.max(0, tick - mapObjSince[t]!) : 0
        objects.push([t, object, mapObjAmt[t]!, age])
      }
    }
  }
  else {
    const expWords = wordsOf(exp)
    const hasWordSkip = visWords !== null && expWords !== null
    const mElev = memElev!, mTerr = memTerr!, mObj = memObj!, mAmt = memAmt!, mAge = memAge!
    let t = 0
    while (t < len) {
      if (vis[t] === 1) {
        if (!strip) { strip = [t]; land.push(strip) }
        do {
          strip.push((1 << 24) | (mapOwner[t]! << 16) | (mapElev[t]! << 8) | mapTerr[t]!)
          const object = mapObj[t]!
          if (object !== 0) {
            const age = growsLut[object] ? Math.max(0, tick - mapObjSince[t]!) : 0
            objects.push([t, object, mapObjAmt[t]!, age])
          }
          t++
        } while (t < len && vis[t] === 1)
      }
      else if (exp[t] === 1) {
        if (!strip) { strip = [t]; land.push(strip) }
        do {
          const owner = mapOwner[t] === player ? player : 0
          strip.push((owner << 16) | (mElev[t]! << 8) | mTerr[t]!)
          const object = mObj[t]!
          if (object !== 0) {
            objects.push([t, object, mAmt[t]!, growsLut[object] ? mAge[t]! : 0])
          }
          t++
        } while (t < len && vis[t] !== 1 && exp[t] === 1)
      }
      else {
        strip = undefined
        t++
        if (hasWordSkip && (t & 3) === 0) {
          while (t + 16 <= len) {
            const w = t >> 2
            if ((visWords![w]! | expWords![w]! | visWords![w + 1]! | expWords![w + 1]! | visWords![w + 2]! | expWords![w + 2]! | visWords![w + 3]! | expWords![w + 3]!) !== 0) break
            t += 16
          }
          while (t + 4 <= len && (visWords![t >> 2]! | expWords![t >> 2]!) === 0) t += 4
        }
      }
    }
  }
  const settlers: Settler[] = []
  for (const s of state.settlers.values()) {
    if (s.owner === player) settlers.push(s)
    else if (!s.inside && s.aboard === undefined && vis[s.y * width + s.x] === 1) settlers.push(visibleSettler(s, player, vis))
  }
  const buildings: Building[] = []
  const buildingRecord = context.buildingRecord
  for (const b of state.buildings.values()) {
    if (b.owner === player) { buildings.push(b); continue }
    const fp = buildingRecord[b.type]!.footprint
    for (let i = 0; i < fp.length; i++) {
      if (vis[(b.y + fp[i]![1]) * width + b.x + fp[i]![0]] === 1) { buildings.push(visibleBuilding(b)); break }
    }
  }
  const stacks: Stack[] = []
  for (const s of state.stacks.values()) {
    if (s.owner === player) stacks.push(s)
    else if (vis[s.tile] === 1 && s.amount > 0) {
      stacks.push({
        id: s.id, tile: s.tile, building: s.building, owner: s.owner, good: s.good, role: s.role, amount: s.amount,
        capacity: s.amount, reservedIn: 0, reservedOut: 0,
      })
    }
  }
  const jobs: Job[] = []
  for (const job of state.jobs.values()) if (job.owner === player) jobs.push(job)

  const siege: SiegeEngine[] = []
  if (state.siege?.length) {
    for (let i = 0; i < state.siege.length; i++) {
      const s = state.siege[i]!
      if (s.owner === player) siege.push(s)
      else if (vis[s.y * width + s.x] === 1) {
        siege.push({
          id: s.id, owner: s.owner, x: s.x, y: s.y, dir: s.dir, kind: s.kind, health: s.health, ammo: s.ammo,
          next: s.next >= 0 && vis[s.next] === 1 ? s.next : -1, step: s.step, stepTicks: s.stepTicks, path: [], order: -1, attack: 0, cooldown: 0,
        })
      }
    }
  }
  const ships: Ship[] = []
  if (state.ships?.length) {
    for (let i = 0; i < state.ships.length; i++) {
      const s = state.ships[i]!
      if (s.owner === player) ships.push(s)
      else if (vis[s.y * width + s.x] === 1) {
        ships.push({
          id: s.id, owner: s.owner, x: s.x, y: s.y, dir: s.dir, kind: s.kind, health: s.health,
          next: -1, step: 0, stepTicks: 0, path: [], order: -1, cargo: [], passengers: [],
        })
      }
    }
  }
  const donkeys: Donkey[] = []
  if (state.donkeys?.length) {
    for (let i = 0; i < state.donkeys.length; i++) {
      const d = state.donkeys[i]!
      if (d.owner === player) donkeys.push(d)
      else if (vis[d.y * width + d.x] === 1) {
        donkeys.push({
          id: d.id, owner: d.owner, x: d.x, y: d.y, dir: d.dir, health: d.health, cargo: d.cargo,
          next: -1, step: 0, stepTicks: 0, path: [], marketplace: 0, leg: 'idle',
        })
      }
    }
  }

  const { settings, religion, signs, memory } = viewer
  const mission = state.mission
  const playerStr = String(player)
  const eyes: Eye[] = []
  if (state.eyes?.length) {
    for (let i = 0; i < state.eyes.length; i++) {
      const e = state.eyes[i]!
      if (e.player === player && e.until > tick) eyes.push(e)
    }
  }
  const projectiles: Projectile[] = []
  if (state.projectiles?.length) {
    for (let i = 0; i < state.projectiles.length; i++) {
      const p = state.projectiles[i]!
      if (vis[p.from] === 1 && vis[p.to] === 1) {
        projectiles.push({ id: p.id, owner: p.owner, from: p.from, to: p.to, fired: p.fired, arrives: p.arrives, kind: p.kind, target: 0, damage: 0 })
      }
    }
  }
  const events: GameEvent[] = []
  for (let i = state.events.length - 1; i >= 0 && events.length < 32; i--) {
    const ev = state.events[i]!
    if (ev.player === player) events.push(ev)
  }
  if (events.length > 1) events.reverse()
  const results: SeatLayers['results'] = []
  for (let i = state.results.length - 1; i >= 0 && results.length < 32; i--) {
    const r = state.results[i]!
    if (r.player !== player) continue
    let building: unknown
    if (!r.ok && commands.length) {
      for (let ci = 0; ci < commands.length; ci++) {
        const c = commands[ci]!
        if (c.player === player && c.seq === r.seq) { building = c.building; break }
      }
    }
    results.push(typeof building === 'number' ? { ...r, building } : r)
  }
  if (results.length > 1) results.reverse()
  const diplomacy: Record<string, DiplomaticStatus> = {}
  if (state.diplomacy) {
    for (const key in state.diplomacy) {
      if (keyInvolves(key, ':', playerStr)) diplomacy[key] = state.diplomacy[key]!
    }
  }
  const diplomacyOffers: Record<string, 'peace' | 'ally'> = {}
  if (state.diplomacyOffers) {
    for (const key in state.diplomacyOffers) {
      if (keyInvolves(key, '>', playerStr)) diplomacyOffers[key] = state.diplomacyOffers[key]!
    }
  }
  let seatMission: SeatLayers['politics']['mission'] = null
  if (mission) {
    const objectives: Record<string, 'open' | 'complete' | 'failed'> = {}
    const defs = mission.definition.objectives
    for (let i = 0; i < defs.length; i++) {
      const o = defs[i]!
      if (o.player === player) objectives[o.id] = mission.objectives[o.id]!
    }
    const fired: string[] = []
    for (let i = 0; i < mission.fired.length; i++) {
      const id = mission.fired[i]!
      const trigger = mission.definition.triggers.find(t => t.id === id)
      if (trigger?.then.some(a => (a.kind === 'victory' || a.kind === 'defeat') && a.player === player)) fired.push(id)
    }
    seatMission = {
      definition: { ...mission.definition, id: mission.definition.id.replace(/^(skirmish-\w+)-\d+$/, '$1-online') },
      objectives,
      fired,
      outcome: { [player]: mission.outcome[player] ?? 'playing' },
    }
  }
  const players: SeatLayers['world']['players'] = new Array(state.players.length)
  for (let i = 0; i < state.players.length; i++) {
    const p = state.players[i]!
    players[i] = { name: p.name, civilization: p.civilization }
  }
  return {
    world: {
      width: map.width, height: map.height, duel: session.identity.content.id.startsWith('duel-') ? session.identity.content.id.endsWith('-v2') ? 2 : 1 : null,
      rules: session.identity.rules, players,
    },
    land, objects, settlers, buildings,
    self: { settings, religion, signs, memory: memory && { buildings: memory.buildings, stacks: memory.stacks, signs: memory.signs } },
    stacks,
    jobs,
    effects: { eyes, projectiles },
    vehicles: { siege, ships, donkeys },
    events,
    results,
    politics: { diplomacy, diplomacyOffers, mission: seatMission },
  }
}
