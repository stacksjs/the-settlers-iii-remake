import type { Condition, PlayerView, Session } from '@stacksjs/ts-game-engine/simulation'
import type { SupportedLocale } from './i18n'
import { armyTip, landBattle } from './campaign-army'
import { CAMPAIGN_BY_SLOT } from './campaigns'
import { editorProgress } from './editor-mission'
import { embarkCandidates } from '@stacksjs/ts-game-engine/command/ferry'
import { t } from './i18n'
import { assignments, goldTip } from './prospecting'

export interface IdleAlertChip {
  id: string
  label: string
  detail: string
  action: 'barracks' | 'promote' | 'trade'
}

export function clockTime(seconds: number): string {
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`
}

export function tutorialTip(
  session: Session,
  view: ReturnType<Session['view']>,
  stored: boolean,
  speed: number,
  locale: SupportedLocale,
): string {
  const buildings = view.buildings.filter(b => b.owner === view.player)
  const wood = buildings.find(b => b.type === 'woodcutter')
  if (!wood) return t('tip.wood', locale)
  if (!buildings.some(b => b.type === 'sawmill')) return t('tip.saw', locale)
  if (!buildings.some(b => b.type === 'storage')) return t('tip.storage', locale)
  if (!stored) return t('tip.plank', locale)
  if (!speed) return t('tip.start', locale)
  if (wood.shortage === 'no-resources' && !view.goods.log) return t('tip.area', locale)
  const victory = session.state.mission?.definition.triggers.find(tr => tr.id === 'tutorial-victory')?.when
  const goal = victory?.kind === 'all' && victory.of.find(c => c.kind === 'goods-at-least' && c.good === 'plank')
  return goal && goal.kind === 'goods-at-least' ? t('tip.plankProgress', locale, { n: view.goods.plank ?? 0, target: goal.amount }) : t('tip.running', locale)
}

export function missionTip(
  session: Session,
  view: PlayerView,
  slot: string | null,
  speed: number,
  locale: SupportedLocale,
): string {
  if (view.mission?.outcome !== 'playing') return ''
  const spec = slot ? CAMPAIGN_BY_SLOT.get(slot) : undefined
  const race = session.state.mission?.definition.id
  const settings = session.state.players[view.player - 1]!.settings
  if (slot === 'tutorial') return tutorialTip(session, view, settings.stored.includes('plank'), speed, locale)
  if (spec?.archetype === 'economy-gold' || race?.startsWith('skirmish-gold-')) return goldTip(session, view, speed, locale)
  const isTerritory = spec?.archetype === 'territory-expansion' || !!race?.startsWith('skirmish-territory-')
  const isLandBattle = !!spec && !!landBattle(session)
  const isArchipelago = spec?.template === 'archipelago'
  if (!isTerritory && !isLandBattle && !isArchipelago) return ''
  if (isLandBattle) return armyTip(session, view, spec!, assignments(session, view.player).length, speed, locale)
  const own = view.buildings.filter(b => b.owner === view.player)
  const tower = own.find(b => b.type === 'small-tower')
  if (isTerritory) {
    if (!tower) return t('tip.tower', locale)
    if (tower.phase !== 'active') return speed ? t('tip.claim', locale) : t('tip.buildTower', locale)
    return t('tip.extend', locale)
  }
  const yard = own.find(b => b.type === 'shipyard')
  if (!yard && spec!.size !== 'small') {
    if (!tower) return t('tip.coast', locale)
    if (tower.phase !== 'active') return t('tip.coastalTower', locale)
  }
  const ferry = view.ships?.find(s => s.owner === view.player && s.kind === 'ferry')
  let soldierCount = 0
  let landed = false
  const halfWidth = view.width / 2
  for (const s of session.state.settlers.values()) {
    if (s.owner !== view.player || !s.soldier) continue
    soldierCount++
    if (s.aboard === undefined && s.x > halfWidth) landed = true
  }
  if (landed) return t('tip.landed', locale)
  if (ferry?.passengers.length) return t('tip.sail', locale)
  if (!own.some(b => b.type === 'barracks')) return t('tip.barracks', locale)
  if (!yard && !ferry) return t('tip.yard', locale)
  const ordered = settings.recruit?.queue.swordsman ?? 0
  if (soldierCount + ordered < 5 && (view.goods.sword ?? 0) > ordered && !settings.recruit?.automatic)
    return t('tip.train', locale)
  if (!ferry && yard) {
    if (yard.phase !== 'active') return t('tip.finishYard', locale)
    if (session.state.buildings.get(yard.id)?.shipQueue?.includes('ferry')) return t('tip.ferryCost', locale)
    return t('tip.ferry', locale)
  }
  if (ferry && soldierCount > 1) {
    const ready = embarkCandidates(session, view.player, ferry).length
    if (ready) return t('tip.ready', locale, { n: ready })
    return t('tip.rally', locale)
  }
  return t('tip.weapons', locale)
}

/** Team victory triggers can refer to a different seat. Only show the player's own target. */
export function goalProgress(session: Session, view: PlayerView): { label: string, value: string } | null {
  if (view.mission?.outcome !== 'playing') return null
  if (session.identity.content?.id.startsWith('user-map:')) {
    const mission = session.state.mission
    let next = Infinity
    let production = null
    for (const trigger of mission?.definition.triggers ?? []) {
      const action = trigger.then.find(a => a.kind === 'complete-objective' && mission?.objectives[a.objective] === 'open')
      if (action?.kind !== 'complete-objective') continue
      const goal = trigger.when
      if (goal.kind === 'tick-at-least') next = Math.min(next, goal.tick)
      if (!production && goal.kind === 'goods-produced' && goal.player === view.player) {
        const objective = view.mission.objectives.find(o => o.id === action.objective)
        if (objective) production = { label: objective.text, value: `${session.state.ledger[view.player]?.produced[goal.good] ?? 0} / ${goal.amount}` }
      }
    }
    if (Number.isFinite(next)) return { label: 'hud.holdOut', value: clockTime(Math.max(0, Math.ceil((next - view.tick) / session.rules.tickRate))) }
    if (production) return production
  }
  const custom = editorProgress(session, view)
  if (custom) return custom
  function progress(c: Condition): { label: string, value: string } | null {
    if (c.kind === 'all' || c.kind === 'any') {
      for (const child of c.of) {
        const result = progress(child)
        if (result) return result
      }
    }
    if (c.kind === 'tick-at-least')
      return { label: 'hud.holdOut', value: clockTime(Math.max(0, Math.ceil((c.tick - view.tick) / session.rules.tickRate))) }
    if (c.kind === 'territory-at-least' && c.player === view.player) {
      const ownerArr = session.state.map.owner
      const targetPlayer = view.player
      let tiles = 0
      for (let i = 0, len = ownerArr.length; i < len; i++) if (ownerArr[i] === targetPlayer) tiles++
      return { label: 'hud.territory', value: `${tiles} / ${c.tiles}` }
    }
    if (c.kind === 'goods-at-least' && c.player === view.player && c.good === 'gold')
      return { label: 'hud.goldBars', value: `${view.goods.gold ?? 0} / ${c.amount}` }
    if (c.kind === 'manna-at-least' && c.player === view.player) {
      const manna = Math.max(view.religion?.manna ?? 0, view.religion?.produced ?? 0)
      return { label: 'Divine Manna', value: `${manna} / ${c.amount}` }
    }
    if (c.kind === 'score-lead-at-tick' && c.player === view.player) {
      return { label: 'Time Remaining', value: clockTime(Math.max(0, Math.ceil((c.tick - view.tick) / session.rules.tickRate))) }
    }
    return null
  }
  for (const trigger of session.state.mission?.definition.triggers ?? []) {
    if (!trigger.then.some(a => a.kind === 'victory' && a.player === view.player)) continue
    const result = progress(trigger.when)
    if (result) return result
  }
  return null
}

export function resultLabel(session: Session, view: PlayerView): string {
  const outcome = view.mission?.outcome
  const mission = session.state.mission
  if (!mission || !outcome || outcome === 'playing') return ''
  if (outcome === 'lost' && mission.definition.id === 'editor-objectives-v1' && mission.fired.find(id => id === 'deadline' || id === 'fallen') === 'deadline') return 'hud.deadline'
  if (mission.definition.id.startsWith('skirmish-')) {
    for (const id of mission.fired) {
      const trigger = mission.definition.triggers.find(tr => tr.id === id)
      if (!trigger?.then.some(a => (a.kind === 'victory' || a.kind === 'defeat') && a.player === view.player)) continue
      if (id.startsWith('win-gold-p')) return `hud.gold.${outcome}`
      if (id.startsWith('win-land-p')) return `hud.territory.${outcome}`
      if (id.startsWith('win-manna-p')) return outcome === 'won' ? 'Temple Supremacy Victory' : 'Rival achieved Temple Supremacy'
      if (id.startsWith('win-score-p')) return outcome === 'won' ? 'Timed Score Victory' : 'Outscored at the Time Limit'
      break
    }
  }
  return outcome === 'won' ? 'hud.goals' : 'hud.fallen'
}

export function buildIdleAlerts(session: Session, me: number, view: ReturnType<Session['view']>): IdleAlertChip[] {
  const chips: IdleAlertChip[] = []
  const player = session.state.players[me - 1]
  const settings = player?.settings
  const hasBarracks = view.buildings.some(b => b.owner === me && b.phase === 'active' && b.type === 'barracks')
  const weapons = (view.goods.sword ?? 0) + (view.goods.spear ?? 0) + (view.goods.bow ?? 0)
  const queued = Object.values(settings?.recruit?.queue ?? {}).reduce((a, b) => a + b, 0)
  const isManualRecruit = !settings?.recruit || !settings.recruit.automatic
  if (hasBarracks && isManualRecruit && queued === 0 && weapons > 0) {
    chips.push({ id: 'barracks-ready', label: 'Barracks Ready', detail: `${weapons} weapons waiting for manual recruit`, action: 'barracks' })
  }
  const promoCosts = session.rules.religion?.promotions
  if (promoCosts?.length && player?.religion) {
    const nextCost = promoCosts[player.religion.promotions]
    if (nextCost !== undefined && player.religion.manna >= nextCost) {
      chips.push({ id: 'promotion-ready', label: 'Promotion Ready', detail: `Enough divine manna (${player.religion.manna}/${nextCost}) to promote a soldier class`, action: 'promote' })
    }
  }
  let pausedTrade = false
  for (const b of session.state.buildings.values()) {
    if (b.owner === me && b.tradeRoute?.paused) { pausedTrade = true; break }
  }
  if (pausedTrade) {
    chips.push({ id: 'trade-paused', label: 'Trade Paused', detail: 'A marketplace trade route is paused', action: 'trade' })
  }
  return chips
}
