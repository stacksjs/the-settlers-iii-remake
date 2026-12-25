import type { Point, Session } from './engine'
import { originalScenery, toView } from './engine'
import { geologistSurveyImage } from './geologist-images'
import { surveyMarker } from './survey-signs'
import { SHADOW_ROW_OFFSET } from './shadow-images'
import { borderPostAt, borderPostImage } from './border-posts'
import { perceivedAge, perceivedAmount, perceivedHeight, perceivedObject } from './engine/perception'
import { maxBuildingHealth, siegeRuleFor } from './engine/siege'
import { arrowImage, arrowLift } from './arrow-images'

const SMOKY_BUILDINGS = new Set([
  'iron-smelter', 'gold-smelter', 'bakery', 'charcoal-maker', 'toolsmith', 'weaponsmith',
  'gunpowder-maker', 'alchemist', 'brewery', 'distillery', 'mead-brewery',
])

// The scene is everything a player's screen shows, derived only from the
// session and that player's sight. The canvas painter draws it; tests compare it
// with the simulation. Each item is a live entity or a retained observation.
export interface SceneItem {
  kind: 'tree' | 'sapling' | 'stone' | 'scenery' | 'crop' | 'pile' | 'building' | 'site' | 'settler' | 'siege' | 'ship' | 'donkey' | 'shadow' | 'sign' | 'arrow' | 'border' | 'effect'
  /** Sprite key and frame in the original atlas. */
  sprite: string, frame: number
  /** Projection and map-row depth are independent, as in MapObjectDrawer.getZ. */
  view: Point, depth: number
  /** Original map scan order breaks equal-depth ties independently of projection. */
  tile: number
  /** Simulation entity: tile for objects and signs, id for piles, buildings and settlers. */
  entity: number, owner: number
  /** Construction share built in, for sites. */
  reveal?: number
  /** Growth share for saplings and crops. */
  growth?: number
  good?: string, amount?: number, action?: string, phase?: string, suspended?: boolean
  /** Soldier rank and remaining health share. */
  rank?: number, health?: number
  /** Siege/ship/donkey metadata for presentation and verification. */
  ammo?: number, passengers?: number, cargoCount?: number, variant?: string
  /** True when an active workshop is mid-production cycle (chimney smoke cue). */
  working?: boolean
  /** Share of a strike or shot completed; the frame is then the direction, and the painter picks the step within it. */
  progress?: number
  /** Where an arrow flies from and to, in view coordinates. */
  from?: Point, to?: Point
}
export interface SeatMotion { previous: Session['state'], fraction: number }
export interface SceneOptions { player: number, motion?: SeatMotion, shared?: boolean, rows?: [number, number], columns?: (y: number) => [number, number], reduceMotion?: boolean }

/**
 * Original settler sequences hold twelve frames per direction in the order south-west, west,
 * north-west, north-east, east, south-east (the reference remake's movables.txt). The engine's
 * directions run north-east, east, south-east, south-west, west, north-west.
 */
/** Sprite key of a building or site: the Romans' art is keyed by building, any other civilization's by civilization and building. */
export const buildingArt = (kind: 'building' | 'site', civilization: string, type: string): string => civilization === 'roman' ? `${kind}:${type}` : `${kind}:${civilization}/${type}`
/** The original draws a stone block smaller with every cut: frame 0 is a full block of 12, frame 11 the last stone. */
export const stoneFrame = (amount: number): number => Math.max(0, Math.min(11, 12 - amount))
export const spriteDirection = (direction: number): number => (direction + 3) % 6

export function scene(session: Session, options: SceneOptions): SceneItem[] {
  const { state, rules } = session, { map } = state, viewer = state.players.find(p => p.id === options.player)!
  const [yMin, yMax] = options.rows ?? [0, map.height - 1]
  const seen = (t: number): boolean => viewer.visible[t] === 1
  const items: SceneItem[] = []
  // Only move bodies present in the new observation. Never extrapolate an
  // order or keep a sprite on screen once its tile is hidden.
  const motion = options.reduceMotion ? undefined : options.motion
  const previous = motion?.previous
  const blend = (from: Point, to: Point, fraction: number) => ({
    x: from.x + (to.x - from.x) * fraction,
    y: from.y + (to.y - from.y) * fraction,
  })
  type Moving = Point & { owner: number, next: number, step: number, stepTicks: number, action?: string }
  const smooth = (current: Moving, prior: Moving | undefined, view: Point, walking: boolean): Point => {
    if (!motion || !previous || !prior || prior.owner !== current.owner
      || Math.abs(current.x - prior.x) > 2 || Math.abs(current.y - prior.y) > 2) return view
    const t = prior.y * map.width + prior.x
    if (prior.owner !== options.player && (!seen(t) || !previous.players[options.player - 1]?.visible[t])) return view
    let from = toView(prior.x, prior.y, previous.map.elevation[t]!)
    if (walking && (!prior.action || prior.action === 'walking') && prior.next >= 0 && prior.stepTicks > 0) {
      const next = toView(prior.next % map.width, Math.floor(prior.next / map.width), previous.map.elevation[prior.next]!)
      from = blend(from, next, prior.step / prior.stepTicks)
    }
    return blend(from, view, motion.fraction)
  }
  for (let y = Math.max(0, yMin); y <= Math.min(map.height - 1, yMax); y++) {
    const [xMin, xMax] = options.columns?.(y) ?? [0, map.width - 1]
    for (let x = Math.max(0, xMin); x <= Math.min(map.width - 1, xMax); x++) {
      const t = y * map.width + x, object = perceivedObject(map, viewer, t)
      if (seen(t) && borderPostAt(map, rules, t, options.shared ? viewer.visible : undefined)) {
        // getZ(-0.1, y), with z_per_y = 1/(mapHeight*100),
        // places these behind every ordinary map object, not inside terrain.
        items.push({ kind: 'border', sprite: borderPostImage.key, frame: 0, view: toView(x, y, map.elevation[t]!), depth: y - map.height * 10, tile: t, entity: t, owner: map.owner[t]! })
      }
      // Scenery from an original map is drawn where the land is known and nothing stands on it.
      const art = !object && (!options.shared || seen(t)) && viewer.explored[t] && !session.context.index.buildingAt[t] ? originalScenery(map.scenery?.[t] ?? 0) : null
      if (art) items.push({ kind: 'scenery', sprite: art.sprite, frame: art.frame, view: toView(x, y, perceivedHeight(map, viewer, t)), depth: y, tile: t, entity: t, owner: 0 })
      if (!object || !viewer.explored[t]) continue
      const rule = rules.objects[object - 1]!, view = toView(x, y, perceivedHeight(map, viewer, t))
      const age = perceivedAge(map, viewer, t, state.tick), growth = rule.grows ? Math.min(0.999, age / rule.grows.ticks) : 1
      const base = { view, depth: y, tile: t, entity: t, owner: 0 }
      const variety = (((x * 73856093) ^ (y * 19349663)) >>> 0) % 7
      if (rule.id === 'tree') items.push({ ...base, kind: 'tree', sprite: `tree-${variety}`, frame: 0 })
      // The painter maps growth onto however many sapling frames the atlas holds.
      else if (rule.id === 'sapling') items.push({ ...base, kind: 'sapling', sprite: 'sapling', frame: 0, growth })
      else if (rule.id === 'stone') { const amount = perceivedAmount(map, viewer, t); items.push({ ...base, kind: 'stone', sprite: 'stone-deposit', frame: stoneFrame(amount), amount }) }
      else if (rule.id === 'field') items.push({ ...base, kind: 'crop', sprite: 'crop', frame: Math.floor(growth * 7) })
      else if (rule.id === 'ripe-grain') items.push({ ...base, kind: 'crop', sprite: 'crop', frame: 7 })
      else if (rule.id === 'vine') items.push({ ...base, kind: 'crop', sprite: 'vine', frame: Math.floor(growth * 3) })
      else if (rule.id === 'ripe-vine') items.push({ ...base, kind: 'crop', sprite: 'vine', frame: 3 })
    }
  }
  const piles = new Map<number, number>()
  const visibleStacks = [...state.stacks.values()].filter(st => seen(st.tile) || (!viewer.memory && st.owner === options.player))
  for (const st of [...visibleStacks, ...(viewer.memory?.stacks ?? [])]) {
    if (st.amount < 1) continue
    const x = st.tile % map.width, y = Math.floor(st.tile / map.width)
    if (y < yMin || y > yMax) continue
    // Piles lie on their own tiles; several piles waiting at one door fan out beside it.
    const slot = piles.get(st.tile) ?? 0
    piles.set(st.tile, slot + 1)
    const base = toView(x, y, 'elevation' in st ? st.elevation : map.elevation[st.tile]!), view = { x: base.x + (slot ? 10 + ((slot - 1) % 3) * 9 : 0), y: base.y + (slot ? Math.floor((slot - 1) / 3) * 6 - 2 : 0) }
    items.push({ kind: 'pile', sprite: `stack:${st.good}`, frame: Math.min(8, st.amount) - 1, view, depth: Math.floor(st.tile / map.width), tile: st.tile, entity: st.id, owner: st.owner, good: st.good, amount: st.amount })
  }
  const civilization = (owner: number): string => state.players[owner - 1]?.civilization ?? 'roman'
  for (const b of [...state.buildings.values(), ...(viewer.memory?.buildings ?? [])]) {
    const rule = rules.buildings.find(r => r.id === b.type)!
    const remembered = 'elevation' in b
    if (!remembered && b.owner !== options.player && !rule.footprint.some(([dx, dy]) => seen((b.y + dy) * map.width + b.x + dx))) continue
    if (b.y < yMin - 10 || b.y > yMax + 10) continue
    const view = toView(b.x, b.y, remembered ? b.elevation : map.elevation[b.y * map.width + b.x]!)
    const total = Object.values(rule.cost).reduce((a, n) => a + n, 0) || 1
    const suspended = !remembered && b.owner === options.player && b.suspended
    const working = !remembered && b.phase === 'active' && !b.suspended && b.cycle > 0 && SMOKY_BUILDINGS.has(b.type)
    const health = !remembered && b.health !== undefined ? Math.max(0, Math.min(1, b.health / maxBuildingHealth(session.context, b))) : undefined
    if (b.phase === 'active') items.push({ kind: 'building', sprite: buildingArt('building', civilization(b.owner), b.type), frame: 0, view, depth: b.y, tile: b.y * map.width + b.x, entity: b.id, owner: b.owner, phase: b.phase, suspended, ...(working ? { working } : {}), ...(health !== undefined ? { health } : {}) })
    else items.push({ kind: 'site', sprite: buildingArt('site', civilization(b.owner), b.type), frame: 0, view, depth: b.y + 1, tile: b.y * map.width + b.x, entity: b.id, owner: b.owner, phase: b.phase, reveal: b.phase === 'building' ? (total - b.workRemaining) / total : 0, suspended })
  }
  for (const s of state.settlers.values()) {
    if (s.inside || s.aboard !== undefined) continue
    const t = s.y * map.width + s.x
    if (s.owner !== options.player && !seen(t)) continue
    if (s.y < yMin - 1 || s.y > yMax + 1) continue
    let view = toView(s.x, s.y, map.elevation[t]!)
    const walking = s.action === 'walking' && s.next >= 0, step = walking && s.stepTicks ? s.step / s.stepTicks : 0
    if (walking && (!options.shared || seen(s.next))) {
      // Interpolation only affects drawing; the simulation keeps whole tiles.
      const to = toView(s.next % map.width, Math.floor(s.next / map.width), map.elevation[s.next]!)
      view = { x: view.x + (to.x - view.x) * step, y: view.y + (to.y - view.y) * step }
    }
    const prior = previous?.settlers.get(s.id)
    let stride = step
    if (motion && prior && !prior.inside && prior.aboard === undefined) {
      view = smooth(s, prior, view, true)
      if (walking && prior.action === 'walking' && prior.stepTicks && prior.next >= 0) {
        const start = prior.step / prior.stepTicks
        stride = start + (step - start + (step < start ? 1 : 0)) * motion.fraction
      }
    }
    let frame = spriteDirection(s.dir) * 12 + (walking && !options.reduceMotion ? 1 + Math.floor(stride * 11) % 11 : 0)
    // Soldiers wear their rank's original sequence; health is shown as a share of the rank's maximum.
    const soldier = s.soldier ? rules.professions.find(p => p.id === s.profession)?.soldier : undefined
    // A soldier between blows plays its rank's strike sequence; its direction faces the target.
    const striking = !!soldier && s.action === 'working' && s.soldier!.cooldown > 0
    let sprite = soldier ? `${striking ? 'strike' : 'soldier'}:${s.profession}-${s.soldier!.rank}` : s.cargo ? `carry:${s.cargo}` : s.profession === rules.religion?.priest ? 'priest' : s.profession === 'geologist' ? 'geologist' : 'worker'
    const work = s.program?.steps[s.program.pc]
    if (!s.cargo && s.profession === 'geologist' && s.action === 'working' && s.program?.kind === 'duty' && work?.op === 'work') {
      const image = geologistSurveyImage(options.reduceMotion ? 0 : (s.step - 1) / Math.max(1, work.ticks - 1))
      sprite = image.sprite; frame = image.frame
    }
    const exposed = s.thief && (s.owner === options.player || s.thief.uncovered.includes(options.player))
    const body: SceneItem = { kind: 'settler', sprite, frame: striking ? spriteDirection(s.dir) : frame, view, ...(striking ? { progress: 1 - s.soldier!.cooldown / soldier!.attackTicks } : {}), depth: s.y, tile: t, entity: s.id, owner: s.owner, action: s.action, ...(s.cargo ? { good: s.cargo } : {}), ...(exposed ? { health: s.thief!.health / rules.thieves!.health } : {}), ...(soldier ? { rank: s.soldier!.rank, health: s.soldier!.health / soldier.health[s.soldier!.rank - 1]! } : {}) }
    // The reference adds 20*z_per_y to fragment depth. Its ortho projection
    // maps Z with factor -1/2, placing a shadow 40 map rows behind its body.
    // A separate ordered layer preserves occlusion even on steep terrain.
    items.push({ kind: 'shadow', sprite: body.sprite, frame: body.frame, view: body.view, progress: body.progress, depth: s.y - SHADOW_ROW_OFFSET, tile: t, entity: s.id, owner: s.owner }, body)
  }
  for (const eng of state.siege ?? []) {
    const t = eng.y * map.width + eng.x
    if (eng.owner !== options.player && !seen(t)) continue
    if (eng.y < yMin - 1 || eng.y > yMax + 1) continue
    let view = toView(eng.x, eng.y, map.elevation[t]!)
    const walking = eng.next >= 0 && eng.stepTicks > 0
    if (walking && (!options.shared || seen(eng.next))) {
      const to = toView(eng.next % map.width, Math.floor(eng.next / map.width), map.elevation[eng.next]!)
      const share = eng.step / eng.stepTicks
      view = { x: view.x + (to.x - view.x) * share, y: view.y + (to.y - view.y) * share }
    }
    if (previous) view = smooth(eng, previous.siege?.find(old => old.id === eng.id), view, true)
    items.push({ kind: 'siege', sprite: `siege:${eng.kind}`, frame: spriteDirection(eng.dir), view, depth: eng.y, tile: t, entity: eng.id, owner: eng.owner, health: Math.max(0, Math.min(1, eng.health / (siegeRuleFor(session.context, eng.kind)?.health ?? 100))), ammo: eng.ammo, variant: eng.kind })
  }
  for (const sh of state.ships ?? []) {
    const t = sh.y * map.width + sh.x
    if (sh.owner !== options.player && !seen(t)) continue
    if (sh.y < yMin - 2 || sh.y > yMax + 2) continue
    let view = toView(sh.x, sh.y, map.elevation[t]!)
    if (previous) view = smooth(sh, previous.ships?.find(old => old.id === sh.id), view, false)
    const cargoCount = sh.cargo.length
    items.push({ kind: 'ship', sprite: `ship:${sh.kind}`, frame: spriteDirection(sh.dir), view, depth: sh.y, tile: t, entity: sh.id, owner: sh.owner, health: Math.max(0, Math.min(1, sh.health / 120)), passengers: sh.owner === options.player ? sh.passengers.length : undefined, cargoCount: sh.owner === options.player ? cargoCount : undefined, variant: sh.kind })
  }
  for (const d of state.donkeys ?? []) {
    const t = d.y * map.width + d.x
    if (d.owner !== options.player && !seen(t)) continue
    if (d.y < yMin - 1 || d.y > yMax + 1) continue
    let view = toView(d.x, d.y, map.elevation[t]!)
    if (previous) view = smooth(d, previous.donkeys?.find(old => old.id === d.id), view, false)
    items.push({ kind: 'donkey', sprite: 'donkey', frame: spriteDirection(d.dir), view, depth: d.y, tile: t, entity: d.id, owner: d.owner, ...(d.cargo ? { good: d.cargo } : {}) })
  }
  for (const p of state.projectiles ?? []) {
    // Shared projections may not give away the other endpoint in the fog.
    if (options.shared ? !seen(p.from) || !seen(p.to) : !seen(p.from) && !seen(p.to)) continue
    const at = (t: number): Point => toView(t % map.width, Math.floor(t / map.width), map.elevation[t]!)
    const time = motion ? motion.previous.tick + (state.tick - motion.previous.tick) * motion.fraction : state.tick
    const from = at(p.from), to = at(p.to), share = Math.min(1, Math.max(0, (time - p.fired) / Math.max(1, p.arrives - p.fired)))
    const image = arrowImage({ x: p.from % map.width, y: Math.floor(p.from / map.width) }, { x: p.to % map.width, y: Math.floor(p.to / map.width) }, share)
    const lift = p.kind === 'boulder' || p.kind === 'cannonball' ? arrowLift(share) * 1.65 : p.kind === 'wave' ? 6 : arrowLift(share)
    const view = { x: from.x + (to.x - from.x) * share, y: from.y + (to.y - from.y) * share - lift }
    const body: SceneItem = { kind: 'arrow', ...image, view, depth: Math.floor(p.from / map.width) + (Math.floor(p.to / map.width) - Math.floor(p.from / map.width)) * share, tile: p.from, entity: p.id, owner: p.owner, from, to, ...(p.kind ? { variant: p.kind } : {}) }
    items.push({ kind: 'shadow', ...image, view, depth: body.depth - SHADOW_ROW_OFFSET, tile: p.from, entity: p.id, owner: p.owner }, body)
  }
  for (const eye of state.eyes ?? []) {
    if (eye.until <= state.tick || eye.player !== options.player) continue
    const x = eye.tile % map.width, y = Math.floor(eye.tile / map.width)
    if (y < yMin - 2 || y > yMax + 2) continue
    const total = (rules.religion?.interventions?.find(i => i.id === 'magic-eye')?.seconds ?? 30) * rules.tickRate
    items.push({ kind: 'effect', sprite: 'effect:eye', frame: 0, view: toView(x, y, map.elevation[eye.tile]!), depth: y + 0.5, tile: eye.tile, entity: eye.tile, owner: eye.player, variant: 'magic-eye', progress: Math.max(0, Math.min(1, (eye.until - state.tick) / Math.max(1, total))) })
  }
  for (const sign of [...viewer.signs.filter(sign => sign.until > state.tick && (!viewer.memory || seen(sign.tile))), ...(viewer.memory?.signs ?? [])]) {
    const x = sign.tile % map.width, y = Math.floor(sign.tile / map.width), view = toView(x, y, 'elevation' in sign ? sign.elevation : map.elevation[sign.tile]!)
    items.push({ kind: 'sign', ...surveyMarker(sign.good ?? undefined, sign.amount), view, depth: y, tile: sign.tile, entity: sign.tile, owner: options.player, ...(sign.good ? { good: sign.good } : {}), amount: sign.amount })
  }
  return items.sort((a, b) => a.depth - b.depth || a.tile - b.tile || Number(a.kind === 'settler') - Number(b.kind === 'settler') || a.entity - b.entity)
}
