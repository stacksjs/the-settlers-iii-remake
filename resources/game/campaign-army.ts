import { t, type SupportedLocale } from './i18n'
import type { CampaignMissionSpec } from './campaigns'
import type { PlayerView, Session } from '@stacksjs/ts-game-engine/simulation'
import { CAMPAIGN_BY_SLOT, sessionCampaignSlot } from './campaigns'
import { observe } from '@stacksjs/ts-game-engine/simulation/runtime'
import { surveyedMineSite } from '@stacksjs/ts-game-engine/simulation/ai'
import { RESOURCE_PRESETS } from '@stacksjs/ts-game-engine/generation/skirmish-generator'

export function landBattle(session: Session) {
  const spec = CAMPAIGN_BY_SLOT.get(sessionCampaignSlot(session) ?? '')
  return spec && spec.template !== 'archipelago'
    && ['elimination', 'allied-coalition', 'three-gods-showdown', 'timed-defense'].includes(spec.archetype) ? spec : null
}

/** One ordinary settings order. The player can adjust each option afterward. */
export function armyPriorities(spec: CampaignMissionSpec) {
  const defense = spec.archetype === 'timed-defense'
  return {
    builderLimit: defense ? 4 : 3,
    ...(defense ? {} : { carrierRatio: 10 }),
    recruitAutomatic: true,
    distribution: { meat: { 'coal-mine': 0 }, bread: { 'iron-mine': 0 } },
  }
}

export function openingSettings(session: Session, view: PlayerView) {
  const spec = landBattle(session)
  if (!spec || view.mission?.outcome !== 'playing') return null
  const settings = session.state.players[view.player - 1]!.settings
  if (settings.recruit?.automatic || view.buildings.some(b => b.owner === view.player && b.type === 'barracks')) return null
  return armyPriorities(spec)
}

const works = ['coal-mine', 'iron-mine', 'iron-smelter', 'weaponsmith', 'barracks']

export function militaryMine(session: Session, player: number, type: string, spec: CampaignMissionSpec) {
  return surveyedMineSite(observe(session, player), type, spec.archetype === 'timed-defense' ? 16 : 20)
}

export function armyTip(session: Session, view: PlayerView, spec: CampaignMissionSpec, surveys: number, speed: number, locale: SupportedLocale = 'en'): string {
  const own = view.buildings.filter(b => b.owner === view.player)
  const has = (type: string) => own.some(b => b.type === type)
  const defense = spec.archetype === 'timed-defense'
  const settings = session.state.players[view.player - 1]!.settings
  const surveyCount = defense ? 1 : 2
  const started = has('coal-mine') || has('iron-mine')
  if (!started && !view.signs.length && surveys < surveyCount)
    return surveys ? t('tip.ridgeMore', locale) : t('tip.ridge', locale)
  const cost = (good: string) => works.reduce((sum, type) => sum + (session.context.building.get(type)?.cost[good] ?? 0), 0)
  const stock = RESOURCE_PRESETS[spec.resources].goods
  if (!started && cost('plank') > stock.plank!) {
    if (!has('woodcutter')) return t('tip.eastWood', locale)
    if (!has('sawmill')) return t('tip.armySaw', locale)
  }
  if (!started && cost('stone') > stock.stone! && !has('stonecutter'))
    return t('tip.quarry', locale)
  const missingSurvey = ['coal-mine', 'iron-mine'].some(type => !has(type) && (!view.signs.length || !militaryMine(session, view.player, type, spec)))
  if (missingSurvey) {
    if (!surveys) return t('tip.minerals', locale)
    if (!defense && surveys < surveyCount && !view.signs.some(sign => sign.good === 'ironore'))
      return t('tip.ridgeMore', locale)
    return speed ? t('tip.armySigns', locale) : t('tip.armyStart', locale)
  }
  for (const type of works) {
    if (has(type)) continue
    const building = session.context.building.get(type)!
    const tab = t(type === 'weaponsmith' || type === 'barracks' ? 'tab.military' : 'tab.resources', locale)
    return t('tip.works', locale, { name: locale === 'en' ? building.name : t('building.' + type, locale), tab })
  }
  if (!settings.recruit?.automatic) return t('tip.recruit', locale)
  if (!speed) return t('tip.forge', locale)
  if (own.some(b => works.includes(b.type) && b.phase !== 'active')) return t('tip.finish', locale)
  if (defense) return t('tip.guard', locale)
  const hostile = spec.opponents.flatMap((enemy, i) => enemy.team !== 1 ? [i + 2] : [])
  if (view.buildings.some(b => hostile.includes(b.owner) && session.context.building.get(b.type)?.garrison))
    return t('tip.attack', locale)
  return spec.archetype === 'elimination'
    ? t('tip.southeast', locale)
    : t('tip.corners', locale)
}
