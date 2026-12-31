import type { Context } from './context'
import type { InterventionRule } from './rules'
import type { Effect, Player, Settler, Stack } from './state'
import { changed, emit, ledger, objectAt, occupy, passable, pointAt, prune, record, terrainAt, tileOf, vacate } from './context'
import { hostile, inPeacetime } from './diplomacy'
import { soldierMaxHealthFor } from './hardcore'
import { terrainIs } from './landscapes'
import { area, distance } from './geometry'
import { dropToGround, groundStackAt } from './logistics'
import { NO_ORDER } from './military'
import { scheduleGrowth } from './production'
import { randomInt } from './random'
import { religionOf } from './religion'
import { finishers, freeTileNear, halt, start } from './settlers'

// Divine interventions across all four civilizations (Jupiter, Horus, Ch'ih-Yu, Q'nqüra).
// A priest is ordered to cast at a tile; those that need him present walk until
// he is within casting distance. Manna is checked and spent when the spell is
// cast, and each use raises the next cost by a tenth of the base.

const INTERVENTION_CACHE = new WeakMap<Context['rules'], Map<string, InterventionRule>>()
const intervention = (ctx: Context, id: string): InterventionRule | undefined => {
  let byId = INTERVENTION_CACHE.get(ctx.rules)
  if (!byId) {
    byId = new Map()
    const list = ctx.rules.religion?.interventions
    if (list) for (let i = 0; i < list.length; i++) byId.set(list[i]!.id, list[i]!)
    INTERVENTION_CACHE.set(ctx.rules, byId)
  }
  return byId.get(id)
}

/**
 * The manna an intervention costs a player now.
 * Uses configurable compound escalation (`spellCostIncrease`: 0, 10, 25, or 50% rounded up per cast)
 * when set on the session, falling back to legacy +10% linear scaling for classic compatibility.
 */
export function interventionCost(ctx: Context, player: Player, id: string): number | null {
  const rule = intervention(ctx, id)
  if (!rule) return null
  const uses = player.religion?.casts?.[id] ?? 0
  const pct = ctx.state.spellCostIncrease
  if (pct !== undefined) {
    if (pct <= 0 || uses === 0) return rule.manna
    let cost = rule.manna
    for (let i = 0; i < uses; i++) cost = Math.ceil((cost * (100 + pct)) / 100)
    return cost
  }
  return Math.floor(rule.manna * (uses + 10) / 10)
}

export function active(s: Settler, kind: Effect['kind'], tick: number): Effect | undefined {
  const list = s.effects
  if (!list) return undefined
  for (let i = 0; i < list.length; i++) {
    const e = list[i]!
    if (e.kind === kind && e.until > tick) return e
  }
  return undefined
}

/** Orders a priest to cast. Returns a rejection reason or null. Any new order replaces the previous one. */
export function orderCast(ctx: Context, player: Player, value: Record<string, unknown>): string | null {
  const religion = ctx.rules.religion
  if (!religion?.interventions) return 'These rules have no divine interventions.'
  const priest = ctx.state.settlers.get(value.priest as number)
  if (!priest || priest.owner !== player.id || priest.profession !== religion.priest) return 'Choose one of your priests.'
  if (value.type === 'cancel-cast') {
    if (!priest.cast) return 'This priest has no intervention in progress.'
    delete priest.cast
    if (priest.program?.kind === 'pilgrimage') {
      priest.program = null
      priest.path = []
      if (priest.action === 'waiting') priest.action = 'idle'
    }
    return null
  }
  const rule = intervention(ctx, value.spell as string)
  if (!rule) return 'Unknown intervention.'
  if (rule.civilizations && !rule.civilizations.includes(player.civilization)) return 'Your deity does not grant this intervention.'
  const { x, y } = value
  if (!Number.isInteger(x) || !Number.isInteger(y) || (x as number) < 0 || (y as number) < 0 || (x as number) >= ctx.state.map.width || (y as number) >= ctx.state.map.height) return 'Choose a tile on the map.'
  priest.cast = { spell: rule.id, tile: tileOf(ctx, { x: x as number, y: y as number }) }
  if (priest.program?.kind === 'pilgrimage') priest.program = null
  return null
}

finishers.set('pilgrimage', (ctx, s, _program, ok, reason) => {
  // A priest who cannot reach the place gives up the order instead of trying forever.
  if (ok || !s.cast) return
  emit(ctx, { player: s.owner, type: 'spell-failed', text: `A priest could not reach the place of the intervention: ${reason ?? 'blocked'}`, entity: s.id })
  delete s.cast
})

/** The interventions pass for one tick: expire effects and eyes, then let ordered priests walk or cast. */
export function intervene(ctx: Context): void {
  const religion = ctx.rules.religion
  if (!religion?.interventions) return
  const { state } = ctx, tick = state.tick
  if (state.eyes?.length) {
    let w = 0
    for (let i = 0; i < state.eyes.length; i++) {
      const e = state.eyes[i]!
      if (e.until > tick) state.eyes[w++] = e
    }
    state.eyes.length = w
  }
  let casters: Settler[] | null = null
  for (const s of state.settlers.values()) {
    if (s.effects) {
      let w = 0
      for (let i = 0; i < s.effects.length; i++) {
        const e = s.effects[i]!
        if (e.until > tick) s.effects[w++] = e
      }
      if (w === 0) delete s.effects
      else s.effects.length = w
    }
    if (s.cast && !s.inside && !s.aboard) {
      if (!casters) casters = [s]
      else casters.push(s)
    }
  }
  if (!casters) return
  if (casters.length > 1) casters.sort((a, c) => a.id - c.id)
  for (const s of casters) {
    const rule = intervention(ctx, s.cast!.spell)
    if (!rule) { delete s.cast; continue }
    const target = pointAt(ctx, s.cast!.tile)
    if (!rule.presence || distance(s, target) <= religion.castDistance!) {
      if (s.action === 'walking') { s.path = []; continue }
      s.program = null; halt(s)
      cast(ctx, s, rule, s.cast!.tile)
      delete s.cast
      continue
    }
    if (!s.program) start(ctx, s, 'pilgrimage', s.cast!.tile, [{ op: 'go', tile: s.cast!.tile, adjacent: !passable(ctx, s.cast!.tile) }])
  }
}

function teleportSoldiers(ctx: Context, soldiers: Settler[], destination: number): number {
  let moved = 0
  for (const s of soldiers) {
    const dest = freeTileNear(ctx, destination)
    if (dest === null) break
    if (s.holding) vacate(ctx, s, tileOf(ctx, s))
    s.program = null; halt(s)
    const p = pointAt(ctx, dest)
    s.x = p.x; s.y = p.y
    occupy(ctx, s, dest)
    const soldier = s.soldier!
    soldier.order = NO_ORDER; soldier.attack = 0; soldier.garrison = 0
    delete soldier.route; delete soldier.patrol; delete soldier.forced; delete soldier.treatment
    moved++
  }
  return moved
}

function transmuteGoods(ctx: Context, ownerFilter: (owner: number) => boolean, tiles: number[], from: string, to: string, limit: number, dropTile?: number): number {
  const { state } = ctx
  const byTile = new Map<number, Stack[]>()
  for (const st of state.stacks.values()) {
    if (st.owner === 0 || st.good !== from || st.role === 'input' || st.role === 'construction' || !ownerFilter(st.owner)) continue
    let list = byTile.get(st.tile)
    if (!list) { list = []; byTile.set(st.tile, list) }
    list.push(st)
  }
  let converted = 0
  for (let ti = 0; ti < tiles.length && converted < limit; ti++) {
    const stacks = byTile.get(tiles[ti]!)
    if (!stacks) continue
    for (let i = 0; i < stacks.length; i++) {
      const st = stacks[i]!
      const want = Math.min(st.amount - st.reservedOut, limit - converted)
      if (want <= 0) continue
      const left = dropToGround(ctx, st.owner, dropTile ?? st.tile, to, want)
      const actual = want - left
      if (actual <= 0) continue
      st.amount -= actual
      record(ctx, st.owner, 'consumed', from, actual)
      record(ctx, st.owner, 'produced', to, actual)
      prune(ctx, st)
      converted += actual
      if (converted >= limit) break
    }
  }
  return converted
}

function relocateGoods(ctx: Context, owner: number, tiles: number[], toTile: number, limit: number): number {
  const { state } = ctx
  const byTile = new Map<number, Stack[]>()
  for (const st of state.stacks.values()) {
    if (st.owner !== owner || st.role === 'input' || st.role === 'construction') continue
    let list = byTile.get(st.tile)
    if (!list) { list = []; byTile.set(st.tile, list) }
    list.push(st)
  }
  let moved = 0
  for (let ti = 0; ti < tiles.length && moved < limit; ti++) {
    const stacks = byTile.get(tiles[ti]!)
    if (!stacks) continue
    for (let i = 0; i < stacks.length; i++) {
      const st = stacks[i]!
      const want = Math.min(st.amount - st.reservedOut, limit - moved)
      if (want <= 0) continue
      const left = dropToGround(ctx, owner, toTile, st.good, want)
      const actual = want - left
      if (actual <= 0) continue
      st.amount -= actual
      prune(ctx, st)
      moved += actual
      if (moved >= limit) break
    }
  }
  return moved
}

function cast(ctx: Context, priest: Settler, rule: InterventionRule, tile: number): void {
  const { state } = ctx, player = state.players[priest.owner - 1]!
  const faith = religionOf(player), cost = interventionCost(ctx, player, rule.id)!
  if (faith.manna < cost) { emit(ctx, { player: player.id, type: 'spell-failed', text: `${rule.name} needs ${cost} manna; you have ${faith.manna}`, entity: priest.id, tile }); return }
  const requireEffect = ctx.rules.interventionValidation === 'require-effect'
  const spend = (): void => {
    faith.manna -= cost
    ;(faith.casts ??= {})[rule.id] = (faith.casts[rule.id] ?? 0) + 1
  }
  if (!requireEffect) spend()
  const target = pointAt(ctx, tile), seconds = (rule.seconds ?? 0) * ctx.rules.tickRate
  // Area effects reach the nearest first, measured from the priest, as the reference sorts them.
  const near = (tiles: number[]): number[] => tiles.sort((a, b) => distance(pointAt(ctx, a), priest) - distance(pointAt(ctx, b), priest) || a - b)
  const people = (test: (s: Settler) => boolean, origin: { x: number, y: number } = target): Settler[] => [...state.settlers.values()].filter(s => !s.inside && !s.aboard && distance(s, origin) <= rule.radius && test(s))
    .sort((a, b) => distance(a, priest) - distance(b, priest) || a.id - b.id).slice(0, rule.limit ?? Infinity)
  // A truce or peacetime can take effect while the priest is still walking (R3).
  const peacetime = inPeacetime(state)
  const enemy = (owner: number) => !peacetime && (ctx.rules.priestOrders ? hostile(state, player.id, owner) : owner !== player.id)
  function apply(s: Settler, kind: Effect['kind']) {
    const effect = { kind, until: state.tick + seconds, caster: player.id }
    // Status modifiers never stack. Keep the latest expiry and one entry per kind.
    const current = ctx.rules.priestOrders && s.effects?.find(e => e.kind === kind)
    if (!current) (s.effects ??= []).push(effect)
    else if (current.until < effect.until) Object.assign(current, effect)
  }
  let detail = ''
  let affected = 0
  let noEffectReason = `${rule.name} found no valid target in range.`
  switch (rule.id) {
    case 'magic-eye':
    case 'disperse-fog':
      (state.eyes ??= []).push({ player: player.id, tile, radius: rule.radius, until: state.tick + seconds })
      affected = 1
      break
    case 'grassland-galore':
    case 'horus-heat':
    case 'siphon-swamp':
    case 'melting-snow': {
      const to = ctx.terrain.findIndex(t => t.id === rule.to)
      const matches = (t: number): boolean => {
        const cur = ctx.terrain[state.map.terrain[t]!]!
        if (rule.id === 'siphon-swamp') return cur.id === 'swamp' || cur.id === 'moor'
        if (rule.id === 'melting-snow') return cur.id === 'snow'
        return terrainIs(cur, rule.from!)
      }
      let n = 0
      for (const t of area(state.map, target, rule.radius)) {
        if (!matches(t)) continue
        if (rule.id === 'horus-heat' && peacetime && state.map.owner[t] !== 0 && state.map.owner[t] !== player.id) continue
        state.map.terrain[t] = to
        if (rule.id === 'horus-heat') {
          const obj = objectAt(ctx, t)
          if (obj && ['field', 'ripe-grain', 'vine', 'ripe-vine', 'rice-field', 'ripe-rice'].includes(obj.id)) {
            state.map.object[t] = 0; state.map.objectAmount[t] = 0; state.map.objectSince[t] = state.tick
            state.growth = state.growth.filter(([, gt]) => gt !== t)
            state.claims.delete(t)
          }
        }
        changed(ctx, t); n++
      }
      if (n) state.navigation++
      affected = n
      detail = `${n} tiles of ${rule.from} became ${rule.to}`
      noEffectReason = `${rule.name} found no ${rule.from} terrain in range.`
      break
    }
    case 'gorgeous-growth': {
      const growers = people(s => s.owner === player.id && ['farmer', 'winegrower', 'forester', 'rice-farmer'].includes(s.profession))
      for (const s of growers) apply(s, 'growth')
      affected = growers.length
      detail = `${growers.length} growers were blessed`
      noEffectReason = `${rule.name} found no farmers or foresters in range.`
      break
    }
    case 'festering-fear': {
      const foes = people(s => enemy(s.owner) && !!s.soldier)
      for (const s of foes) apply(s, 'fear')
      affected = foes.length
      detail = `${foes.length} enemy soldiers were struck with fear`
      noEffectReason = `${rule.name} found no enemy soldiers in range.`
      break
    }
    case 'strengthen-soldiers': {
      const boosted = people(s => s.owner === player.id && !!s.soldier)
      for (const s of boosted) apply(s, 'morale')
      affected = boosted.length
      detail = `${boosted.length} soldiers were strengthened`
      noEffectReason = `${rule.name} found no allied soldiers in range.`
      break
    }
    case 'chih-yus-shield': {
      const shielded = people(s => s.owner === player.id && !!s.soldier)
      for (const s of shielded) apply(s, 'shield')
      affected = shielded.length
      detail = `${shielded.length} soldiers were shielded`
      noEffectReason = `${rule.name} found no allied soldiers in range.`
      break
    }
    case 'motivate-swordsmen': {
      const motivated = people(s => s.owner === player.id && s.profession === 'swordsman' && !!s.soldier)
      for (const s of motivated) apply(s, 'motivate')
      affected = motivated.length
      detail = `${motivated.length} swordsmen were motivated`
      noEffectReason = `${rule.name} found no allied swordsmen in range.`
      break
    }
    case 'freeze-foes': {
      const frozen = people(s => enemy(s.owner) && !!s.soldier)
      for (const s of frozen) apply(s, 'frozen')
      affected = frozen.length
      detail = `${frozen.length} enemy soldiers were frozen`
      noEffectReason = `${rule.name} found no enemy soldiers in range.`
      break
    }
    case 'destroy-arrows': {
      const disarmed = people(s => enemy(s.owner) && s.profession === 'bowman' && !!s.soldier)
      for (const s of disarmed) apply(s, 'no-arrows')
      affected = disarmed.length
      detail = `${disarmed.length} enemy bowmen lost their arrows`
      noEffectReason = `${rule.name} found no enemy bowmen in range.`
      break
    }
    case 'heavenly-presents': {
      const spots = area(state.map, target, rule.radius).filter(t => passable(ctx, t) && ctx.index.protectedAt[t] === 0 && (state.map.owner[t] === 0 || state.map.owner[t] === player.id))
      if (requireEffect && spots.length === 0) {
        affected = 0
        noEffectReason = `${rule.name} found no open ground in range.`
        break
      }
      const piles = randomInt(state.random, rule.limit! + 1)
      let n = 0
      for (const t of spots.slice(0, piles)) {
        const good = ctx.rules.goods[randomInt(state.random, ctx.rules.goods.length)]!, size = randomInt(state.random, rule.amount! + 1)
        if (!size) continue
        const placed = size - dropToGround(ctx, player.id, t, good, size)
        if (placed) { record(ctx, player.id, 'created', good, placed); n += placed }
      }
      affected = 1
      detail = n ? `${n} goods fell from the sky` : 'the sky stayed empty this time'
      break
    }
    case 'midas-touch':
    case 'fish-to-meat':
    case 'stone-to-iron': {
      const taken = transmuteGoods(ctx, owner => owner === player.id, near(area(state.map, target, rule.radius)), rule.from!, rule.to!, rule.limit!, tile)
      affected = taken
      detail = `${taken} ${rule.from} became ${rule.to}`
      noEffectReason = `${rule.name} found no ${rule.from} in range.`
      break
    }
    case 'gold-to-stone': {
      const taken = transmuteGoods(ctx, enemy, near(area(state.map, target, rule.radius)), rule.from!, rule.to!, rule.limit!)
      affected = taken
      detail = `${taken} enemy ${rule.from} became ${rule.to}`
      noEffectReason = `${rule.name} found no enemy ${rule.from} in range.`
      break
    }
    case 'send-goods': {
      const moved = relocateGoods(ctx, player.id, near(area(state.map, priest, rule.radius)), tile, rule.limit!)
      affected = moved
      detail = `${moved} goods were sent`
      noEffectReason = `${rule.name} found no goods near the priest to send.`
      break
    }
    case 'call-goods': {
      const moved = relocateGoods(ctx, player.id, near(area(state.map, target, rule.radius)), tileOf(ctx, priest), rule.limit!)
      affected = moved
      detail = `${moved} goods were brought`
      noEffectReason = `${rule.name} found no goods in range to bring.`
      break
    }
    case 'forest-fire': {
      let burned = 0
      for (const t of near(area(state.map, target, rule.radius))) {
        if (burned >= rule.limit!) break
        const obj = objectAt(ctx, t)
        if (!obj || (obj.id !== 'tree' && obj.id !== 'sapling')) continue
        if (peacetime && state.map.owner[t] !== 0 && state.map.owner[t] !== player.id) continue
        state.map.object[t] = 0; state.map.objectAmount[t] = 0; state.map.objectSince[t] = state.tick
        state.growth = state.growth.filter(([, gt]) => gt !== t)
        state.claims.delete(t)
        changed(ctx, t); burned++
      }
      if (burned) state.navigation++
      affected = burned
      detail = `${burned} trees burned`
      noEffectReason = `${rule.name} found no trees in range.`
      break
    }
    case 'forest-favor': {
      const sapling = ctx.objectIndex.get('sapling')
      const saplingRule = sapling ? ctx.objects[sapling - 1] : undefined
      let planted = 0
      if (sapling && saplingRule) {
        for (const t of near(area(state.map, target, rule.radius))) {
          if (planted >= rule.limit!) break
          if (!passable(ctx, t) || !terrainAt(ctx, t).buildable || state.map.object[t] || ctx.index.settlerAt[t] || ctx.index.protectedAt[t] || groundStackAt(ctx, t)) continue
          state.map.object[t] = sapling; state.map.objectAmount[t] = saplingRule.amount; state.map.objectSince[t] = state.tick
          if (saplingRule.grows) scheduleGrowth(ctx, t, saplingRule.grows.ticks)
          changed(ctx, t); planted++
        }
        if (planted) state.navigation++
      }
      affected = planted
      detail = `${planted} saplings sprouted`
      noEffectReason = `${rule.name} found no clear ground in range.`
      break
    }
    case 'stone-curse': {
      const stone = ctx.objectIndex.get('stone')
      const stoneRule = stone ? ctx.objects[stone - 1] : undefined
      const placed: { x: number, y: number }[] = []
      if (stone && stoneRule) {
        for (const t of near(area(state.map, target, rule.radius))) {
          if (placed.length >= rule.limit!) break
          const p = pointAt(ctx, t)
          if (peacetime && state.map.owner[t] !== 0 && state.map.owner[t] !== player.id) continue
          if (!passable(ctx, t) || !terrainAt(ctx, t).buildable || state.map.object[t] || ctx.index.settlerAt[t] || ctx.index.protectedAt[t] || groundStackAt(ctx, t)) continue
          if (placed.some(other => distance(other, p) < 2)) continue
          state.map.object[t] = stone; state.map.objectAmount[t] = stoneRule.amount; state.map.objectSince[t] = state.tick
          changed(ctx, t); placed.push(p)
        }
        if (placed.length) state.navigation++
      }
      affected = placed.length
      detail = `${placed.length} stone blocks appeared`
      noEffectReason = `${rule.name} found no clear ground in range.`
      break
    }
    case 'flood-of-fish': {
      const fish = ctx.goodIndex.get('fish')
      let added = 0
      if (fish) {
        for (const t of area(state.map, target, rule.radius)) {
          if (!terrainAt(ctx, t).water) continue
          const prev = state.map.resource[t] === fish ? state.map.resourceAmount[t]! : 0
          const next = Math.min(16, prev + (rule.amount ?? 4))
          if (next > prev) { state.map.resource[t] = fish; state.map.resourceAmount[t] = next; changed(ctx, t); added += next - prev }
        }
      }
      affected = added
      detail = `${added} fish filled the waters`
      noEffectReason = `${rule.name} found no water with room for fish in range.`
      break
    }
    case 'banning-foes': {
      const foes = people(s => enemy(s.owner) && !!s.soldier, priest)
      const moved = teleportSoldiers(ctx, foes, tile)
      affected = moved
      detail = `${moved} enemy soldiers were banished`
      noEffectReason = `${rule.name} found no enemy soldiers near the priest to banish.`
      break
    }
    case 'rushed-reinforcements': {
      const allies = people(s => s.owner === player.id && !!s.soldier, target)
      const moved = teleportSoldiers(ctx, allies, tileOf(ctx, priest))
      affected = moved
      detail = `${moved} soldiers arrived`
      noEffectReason = `${rule.name} found no allied soldiers in range to summon.`
      break
    }
    case 'bowmen-to-bordermen': {
      const cursed = people(s => enemy(s.owner) && s.profession === 'bowman' && !!s.soldier)
      const tool = ctx.profession.get('pioneer')?.tool ?? null
      for (const s of cursed) {
        s.profession = 'pioneer'
        s.tool = tool
        delete s.soldier
        delete s.effects
        s.program = null; halt(s)
        ledger(ctx, s.owner).transitions++
        emit(ctx, { player: s.owner, type: 'cursed', text: 'A bowman was turned into a pioneer', entity: s.id })
      }
      affected = cursed.length
      detail = `${cursed.length} enemy bowmen became pioneers`
      noEffectReason = `${rule.name} found no enemy bowmen in range.`
      break
    }
    case 'vanishing-resources': {
      let reduced = 0
      for (const t of area(state.map, target, rule.radius)) {
        if (!enemy(state.map.owner[t]!) || !terrainIs(ctx.terrain[state.map.terrain[t]!]!, 'mountain') || !state.map.resourceAmount[t]) continue
        const before = state.map.resourceAmount[t]!
        state.map.resourceAmount[t] = Math.floor(before * rule.percent! / 100)
        if (!state.map.resourceAmount[t]) state.map.resource[t] = 0
        if (state.map.resourceAmount[t]! < before) reduced++
        changed(ctx, t)
      }
      affected = reduced
      detail = `${reduced} enemy deposits shrank`
      noEffectReason = `${rule.name} found no enemy mountain deposits in range.`
      break
    }
    case 'conversion': {
      const won = people(s => enemy(s.owner) && !!s.soldier)
      for (const s of won) {
        ledger(ctx, s.owner).left = (ledger(ctx, s.owner).left ?? 0) + 1
        ledger(ctx, player.id).joined = (ledger(ctx, player.id).joined ?? 0) + 1
        emit(ctx, { player: s.owner, type: 'converted', text: `A ${s.profession} went over to ${player.name}`, entity: s.id })
        s.owner = player.id
        s.program = null; halt(s)
        const soldier = s.soldier!
        const sRule = ctx.profession.get(s.profession)?.soldier
        if (sRule) {
          const maxHp = soldierMaxHealthFor(ctx, player.id, sRule.health[soldier.rank - 1]!)
          if (soldier.health > maxHp) soldier.health = maxHp
        }
        soldier.order = NO_ORDER; soldier.attack = 0; soldier.garrison = 0
        delete soldier.route; delete soldier.patrol; delete soldier.forced
        if (ctx.rules.healerOrders) delete soldier.treatment
        delete s.effects
      }
      affected = won.length
      detail = `${won.length} soldiers were converted`
      noEffectReason = `${rule.name} found no enemy soldiers in range.`
      break
    }
  }
  if (requireEffect && affected === 0) {
    emit(ctx, { player: player.id, type: 'spell-failed', text: noEffectReason, entity: priest.id, tile })
    return
  }
  if (requireEffect) spend()
  emit(ctx, { player: player.id, type: 'intervention', text: `${rule.name}${detail ? `: ${detail}` : ''}`, tile })
}
