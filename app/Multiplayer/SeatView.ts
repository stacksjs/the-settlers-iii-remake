import type { Session, Command } from '../../resources/game/engine'
import type { Building, Settler } from '../../resources/game/engine/state'
import type { SeatLayers } from '../../resources/game/seat-frame'
import { perceivedAge, perceivedAmount, perceivedHeight, perceivedObject, perceivedTerrain } from '../../resources/game/engine/perception'

/** Foreign entities are built from the public fields individually. In
 * particular, a visible carrier does not disclose its destination or job. */
function visibleSettler(s: Settler, player: number, seen: (tile: number) => boolean): Settler {
  const disguised = s.thief && !s.thief.uncovered.includes(player)
  return {
    id: s.id, owner: s.owner, x: s.x, y: s.y, dir: s.dir, action: s.action, cargo: s.cargo,
    profession: disguised ? 'carrier' : s.profession, tool: disguised ? null : s.tool,
    step: s.step, stepTicks: s.stepTicks, next: seen(s.next) ? s.next : -1,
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
  const { state } = session
  const { map, tick } = state
  const viewer = state.players[player - 1]!
  const seen = (tile: number) => viewer.visible[tile] === 1
  const tileOf = (p: { x: number, y: number }) => p.y * map.width + p.x
  const visible = (p: { owner: number, x: number, y: number }) => p.owner === player || seen(tileOf(p))
  const land: number[][] = []
  const objects: SeatLayers['objects'] = []
  let strip: number[] | undefined
  for (let t = 0; t < viewer.visible.length; t++) {
    if (!seen(t) && !(viewer.memory && viewer.explored[t])) { strip = undefined; continue }
    if (!strip) { strip = [t]; land.push(strip) }
    const owner = seen(t) || map.owner[t] === player ? map.owner[t]! : 0
    strip.push((viewer.visible[t]! << 24) | (owner << 16) | (perceivedHeight(map, viewer, t) << 8) | perceivedTerrain(map, viewer, t))
    const object = perceivedObject(map, viewer, t)
    if (object) objects.push([t, object, perceivedAmount(map, viewer, t), session.rules.objects[object - 1]!.grows ? perceivedAge(map, viewer, t, tick) : 0])
  }
  const settlers: Settler[] = []
  for (const s of state.settlers.values()) {
    if (s.owner === player) settlers.push(s)
    else if (!s.inside && s.aboard === undefined && seen(tileOf(s))) settlers.push(visibleSettler(s, player, seen))
  }
  const buildings: Building[] = []
  for (const b of state.buildings.values()) {
    if (b.owner === player) buildings.push(b)
    else if (session.context.building.get(b.type)!.footprint.some(([dx, dy]) => seen(tileOf(b) + dy * map.width + dx))) buildings.push(visibleBuilding(b))
  }
  const { settings, religion, signs, memory } = viewer
  const mission = state.mission
  const involves = (key: string) => key.split(/[:>]/).includes(String(player))
  return {
    world: {
      width: map.width, height: map.height, duel: session.identity.content.id.startsWith('duel-') ? session.identity.content.id.endsWith('-v2') ? 2 : 1 : null,
      rules: session.identity.rules, players: state.players.map(({ name, civilization }) => ({ name, civilization })),
    },
    land, objects, settlers, buildings,
    self: { settings, religion, signs, memory: memory && { buildings: memory.buildings, stacks: memory.stacks, signs: memory.signs } },
    stacks: [...state.stacks.values()].filter(s => s.owner === player || (seen(s.tile) && s.amount > 0)).map(s => s.owner === player ? s : {
      id: s.id, tile: s.tile, building: s.building, owner: s.owner, good: s.good, role: s.role, amount: s.amount,
      capacity: s.amount, reservedIn: 0, reservedOut: 0,
    }),
    jobs: [...state.jobs.values()].filter(job => job.owner === player),
    effects: {
      eyes: (state.eyes ?? []).filter(e => e.player === player && e.until > tick),
      projectiles: (state.projectiles ?? []).filter(p => seen(p.from) && seen(p.to)).map(p => ({
        id: p.id, owner: p.owner, from: p.from, to: p.to, fired: p.fired, arrives: p.arrives, kind: p.kind, target: 0, damage: 0,
      })),
    },
    vehicles: {
      siege: (state.siege ?? []).filter(visible).map(s => s.owner === player ? s : {
        id: s.id, owner: s.owner, x: s.x, y: s.y, dir: s.dir, kind: s.kind, health: s.health, ammo: s.ammo,
        next: seen(s.next) ? s.next : -1, step: s.step, stepTicks: s.stepTicks, path: [], order: -1, attack: 0, cooldown: 0,
      }),
      ships: (state.ships ?? []).filter(visible).map(s => s.owner === player ? s : {
        id: s.id, owner: s.owner, x: s.x, y: s.y, dir: s.dir, kind: s.kind, health: s.health,
        next: -1, step: 0, stepTicks: 0, path: [], order: -1, cargo: [], passengers: [],
      }),
      donkeys: (state.donkeys ?? []).filter(visible).map(d => d.owner === player ? d : {
        id: d.id, owner: d.owner, x: d.x, y: d.y, dir: d.dir, health: d.health, cargo: d.cargo,
        next: -1, step: 0, stepTicks: 0, path: [], marketplace: 0, leg: 'idle',
      }),
    },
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
