import type { Session } from '@stacksjs/ts-game-engine/simulation'
import type { Condition, MissionDefinition } from '@stacksjs/ts-game-engine/simulation/mission'
import type { SupportedLocale } from './i18n'
import { DEMO_MAPS } from './demo-maps'
import { t } from './i18n'
import { surveyTeam } from './prospecting'

export const TRAINING_MISSION = 'demo-t1-training-v1'
export const TRAINING_MAP = DEMO_MAPS.find(map => map.id === 'tutorial')!.sha256

type Site = readonly [building: string, x: number, y: number, count?: number]
type Lesson = { id: string, sites: Site[], checks: Condition[] }
const produced = (good: string): Condition => ({ kind: 'goods-produced', player: 1, good, amount: 1 })

// The supplied demo's T1 text describes the tasks. Positions and completion
// tests are the game's adaptation, checked by scripts/demo-training.ts.
// Each goal latches independently so a survey sign may expire and a guard
// tower can later be dismantled without undoing lessons already completed.
const lessons: Lesson[] = [
  { id: 'timber', sites: [['woodcutter', 157, 190], ['sawmill', 167, 198], ['stonecutter', 196, 202]], checks: [produced('log'), produced('plank'), produced('stone')] },
  { id: 'border', sites: [['small-tower', 148, 183, 2], ['small-tower', 163, 172, 3], ['small-tower', 203, 197, 4]], checks: [{ kind: 'guarded-forts', player: 1, count: 4 }] },
  { id: 'forest', sites: [['small-residence', 184, 216], ['forester', 154, 196], ['woodcutter', 162, 204, 2]], checks: [] },
  { id: 'survey', sites: [], checks: [{ kind: 'geologists-at-least', player: 1, count: 5 }] },
  { id: 'coal', sites: [], checks: [{ kind: 'surveyed', player: 1, good: 'coal' }] },
  { id: 'ore', sites: [], checks: [{ kind: 'surveyed', player: 1, good: 'ironore' }] },
  { id: 'mines', sites: [['coal-mine', 158, 149], ['iron-mine', 148, 155]], checks: [produced('coal'), produced('ironore')] },
  { id: 'iron', sites: [['iron-smelter', 154, 173], ['toolsmith', 168, 168], ['weaponsmith', 171, 178], ['medium-residence', 179, 185]], checks: [produced('iron')] },
  { id: 'meat', sites: [['grain-farm', 166, 183], ['pig-farm', 178, 194], ['slaughterhouse', 143, 171], ['waterworks', 141, 180]], checks: [produced('meat')] },
  { id: 'bread', sites: [['grain-farm', 198, 192, 2], ['mill', 187, 201], ['bakery', 154, 181]], checks: [produced('bread')] },
  { id: 'barracks', sites: [['barracks', 133, 166], ['medium-residence', 185, 166, 2]], checks: [] },
  { id: 'scout', sites: [], checks: [{ kind: 'thief-near', player: 1, x: 122, y: 69, radius: 24 }] },
  { id: 'gold', sites: [['small-tower', 119, 168], ['small-tower', 89, 165]], checks: [{ kind: 'goods-at-least', player: 1, good: 'gold', amount: 88 }] },
  { id: 'recruits', sites: [], checks: [{ kind: 'recruits-at-least', player: 1, count: 10 }] },
  { id: 'attack', sites: [], checks: [{ kind: 'player-defeated', player: 2 }] },
]

export function trainingMission(): MissionDefinition {
  const objectives = lessons.map(({ id }) => ({ id, player: 1, text: t('training.' + id, 'en') }))
  const defeat: Condition = { kind: 'player-defeated', player: 1 }
  const triggers: MissionDefinition['triggers'] = lessons.map(({ id, sites, checks }) => {
    const counts = new Map<string, number>()
    // The western towers are one route to the cache. A pioneer can
    // claim it too, so judge that step by the actual goods held.
    if (id !== 'gold') for (const [building, , , count = 1] of sites) counts.set(building, count)
    const of: Condition[] = structuredClone(checks)
    for (const [building, count] of counts) of.push({ kind: 'buildings-at-least', building, count, player: 1 })
    return { id, when: { kind: 'all', of }, then: [{ kind: 'complete-objective', objective: id }] }
  })
  triggers.push(
    { id: 'loss', when: defeat, then: [{ kind: 'defeat', player: 1 }] },
    { id: 'victory', when: { kind: 'all', of: objectives.map(o => ({ kind: 'objective-complete', objective: o.id })) }, then: [{ kind: 'victory', player: 1 }] },
  )
  return { id: TRAINING_MISSION, version: 1, objectives, triggers }
}

export function isTraining(session: Session): boolean {
  return session.identity.content?.digest === TRAINING_MAP && session.state.mission?.definition.id === TRAINING_MISSION
}

// Use the confirmed building position to avoid moving a different
// workplace if the player has followed a different route.
const workAreas: Record<string, [Site, number, number]> = {
  forest: [['woodcutter', 157, 190], 157, 203],
  iron: [['stonecutter', 196, 202], 209, 205],
  meat: [['waterworks', 141, 180], 139, 185],
}

function nextSite(lesson: Lesson, view: ReturnType<Session['view']>): Site | undefined {
  const buildings = view.buildings.filter(b => b.owner === 1)
  return lesson.sites.find(([type, x, y, count]) => lesson.id === 'gold'
    ? !buildings.some(b => b.type === type && b.x === x && b.y === y)
    : buildings.filter(b => b.type === type).length < (count ?? 1))
}

export function trainingProgress(session: Session, view: ReturnType<Session['view']>, locale: SupportedLocale) {
  if (!isTraining(session) || view.player !== 1 || view.mission?.outcome !== 'playing') return null
  const open = view.mission.objectives.filter(goal => goal.status === 'open')
  const lesson = lessons.find(l => l.id === open[0]?.id)
  if (!lesson) return null
  const site = nextSite(lesson, view)
  const area = workAreas[lesson.id]
  const workplace = area && view.buildings.find(b => b.owner === 1 && b.phase === 'active'
    && b.type === area[0][0] && b.x === area[0][1] && b.y === area[0][2])
  const work = workplace && (workplace.workArea.x !== area[1] || workplace.workArea.y !== area[2])
    ? { building: workplace.id, x: area[1], y: area[2] } : null
  const east = lesson.id === 'bread' && site?.[0] === 'grain-farm'
    ? view.buildings.find(b => b.owner === 1 && b.type === 'small-tower' && b.x === 203 && b.y === 197)?.id : undefined
  const survey = ['survey', 'coal', 'ore'].includes(lesson.id)
  // Include carriers already collecting their hammers so five quick
  // taps split across both ridges even before the first survey starts.
  const count = survey ? surveyTeam(session, 1).length : 0
  const west = lesson.id === 'ore' || (lesson.id === 'survey' && count >= 3)
  return {
    work, east, blocked: site ? session.placement(1, site[0], site[1], site[2]) : null,
    survey: survey ? { count, x: west ? 145 : 157, y: west ? 152 : 149 } : null,
    id: lesson.id, title: t('training.' + lesson.id, locale), hint: t('training.' + lesson.id + '.help', locale),
    completed: view.mission.objectives.length - open.length, total: view.mission.objectives.length,
    building: site?.[0] ?? null, x: site?.[1], y: site?.[2],
  }
}

/** A suggestion never reserves or places a site. Recheck occupancy at confirmation. */
export function trainingSite(session: Session, player: number, type: string) {
  if (!isTraining(session) || player !== 1) return null
  const step = trainingProgress(session, session.view(player), 'en')
  if (step?.building !== type || step.x === undefined || step.y === undefined || step.blocked) return null
  return { x: step.x, y: step.y }
}
