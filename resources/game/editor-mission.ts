import type { Action, Condition, MissionDefinition, PlayerView, Session } from './engine'
import { GOLD_ENGINEERING } from './engine'
import { MISSION_LIMITS } from './engine/mission'
import { goodName } from './good-icons'

export type ScenarioGoal = Extract<Condition, { kind: 'goods-at-least' | 'goods-produced' | 'buildings-at-least' | 'population-at-least' | 'territory-at-least' | 'tile-owned' | 'player-defeated' | 'tick-at-least' }>
export const MAX_GOALS = MISSION_LIMITS.actions - 1
export const MINUTE = 60 * GOLD_ENGINEERING.tickRate
const missionId = 'editor-objectives-v1'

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
export function scenarioMission(goals: ScenarioGoal[], deadline: number): MissionDefinition | null {
  if (!goals.length) return null
  if (goals.length > MAX_GOALS) throw new Error(`Choose at most ${MAX_GOALS} objectives.`)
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
  const mission: MissionDefinition = {
    id: missionId,
    version: 1,
    objectives,
    triggers: [
      { id: 'fallen', when: { kind: 'all', of: [notWon, { kind: 'player-defeated', player: 1 }] }, then: fail },
      ...objectives.map((o, i) => ({ id: o.id, when: goals[i]!, then: [{ kind: 'complete-objective' as const, objective: o.id }] })),
      { id: 'won', when: { kind: 'all', of: objectives.map(o => ({ kind: 'objective-complete', objective: o.id })) }, then: [{ kind: 'victory', player: 1 }] },
    ],
  }
  if (deadline) mission.triggers.push({
    id: 'deadline', when: { kind: 'all', of: [notWon, { kind: 'tick-at-least', tick: deadline * MINUTE }] }, then: fail,
  })
  return mission
}

function timeLimit(mission: MissionDefinition): number {
  const when = mission.triggers.find(t => t.id === 'deadline')?.when
  const condition = when?.kind === 'all' ? when.of[1] : null
  return condition?.kind === 'tick-at-least' ? condition.tick : 0
}

/** Only recompose missions whose complete trigger graph survives the round trip. */
export function readGoals(mission: MissionDefinition | null) {
  if (!mission) return { advanced: false, goals: [] as ScenarioGoal[], deadline: 0 }
  if (mission.id === missionId) {
    try {
      const goals = mission.objectives.map(o => mission.triggers.find(t => t.id === o.id)?.when as ScenarioGoal)
      const deadline = timeLimit(mission) / MINUTE
      if (JSON.stringify(scenarioMission(goals, deadline)) === JSON.stringify(mission))
        return { advanced: false, goals: structuredClone(goals), deadline }
    }
    catch { /* Imported missions may use other valid conditions or actions. */ }
  }
  return { advanced: true, goals: [] as ScenarioGoal[], deadline: 0 }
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
