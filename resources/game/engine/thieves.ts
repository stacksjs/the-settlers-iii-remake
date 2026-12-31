import type { Context } from './context'
import type { Settler, Stack } from './state'
import { emit, prune, tileOf, transferGoods } from './context'
import { hostile, inPeacetime } from './diplomacy'
import { route } from './routing'
import { dropCargo } from './logistics'
import { changeProfession, finishers, start } from './settlers'
import { population, specialistCandidates } from './workforce'

// Thieves (manual: Moving and Using Thieves). Carriers become thieves; to other
// players they look like carriers until an enemy soldier comes near, who then
// pursues them. Sent with a pilfer order, a thief takes one good from a pile on
// someone else's land near the target and carries it home slowly. Loot changes
// owner when taken and is dropped once the thief stands on his own land.

const rules = (ctx: Context) => ctx.rules.thieves!
export const isThief = (ctx: Context, s: Settler): boolean => !!s.thief && s.profession === ctx.rules.thieves?.profession

/** Gives a new thief his health and disguise, at rest where he stands. */
export function disguise(ctx: Context, s: Settler): void {
  const here = tileOf(ctx, s)
  s.thief = { health: rules(ctx).health, uncovered: [], target: here, home: here, steal: false }
}

/** Converts idle carriers into thieves, keeping the carrier ratio. Returns how many were converted. */
export function recruitThieves(ctx: Context, owner: number, count: number): number {
  if (!ctx.rules.thieves) return 0
  const people = population(ctx, owner)
  let made = 0
  for (let i = 0; i < count; i++) {
    const s = specialistCandidates(ctx, owner, people).sort((a, b) => a.id - b.id)[0]
    if (!s) break
    changeProfession(ctx, s, rules(ctx).profession)
    disguise(ctx, s)
    made++
  }
  return made
}

/** Orders a thief to a tile, to pilfer there when steal is set. Any order replaces the last. */
export function orderThief(ctx: Context, owner: number, value: Record<string, unknown>): string | null {
  if (!ctx.rules.thieves) return 'These rules have no thieves.'
  const s = ctx.state.settlers.get(value.thief as number)
  if (!s || s.owner !== owner || !isThief(ctx, s)) return 'Choose one of your thieves.'
  if (ctx.rules.thiefOrders) {
    if (s.aboard || s.inside) return 'The thief must be on foot.'
    if (value.type === 'recall-thief') {
      if (!headHome(ctx, s)) return 'No route to your territory. Send the thief to reachable land.'
      return null
    }
    if (s.cargo && value.steal === true) return 'Bring the first good home before stealing again.'
  }
  const { x, y } = value
  if (!Number.isInteger(x) || !Number.isInteger(y) || (x as number) < 0 || (y as number) < 0 || (x as number) >= ctx.state.map.width || (y as number) >= ctx.state.map.height) return 'Choose a tile on the map.'
  if (value.steal !== undefined && typeof value.steal !== 'boolean') return 'Malformed thief order.'
  if (value.steal === true && inPeacetime(ctx.state)) return 'Peacetime truce is active — pilfering enemy supplies is disabled.'
  s.thief!.target = tileOf(ctx, { x: x as number, y: y as number })
  if (!ctx.rules.thiefOrders || ctx.state.map.owner[tileOf(ctx, s)] === owner) s.thief!.home = tileOf(ctx, s)
  if (ctx.rules.thiefOrders) {
    s.path = []
    s.diagnostic = null
  }
  s.thief!.steal = value.steal === true
  if (s.program) s.program = null
  if (s.thief!.steal || s.thief!.target !== tileOf(ctx, s)) start(ctx, s, 'sneak', s.thief!.target, [{ op: 'go', tile: s.thief!.target }])
  return null
}

/** Plan from the end of any step already in progress. The last owned position
 * remains a fallback when a large map exhausts the local search budget. */
function headHome(ctx: Context, s: Settler): boolean {
  const from = s.next >= 0 ? s.next : tileOf(ctx, s), { owner } = ctx.state.map
  const thief = s.thief!
  let plan = route(ctx, from, from, { destinationOwner: s.owner })
  if (!plan.ok && plan.reason === 'search-limit' && owner[thief.home] === s.owner)
    plan = route(ctx, from, thief.home)
  if (!plan.ok) return false
  const first = plan.path.findIndex(t => owner[t] === s.owner)
  const path = first < 0 ? plan.path : plan.path.slice(0, first + 1)
  thief.home = path.at(-1) ?? from
  thief.steal = false
  start(ctx, s, 'flee', thief.home, [{ op: 'go', tile: thief.home }])
  s.path = path
  return true
}

function stranded(ctx: Context, s: Settler): void {
  s.diagnostic = 'no route home'
  emit(ctx, { player: s.owner, type: 'thief-stranded', text: 'Your thief cannot reach home', entity: s.id, tile: tileOf(ctx, s) })
}

finishers.set('sneak', (ctx, s, _program, ok) => {
  if (!ok && ctx.rules.thiefOrders && s.thief) s.thief.steal = false
})
finishers.set('loot', (_ctx, s, _program, ok) => { if (!ok && s.thief) s.thief.steal = false })
finishers.set('flee', (ctx, s, _program, ok) => {
  if (!ctx.rules.thiefOrders || !s.thief || (ok && ctx.state.map.owner[tileOf(ctx, s)] === s.owner)) return
  if (!headHome(ctx, s)) stranded(ctx, s)
})

/** Nearest stealable loose supply on neutral land or enemy pile/doorstep outside the thief's land. */
function bestStealable(ctx: Context, s: Settler): Stack | undefined {
  const map = ctx.state.map, width = map.width, ownerLayer = map.owner
  const targetTile = s.thief!.target, tx = targetTile % width, ty = (targetTile - tx) / width
  const visible = ctx.state.players[s.owner - 1]!.visible
  const searchRadius = rules(ctx).search, thiefOrders = !!ctx.rules.thiefOrders, settlerVis = ctx.rules.visibility.settler
  let best: Stack | undefined, bestDist = Infinity
  const peacetime = inPeacetime(ctx.state)
  for (const st of ctx.state.stacks.values()) {
    if (st.owner === s.owner || (st.role !== 'ground' && st.role !== 'output') || st.amount <= st.reservedOut || ownerLayer[st.tile] === s.owner) continue
    if (peacetime && st.owner !== 0) continue
    const sx = st.tile % width, sy = (st.tile - sx) / width
    const tdx = sx - tx, tdy = sy - ty
    const distTarget = (tdx >= 0) === (tdy >= 0) ? Math.max(Math.abs(tdx), Math.abs(tdy)) : Math.abs(tdx) + Math.abs(tdy)
    if (distTarget > searchRadius) continue
    const sdx = sx - s.x, sdy = sy - s.y
    const distThief = (sdx >= 0) === (sdy >= 0) ? Math.max(Math.abs(sdx), Math.abs(sdy)) : Math.abs(sdx) + Math.abs(sdy)
    // Between visibility updates the thief can still see the immediate area.
    if (thiefOrders && !((st.owner === 0 || hostile(ctx.state, s.owner, st.owner)) && (visible[st.tile] === 1 || distThief <= settlerVis))) continue
    if (!best || distThief < bestDist || (distThief === bestDist && st.id < best.id)) { best = st; bestDist = distThief }
  }
  return best
}

/** The thieves pass for one tick: disguises fall near enemy soldiers, loot is taken and brought home. */
export function sneak(ctx: Context): void {
  if (!ctx.rules.thieves) return
  const { state } = ctx
  let activeThieves: Settler[] | null = null
  let fieldSoldiers: Settler[] | null = null
  for (const s of state.settlers.values()) {
    if (s.inside || s.aboard) continue
    if (isThief(ctx, s)) {
      if (!activeThieves) activeThieves = [s]
      else activeThieves.push(s)
    }
    else if (s.soldier) {
      if (!fieldSoldiers) fieldSoldiers = [s]
      else fieldSoldiers.push(s)
    }
  }
  if (!activeThieves) return
  if (activeThieves.length > 1) activeThieves.sort((a, c) => a.id - c.id)
  const uncoverDist = rules(ctx).uncover
  const thiefOrders = !!ctx.rules.thiefOrders
  for (const s of activeThieves) {
    const thief = s.thief!
    if (fieldSoldiers) {
      for (let i = 0; i < fieldSoldiers.length; i++) {
        const other = fieldSoldiers[i]!
        if (other.owner === s.owner || thief.uncovered.includes(other.owner)) continue
        if (thiefOrders && !hostile(state, s.owner, other.owner)) continue
        const dx = other.x - s.x, dy = other.y - s.y
        const dist = (dx >= 0) === (dy >= 0) ? Math.max(Math.abs(dx), Math.abs(dy)) : Math.abs(dx) + Math.abs(dy)
        if (dist <= uncoverDist) { thief.uncovered.push(other.owner); thief.uncovered.sort((a, b) => a - b); emit(ctx, { player: s.owner, type: 'thief-seen', text: 'Your thief has been seen', entity: s.id }) }
      }
    }
    if (s.action === 'walking') continue
    // Loot is set down as soon as the thief is back on his own land.
    if (s.cargo && state.map.owner[tileOf(ctx, s)] === s.owner) {
      const good = s.cargo
      dropCargo(ctx, s)
      thief.steal = false
      if (!s.cargo && ctx.rules.thiefOrders) {
        s.diagnostic = null
        emit(ctx, { player: s.owner, type: 'thief-delivered', text: `Your thief brought home ${good}`, entity: s.id, tile: tileOf(ctx, s) })
      }
      continue
    }
    if (s.program) continue
    if (s.cargo && ctx.rules.thiefOrders) {
      if (s.diagnostic !== 'no route home' && !headHome(ctx, s)) stranded(ctx, s)
      continue
    }
    if (s.cargo) { start(ctx, s, 'flee', thief.home, [{ op: 'go', tile: thief.home }]); continue }
    if (!thief.steal) continue
    const pile = bestStealable(ctx, s)
    if (!pile) { thief.steal = false; emit(ctx, { player: s.owner, type: 'thief-empty', text: 'Your thief found nothing to take', entity: s.id, ...(ctx.rules.thiefOrders ? { tile: tileOf(ctx, s) } : {}) }); continue }
    if (tileOf(ctx, s) !== pile.tile) { start(ctx, s, 'loot', pile.id, [{ op: 'go', tile: pile.tile }]); continue }
    // The good changes hands as it is taken.
    pile.amount--
    s.cargo = pile.good
    transferGoods(ctx, pile.owner, s.owner, pile.good, 1)
    if (pile.owner) emit(ctx, { player: pile.owner, type: 'theft', text: `A thief took ${pile.good}`, tile: pile.tile })
    prune(ctx, pile)
    if (ctx.rules.thiefOrders) {
      thief.steal = false
      emit(ctx, { player: s.owner, type: 'thief-taken', text: `Your thief took ${pile.good}`, entity: s.id, tile: pile.tile })
      if (!headHome(ctx, s)) stranded(ctx, s)
      continue
    }
    start(ctx, s, 'flee', thief.home, [{ op: 'go', tile: thief.home }])
  }
}
