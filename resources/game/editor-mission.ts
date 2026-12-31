import type { Action, Condition, MissionDefinition, PlayerView, Session } from '@stacksjs/ts-game-engine/simulation/runtime'
import { GOLD_ENGINEERING } from '@stacksjs/ts-game-engine/simulation/current-profiles'
import { MISSION_LIMITS } from '@stacksjs/ts-game-engine/simulation/mission'
import { goodName } from './good-icons'

export type ScenarioGoal = Extract<Condition, { kind: 'goods-at-least' | 'goods-produced' | 'buildings-at-least' | 'population-at-least' | 'territory-at-least' | 'tile-owned' | 'player-defeated' | 'tick-at-least' }>
export interface ScenarioEventTrigger {
  when: 'tick' | 'building' | 'manna'
  minutes?: number
  building?: string
  count?: number
  amount?: number
  action: 'message' | 'reveal' | 'victory'
  text?: string
  x?: number
  y?: number
  radius?: number
}
export const MAX_GOALS = MISSION_LIMITS.actions - 1
export const MINUTE = 60 * GOLD_ENGINEERING.tickRate
const missionId = 'editor-objectives-v1'

export function eventTriggerText(ev: ScenarioEventTrigger): string {
  const cond = ev.when === 'tick'
    ? `At ${ev.minutes ?? 1} min`
    : ev.when === 'building'
      ? `When ${GOLD_ENGINEERING.buildings.find(b => b.id === ev.building)?.name ?? ev.building ?? 'building'} ≥ ${ev.count ?? 1}`
      : `When Manna ≥ ${ev.amount ?? 40}`
  const act = ev.action === 'victory'
    ? 'Declare Victory'
    : ev.action === 'reveal'
      ? `Reveal (${ev.x ?? 24}, ${ev.y ?? 24}) r=${ev.radius ?? 8}`
      : `Message: "${(ev.text ?? '').slice(0, 60)}"`
  return `${cond} → ${act}`
}

function buildEventTrigger(ev: ScenarioEventTrigger, index: number) {
  const when: Condition = ev.when === 'tick'
    ? { kind: 'tick-at-least', tick: Math.max(1, Math.min(1440, Math.round(ev.minutes ?? 1))) * MINUTE }
    : ev.when === 'building'
      ? { kind: 'buildings-at-least', player: 1, building: ev.building || 'woodcutter', count: Math.max(1, Math.min(50, Math.round(ev.count ?? 1))) }
      : { kind: 'manna-at-least', player: 1, amount: Math.max(1, Math.min(2000, Math.round(ev.amount ?? 40))) }
  const then: Action[] = ev.action === 'victory'
    ? [{ kind: 'victory', player: 1 }]
    : ev.action === 'reveal'
      ? [{ kind: 'reveal', player: 1, x: Math.max(0, Math.round(ev.x ?? 24)), y: Math.max(0, Math.round(ev.y ?? 24)), radius: Math.max(2, Math.min(24, Math.round(ev.radius ?? 8))) }]
      : [{ kind: 'message', player: 1, text: (ev.text?.trim() || 'A royal herald brings tidings!').slice(0, 240) }]
  if (ev.action === 'reveal' && ev.text?.trim()) {
    then.push({ kind: 'message', player: 1, text: ev.text.trim().slice(0, 240) })
  }
  return { id: `event-${index + 1}`, when, then }
}

function parseEventTrigger(trigger: { id: string, when: Condition, then: Action[] }): ScenarioEventTrigger | null {
  if (!trigger.id.startsWith('event-')) return null
  const c = trigger.when
  let base: Pick<ScenarioEventTrigger, 'when' | 'minutes' | 'building' | 'count' | 'amount'>
  if (c.kind === 'tick-at-least' && c.tick >= MINUTE && c.tick % MINUTE === 0) base = { when: 'tick', minutes: c.tick / MINUTE }
  else if (c.kind === 'buildings-at-least' && c.player === 1) base = { when: 'building', building: c.building, count: c.count }
  else if (c.kind === 'manna-at-least' && c.player === 1) base = { when: 'manna', amount: c.amount }
  else return null
  const first = trigger.then[0]
  if (!first) return null
  if (first.kind === 'victory' && first.player === 1 && trigger.then.length === 1) return { ...base, action: 'victory' }
  if (first.kind === 'message' && first.player === 1 && trigger.then.length === 1) return { ...base, action: 'message', text: first.text }
  if (first.kind === 'reveal' && first.player === 1) {
    const second = trigger.then[1]
    const text = second?.kind === 'message' ? second.text : undefined
    return { ...base, action: 'reveal', x: first.x, y: first.y, radius: first.radius, ...(text ? { text } : {}) }
  }
  return null
}

export function goalText(goal: ScenarioGoal): string {
  switch (goal.kind) {
    case 'goods-produced': return `Produce ${goodName(goal.good)} × ${goal.amount}`
    case 'goods-at-least': return `Stock ${goodName(goal.good)} × ${goal.amount}`
    case 'buildings-at-least': return `Complete ${GOLD_ENGINEERING.buildings.find(b => b.id === goal.building)?.name ?? goal.building} × ${goal.count}`
    case 'population-at-least': return `Reach a population of ${goal.count}`
    case 'territory-at-least': return `Control ${goal.tiles} tiles`
    case 'tile-owned': return `Claim tile (${goal.x}, ${goal.y})`
    case 'player-defeated': return `Defeat player ${goal.player}`
    case 'tick-at-least': return `Hold out for ${goal.tick / MINUTE} min`
    default: throw new Error('Unknown objective.')
  }
}

/** Milestones stay complete even if supplies are later spent. At the deadline a victory on the same tick counts. */
export function scenarioMission(goals: ScenarioGoal[], deadline: number, events: ScenarioEventTrigger[] = []): MissionDefinition | null {
  if (!goals.length && !events.length) return null
  if (goals.length > MAX_GOALS) throw new Error(`Choose at most ${MAX_GOALS} objectives.`)
  if (events.length > 16) throw new Error('Choose at most 16 custom event triggers.')
  if (!Number.isInteger(deadline) || deadline < 0 || deadline > 1440) throw new Error('Use a whole number of minutes from 0 to 1440.')
  const objectives = goals.map((goal, index) => {
    if (goal.kind === 'tick-at-least') {
      if (goal.tick < MINUTE || goal.tick % MINUTE || goal.tick > MINUTE * 1440) throw new Error('Hold out for 1 to 1440 whole minutes.')
      if (deadline && goal.tick > deadline * MINUTE) throw new Error('The time limit ends before the defense objective.')
    }
    else if (goal.kind === 'player-defeated' ? goal.player === 1 : goal.player !== 1) throw new Error('Choose a valid target for player 1.')
    return { id: `goal-${index + 1}`, player: 1, text: goalText(goal) }
  })
  const fail: Action[] = [...objectives.map(o => ({ kind: 'fail-objective' as const, objective: o.id })), { kind: 'defeat', player: 1 }]
  const notWon: Condition = { kind: 'not', of: { kind: 'trigger-fired', trigger: 'won' } }
  const fallenWhen: Condition = objectives.length
    ? { kind: 'all', of: [notWon, { kind: 'player-defeated', player: 1 }] }
    : { kind: 'player-defeated', player: 1 }
  const triggers: MissionDefinition['triggers'] = [
    { id: 'fallen', when: fallenWhen, then: fail },
    ...objectives.map((o, i) => ({ id: o.id, when: goals[i]!, then: [{ kind: 'complete-objective' as const, objective: o.id }] })),
  ]
  if (objectives.length) {
    triggers.push({ id: 'won', when: { kind: 'all', of: objectives.map(o => ({ kind: 'objective-complete', objective: o.id })) }, then: [{ kind: 'victory', player: 1 }] })
  }
  if (deadline && objectives.length) triggers.push({
    id: 'deadline', when: { kind: 'all', of: [notWon, { kind: 'tick-at-least', tick: deadline * MINUTE }] }, then: fail,
  })
  for (let i = 0; i < events.length; i++) triggers.push(buildEventTrigger(events[i]!, i))
  return { id: missionId, version: 1, objectives, triggers }
}

function timeLimit(mission: MissionDefinition): number {
  const when = mission.triggers.find(t => t.id === 'deadline')?.when
  const condition = when?.kind === 'all' ? when.of[1] : null
  return condition?.kind === 'tick-at-least' ? condition.tick : 0
}

/** Only recompose missions whose complete trigger graph survives the round trip. */
export function readGoals(mission: MissionDefinition | null) {
  if (!mission) return { advanced: false, goals: [] as ScenarioGoal[], events: [] as ScenarioEventTrigger[], deadline: 0 }
  if (mission.id === missionId) {
    try {
      const goals = mission.objectives.map(o => mission.triggers.find(t => t.id === o.id)?.when as ScenarioGoal)
      const events: ScenarioEventTrigger[] = []
      for (const tr of mission.triggers) {
        if (!tr.id.startsWith('event-')) continue
        const parsed = parseEventTrigger(tr)
        if (!parsed) throw new Error('Unrecognized event trigger.')
        events.push(parsed)
      }
      const deadline = timeLimit(mission) / MINUTE
      if (JSON.stringify(scenarioMission(goals, deadline, events)) === JSON.stringify(mission))
        return { advanced: false, goals: structuredClone(goals), events: structuredClone(events), deadline }
    }
    catch { /* Imported missions may use other valid conditions or actions. */ }
  }
  return { advanced: true, goals: [] as ScenarioGoal[], events: [] as ScenarioEventTrigger[], deadline: 0 }
}

export function editorProgress(session: Session, view: PlayerView) {
  const mission = session.state.mission?.definition
  if (mission?.id !== missionId || view.player !== 1 || view.mission?.outcome !== 'playing') return null
  const next = view.mission.objectives.find(o => o.status === 'open')
  if (!next) return null
  const goal = mission.triggers.find(t => t.id === next.id)?.when
  const time = (tick: number) => {
    const seconds = Math.max(0, Math.ceil((tick - view.tick) / session.rules.tickRate))
    return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`
  }
  let value = ''
  switch (goal?.kind) {
    case 'goods-produced': value = `${session.state.ledger[view.player]?.produced[goal.good] ?? 0} / ${goal.amount}`; break
    case 'goods-at-least': value = `${view.goods[goal.good] ?? 0} / ${goal.amount}`; break
    case 'buildings-at-least': value = `${view.buildings.filter(b => b.owner === 1 && b.type === goal.building && b.phase === 'active').length} / ${goal.count}`; break
    case 'population-at-least': value = `${view.settlers.filter(s => s.owner === 1).length} / ${goal.count}`; break
    case 'territory-at-least': {
      let tiles = 0
      for (const owner of session.state.map.owner) if (owner === 1) tiles++
      value = `${tiles} / ${goal.tiles}`
      break
    }
    case 'tick-at-least': value = time(goal.tick); break
  }
  const limit = timeLimit(mission)
  if (limit) value += ` · Time left ${time(limit)}`
  return { label: next.text, value }
}
