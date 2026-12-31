import { t, type SupportedLocale } from './i18n'
import type { Settler } from '@stacksjs/ts-game-engine/simulation/state'
import type { PlayerView, Point, Session } from '@stacksjs/ts-game-engine/simulation'
import { landBattle } from './campaign-army'
import { observe } from '@stacksjs/ts-game-engine/simulation/runtime'
import { surveyedMineSite } from '@stacksjs/ts-game-engine/simulation/ai'
import { area, distance, pointOf } from '@stacksjs/ts-game-engine/simulation/geometry'
import { terrainIs } from '@stacksjs/ts-game-engine/simulation/landscapes'
import { perceivedRouting } from '@stacksjs/ts-game-engine/simulation/perception'
import { reachableTiles } from '@stacksjs/ts-game-engine/simulation/routing'

function surveyTarget(session: Session, s: Settler): Point | null {
  const { program } = s
  if (s.profession === 'geologist' && program?.kind === 'duty') return pointOf(session.state.map, program.ref)
  if (program?.kind !== 'specialist') return null
  const job = session.state.jobs.get(program.ref)
  if (job?.kind !== 'equip' || job.profession !== 'geologist') return null
  for (const step of program.steps) {
    if (step.op === 'do' && step.effect === 'arm' && typeof step.args?.target === 'number') return pointOf(session.state.map, step.args.target)
  }
  return null
}

/** Include the carriers still collecting hammers, even immediately after an order while paused. */
export function assignments(session: Session, player: number): Point[] {
  const targets: Point[] = []
  for (const s of session.state.settlers.values()) {
    if (s.owner !== player || !s.program) continue
    const target = surveyTarget(session, s)
    if (target) targets.push(target)
  }
  return targets
}

/** Orders and destinations are private even when another player shares sight. */
export function surveyTeam(session: Session | null, player: number) {
  if (!session?.rules.geologistOrders) return []
  const { map, settlers } = session.state
  const team: {
    id: number, x: number, y: number, job: number, home: boolean, mode: string
    target: Point | null, canRecall: boolean, canDismiss: boolean
  }[] = []
  for (const s of settlers.values()) {
    if (s.owner !== player || s.inside || s.aboard || (s.profession !== 'geologist' && s.program?.kind !== 'specialist')) continue
    const { id, x, y, program } = s
    const target = surveyTarget(session, s)
    if (s.profession !== 'geologist' && !target) continue
    const job = program?.kind === 'specialist' ? program.ref : 0
    const home = map.owner[y * map.width + x] === player
    const returning = program?.kind === 'survey-home'
    const idle = !program && s.action !== 'walking'
    const mode = job ? 'equipping' : returning ? 'returning' : target ? s.action === 'working' ? 'surveying' : 'moving'
      : !idle ? 'moving' : s.diagnostic && s.diagnostic !== 'duty complete' ? 'blocked' : home ? 'ready' : 'away'
    team.push({
      id, x, y, job, home, mode, target: returning ? pointOf(map, program.ref) : target,
      canRecall: !job && !returning && (!home || !idle), canDismiss: idle && home,
    })
  }
  return team
}

/** Cover as much unsurveyed mountain as possible, without consulting underground resources. */
export function suggestedSurvey(session: Session, player: number, geologist?: number): Point | null {
  const o = observe(session, player)
  const home = o.view.buildings.find(b => b.owner === player && b.type === 'castle')
  if (!home) return null
  const person = geologist ? session.state.settlers.get(geologist) : null
  if (geologist && (!person || person.owner !== player || person.profession !== 'geologist')) return null
  const from = person ? (person.next >= 0 ? person.next : person.y * o.width + person.x) : home.door
  const joined = reachableTiles(session.context, from, { allowed: o.explored, surface: perceivedRouting(session.context, session.state.players[player - 1]!) })
  const mountains = new Set(o.rules.terrain.filter(t => terrainIs(t, 'mountain')).map(t => t.id))
  const known = new Set(o.view.signs.filter(s => s.until > o.view.tick).map(s => s.tile))
  const unsurveyed = (tile: number): boolean => joined.has(tile) && o.view.owner[tile] === player && mountains.has(o.terrain(tile) ?? '') && !known.has(tile)
  const busy = assignments(session, player), radius = o.rules.survey.radius
  // The northern ridge is named in the land battle briefing. Cover its
  // two ends in parallel, checking only reachable, explored mountain.
  const battle = landBattle(session)
  if (battle && battle.archetype !== 'timed-defense' && player === 1) {
    for (const dx of [-9, -1]) {
      const p = { x: home.x + dx, y: home.y - 15 }
      if (unsurveyed(p.y * o.width + p.x) && busy.every(center => distance(p, center) > 2 * radius)) return p
    }
  }
  const candidates = [...joined].filter(unsurveyed).map(t => pointOf(o, t))
    .filter(p => busy.every(center => distance(p, center) > 2 * radius))
    .map(p => ({ p, count: area(o, p, radius).filter(unsurveyed).length, ridge: area(o, p, radius * 2).filter(unsurveyed).length }))
  return candidates.sort((a, b) => b.count - a.count || b.ridge - a.ridge || distance(a.p, home) - distance(b.p, home))[0]?.p ?? null
}

export function goldTarget(session: Session, player: number): number | null {
  const trigger = session.state.mission?.definition.triggers.find(t => t.id === 'gold-victory' || t.id === `win-gold-p${player}`)
  if (!trigger) return null
  const goal = trigger.when.kind === 'all' ? trigger.when.of.find(c => c.kind === 'goods-at-least') : trigger.when
  return goal?.kind === 'goods-at-least' && goal.player === player && goal.good === 'gold' ? goal.amount : null
}

export function goldTip(session: Session, view: PlayerView, speed: number, locale: SupportedLocale = 'en'): string {
  const target = goldTarget(session, view.player)
  if (!target) return ''
  const own = view.buildings.filter(b => b.owner === view.player)
  // A surveyor repeatedly walks through the first possible footprint. Wait
  // for both surveys before directing a player away from the Occupations menu.
  let nextMine = ''
  let obs: ReturnType<typeof observe> | undefined
  for (const [type, name] of [['gold-mine', 'Gold mine'], ['coal-mine', 'Coal mine']] as const) {
    if (own.some(b => b.type === type && b.shortage !== 'exhausted')) continue
    const work = session.context.building.get(type)?.workflow
    if (work?.kind === 'extract' && view.signs.some(s => s.good === work.resource && s.amount > 0)
      && surveyedMineSite(obs ??= observe(session, view.player), type, target)) {
      nextMine ||= locale === 'en' ? name : t('building.' + type, locale)
      continue
    }
    const busy = assignments(session, view.player).length
    if (!busy) return t('tip.survey', locale)
    if (busy === 1 && !own.some(b => b.type === 'gold-mine' || b.type === 'coal-mine')) return t('tip.more', locale)
    return speed ? t('tip.signs', locale) : t('tip.surveyStart', locale)
  }
  if (nextMine) return t('tip.mine', locale, { name: nextMine })
  if (!own.some(b => b.type === 'gold-smelter')) return t('tip.smelter', locale)
  if (!own.some(b => b.type === 'storage')) return t('tip.goldStorage', locale)
  if (!session.state.players[view.player - 1]!.settings.stored.includes('gold')) return t('tip.gold', locale)
  if (!speed) return t('tip.start', locale)
  const hungry = own.find(b => b.shortage === 'food' && (b.type === 'coal-mine' || b.type === 'gold-mine'))
  if (hungry) return hungry.type === 'gold-mine'
    ? t('tip.fish', locale)
    : t('tip.bread', locale)
  return t('tip.food', locale)
}
