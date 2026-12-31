#!/usr/bin/env bun
/**
 * Headless AI Arena & Character Trait Benchmark CLI (inspired by monogameSettlers' Homestead.Arena).
 *
 * Runs deterministic AI-vs-AI skirmish matches sequentially (safe for 18 GB RAM workstations)
 * and prints win/score/territory/army summaries plus world checksums for cross-host determinism checks.
 *
 * Usage:
 *   bun scripts/ai-arena.ts --seeds 2 --minutes 5 --template king-of-the-hill --matchup roman:legion,egyptian:hothead
 */
import type { Race } from '@stacksjs/ts-game-engine/simulation/faction-names'
import type { AIDifficulty, AIPersonality } from '@stacksjs/ts-game-engine/simulation/ai-advanced'
import { createFullAI } from '@stacksjs/ts-game-engine/simulation/ai-advanced'
import { stepAI } from '@stacksjs/ts-game-engine/simulation/ai'
import { sampleMatchHistory } from '@stacksjs/ts-game-engine/simulation/history'
import { createSkirmishSession, type SkirmishTemplate } from '@stacksjs/ts-game-engine/generation/skirmish-generator'

export interface ArenaSeatSpec {
  civilization: Race
  personality: AIPersonality
  difficulty: AIDifficulty
  hardcore?: boolean
}

export interface ArenaMatchResult {
  seed: number
  template: SkirmishTemplate
  ticks: number
  checksum: string
  winnerSeat: number | null
  standings: { seat: number, label: string, score: number, land: number, soldiers: number, buildings: number }[]
}

/** Runs one deterministic headless AI-vs-AI match and returns standings and final checksum. */
export function runArenaMatch(options: {
  seed: number
  template?: SkirmishTemplate
  ticks?: number
  seats: ArenaSeatSpec[]
}): ArenaMatchResult {
  const template = options.template ?? 'continent'
  const ticks = Math.max(10, Math.round(options.ticks ?? 1200))
  const session = createSkirmishSession({
    seed: options.seed,
    template,
    size: 'small',
    resources: 'medium',
    army: 'patrol',
    victory: 'elimination',
    players: options.seats.map((s, idx) => ({
      name: `P${idx + 1} ${s.civilization}/${s.personality}`,
      civilization: s.civilization,
      controller: 'computer',
      team: idx + 1,
      difficulty: s.difficulty,
      personality: s.personality,
      hardcore: s.hardcore,
    })),
  })
  const ais = options.seats.map((s, idx) => createFullAI(idx + 1, { difficulty: s.difficulty, personality: s.personality }))
  const seq = { next: 1 }

  const stepChunk = 20
  let elapsed = 0
  while (elapsed < ticks) {
    const batch = Math.min(stepChunk, ticks - elapsed)
    for (let i = 0; i < batch; i++) {
      for (const ai of ais) stepAI(session, ai, seq)
      session.advance(1)
    }
    elapsed += batch
    const outcomes = session.state.mission?.outcome
    if (outcomes && Object.values(outcomes).includes('won')) break
  }

  const snap = sampleMatchHistory(session)
  const outcomes = session.state.mission?.outcome ?? {}
  let winnerSeat: number | null = null
  for (const [k, v] of Object.entries(outcomes)) {
    if (v === 'won') { winnerSeat = Number(k); break }
  }
  const standings = snap.players
    .map(p => ({ seat: p.id, label: p.name, score: p.score, land: p.land, soldiers: p.soldiers, buildings: p.buildings }))
    .sort((a, b) => b.score - a.score || a.seat - b.seat)
  if (winnerSeat === null && standings[0]) winnerSeat = standings[0].seat

  return {
    seed: options.seed,
    template,
    ticks: session.state.tick,
    checksum: session.checksum(),
    winnerSeat,
    standings,
  }
}

function parseMatchup(raw: string, difficulty: AIDifficulty): ArenaSeatSpec[] {
  return raw.split(',').filter(Boolean).slice(0, 4).map(entry => {
    const [civ = 'roman', pers = 'legion'] = entry.split(':')
    return {
      civilization: civ as Race,
      personality: pers as AIPersonality,
      difficulty,
    }
  })
}

if (import.meta.main) {
  const args = process.argv.slice(2)
  const flag = (name: string, fallback: string): string => {
    const idx = args.indexOf(`--${name}`)
    return idx >= 0 && args[idx + 1] ? args[idx + 1]! : fallback
  }
  const seeds = Math.max(1, Math.min(20, Number(flag('seeds', '2')) || 2))
  const minutes = Math.max(1, Math.min(30, Number(flag('minutes', '3')) || 3))
  const template = flag('template', 'king-of-the-hill') as SkirmishTemplate
  const difficulty = flag('difficulty', 'normal') as AIDifficulty
  const seats = parseMatchup(flag('matchup', 'roman:legion,egyptian:hothead'), difficulty)
  const ticks = minutes * 60 * 10
  const wins = new Map<number, number>()
  for (let i = 0; i < seeds; i++) {
    const res = runArenaMatch({ seed: 1001 + i, template, ticks, seats })
    if (res.winnerSeat !== null) wins.set(res.winnerSeat, (wins.get(res.winnerSeat) ?? 0) + 1)
    console.log(JSON.stringify(res))
  }
  console.log('Summary wins by seat:', Object.fromEntries(wins))
}
