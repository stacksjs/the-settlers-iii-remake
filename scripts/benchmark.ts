#!/usr/bin/env bun
/**
 * Deterministic workload benchmark. Reports the time spent in each subsystem
 * beside a checksum of every world it played, so an optimization can be shown
 * to be faster without changing the simulation.
 *
 * Usage:
 *   bun scripts/benchmark.ts [--ticks 6000] [--seed 9001] [--size large] [--json]
 *   bun --cpu-prof-md scripts/benchmark.ts
 */
import { projectSeat } from '../app/Multiplayer/SeatView'
import { stepAI } from '@stacksjs/ts-game-engine/simulation'
import { createFullAI } from '@stacksjs/ts-game-engine/simulation/ai-advanced'
import { audit } from '@stacksjs/ts-game-engine/simulation/audit'
import { restore, save } from '@stacksjs/ts-game-engine/simulation/save'
import { scene } from '@stacksjs/ts-game-engine/rendering/scene'
import { createSkirmishSession } from '@stacksjs/ts-game-engine/generation/skirmish-generator'

const option = (name: string, fallback: string): string => {
  const at = Bun.argv.indexOf(`--${name}`)
  return at > 0 ? Bun.argv[at + 1] ?? fallback : fallback
}
const ticks = Number(option('ticks', '6000'))
const seed = Number(option('seed', '9001'))
const size = option('size', 'large') as 'small' | 'medium' | 'large'

const samples = new Map<string, number[]>()
function time<T>(name: string, run: () => T): T {
  const start = performance.now()
  const value = run()
  const spent = performance.now() - start
  const list = samples.get(name)
  if (list) list.push(spent)
  else samples.set(name, [spent])
  return value
}

const session = time('create', () => createSkirmishSession({
  seed, template: 'continent', size, resources: 'high', army: 'patrol', victory: 'elimination',
  players: (['roman', 'egyptian', 'asian', 'amazon'] as const).map((civilization, i) => ({ name: civilization, civilization, controller: 'computer' as const, team: i + 1 })),
}))
const computers = [1, 2, 3, 4].map(player => ({ ai: createFullAI(player, { difficulty: 'normal' }), seq: { next: 1 } }))
const marks: string[] = []
for (let tick = 0; tick < ticks; tick++) {
  time('ai', () => { for (const c of computers) stepAI(session, c.ai, c.seq) })
  time('tick', () => session.advance(1))
  if (tick % 20 === 19) {
    time('view', () => session.view(1))
    time('scene', () => scene(session, { player: 1, rows: [10, 60], columns: () => [10, 70] }))
    time('seat', () => projectSeat(session, 1, []))
    time('checksum', () => session.checksum())
  }
  if (tick % 1000 === 999) marks.push(session.checksum())
}
for (let i = 0; i < 5; i++) {
  const file = time('save', () => save(session))
  const copy = time('restore', () => restore(file, session.rules))
  if (copy.checksum() !== session.checksum()) throw new Error('The restored world differs')
  copy.dispose()
}
const problems = audit(session.context)
if (problems.length) throw new Error(`Audit failed: ${problems[0]}`)

const report = [...samples].map(([name, list]) => {
  const total = list.reduce((sum, n) => sum + n, 0), sorted = list.sort((a, b) => a - b)
  const at = (p: number): number => Number(sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * p))]!.toFixed(3))
  return { name, calls: list.length, total: Number(total.toFixed(1)), mean: Number((total / list.length).toFixed(3)), p50: at(0.5), p99: at(0.99), max: at(1) }
})
const world = { settlers: session.state.settlers.size, buildings: session.state.buildings.size, stacks: session.state.stacks.size, checksum: session.checksum(), marks }
if (Bun.argv.includes('--json')) console.log(JSON.stringify({ ticks, seed, size, world, report }))
else {
  console.log(`${ticks} ticks, seed ${seed}, ${size}`)
  console.table(report)
  console.log(world)
}
session.dispose()
