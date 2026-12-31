import { describe, expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { cueForEvent } from '@stacksjs/ts-game-engine/audio/audio-scheduler'
import { newSession } from '../../resources/game/controller'
import { createSession, generateMap } from '@stacksjs/ts-game-engine/simulation'
import { computeSettlementScore } from '../../resources/game/highscore'
import { createLocalGame } from '../../resources/game/local-game'
import { drawSelectedMineVeinsOverlay, type ScreenProjector } from '@stacksjs/ts-game-engine/rendering/renderer-overlays'
import { visibleEnemyForts } from '@stacksjs/ts-game-engine/command/troops'

const ROOT = resolve(import.meta.dir, '../..')

function createMockCtx() {
  const noop = () => {}
  let ellipses = 0
  let strokes = 0
  const ctx = {
    save: noop,
    restore: noop,
    beginPath: noop,
    closePath: noop,
    moveTo: noop,
    lineTo: noop,
    arc: noop,
    ellipse: () => { ellipses++ },
    stroke: () => { strokes++ },
    fill: noop,
    fillRect: noop,
    strokeRect: noop,
    fillText: noop,
    setLineDash: noop,
    strokeStyle: '',
    fillStyle: '',
    lineWidth: 1,
  } as unknown as CanvasRenderingContext2D
  return { ctx, counts: () => ({ ellipses, strokes }) }
}

describe('Engine reachability speedup, HUD score/fort parity, selected mine veins, full event audio, and /play bundle decoupling', () => {
  test('cached outdoor reachability and bounded AI scans preserve exact 160x160 4P Hard-AI determinism', () => {
    const rules = newSession(42).rules
    const map = generateMap(rules, 160, 160, 42)
    const s = createSession({
      rules,
      map,
      seed: 42,
      players: [
        { name: 'P1', civilization: 'roman', controller: 'human', start: { x: 40, y: 40 } },
        { name: 'P2', civilization: 'egyptian', controller: 'computer', start: { x: 120, y: 40 } },
        { name: 'P3', civilization: 'asian', controller: 'computer', start: { x: 40, y: 120 } },
        { name: 'P4', civilization: 'amazon', controller: 'computer', start: { x: 120, y: 120 } },
      ],
    })
    const lg = createLocalGame(s, [{}, { difficulty: 'hard' }, { difficulty: 'hard' }, { difficulty: 'hard' }])
    lg.advance(1800)
    expect(s.checksum()).toBe('131558ed')

    // Word-unrolled score and view-reusing visibleEnemyForts match live world state exactly
    const score = computeSettlementScore(s, 1, false)
    let expectedOwned = 0
    for (let i = 0; i < s.state.map.owner.length; i++) if (s.state.map.owner[i] === 1) expectedOwned++
    expect(score.ownedTiles).toBe(expectedOwned)
    expect(score.total).toBeGreaterThan(0)

    const view = s.view(1)
    expect(visibleEnemyForts(s, 1, view)).toEqual(visibleEnemyForts(s, 1))
    s.dispose()
  })

  test('drawSelectedMineVeinsOverlay highlights matching in-range ore signs and ignores mismatched or expired signs', () => {
    const s = newSession(42, 'roman')
    const { width } = s.state.map
    const castle = [...s.state.buildings.values()].find(b => b.owner === 1)!
    const mine = {
      ...castle,
      id: 9001,
      type: 'coal-mine',
      x: 48,
      y: 48,
      phase: 'active' as const,
      workArea: { x: 48, y: 48 },
    }
    s.state.buildings.set(mine.id, mine)
    const viewer = s.state.players[0]!
    const inRangeTile = 48 * width + 49
    const otherOreTile = 48 * width + 50
    const farTile = 10 * width + 10
    viewer.explored[inRangeTile] = 1
    viewer.explored[otherOreTile] = 1
    viewer.explored[farTile] = 1
    viewer.signs.push(
      { tile: inRangeTile, good: 'coal', amount: 12, until: s.state.tick + 500 },
      { tile: otherOreTile, good: 'gold-ore', amount: 12, until: s.state.tick + 500 },
      { tile: inRangeTile, good: 'coal', amount: 8, until: s.state.tick }, // expired
      { tile: farTile, good: 'coal', amount: 12, until: s.state.tick + 500 }, // out of radius
    )
    const { ctx, counts } = createMockCtx()
    const proj: ScreenProjector = { toScreen: p => p, zoom: 1, frameTime: 2500, reduceMotion: false }
    expect(drawSelectedMineVeinsOverlay(ctx, s, 1, mine.id, proj)).toBe(1)
    expect(counts().ellipses).toBe(1)
    expect(counts().strokes).toBe(1)
    s.dispose()
  })

  test('all 10 newly wired engine event types resolve non-null 1998 audio cues', () => {
    const expectedTypes = [
      'repaired',
      'siege-built',
      'siege-out-of-ammo',
      'siege-no-ammo-stock',
      'ship-blocked',
      'siege-blocked',
      'survey-stranded',
      'thief-empty',
      'thief-stranded',
      'cancel-claim',
    ] as const
    for (const type of expectedTypes) {
      const cue = cueForEvent({ tick: 10, player: 1, type, text: type }, 'en', 'roman')
      expect(cue).not.toBeNull()
    }
  })

  test('/play decouples editor and replay-viewer from eager static imports and keeps SW cache versioned', () => {
    const playSrc = readFileSync(resolve(ROOT, 'resources/views/play.stx'), 'utf8')
    const ctrlSrc = readFileSync(resolve(ROOT, 'resources/game/controller.ts'), 'utf8')
    expect(playSrc).not.toMatch(/import\s+\{[^}]*\}\s+from\s+['"]\.\.\/game\/editor['"]/)
    expect(playSrc).not.toMatch(/import\s+\{[^}]*\}\s+from\s+['"]\.\.\/game\/editor-ui['"]/)
    expect(playSrc).not.toMatch(/import\s+\{[^}]*\}\s+from\s+['"]\.\.\/game\/replay-viewer['"]/)
    expect(ctrlSrc).not.toMatch(/import\s+\{[^}]*\}\s+from\s+['"]\.\/editor-ui['"]/)
    expect(ctrlSrc).not.toMatch(/import\s+\{[^}]*\}\s+from\s+['"]\.\/replay-viewer['"]/)

    const sw = readFileSync(resolve(ROOT, 'public/sw.js'), 'utf8')
    expect(sw).toMatch(/const CACHE_NAME = 'settlers-iii-remake-v(3[6-9]|[4-9]\d)'/)
  })
})
