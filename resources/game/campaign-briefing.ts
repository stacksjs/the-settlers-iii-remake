import type { Condition, MissionDefinition } from '@stacksjs/ts-game-engine/simulation/mission'
import type { SupportedLocale } from './i18n'
import { t } from './i18n'
import type { CampaignMissionSpec, CampaignProgress } from './campaigns'
import { buildCampaignMissionDefinition, CAMPAIGN_BY_SLOT, CAMPAIGN_GROUPS, CAMPAIGN_MISSIONS, campaignSupplies, TERRITORY_GROWTH } from './campaigns'
import { RESOURCE_PRESETS } from '@stacksjs/ts-game-engine/generation/skirmish-generator'

/** Older saves have no preferred group. Fall back to the most recently added outcome. */
export function campaignSelection(progress: CampaignProgress, group?: string): CampaignMissionSpec {
  const previous = Object.keys(progress.lastOutcomes).at(-1)
  const campaign = CAMPAIGN_GROUPS.find(g => g.id === group)?.id
    ?? CAMPAIGN_BY_SLOT.get(previous ?? '')?.campaign ?? 'tutorial'
  const missions = CAMPAIGN_MISSIONS.filter(m => m.campaign === campaign)
  return missions.find(m => !progress.completed.has(m.slot) && progress.isUnlocked(m.slot)) ?? missions[0]!
}

export function campaignTitle(spec: CampaignMissionSpec, locale: SupportedLocale): string {
  if (locale === 'en') return spec.title
  return spec.campaign === 'tutorial' ? t('campaign.training', locale) : `${t('campaign.' + spec.campaign, locale)} ${spec.index}`
}

/** Read targets from the actual mission. Rewording the objective never
 * modifies the definition or rewrites historical saves and replays. */
export function campaignObjective(spec: CampaignMissionSpec, mission: MissionDefinition, goal: { id: string, text: string }, locale: SupportedLocale, tickRate: number): string {
  if (locale === 'en') return goal.text
  if (goal.id === 'build-wood') return t('goal.wood', locale)
  if (goal.id !== 'primary') return goal.text
  function target(condition: Condition): string | undefined {
    switch (condition.kind) {
      case 'any':
      case 'all':
        for (const child of condition.of) {
          const result = target(child)
          if (result) return result
        }
        break
      case 'tick-at-least': return t('goal.time', locale, { n: condition.tick / tickRate / 60 })
      case 'territory-at-least': return t('goal.tiles', locale, { n: condition.tiles })
      case 'goods-at-least':
        if (condition.good === 'plank' || condition.good === 'gold')
          return t(condition.good === 'plank' ? 'goal.planks' : 'goal.gold', locale, { n: condition.amount })
    }
  }
  const win = mission.triggers.find(trigger => trigger.then.some(action => action.kind === 'victory' && action.player === 1))
  if (win?.id === 'conquest-victory') return t('goal.fight', locale, { name: campaignTitle(spec, locale) })
  return win && target(win.when) || goal.text
}

function objective(spec: CampaignMissionSpec, planks: number, locale: SupportedLocale): string {
  if (spec.archetype === 'territory-expansion')
    return t('goal.percent', locale, { n: Math.round((TERRITORY_GROWTH - 1) * 100) })
  const mission = buildCampaignMissionDefinition(spec, { planks, tiles: 0, tickRate: 20 })
  return campaignObjective(spec, mission, mission.objectives.find(o => o.id === 'primary')!, locale, 20)
}

export function missionOptions(group: string, progress: CampaignProgress, locale: SupportedLocale = 'en') {
  return CAMPAIGN_MISSIONS.filter(m => m.campaign === group).map(m => {
    const locked = !progress.isUnlocked(m.slot)
    const status = locked ? 'locked' : progress.completed.has(m.slot) ? 'completed' : progress.lastOutcomes[m.slot] === 'lost' ? 'retry' : ''
    const label = `${m.index}. ${t('mission.' + m.archetype, locale)}`
    return { slot: m.slot, locked, label: status ? `${label} (${t('campaign.' + status, locale)})` : label }
  })
}

function opening(spec: CampaignMissionSpec, locale: SupportedLocale): string {
  if (spec.template === 'archipelago') {
    const coast = spec.size === 'small' ? '' : t('opening.coast', locale) + ' '
    return coast + t('opening.island', locale)
  }
  const land = ['elimination', 'island-conquest', 'three-gods-showdown'].includes(spec.archetype)
  return t(land ? 'opening.land' : 'opening.' + spec.archetype, locale)
}

export function campaignBriefing(spec: CampaignMissionSpec, progress: CampaignProgress, locale: SupportedLocale = 'en') {
  const { plank = 0, stone = 0 } = RESOURCE_PRESETS[spec.resources].goods
  const supplies = campaignSupplies(spec)
  const extra = !supplies ? '' : ' · ' + ('pickaxe' in supplies
    ? t('campaign.picks', locale, { n: supplies.pickaxe })
    : t('campaign.arms', locale, { swords: supplies.sword, iron: supplies.iron }))
  const roster = (ally: boolean): string => spec.opponents
    .filter(o => (o.team === 1) === ally)
    .map(o => `${t('civ.' + o.civilization, locale)} (${t('campaign.' + o.difficulty, locale)})`).join(', ')
  const next = CAMPAIGN_MISSIONS.find(m => m.unlocksAfter.includes(spec.slot))
  const replay = progress.completed.has(spec.slot)
  return {
    player: t('civ.' + spec.civilization, locale),
    allies: roster(true),
    enemies: roster(false),
    opening: opening(spec, locale),
    objective: objective(spec, plank, locale),
    supplies: t('campaign.stock', locale, { size: t('campaign.' + spec.size, locale), land: t('campaign.' + spec.template, locale), plank, stone }) + extra,
    replay,
    progression: replay ? t('campaign.finished', locale)
      : next ? t('campaign.unlock', locale, { name: campaignTitle(next, locale) })
        : t(spec.campaign === 'tutorial' ? 'campaign.unlocked' : 'campaign.finish', locale),
  }
}
