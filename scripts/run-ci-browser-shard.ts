#!/usr/bin/env bun
import { resolve } from 'node:path'
import process from 'node:process'

export interface BrowserTestSpec {
  id: string
  /** Either `'test:browser'` (invoked via `bun run test:browser`) or a relative `tests/browser/*.ts` path. */
  script: string
  /** Whether the test connects to the local production views/API server URL. */
  needsBaseUrl: boolean
  /** Optional glob pattern whose matched file(s) are passed after the base URL. */
  globArg?: string
  /**
   * Optional single-player `simScale` multiplier applied to `2x`/`4x` speed during E2E waits.
   * Timing-sensitive suites (audio, replay, multiplayer, layout/resize) remain strictly at `1`.
   */
  simScale?: number
}

export interface BrowserShardSpec {
  id: number
  name: string
  needsServer: boolean
  needsBuildViews: boolean
  preScripts?: readonly string[]
  concurrency: number
  tests: readonly BrowserTestSpec[]
}

/**
 * Authoritative 9-shard browser acceptance manifest covering all 63 browser checks.
 * Shards 1-8 run balanced server-backed Chrome checks in parallel across GitHub Actions
 * runners (splitting warfare and naval into separate shards so wall-clock stays ~6m);
 * Shard 9 runs the 10 stateless canvas/fixture checks 3-way concurrently.
 */
export const BROWSER_SHARDS: readonly BrowserShardSpec[] = [
  {
    id: 1,
    name: 'campaign-core',
    needsServer: true,
    needsBuildViews: true,
    concurrency: 1,
    tests: [
      { id: 'campaign', script: 'test:browser', needsBaseUrl: true, simScale: 6 },
      { id: 'smithies', script: 'tests/browser/smithies.ts', needsBaseUrl: true, simScale: 1 },
      { id: 'mine-supply', script: 'tests/browser/mine-supply.ts', needsBaseUrl: true, simScale: 2 },
      { id: 'geologist-orders', script: 'tests/browser/geologist-orders.ts', needsBaseUrl: true, simScale: 2 },
      { id: 'carrier-reserve', script: 'tests/browser/carrier-reserve.ts', needsBaseUrl: true, simScale: 2 },
      { id: 'original-map', script: 'tests/browser/original-map.ts', needsBaseUrl: true, simScale: 4 },
      { id: 'startup', script: 'tests/browser/startup.ts', needsBaseUrl: true, simScale: 1 },
      { id: 'play-recovery', script: 'tests/browser/play-recovery.ts', needsBaseUrl: true, simScale: 1 },
      { id: 'restart-dialog', script: 'tests/browser/restart-dialog.ts', needsBaseUrl: true, simScale: 1 },
      { id: 'demolition-dialog', script: 'tests/browser/demolition-dialog.ts', needsBaseUrl: true, simScale: 1 },
    ],
  },
  {
    id: 2,
    name: 'demo-and-audio',
    needsServer: true,
    needsBuildViews: true,
    preScripts: ['scripts/demo-training.ts'],
    concurrency: 1,
    tests: [
      { id: 'demo-library', script: 'tests/browser/demo-library.ts', needsBaseUrl: true, simScale: 6 },
      { id: 'demo-conquest', script: 'tests/browser/demo-conquest.ts', needsBaseUrl: true, globArg: 'storage/framework/runtime/settlements/training-*/03-Assault.settlers.json', simScale: 6 },
      { id: 'demo-replay', script: 'tests/browser/demo-replay.ts', needsBaseUrl: true, globArg: 'storage/framework/runtime/settlements/training-*/04-Victory.replay.json', simScale: 1 },
      { id: 'audio', script: 'tests/browser/audio.ts', needsBaseUrl: true, simScale: 1 },
      { id: 'languages', script: 'tests/browser/languages.ts', needsBaseUrl: true, simScale: 1 },
      { id: 'home', script: 'tests/browser/home.ts', needsBaseUrl: true, simScale: 1 },
      { id: 'resize', script: 'tests/browser/resize.ts', needsBaseUrl: true, simScale: 1 },
    ],
  },
  {
    id: 3,
    name: 'story-and-editor',
    needsServer: true,
    needsBuildViews: true,
    concurrency: 1,
    tests: [
      { id: 'tutorial', script: 'tests/browser/tutorial.ts', needsBaseUrl: true, simScale: 6 },
      { id: 'campaign-progression', script: 'tests/browser/campaign-progression.ts', needsBaseUrl: true, simScale: 6 },
      { id: 'campaign-defeat', script: 'tests/browser/campaign-defeat.ts', needsBaseUrl: true, simScale: 6 },
      { id: 'campaign-army', script: 'tests/browser/campaign-army.ts', needsBaseUrl: true, simScale: 6 },
      { id: 'saved-games', script: 'tests/browser/saved-games.ts', needsBaseUrl: true, simScale: 4 },
      { id: 'editor', script: 'tests/browser/editor.ts', needsBaseUrl: true, simScale: 1 },
      { id: 'editor-mission', script: 'tests/browser/editor-mission.ts', needsBaseUrl: true, simScale: 6 },
    ],
  },
  {
    id: 4,
    name: 'multiplayer',
    needsServer: true,
    needsBuildViews: true,
    concurrency: 1,
    tests: [
      { id: 'watch', script: 'tests/browser/watch.ts', needsBaseUrl: true, simScale: 1 },
      { id: 'team-lobby', script: 'tests/browser/team-lobby.ts', needsBaseUrl: true, simScale: 1 },
      { id: 'multiplayer', script: 'tests/browser/multiplayer.ts', needsBaseUrl: true, simScale: 1 },
      { id: 'thief-orders', script: 'tests/browser/thief-orders.ts', needsBaseUrl: true, simScale: 1 },
      { id: 'priest-orders', script: 'tests/browser/priest-orders.ts', needsBaseUrl: true, simScale: 1 },
    ],
  },
  {
    id: 5,
    name: 'economy-and-storage',
    needsServer: true,
    needsBuildViews: true,
    concurrency: 1,
    tests: [
      { id: 'production', script: 'tests/browser/production.ts', needsBaseUrl: true, simScale: 6 },
      { id: 'residences', script: 'tests/browser/residences.ts', needsBaseUrl: true, simScale: 6 },
      { id: 'selection', script: 'tests/browser/selection.ts', needsBaseUrl: true, simScale: 4 },
      { id: 'field-orders', script: 'tests/browser/field-orders.ts', needsBaseUrl: true, simScale: 1 },
      { id: 'map-target', script: 'tests/browser/map-target.ts', needsBaseUrl: true, simScale: 4 },
      { id: 'recruitment', script: 'tests/browser/recruitment.ts', needsBaseUrl: true, simScale: 6 },
      { id: 'working-area', script: 'tests/browser/working-area.ts', needsBaseUrl: true, simScale: 6 },
      { id: 'storage-capacity', script: 'tests/browser/storage-capacity.ts', needsBaseUrl: true, simScale: 6 },
      { id: 'storage-inspection', script: 'tests/browser/storage-inspection.ts', needsBaseUrl: true, simScale: 6 },
      { id: 'mine-placement', script: 'tests/browser/mine-placement.ts', needsBaseUrl: true, simScale: 6 },
    ],
  },
  {
    id: 6,
    name: 'warfare',
    needsServer: true,
    needsBuildViews: true,
    preScripts: ['scripts/high-meadow.ts'],
    concurrency: 1,
    tests: [
      { id: 'skirmish', script: 'tests/browser/skirmish.ts', needsBaseUrl: true, simScale: 1 },
      { id: 'rival-battle', script: 'tests/browser/rival-battle.ts', needsBaseUrl: true, simScale: 8 },
      { id: 'garrison-orders', script: 'tests/browser/garrison-orders.ts', needsBaseUrl: true, simScale: 1 },
      { id: 'battle-starts', script: 'tests/browser/battle-starts.ts', needsBaseUrl: true, globArg: 'storage/framework/runtime/settlements/high-meadow-*', simScale: 2 },
      { id: 'healer-orders', script: 'tests/browser/healer-orders.ts', needsBaseUrl: true, simScale: 1 },
    ],
  },
  {
    id: 7,
    name: 'naval',
    needsServer: true,
    needsBuildViews: true,
    concurrency: 1,
    tests: [
      { id: 'shore-landing', script: 'tests/browser/shore-landing.ts', needsBaseUrl: true, simScale: 2 },
      { id: 'vehicle-orders', script: 'tests/browser/vehicle-orders.ts', needsBaseUrl: true, simScale: 2 },
      { id: 'trade-planner', script: 'tests/browser/trade-planner.ts', needsBaseUrl: true, simScale: 2 },
      { id: 'ferry-crossing', script: 'tests/browser/ferry-crossing.ts', needsBaseUrl: true, simScale: 2 },
      { id: 'colony', script: 'tests/browser/colony.ts', needsBaseUrl: true, simScale: 2 },
    ],
  },
  {
    id: 8,
    name: 'control-frame-and-siege',
    needsServer: true,
    needsBuildViews: true,
    concurrency: 1,
    tests: [
      { id: 'control-frame', script: 'tests/browser/control-frame.ts', needsBaseUrl: true, simScale: 1 },
      { id: 'siege-operations', script: 'tests/browser/siege-operations.ts', needsBaseUrl: true, simScale: 2 },
      { id: 'inventory', script: 'tests/browser/inventory.ts', needsBaseUrl: true, simScale: 2 },
      { id: 'amazons', script: 'tests/browser/amazons.ts', needsBaseUrl: true, simScale: 6 },
    ],
  },
  {
    id: 9,
    name: 'offline-render',
    needsServer: false,
    needsBuildViews: false,
    concurrency: 3,
    tests: [
      { id: 'siege-art', script: 'tests/browser/siege-art.ts', needsBaseUrl: false },
      { id: 'settlement-art', script: 'tests/browser/settlement-art.ts', needsBaseUrl: false },
      { id: 'replay', script: 'tests/browser/replay.ts', needsBaseUrl: false },
      { id: 'checkpoints', script: 'tests/browser/checkpoints.ts', needsBaseUrl: false },
      { id: 'player-colors', script: 'tests/browser/player-colors.ts', needsBaseUrl: false },
      { id: 'shadows', script: 'tests/browser/shadows.ts', needsBaseUrl: false },
      { id: 'terrain-cache', script: 'tests/browser/terrain-cache.ts', needsBaseUrl: false },
      { id: 'terrain', script: 'tests/browser/terrain.ts', needsBaseUrl: false },
      { id: 'arrows', script: 'tests/browser/arrows.ts', needsBaseUrl: false },
      { id: 'border-posts', script: 'tests/browser/border-posts.ts', needsBaseUrl: false },
    ],
  },
]

export const CI_BROWSER_EXPECTED_COUNT = 63

export function listAllBrowserTests(): BrowserTestSpec[] {
  return BROWSER_SHARDS.flatMap(shard => [...shard.tests])
}

async function resolveGlobMatches(pattern: string): Promise<string[]> {
  const glob = new Bun.Glob(pattern)
  const matches: string[] = []
  for await (const match of glob.scan({ cwd: process.cwd(), onlyFiles: false })) {
    matches.push(match)
  }
  matches.sort()
  if (!matches.length) throw new Error(`No files matched required browser test glob: ${pattern}`)
  return matches
}

async function runCommand(cmd: string[], env: Record<string, string | undefined>): Promise<number> {
  const child = Bun.spawn(cmd, {
    cwd: process.cwd(),
    env: { ...process.env, ...env },
    stdout: 'inherit',
    stderr: 'inherit',
  })
  return await child.exited
}

async function runShard(shardId: number, baseUrl: string): Promise<void> {
  const shard = BROWSER_SHARDS.find(s => s.id === shardId)
  if (!shard) throw new Error(`Unknown browser shard: ${shardId}. Expected 1..${BROWSER_SHARDS.length}.`)

  const startedAt = performance.now()
  console.log(`\n=== CI Browser Shard ${shard.id}/${BROWSER_SHARDS.length}: ${shard.name} (${shard.tests.length} tests, concurrency=${shard.concurrency}) ===`)

  for (const pre of shard.preScripts ?? []) {
    const t0 = performance.now()
    console.log(`[shard ${shard.id}] Running prerequisite: ${pre}`)
    const code = await runCommand([process.execPath, resolve(pre)], {})
    const secs = ((performance.now() - t0) / 1000).toFixed(1)
    if (code !== 0) throw new Error(`Prerequisite ${pre} failed with exit code ${code} (${secs}s)`)
    console.log(`[shard ${shard.id}] ✓ ${pre} (${secs}s)`)
  }

  const results: Array<{ id: string, ok: boolean, secs: number }> = []
  const queue = [...shard.tests]
  const workers = Array.from({ length: Math.min(shard.concurrency, queue.length) }, async () => {
    while (queue.length > 0) {
      const spec = queue.shift()!
      const t0 = performance.now()
      const cmd = spec.script === 'test:browser'
        ? [process.execPath, 'run', 'test:browser']
        : [process.execPath, spec.script]
      if (spec.needsBaseUrl) cmd.push(baseUrl)
      if (spec.globArg) {
        const matched = await resolveGlobMatches(spec.globArg)
        cmd.push(...matched)
      }
      const env: Record<string, string | undefined> = {}
      if (spec.simScale && spec.simScale > 1) {
        env.SETTLERS_E2E_SIM_SCALE = String(spec.simScale)
      }
      else {
        env.SETTLERS_E2E_SIM_SCALE = undefined
      }
      console.log(`[shard ${shard.id}] → ${spec.id}${spec.simScale && spec.simScale > 1 ? ` (simScale=${spec.simScale})` : ''}`)
      const code = await runCommand(cmd, env)
      const secs = (performance.now() - t0) / 1000
      const ok = code === 0
      results.push({ id: spec.id, ok, secs })
      console.log(`[shard ${shard.id}] ${ok ? '✓' : '✗'} ${spec.id} (${secs.toFixed(1)}s)`)
      if (!ok) {
        throw new Error(`Browser check "${spec.id}" (${spec.script}) failed with exit code ${code}`)
      }
    }
  })

  await Promise.all(workers)
  const totalSecs = ((performance.now() - startedAt) / 1000).toFixed(1)
  const slowest = [...results].sort((a, b) => b.secs - a.secs).slice(0, 5)
  console.log(`\n[shard ${shard.id}] Passed all ${results.length} browser checks in ${totalSecs}s. Slowest: ${slowest.map(r => `${r.id}=${r.secs.toFixed(1)}s`).join(', ')}`)
}

if (import.meta.main) {
  const args = process.argv.slice(2)
  const shardIdx = args.indexOf('--shard')
  const baseIdx = args.indexOf('--base')
  const shardId = shardIdx >= 0 ? Number(args[shardIdx + 1]) : Number(process.env.CI_BROWSER_SHARD ?? 1)
  const baseUrl = baseIdx >= 0 && args[baseIdx + 1] ? args[baseIdx + 1]! : 'http://127.0.0.1:3450/'
  await runShard(shardId, baseUrl)
}
