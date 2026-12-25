import type { Session, Command } from '../../resources/game/engine'
import type { Building, Donkey, Job, Settler, Ship, SiegeEngine, Stack } from '../../resources/game/engine/state'
import type { SeatLayers } from '../../resources/game/seat-frame'

/** Foreign entities are built from the public fields individually. In
 * particular, a visible carrier does not disclose its destination or job. */
function visibleSettler(s: Settler, player: number, vis: Uint8Array): Settler {
  const disguised = s.thief && !s.thief.uncovered.includes(player)
  return {
    id: s.id, owner: s.owner, x: s.x, y: s.y, dir: s.dir, action: s.action, cargo: s.cargo,
    profession: disguised ? 'carrier' : s.profession, tool: disguised ? null : s.tool,
    step: s.step, stepTicks: s.stepTicks, next: s.next >= 0 && vis[s.next] === 1 ? s.next : -1,
    soldier: s.soldier && { health: s.soldier.health, rank: s.soldier.rank, cooldown: s.soldier.cooldown, order: -1, garrison: 0, attack: 0 },
    effects: s.effects?.filter(e => e.caster === player && e.until > 0),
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
  const ruleObjects = rules.objects
  const land: number[][] = []
  const objects: SeatLayers['objects'] = []
  let strip: number[] | undefined
  for (let t = 0, len = vis.length; t < len; t++) {
    const isSeen = vis[t] === 1
    if (!isSeen && !(mem && exp[t] === 1)) { strip = undefined; continue }
    if (!strip) { strip = [t]; land.push(strip) }
    const owner = isSeen || mapOwner[t] === player ? mapOwner[t]! : 0
    const useMem = !isSeen && mem !== undefined
    const elev = useMem ? memElev![t]! : mapElev[t]!
    const terr = useMem ? memTerr![t]! : mapTerr[t]!
    strip.push(((isSeen ? 1 : 0) << 24) | (owner << 16) | (elev << 8) | terr)
    const object = useMem ? memObj![t]! : mapObj[t]!
    if (object) {
      const amount = useMem ? memAmt![t]! : mapObjAmt[t]!
      const age = ruleObjects[object - 1]!.grows ? (useMem ? memAge![t]! : Math.max(0, tick - mapObjSince[t]!)) : 0
      objects.push([t, object, amount, age])
    }
  }
  const settlers: Settler[] = []
  for (const s of state.settlers.values()) {
    if (s.owner === player) settlers.push(s)
    else if (!s.inside && s.aboard === undefined && vis[s.y * width + s.x] === 1) settlers.push(visibleSettler(s, player, vis))
  }
  const buildings: Building[] = []
  for (const b of state.buildings.values()) {
    if (b.owner === player) { buildings.push(b); continue }
    const fp = context.building.get(b.type)!.footprint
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
  const involves = (key: string) => key.split(/[:>]/).includes(playerStr)
  return {
    world: {
      width: map.width, height: map.height, duel: session.identity.content.id.startsWith('duel-') ? session.identity.content.id.endsWith('-v2') ? 2 : 1 : null,
      rules: session.identity.rules, players: state.players.map(({ name, civilization }) => ({ name, civilization })),
    },
    land, objects, settlers, buildings,
    self: { settings, religion, signs, memory: memory && { buildings: memory.buildings, stacks: memory.stacks, signs: memory.signs } },
    stacks,
    jobs,
    effects: {
      eyes: (state.eyes ?? []).filter(e => e.player === player && e.until > tick),
      projectiles: (state.projectiles ?? []).filter(p => vis[p.from] === 1 && vis[p.to] === 1).map(p => ({
        id: p.id, owner: p.owner, from: p.from, to: p.to, fired: p.fired, arrives: p.arrives, kind: p.kind, target: 0, damage: 0,
      })),
    },
    vehicles: { siege, ships, donkeys },
    events: state.events.filter(e => e.player === player).slice(-32),
    results: state.results.filter(r => r.player === player).slice(-32).map(r => {
      const building = !r.ok && commands.find(c => c.player === player && c.seq === r.seq)?.building
      return typeof building === 'number' ? { ...r, building } : r
    }),
    politics: {
      diplomacy: Object.fromEntries(Object.entries(state.diplomacy ?? {}).filter(([key]) => involves(key))),
      diplomacyOffers: Object.fromEntries(Object.entries(state.diplomacyOffers ?? {}).filter(([key]) => involves(key))),
      mission: mission && {
        definition: { ...mission.definition, id: mission.definition.id.replace(/^(skirmish-\w+)-\d+$/, '$1-online') },
        objectives: Object.fromEntries(mission.definition.objectives.filter(o => o.player === player).map(o => [o.id, mission.objectives[o.id]!])),
        fired: mission.fired.filter(id => mission.definition.triggers.find(t => t.id === id)?.then.some(a => (a.kind === 'victory' || a.kind === 'defeat') && a.player === player)),
        outcome: { [player]: mission.outcome[player] ?? 'playing' },
      },
    },
  }
}
