import { storageProblems } from './storage'
import type { Context } from './context'
import type { Ship } from './state'
import { offsetTile, ruleOf, tileOf } from './context'

/**
 * Cross-checks the whole world for accounting errors. Returns every violation
 * found; an empty list means goods, tools, people, reservations and occupancy
 * agree with each other. Used by long scenario tests and replay diagnostics.
 */
export function audit(ctx: Context): string[] {
  const { state } = ctx, problems = storageProblems(ctx.rules, state.buildings.values(), state.stacks.values())
  // Goods: present = created + produced + recovered + gained - consumed - destroyed - equipped - lost, per player and good.
  const accounts = state.ledger[0] ? [...state.players, { id: 0 }] : state.players
  const presentByPlayer = new Map<number, Record<string, number>>()
  const peopleByPlayer = new Map<number, number>()
  const outputSlot = new Map<string, number>()
  const addPresent = (owner: number, good: string, amount: number): void => {
    let rec = presentByPlayer.get(owner)
    if (!rec) { rec = {}; presentByPlayer.set(owner, rec) }
    rec[good] = (rec[good] ?? 0) + amount
  }
  for (const s of state.stacks.values()) {
    addPresent(s.owner, s.good, s.amount)
    if (s.role === 'output') {
      const key = `${s.building}:${s.good}`
      if (!outputSlot.has(key)) outputSlot.set(key, s.id)
    }
  }
  for (const s of state.settlers.values()) {
    peopleByPlayer.set(s.owner, (peopleByPlayer.get(s.owner) ?? 0) + 1)
    if (s.cargo) addPresent(s.owner, s.cargo, 1)
  }
  let shipById: Map<number, Ship> | null = null
  if (state.ships?.length) {
    shipById = new Map()
    for (const ship of state.ships) {
      shipById.set(ship.id, ship)
      for (const item of ship.cargo) addPresent(item.owner, item.good, 1)
    }
  }
  for (const d of state.donkeys ?? []) if (d.cargo) addPresent(d.cargoOwner ?? d.owner, d.cargo, 1)

  for (const player of accounts) {
    const present = presentByPlayer.get(player.id) ?? {}
    const expected: Record<string, number> = {}
    const l = state.ledger[player.id]
    if (l) for (const [kind, sign] of [['created', 1], ['produced', 1], ['recovered', 1], ['gained', 1], ['consumed', -1], ['destroyed', -1], ['equipped', -1], ['lost', -1]] as const) for (const [g, n] of Object.entries(l[kind] ?? {})) expected[g] = (expected[g] ?? 0) + n * sign
    for (const g of new Set([...Object.keys(present), ...Object.keys(expected)])) if ((present[g] ?? 0) !== (expected[g] ?? 0)) problems.push(`player ${player.id} has ${present[g] ?? 0} ${g}, ledger expects ${expected[g] ?? 0}`)
    // People: every settler is a scenario arrival or a recorded birth, minus recorded deaths.
    const people = peopleByPlayer.get(player.id) ?? 0
    if (l && people < l.births - l.deaths - (l.left ?? 0) + (l.joined ?? 0)) problems.push(`player ${player.id} has ${people} settlers but recorded ${l.births} births`)
  }
  // Reservations: each stack's reserved counts equal what live jobs and trips hold on it.
  const out = new Map<number, number>(), into = new Map<number, number>()
  for (const j of state.jobs.values()) {
    if (!j.picked) out.set(j.source, (out.get(j.source) ?? 0) + 1)
    if (j.kind === 'deliver') into.set(j.target, (into.get(j.target) ?? 0) + 1)
    const holder = state.settlers.get(j.kind === 'deliver' ? j.carrier : j.settler)
    if (!holder || holder.program?.ref !== j.id) problems.push(`job ${j.id} has no settler working on it`)
    if (j.picked && holder?.cargo !== (j.kind === 'deliver' ? j.good : j.tool)) problems.push(`job ${j.id} was picked up but its settler does not carry it`)
  }
  // Output piles also hold room for goods a worker is bringing home or a cycle is making.
  for (const b of state.buildings.values()) {
    if (b.cycle > 0) for (const [g, n] of Object.entries(b.cycleGoods)) { const id = outputSlot.get(`${b.id}:${g}`); if (id) into.set(id, (into.get(id) ?? 0) + n) }
  }
  for (const s of state.settlers.values()) {
    const p = s.program
    if (p?.kind !== 'work') continue
    const store = p.steps.findIndex(op => op.op === 'do' && op.effect === 'store')
    const fetch = p.steps.find(op => op.op === 'do' && (op.effect === 'harvest' || op.effect === 'extract'))
    if (store < p.pc || !fetch || fetch.op !== 'do') continue
    const id = outputSlot.get(`${p.ref}:${String(fetch.args!.output)}`)
    if (id) into.set(id, (into.get(id) ?? 0) + 1)
  }
  for (const s of state.stacks.values()) {
    if (s.owner === 0 && (!state.ledger[0] || s.role !== 'ground' || s.building || state.map.owner[s.tile] || s.reservedIn || s.reservedOut || !s.amount || s.amount > s.capacity))
      problems.push(`stack ${s.id} is not an unclaimed ground pile`)
    if (s.reservedOut !== (out.get(s.id) ?? 0)) problems.push(`stack ${s.id} reserves ${s.reservedOut} out, jobs hold ${out.get(s.id) ?? 0}`)
    if (s.reservedIn !== (into.get(s.id) ?? 0)) problems.push(`stack ${s.id} reserves ${s.reservedIn} in, jobs, trips and cycles hold ${into.get(s.id) ?? 0}`)
    if (s.amount < 0 || s.reservedOut > s.amount || s.amount + s.reservedIn > Math.max(s.capacity, s.amount)) problems.push(`stack ${s.id} is out of bounds`)
    if (s.building && !state.buildings.has(s.building)) problems.push(`stack ${s.id} belongs to a missing building`)
  }
  // Tools: a profession that needs a tool has one; nobody holds a tool their profession does not use.
  for (const s of state.settlers.values()) {
    const tool = ctx.profession.get(s.profession)?.tool ?? null
    if (tool && s.tool !== tool) problems.push(`settler ${s.id} is a ${s.profession} without a ${tool}`)
    if (s.workplace && !state.buildings.has(s.workplace)) problems.push(`settler ${s.id} works at a missing building`)
    if (s.holding && (s.inside || s.aboard || state.settlers.get(ctx.index.settlerAt[tileOf(ctx, s)]!) !== s)) problems.push(`settler ${s.id} occupancy is out of step`)
    if (s.program?.kind === 'claim-site' && !s.plot) problems.push(`settler ${s.id} is claiming a missing site`)
    if (s.plot && (s.profession !== 'pioneer' || s.aboard || !ctx.building.has(s.plot.building))) problems.push(`settler ${s.id} has an invalid site plan`)
    if (s.program?.kind === 'boarding') {
      const ferry = shipById?.get(s.program.ref)
      if (s.profession !== 'carrier' || s.aboard || s.cargo
        || !ferry || ferry.kind !== 'ferry' || ferry.owner !== s.owner || ferry.next >= 0 || ferry.path.length > 0)
        problems.push(`settler ${s.id} has an invalid boarding order`)
    }
    if (s.aboard) {
      const ship = shipById?.get(s.aboard)
      if (!ship || !ship.passengers.includes(s.id)) problems.push(`settler ${s.id} is aboard missing ship ${s.aboard}`)
    }
  }
  for (const ship of state.ships ?? []) {
    for (const sid of ship.passengers) if (state.settlers.get(sid)?.aboard !== ship.id) problems.push(`ship ${ship.id} lists passenger ${sid} not aboard it`)
  }
  // Buildings: each worker exists and works there; doors stay open.
  for (const b of state.buildings.values()) {
    if (b.worker && state.settlers.get(b.worker)?.workplace !== b.id) problems.push(`building ${b.id} names a worker who works elsewhere`)
    for (const id of b.workers) if (state.settlers.get(id)?.workplace !== b.id) problems.push(`building ${b.id} crew ${id} works elsewhere`)
    if (ctx.index.buildingAt[offsetTile(ctx, b, ruleOf(ctx, b).door)]) problems.push(`building ${b.id} door is blocked by a footprint`)
  }
  return problems
}
