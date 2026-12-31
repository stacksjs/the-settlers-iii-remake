import { loadOriginalAssets } from '@stacksjs/ts-game-engine/rendering/assets'
import { stepAI } from '@stacksjs/ts-game-engine/simulation'
import { createFullAI } from '@stacksjs/ts-game-engine/simulation/ai-advanced'
import { DEFAULT_MINIMAP } from '../../resources/game/controller'
import { minimapPixelsForSession, minimapSize } from '@stacksjs/ts-game-engine/rendering/minimap'
import { DEFAULT_PLAYER_SLOTS } from '@stacksjs/ts-game-engine/rendering/player-colors'
import { createRenderer } from '@stacksjs/ts-game-engine/rendering/renderer'
import { createSkirmishSession } from '@stacksjs/ts-game-engine/generation/skirmish-generator'

// Runs in the browser; scripts/benchmark-renderer.ts serves and reads it.
const result = document.querySelector('#result')!
// Effects draw from Math.random. A fixed stream makes the pixels repeatable.
let seed = 1
Math.random = () => { seed = (Math.imul(seed, 1103515245) + 12345) >>> 0; return seed / 2 ** 32 }

const query = new URLSearchParams(location.search), only = query.get('only')
const rows: Record<string, unknown>[] = []
async function world(template: 'continent' | 'archipelago', ticks: number) {
  const session = createSkirmishSession({
    seed: 4242, template, size: 'large', resources: 'high', army: 'patrol', victory: 'elimination',
    players: (['roman', 'egyptian', 'asian', 'amazon'] as const).map((civilization, i) => ({ name: civilization, civilization, controller: 'computer' as const, team: i + 1 })),
  })
  const computers = [1, 2, 3, 4].map(player => ({ ai: createFullAI(player, { difficulty: 'normal' }), seq: { next: 1 } }))
  const advance = (count: number): void => {
    for (let i = 0; i < count; i++) { for (const c of computers) stepAI(session, c.ai, c.seq); session.advance(1) }
  }
  advance(ticks)
  return { session, advance }
}

try {
  const canvas = document.querySelector<HTMLCanvasElement>('canvas')!, atlas = await loadOriginalAssets()
  const renderer = createRenderer(canvas), context = canvas.getContext('2d')!
  renderer.setAssets(atlas)
  const digest = async (): Promise<string> => {
    const { data } = context.getImageData(0, 0, canvas.width, canvas.height)
    return [...new Uint8Array(await crypto.subtle.digest('SHA-256', data))].slice(0, 6).map(n => n.toString(16).padStart(2, '0')).join('')
  }
  for (const [template, name] of [['continent', 'land'], ['archipelago', 'sea']] as const) {
    if (query.get('world') !== name) continue
    const { session, advance } = await world(template, 2500)
    const castle = [...session.state.buildings.values()].find(b => b.owner === 1)!, viewer = session.state.players[0]!
    // The archipelago's channel runs down the middle of the map; look straight at it, out of the fog.
    const home = name === 'sea' ? { x: session.state.map.width >> 1, y: castle.y } : castle
    let time = 200
    const draw = (extra: object = {}): number => {
      if (name === 'sea') { viewer.explored.fill(1); viewer.visible.fill(1) }
      const start = performance.now()
      // The controller hands the renderer seconds.
      renderer.draw(session, { player: 1, cursor: null, tool: null, selected: null, time, reduceMotion: false, placement: null, ...extra })
      return performance.now() - start
    }
    const scenario = async (label: string, frames: number, step: (frame: number) => object | void): Promise<void> => {
      if (only && only !== label) return
      renderer.invalidate(); renderer.home(home); step(-1); time += 1 / 60; draw(); context.getImageData(0, 0, 1, 1)
      seed = 7
      const cpu: number[] = [], hashes: string[] = []
      const started = performance.now()
      let excluded = 0
      for (let frame = 0; frame < frames; frame++) {
        const before = performance.now()
        const extra = step(frame) ?? {}
        excluded += performance.now() - before
        time += 1 / 60
        cpu.push(draw(extra))
        // Wait for the canvas to finish so deferred drawing is measured too.
        context.getImageData(0, 0, 1, 1)
        if (frame % 20 === 19) { const at = performance.now(); hashes.push(await digest()); excluded += performance.now() - at }
      }
      const total = performance.now() - started - excluded
      cpu.sort((a, b) => a - b)
      const round = (n: number): number => Number(n.toFixed(2))
      rows.push({ world: name, scenario: label, frameMs: round(total / frames), scriptP50: round(cpu[frames >> 1]!), scriptP95: round(cpu[Math.floor(frames * 0.95)]!), scriptMax: round(cpu.at(-1)!), pixels: hashes.join(' ') })
    }
    await scenario('still', 60, () => {})
    await scenario('pan', 60, () => { renderer.camera.x -= 7; renderer.camera.y -= 3 })
    await scenario('running', 100, (frame) => { if (frame >= 0 && frame % 3 === 0) advance(1) })
    await scenario('zoomed out', 40, (frame) => { if (frame < 0) { renderer.camera.zoom = 0.5; renderer.home(home) } })
    await scenario('zoomed in', 60, (frame) => {
      if (frame < 0) { renderer.camera.zoom = 1.15; renderer.home(home) }
      else { renderer.camera.x -= 7; renderer.camera.y -= 3; if (frame % 3 === 0) advance(1) }
    })
    renderer.camera.zoom = 1
    await scenario('placing', 40, () => ({ tool: 'small-residence', cursor: { x: home.x + 8, y: home.y + 4 } }))
    const pixels = new Uint8ClampedArray(4 * minimapSize(session.state.map.width, session.state.map.height).width * minimapSize(session.state.map.width, session.state.map.height).height) as Uint8ClampedArray<ArrayBuffer>
    const start = performance.now()
    for (let i = 0; i < 20; i++) minimapPixelsForSession(session, 1, DEFAULT_MINIMAP, DEFAULT_PLAYER_SLOTS, pixels)
    rows.push({ world: name, scenario: 'minimap', frameMs: Number(((performance.now() - start) / 20).toFixed(2)), pixels: [...new Uint8Array(await crypto.subtle.digest('SHA-256', pixels))].slice(0, 6).map(n => n.toString(16).padStart(2, '0')).join('') })
    session.dispose()
  }
  result.textContent = JSON.stringify({ ok: true, rows })
}
catch (error) { result.textContent = JSON.stringify({ ok: false, rows, error: error instanceof Error ? error.stack : String(error) }) }
