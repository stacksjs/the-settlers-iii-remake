import type { Command, Point, Replay, Session } from './engine'
import { footprint, ruleOf, tileOf } from './engine/context'
import { hostile } from './engine/diplomacy'
import { inside } from './engine/geometry'

export type ReplayFocus = Point & { tick: number }

const destinations = new Set(['build', 'work-area', 'specialists', 'geologist', 'move-soldiers', 'thief', 'cast', 'move-siege', 'move-ship', 'disembark-ship', 'claim-site'])
const sites = new Set(['demolish', 'prioritize-site', 'suspend', 'change-craft', 'garrison', 'build-siege', 'cancel-siege', 'build-ship', 'trade-route'])
const vessels = new Set(['disembark-ship', 'embark-ship', 'sink-ship', 'recall-cargo', 'sea-route', 'call-carrier', 'cancel-boarding'])

/** Resolve before the command can remove its subject. Only a verified, successful
 * execution may publish the point. Never look up a hidden enemy by its raw id. */
function location(world: Session, order: Command): Point | undefined {
  const { x, y, type } = order
  if (destinations.has(type) && typeof x === 'number' && typeof y === 'number' && Number.isInteger(x) && Number.isInteger(y) && inside(world.state.map, x, y))
    return { x, y }
  if (typeof order.building === 'number' && (sites.has(type) || type === 'attack' || type === 'attack-siege')) {
    const b = world.state.buildings.get(order.building)
    if (!b) return
    if (b.owner === 1) return { x: b.x, y: b.y }
    if (sites.has(type) || !hostile(world.state, 1, b.owner)) return
    const seen = world.state.players[0]!.visible
    if (seen[tileOf(world.context, b)]) return { x: b.x, y: b.y }
    return footprint(ruleOf(world.context, b), b).find(p => seen[tileOf(world.context, p)])
  }
  const unit = vessels.has(type) ? world.state.ships?.find(ship => ship.id === order.ship && ship.owner === 1)
    : type === 'resupply-siege' ? world.state.siege?.find(engine => engine.id === order.siege && engine.owner === 1)
      : undefined
  if (unit) return { x: unit.x, y: unit.y }
}

/** Jump to the frame after an order ran. Submission time can be much earlier.
 * Group simultaneous orders so stepping never gets stuck on the same tick. */
export function replayOrders(tape: Replay, initial: Session) {
  const byTick = new Map<number, Command[]>()
  function add(cmd: Command) {
    if (cmd?.player !== 1 || !Number.isSafeInteger(cmd.tick) || cmd.tick < initial.state.tick || cmd.tick >= tape.end) return
    const list = byTick.get(cmd.tick)
    if (list) list.push(cmd)
    else byTick.set(cmd.tick, [cmd])
  }
  for (const cmd of initial.state.pending) add(cmd)
  if (tape.version === 1) tape.commands.forEach(add)
  else for (const entry of tape.submissions) add(entry.command)
  const frames = [...byTick.keys()].map(t => t + 1).sort((a, b) => a - b)
  function around(tick: number) {
    let left = 0, right = frames.length
    while (left < right) {
      const mid = Math.floor((left + right) / 2)
      if (frames[mid]! < tick) left = mid + 1
      else right = mid
    }
    return { previousOrder: frames[left - 1] ?? null, nextOrder: frames[frames[left] === tick ? left + 1 : left] ?? null }
  }
  function prepare(world: Session) {
    const tick = world.state.tick
    const orders = byTick.get(tick)
    if (!orders) return
    const targets = new Map<number, Point>()
    for (const command of orders) {
      const point = location(world, command)
      if (point) targets.set(command.seq, point)
    }
    return (): ReplayFocus | undefined => {
      const result = world.state.results.findLast(r => r.tick === tick && r.player === 1 && r.ok && targets.has(r.seq))
      if (result) return { ...targets.get(result.seq)!, tick }
    }
  }
  return { around, prepare }
}
