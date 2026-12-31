import { describe, expect, test } from 'bun:test'
import { newSession } from '../../resources/game/controller'
import { drawPlacementSnapTether, drawPlacementSpotGrid, drawPlacementYieldBadge, nearestPlacementSnapSpot } from '@stacksjs/ts-game-engine/rendering/renderer-placement'
import { drawMinimapOverviewOverlays, type MinimapPulse } from '../../resources/game/controller-minimap'
import { createTimeline } from '../../resources/game/replay-viewer'
import { record } from '@stacksjs/ts-game-engine/simulation/replay'

function stubCanvas2d() {
  const ops: string[] = []
  const ctx = {
    fillStyle: '',
    strokeStyle: '',
    lineWidth: 1,
    globalAlpha: 1,
    font: '',
    textAlign: 'left',
    textBaseline: 'top',
    lineDashOffset: 0,
    save() { ops.push('save') },
    restore() { ops.push('restore') },
    beginPath() { ops.push('beginPath') },
    closePath() { ops.push('closePath') },
    moveTo() {},
    lineTo() {},
    arc() { ops.push('arc') },
    roundRect() { ops.push('roundRect') },
    fill() { ops.push('fill') },
    stroke() { ops.push('stroke') },
    setLineDash() {},
    measureText(text: string) { return { width: text.length * 7 } },
    fillText(text: string) { ops.push(`text:${text}`) },
  } as unknown as CanvasRenderingContext2D
  return { ctx, ops }
}

describe('Wave 8 modular renderer-placement, controller-minimap, and replay standings', () => {
  test('renderer-placement draws spots, dashed snap tether, and yield badge cleanly', () => {
    const session = newSession(42, 'roman')
    const castle = [...session.state.buildings.values()].find(b => b.owner === 1)!
    const cursor = { x: castle.x, y: castle.y }
    const w = session.state.map.width
    const spots = [
      { x: castle.x + 2, y: castle.y, tile: castle.y * w + (castle.x + 2), dist: 2 },
      { x: castle.x + 1, y: castle.y, tile: castle.y * w + (castle.x + 1), dist: 1 },
    ]
    expect(nearestPlacementSnapSpot(spots, cursor, 3)?.dist).toBe(1)

    const { ctx, ops } = stubCanvas2d()
    drawPlacementSpotGrid(ctx, session, 1, cursor, spots, 0, 0, 1)
    const snapped = drawPlacementSnapTether(ctx, session, 1, cursor, spots, 0, 0, 1, 500, false)
    expect(snapped?.dist).toBe(1)
    drawPlacementYieldBadge(ctx, session, 1, cursor, { count: 14, rating: 'rich', grade: 'S', radius: 10, label: '14 trees · Rich' }, v => v)
    expect(ops).toContain('text:14 trees · Rich')
    expect(ops.filter(o => o === 'stroke').length).toBeGreaterThanOrEqual(4)
    session.dispose()
  })

  test('controller-minimap draws overlays, selected building diamond, viewport quad, and prunes expired pulses', () => {
    const session = newSession(42, 'roman')
    const castle = [...session.state.buildings.values()].find(b => b.owner === 1)!
    const pulses: MinimapPulse[] = [
      { x: castle.x, y: castle.y, color: '#f5c542', started: 1000 },
      { x: castle.x + 1, y: castle.y, color: '#ef4444', started: 100 }, // expired at now=3000
    ]
    const { ctx, ops } = stubCanvas2d()
    drawMinimapOverviewOverlays({
      ctx,
      session,
      player: 1,
      sx: 2,
      sy: 2,
      savedPlaces: [{ x: castle.x, y: castle.y }],
      rallyPoint: { x: castle.x + 2, y: castle.y },
      pulses,
      reduceMotion: false,
      selectedBuildingId: castle.id,
      camera: { x: 0, y: 0, zoom: 1 },
      rect: { width: 800, height: 600 },
      pick: () => ({ x: castle.x, y: castle.y }),
      now: 3000,
    })
    expect(pulses.length).toBe(1)
    expect(ops).toContain('arc')
    expect(ops.filter(o => o === 'stroke').length).toBeGreaterThanOrEqual(4)
    session.dispose()
  })

  test('replay timeline status includes live per-faction standings', () => {
    const session = newSession(42, 'roman')
    const recorder = record(session)
    recorder.advance(1)
    const replay = recorder.replay()
    const timeline = createTimeline(replay)
    const status = timeline.status()
    expect(status.standings.length).toBe(session.state.players.length)
    expect(status.standings[0]!.population).toBeGreaterThan(0)
    expect(status.standings[0]!.buildings).toBeGreaterThanOrEqual(1)
    session.dispose()
  })
})
