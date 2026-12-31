import type { Point, Session } from './engine'
import { distance } from './engine/runtime'
import { doorOf, pointAt, ruleOf } from './engine/context'
import { inside } from './engine/geometry'
import type { Settler } from './engine/state'
import { fieldSoldier, soldierRule, visibleAttackTarget } from './engine/military'
import { soldierMaxHealthFor } from './engine/hardcore'

// Troop selection and orders as the original manual describes them
// (military.htm, "How to Direct Soldiers"): click or drag a rectangle to mark
// soldiers, SHIFT adds to the marked group, ALT marks every soldier of the
// clicked type nearby, ALT + number stores a group, the number recalls it and
// the number again centers the view. A right click moves; with CTRL the move
// ignores enemies, with SHIFT it adds a waypoint, with ALT it patrols.
// Selection is the player's interface state; only the resulting orders enter
// the simulation, as ordinary commands.

export interface Modifiers { shift?: boolean, alt?: boolean, ctrl?: boolean }
export type TroopOrder = { type: 'move-soldiers', soldiers: number[], x: number, y: number, mode?: 'forced' | 'patrol', append?: true } | { type: 'attack', soldiers: number[], building: number }

/** How far ALT reaches when marking one type. The manual says only "a wider radius"; engineering choice, S3-052. */
export const TYPE_RADIUS = 12

/** Center on a targetable tile even when only the far wall has been scouted. */
export function visibleEnemyForts(session: Session, player: number, view?: ReturnType<Session['view']>): (Point & { id: number })[] {
  const { state, context } = session
  const seen = state.players[player - 1]?.visible
  const targets: (Point & { id: number })[] = []
  if (!seen) return targets
  const width = state.map.width
  const buildingRecord = context.buildingRecord
  const source = view ? view.buildings : state.buildings.values()
  for (const b of source) {
    if (b.owner === player || b.phase !== 'active') continue
    if (!buildingRecord[b.type]?.military) continue
    const fort = visibleAttackTarget(context, player, b.id)
    if (!fort) continue
    const fp = ruleOf(context, fort).footprint
    let tx = -1, ty = -1
    for (let i = 0; i < fp.length; i++) {
      const px = fort.x + fp[i]![0], py = fort.y + fp[i]![1]
      if (!seen[py * width + px]) continue
      if (px === fort.x && py === fort.y) { tx = px; ty = py; break }
      if (tx < 0) { tx = px; ty = py }
    }
    if (tx >= 0) targets.push({ id: b.id, x: tx, y: ty })
  }
  return targets
}

export function visibleFortAt(session: Session, player: number, point: Point) {
  if (!inside(session.state.map, point.x, point.y)) return
  const tile = point.y * session.state.map.width + point.x
  return visibleAttackTarget(session.context, player, session.context.index.buildingAt[tile] ?? 0)
}

/** A click inside a known building means its door. Do not snap to hidden footprints. */
export function marchDestination(session: Session, player: number, { x, y }: Point): Point {
  const { state, context } = session
  if (!inside(state.map, x, y)) return { x, y }
  const tile = y * state.map.width + x
  const b = state.buildings.get(context.index.buildingAt[tile]!)
  if (!b || (b.owner !== player && !state.players[player - 1]?.visible[tile])) return { x, y }
  return pointAt(context, doorOf(context, b))
}

/** Check the first routing result before idle troops return to garrison duty. */
export function marchBlocked(session: Session, player: number, soldiers: number[]): boolean {
  let blocked = false
  for (const id of soldiers) {
    const s = session.state.settlers.get(id)
    if (s?.owner !== player || !s.soldier || s.inside || s.aboard) continue
    if (s.action !== 'idle' || (s.diagnostic !== 'unreachable' && s.diagnostic !== 'search-limit')) return false
    blocked = true
  }
  return blocked
}

/** Keep the same last defender the engine would retain, in selection order. */
export function marchingParty(session: Session, player: number, ids: number[]): number[] {
  const guards = new Map<number, number>()
  for (const s of session.state.settlers.values()) {
    if (s.owner === player && s.inside && s.soldier?.garrison === s.inside)
      guards.set(s.inside, (guards.get(s.inside) ?? 0) + 1)
  }
  return [...new Set(ids)].filter(id => {
    const s = session.state.settlers.get(id)
    if (!s?.soldier || s.owner !== player || s.aboard) return false
    if (!s.inside) return true
    const remaining = (guards.get(s.inside) ?? 0) - 1
    guards.set(s.inside, remaining)
    return remaining > 0
  })
}

function position(session: Session, s: Settler): Point {
  const at = s.aboard ? session.state.ships?.find(ship => ship.id === s.aboard) ?? s : s
  return { x: at.x, y: at.y }
}

/** Never reveal enemy orders, including the destinations of visible opponents. */
export function troopRoster(session: Session, player: number, selected: number[]) {
  const { state, context } = session
  const marked = selected.length > 0 ? new Set(selected) : null
  const width = state.map.width
  const ships = state.ships
  const rows: {
    id: number, profession: string, rank: number, health: number, full: number
    x: number, y: number, duty: string, destination: string, marked: boolean, field: boolean
  }[] = []
  for (const s of state.settlers.values()) {
    if (s.owner !== player || !s.soldier) continue
    const { health, rank, attack, garrison, treatment, patrol, forced, order, route } = s.soldier
    const duty = s.aboard ? 'aboard' : s.inside ? 'inside' : garrison ? 'guard'
      : treatment ? 'healing' : attack ? 'attack' : patrol ? 'patrol' : forced ? 'forced'
        : order >= 0 ? 'march' : s.program?.kind === 'chase' || s.soldier.cooldown ? 'combat' : 'ready'
    let destination = ''
    if (order >= 0) {
      destination = `${order % width}, ${Math.floor(order / width)}`
      if (route?.length) {
        for (let i = 0; i < route.length; i++) {
          const tile = route[i]!
          destination += ` → ${tile % width}, ${Math.floor(tile / width)}`
        }
      }
    }
    let x = s.x, y = s.y
    if (s.aboard && ships) {
      for (let i = 0; i < ships.length; i++) {
        if (ships[i]!.id === s.aboard) { x = ships[i]!.x; y = ships[i]!.y; break }
      }
    }
    rows.push({
      id: s.id, profession: s.profession, rank, health, full: soldierRule(context, s)!.health[rank - 1]!,
      x, y, duty, destination, marked: marked !== null && marked.has(s.id),
      field: fieldSoldier(s) && !treatment,
    })
  }
  if (rows.length > 1) rows.sort((a, b) => a.id - b.id)
  return rows
}

export const GROUP_COUNT = 9
export function createTroops(session: () => Session | null, player: number, saved: number[][] = []) {
  let marked: number[] = [], lastRecall = 0
  const groups = new Map<number, number[]>(saved.map((ids, i) => [i + 1, [...ids]]))
  const alive = (ids: number[]): number[] => {
    if (!ids.length) return ids
    const s = session()
    if (!s) return []
    const settlers = s.state.settlers
    let allAlive = true
    for (let i = 0; i < ids.length; i++) {
      const p = settlers.get(ids[i]!)
      if (!p || p.owner !== player || !p.soldier) { allAlive = false; break }
    }
    if (allAlive) return ids
    const next: number[] = []
    for (let i = 0; i < ids.length; i++) {
      const id = ids[i]!, p = settlers.get(id)
      if (p && p.owner === player && p.soldier) next.push(id)
    }
    return next
  }
  function members(n: number): number[] {
    const raw = groups.get(n)
    if (!raw?.length) return []
    const ids = alive(raw)
    if (ids !== raw) groups.set(n, ids)
    return ids
  }
  const mark = (ids: number[], mods: Modifiers): void => {
    marked = alive(mods.shift ? [...new Set([...marked, ...ids])] : [...new Set(ids)])
    lastRecall = 0
  }
  return {
    /** The marked soldiers who still serve this player. */
    selected: (): number[] => (marked = alive(marked)),
    /** A click on one soldier, or on nothing. */
    click(soldier: number | null, mods: Modifiers = {}): void {
      const s = session(), hit = soldier === null ? undefined : s?.state.settlers.get(soldier)
      if (!s || !hit || hit.owner !== player || !hit.soldier) { if (!mods.shift) mark([], {}); return }
      if (!mods.alt) { mark([hit.id], mods); return }
      const sameType: number[] = []
      for (const p of s.state.settlers.values()) {
        if (p.owner === player && p.soldier && !p.inside && !p.aboard && p.profession === hit.profession && distance(p, hit) <= TYPE_RADIUS) sameType.push(p.id)
      }
      mark(sameType, mods)
    },
    /** Soldiers enclosed by a dragged rectangle. */
    band(ids: number[], mods: Modifiers = {}): void { mark(ids, mods) },
    clear(): void { marked = []; lastRecall = 0 },
    toggle(id: number): void {
      const next = new Set(alive(marked))
      if (!next.delete(id)) next.add(id)
      mark([...next], {})
    },
    field(profession = ''): void {
      const s = session()
      if (s) mark(troopRoster(s, player, []).filter(row => row.field && (!profession || row.profession === profession)).map(row => row.id), {})
    },
    groupSizes() {
      const sizes = new Array<number>(GROUP_COUNT)
      for (let i = 0; i < GROUP_COUNT; i++) {
        const raw = groups.get(i + 1)
        sizes[i] = raw?.length ? members(i + 1).length : 0
      }
      return sizes
    },
    savedGroups(): number[][] | undefined {
      const slots = Array.from({ length: GROUP_COUNT }, (_, i) => [...members(i + 1)])
      return slots.some(ids => ids.length) ? slots : undefined
    },
    /** Maps each soldier id to its lowest assigned control group digit (1..9). */
    soldierGroupMap(): Map<number, number> {
      const map = new Map<number, number>()
      for (let g = 1; g <= GROUP_COUNT; g++) {
        for (const id of members(g)) {
          if (!map.has(id)) map.set(id, g)
        }
      }
      return map
    },
    /** TAB keeps only the wounded marked, to send them to a healer (manual: Healers). */
    wounded(): void {
      const s = session()
      if (!s) return
      marked = alive(marked).filter(id => {
        const p = s.state.settlers.get(id)!, base = s.context.profession.get(p.profession)?.soldier?.health[p.soldier!.rank - 1]
        const full = base === undefined ? undefined : soldierMaxHealthFor(s.context, p.owner, base)
        return full !== undefined && p.soldier!.health < full
      })
      lastRecall = 0
    },
    /**
     * A number key: with ALT it stores the marked soldiers as that group; without,
     * it marks the group, and pressed again it returns where to center the view.
     */
    key(digit: number, mods: Modifiers = {}): Point | null {
      if (!Number.isInteger(digit) || digit < 1 || digit > GROUP_COUNT) return null
      if (mods.alt) { groups.set(digit, alive(marked)); lastRecall = 0; return null }
      const group = members(digit)
      const again = lastRecall === digit
      marked = group; lastRecall = digit
      const s = session()
      if (!again || !s || !group.length) return null
      const people = group.map(id => position(s, s.state.settlers.get(id)!))
      const center = { x: Math.round(people.reduce((a, p) => a + p.x, 0) / people.length), y: Math.round(people.reduce((a, p) => a + p.y, 0) / people.length) }
      // A spread-out group can have its average in unexplored ground or water.
      const closest = people.reduce((a, b) => distance(a, center) <= distance(b, center) ? a : b)
      return distance(closest, center) <= 2 ? center : closest
    },
    /** A right click at a tile: the order it gives the marked soldiers, or null when none are marked. */
    order(target: Point, mods: Modifiers = {}): TroopOrder | null {
      const s = session(), soldiers = alive(marked)
      if (!s || !soldiers.length) return null
      const enemy = visibleFortAt(s, player, target)
      if (enemy && !mods.ctrl && !mods.alt && !mods.shift) return { type: 'attack', soldiers, building: enemy.id }
      return { type: 'move-soldiers', soldiers, ...marchDestination(s, player, target), ...(mods.ctrl ? { mode: 'forced' as const } : mods.alt ? { mode: 'patrol' as const } : {}), ...(mods.shift ? { append: true as const } : {}) }
    },
  }
}
export type Troops = ReturnType<typeof createTroops>
