import { describe, expect, test } from 'bun:test'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { advanceFrameTicks } from '@stacksjs/ts-game-engine/timing/frame-ticks'
import { effectiveSimSpeed, frameTickBudget, MAX_SIM_SCALE, parseSimScale } from '@stacksjs/ts-game-engine/timing/sim-scale'
import { BROWSER_SHARDS, CI_BROWSER_EXPECTED_COUNT, listAllBrowserTests } from '../../scripts/run-ci-browser-shard'
import { playUrl } from '../browser/session'

const ROOT = join(import.meta.dir, '../..')

describe('CI sharding & deterministic E2E simScale fast-forward', () => {
  test('parseSimScale clamps invalid, negative, and excessive values safely', () => {
    expect(parseSimScale('')).toBe(1)
    expect(parseSimScale('?foo=bar')).toBe(1)
    expect(parseSimScale('?simScale=0')).toBe(1)
    expect(parseSimScale('?simScale=-4')).toBe(1)
    expect(parseSimScale('?simScale=abc')).toBe(1)
    expect(parseSimScale('?simScale=1')).toBe(1)
    expect(parseSimScale('?simScale=6')).toBe(6)
    expect(parseSimScale('simScale=8')).toBe(8)
    expect(parseSimScale('?simScale=999')).toBe(MAX_SIM_SCALE)
  })

  test('effectiveSimSpeed leaves Pause, 1x, normal play, and online matches untouched while boosting 2x/4x', () => {
    expect(effectiveSimSpeed(0, 6, false)).toBe(0)
    expect(effectiveSimSpeed(1, 6, false)).toBe(1)
    expect(effectiveSimSpeed(2, 1, false)).toBe(2)
    expect(effectiveSimSpeed(4, 1, false)).toBe(4)
    expect(effectiveSimSpeed(4, 6, true)).toBe(4)
    expect(effectiveSimSpeed(2, 6, false)).toBe(12)
    expect(effectiveSimSpeed(4, 6, false)).toBe(24)
    expect(effectiveSimSpeed(4, 100, false)).toBe(4 * MAX_SIM_SCALE)
  })

  test('frameTickBudget and advanceFrameTicks preserve default 1x/4x budget and expand deterministically when boosted', () => {
    const base = frameTickBudget(4, 4)
    expect(base).toEqual({ maxTicks: 32, budgetMs: 10, maxAccumulatorFactor: 2, hudEmitMs: 250 })

    const fast = frameTickBudget(24, 4)
    expect(fast.maxTicks).toBe(128)
    expect(fast.budgetMs).toBeGreaterThan(base.budgetMs)
    expect(fast.hudEmitMs).toBeLessThan(base.hudEmitMs)

    let stepped = 0
    const ranDefault = advanceFrameTicks(60, () => { stepped++ }, () => 0)
    expect(ranDefault).toBe(32)
    expect(stepped).toBe(32)

    stepped = 0
    const ranBoosted = advanceFrameTicks(60, () => { stepped++ }, () => 0, { maxTicks: fast.maxTicks, budgetMs: fast.budgetMs })
    expect(ranBoosted).toBe(60)
    expect(stepped).toBe(60)
  })

  test('playUrl appends simScale only when requested via options or SETTLERS_E2E_SIM_SCALE', () => {
    const prev = process.env.SETTLERS_E2E_SIM_SCALE
    try {
      delete process.env.SETTLERS_E2E_SIM_SCALE
      expect(playUrl('http://127.0.0.1:3450/')).toBe('http://127.0.0.1:3450/play')
      expect(playUrl('http://127.0.0.1:3450/', { simScale: 6 })).toBe('http://127.0.0.1:3450/play?simScale=6')

      process.env.SETTLERS_E2E_SIM_SCALE = '8'
      expect(playUrl('http://127.0.0.1:3450/')).toBe('http://127.0.0.1:3450/play?simScale=8')
      expect(playUrl('http://127.0.0.1:3450/', { simScale: 1 })).toBe('http://127.0.0.1:3450/play')
    }
    finally {
      if (prev === undefined) delete process.env.SETTLERS_E2E_SIM_SCALE
      else process.env.SETTLERS_E2E_SIM_SCALE = prev
    }
  })

  test('BROWSER_SHARDS covers all 62 browser acceptance tests with zero duplicates and valid script paths', () => {
    const all = listAllBrowserTests()
    expect(all.length).toBe(CI_BROWSER_EXPECTED_COUNT)

    const ids = new Set(all.map(t => t.id))
    const scripts = new Set(all.map(t => t.script))
    expect(ids.size).toBe(CI_BROWSER_EXPECTED_COUNT)
    expect(scripts.size).toBe(CI_BROWSER_EXPECTED_COUNT)

    for (const spec of all) {
      if (spec.script !== 'test:browser') {
        expect(existsSync(join(ROOT, spec.script))).toBe(true)
      }
    }

    // Timing-sensitive and intermediate-state suites must stay strictly at simScale 1 (or unset).
    for (const timingSensitive of ['audio', 'demo-replay', 'watch', 'team-lobby', 'multiplayer', 'control-frame', 'resize', 'smithies', 'skirmish', 'thief-orders', 'priest-orders']) {
      const entry = all.find(t => t.id === timingSensitive)
      expect(entry).toBeDefined()
      expect(entry!.simScale ?? 1).toBe(1)
    }

    // Shard 9 runs offline canvas tests concurrently with no server.
    const offlineShard = BROWSER_SHARDS.find(s => s.id === 9)
    expect(offlineShard).toBeDefined()
    expect(offlineShard!.needsServer).toBe(false)
    expect(offlineShard!.concurrency).toBeGreaterThanOrEqual(2)
    expect(offlineShard!.tests.length).toBe(10)

    const ciYml = readFileSync(join(ROOT, '.github/workflows/ci.yml'), 'utf8')
    expect(ciYml).toContain('run-ci-browser-shard.ts')
    expect(ciYml).toContain('shard: 9')
    expect(ciYml).not.toContain('.png')
  })
})
