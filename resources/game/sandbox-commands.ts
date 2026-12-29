import type { Session } from './engine'
import { doorOf } from './engine/context'
import { hostile } from './engine/diplomacy'
import { arm } from './engine/military'
import { religionOf } from './engine/religion'
import { spawn } from './engine/settlers'
import { updateVisibility } from './engine/territory'

export type SandboxCommandId = 'attackme' | 'mana' | 'fog' | 'spawn'

export interface SandboxExecutionResult {
  ok: boolean
  message: string
}

const SANDBOX_EYE_UNTIL = 0x7FFFFFFF

/**
 * Executes solo-only sandbox practice commands (inspired by monogameSettlers' CheatMenu & /attackme).
 * Strictly refused in online multiplayer or Daily Challenge runs.
 */
export function runSandboxCommand(
  session: Session,
  playerId: number,
  command: SandboxCommandId,
  guard: { online?: boolean, daily?: boolean } = {},
): SandboxExecutionResult {
  if (guard.online || guard.daily) {
    return { ok: false, message: 'Rival laughs: No sandbox shortcuts in online matches or Daily Trials, Governor!' }
  }
  const { state, context } = session
  const player = state.players[playerId - 1]
  if (!player) return { ok: false, message: 'Unknown player seat.' }

  if (command === 'mana') {
    const faith = religionOf(player)
    faith.manna += 50
    faith.produced += 50
    return { ok: true, message: `Sandbox: +50 divine manna granted (now ${faith.manna}).` }
  }

  if (command === 'fog') {
    const eyes = (state.eyes ??= [])
    const existing = eyes.findIndex(e => e.player === playerId && e.until === SANDBOX_EYE_UNTIL)
    if (existing >= 0) {
      eyes.splice(existing, 1)
      updateVisibility(context)
      return { ok: true, message: 'Sandbox: Fog of war restored.' }
    }
    const radius = Math.min(1024, Math.max(state.map.width, state.map.height))
    eyes.push({ player: playerId, tile: 0, radius, until: SANDBOX_EYE_UNTIL })
    updateVisibility(context)
    return { ok: true, message: 'Sandbox: Full map vision enabled.' }
  }

  if (command === 'spawn') {
    const keep = [...state.buildings.values()].find(b => b.owner === playerId && b.phase === 'active')
    if (!keep) return { ok: false, message: 'Sandbox: No active building to muster troops at.' }
    const door = doorOf(context, keep)
    const roster = ['swordsman', 'swordsman', 'pikeman', 'pikeman', 'bowman']
    let spawned = 0
    for (const prof of roster) {
      if (!context.profession.get(prof)?.soldier) continue
      const s = spawn(context, playerId, prof, door, 'scenario')
      if (s) { arm(context, s, prof, 1); spawned++ }
    }
    return { ok: spawned > 0, message: spawned ? `Sandbox: Mustered ${spawned} practice soldiers outside ${keep.type}.` : 'Sandbox: No room to spawn soldiers.' }
  }

  if (command === 'attackme') {
    const target = [...state.buildings.values()].find(b => b.owner === playerId && b.phase === 'active' && context.building.get(b.type)?.military)
    if (!target) return { ok: false, message: 'Sandbox: No military building to attack.' }
    let seq = 900_000 + state.tick
    let attackers = 0
    for (const rival of state.players) {
      if (rival.id === playerId || rival.controller !== 'computer' || !hostile(state, rival.id, playerId)) continue
      const soldiers = [...state.settlers.values()]
        .filter(s => s.owner === rival.id && s.soldier && !s.inside && s.aboard === undefined)
        .map(s => s.id)
      if (!soldiers.length) continue
      const rej = session.enqueue({ tick: state.tick, player: rival.id, seq: seq++, type: 'attack', soldiers, building: target.id })
      if (!rej) attackers += soldiers.length
    }
    return {
      ok: true,
      message: attackers > 0
        ? `Sandbox: War horns sound! ${attackers} enemy soldiers are marching on your ${target.type}!`
        : 'Sandbox: All computer rivals received the challenge, but none have idle field armies yet.',
    }
  }

  return { ok: false, message: 'Unknown sandbox command.' }
}
