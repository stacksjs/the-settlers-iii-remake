// Measure simulation work only. Keep file parsing, audits and drawing outside the samples.
import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import { audit, observe } from '@stacksjs/ts-game-engine/simulation'
import { createFullAI } from '@stacksjs/ts-game-engine/simulation/ai-advanced'
import { advanceFrameTicks } from '@stacksjs/ts-game-engine/timing/frame-ticks'
import { restoreLocalGame } from '../resources/game/local-game'
import { createTimeline } from '../resources/game/replay-viewer'

const directory = Bun.argv[2]
if (!directory) throw new Error('Supply the directory printed by bun scripts/demo-practice.ts.')
const ticks = 300

function measure(mode: string, advance: (remaining: number) => number) {
  let remaining = ticks
  const samples: number[] = []
  while (remaining > 0) {
    const start = performance.now()
    const done = advance(remaining)
    samples.push(performance.now() - start)
    assert.ok(done > 0 && done <= Math.min(32, remaining))
    remaining -= done
  }
  samples.sort((a, b) => a - b)
  const percentile = (p: number) => samples[Math.ceil(samples.length * p) - 1]!.toFixed(1)
  console.log(mode, samples.length, 'frames, ms per frame (median, p95, max)', percentile(0.5), percentile(0.95), percentile(1))
}

// Sample an independent planner against the same observation as the live
// opponent. Only the local game's controller submits orders to the world.
function profilePlanning(text: string) {
  const game = restoreLocalGame(text)
  const computer = createFullAI(2, { difficulty: 'normal' })
  const orders = []
  let elapsed = 0
  try {
    for (let i = 0; i < 800; i++) {
      const tick = game.session.state.tick
      if (tick % computer.interval === 0) {
        const observation = observe(game.session, 2)
        const start = performance.now()
        orders.push([tick, computer.decide(observation)])
        elapsed += performance.now() - start
      }
      game.advance(1)
    }
    assert.deepEqual(audit(game.session.context), [])
    console.log('Planning', elapsed.toFixed(1), 'ms across', orders.length, 'decisions', game.session.checksum(), Bun.SHA256.hash(JSON.stringify(orders), 'hex'))
  }
  finally { game.session.dispose() }
}

for (const name of ['01-Opening', '02-Crossing', '03-Final-Approach']) {
  const { text } = await Bun.file(resolve(directory, name + '.settlers.json')).json()
  console.log(name)
  if (Bun.argv.includes('--planning')) {
    profilePlanning(text)
    continue
  }
  const live = restoreLocalGame(text)
  const backlog = live.session.rules.tickRate * 2
  measure('live', remaining => advanceFrameTicks(Math.min(backlog, remaining), () => live.advance(1)))
  const checksum = live.session.checksum()
  assert.deepEqual(audit(live.session.context), [])
  live.session.dispose()
  const game = restoreLocalGame(text)
  game.startRecording()
  measure('record', remaining => advanceFrameTicks(Math.min(backlog, remaining), () => game.advance(1)))
  const tape = game.stopRecording()!
  assert.equal(tape.checksum, checksum)
  assert.deepEqual(audit(game.session.context), [])
  game.session.dispose()
  const viewer = createTimeline(tape)
  try {
    viewer.seek(tape.end)
    measure('seek', () => {
      const before = viewer.world().state.tick
      viewer.advance(0)
      return viewer.world().state.tick - before
    })
    assert.ok(viewer.status().finished && !viewer.status().failed)
    assert.equal(viewer.world().checksum(), checksum)
    assert.deepEqual(audit(viewer.world().context), [])
    console.log('Verified through tick', tape.end, checksum)
  }
  finally { viewer.dispose() }
}
