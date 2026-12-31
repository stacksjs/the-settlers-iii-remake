import { loadOriginalAssets } from '@stacksjs/ts-game-engine/rendering/assets'
import { rulesFor } from '@stacksjs/ts-game-engine/simulation'
import { bindMapGestures } from '@stacksjs/ts-game-engine/input/map-gestures'
import { createRenderer, type TerrainLayer } from '@stacksjs/ts-game-engine/rendering/renderer'
import { decodeTerrain, type DecodedTerrain, type WatchFrame } from '@stacksjs/ts-game-engine/netcode/watch-frame'

/** A viewer owns a camera, never a Session. The server only supplies shared frames. */
export function watchMatch(canvas: HTMLCanvasElement, code: string, reduced: () => boolean, update: (frame: WatchFrame) => void, problem: (message: string) => void) {
  const lifetime = new AbortController()
  const { signal } = lifetime
  const renderer = createRenderer(canvas)
  let current: WatchFrame | undefined
  let layer: TerrainLayer | undefined
  let decoded: DecodedTerrain | undefined
  let terrainRev = 0
  let timer: ReturnType<typeof setTimeout> | undefined
  let request: AbortController | undefined
  let drawing = 0
  let loaded = false
  let atlasPromise: ReturnType<typeof loadOriginalAssets> | null = null
  let player = 1
  let failures = 0
  let autoDirector = false
  let lastActionJump = 0
  function draw() {
    if (drawing || signal.aborted) return
    drawing = requestAnimationFrame(() => {
      drawing = 0
      if (current?.map && layer) renderer.drawShared(layer, current.map.items, current.player, current.turn * 250, reduced())
    })
  }
  function home() {
    if (!current?.map || !layer) return
    const own = current.map.items.filter(item => item.owner === current!.player)
    const center = own.find(item => item.kind === 'building' && item.sprite.endsWith('castle'))
      ?? own.find(item => item.kind === 'building') ?? own[0] ?? current.map.items[0]
    if (center) {
      const rect = canvas.getBoundingClientRect(), { camera } = renderer
      camera.x = rect.width / 2 - center.view.x * camera.zoom
      camera.y = rect.height / 2 - center.view.y * camera.zoom
    }
    else renderer.home({ x: Math.floor(layer.width / 2), y: Math.floor(layer.height / 2) })
    draw()
  }
  const { camera } = renderer
  const { zoom } = bindMapGestures(canvas, camera, signal, { changed: draw })
  canvas.addEventListener('keydown', event => {
    if (event.ctrlKey || event.metaKey || event.altKey) return
    if (event.key === 'ArrowUp') camera.y += 40
    else if (event.key === 'ArrowDown') camera.y -= 40
    else if (event.key === 'ArrowLeft') camera.x += 40
    else if (event.key === 'ArrowRight') camera.x -= 40
    else if (event.key === '+' || event.key === '=') zoom(1.2)
    else if (event.key === '-') zoom(1 / 1.2)
    else if (event.key.toLowerCase() === 'h') home()
    else return
    event.preventDefault()
    draw()
  }, { signal })
  const resize = new ResizeObserver(() => { renderer.resize(); draw() })
  resize.observe(canvas)

  function stopRead() {
    clearTimeout(timer)
    request?.abort()
  }
  // One in-flight read at a time. Each is self-contained, so a reconnect or
  // camera switch needs neither command history nor a full-world snapshot.
  async function refresh() {
    stopRead()
    if (signal.aborted || document.hidden) return
    const read = new AbortController()
    request = read
    const timeout = AbortSignal.any([read.signal, AbortSignal.timeout(10000)])
    try {
      const response = await fetch(`/api/spectate/rooms/${encodeURIComponent(code)}/watch/${player}`, { signal: timeout, credentials: 'same-origin', cache: 'no-store' })
      if (read.signal.aborted) return
      if (!response.ok && response.status >= 500) throw new Error('Match temporarily unavailable.')
      if (!response.ok || response.redirected) {
        const error = await response.json().catch(() => null)
        if (!read.signal.aborted) problem(error?.message ?? 'Sign in again to watch this match.')
        return
      }
      const frame = await response.json() as WatchFrame
      if (read.signal.aborted || player !== frame.player) return
      const changed = !current?.map || current.player !== frame.player
      if (frame.map && (changed || frame.turn !== current?.turn)) {
        const rules = layer && current?.rules.digest === frame.rules.digest ? layer.rules : rulesFor(frame.rules)
        if (!rules) { problem('This match needs a different rules version.'); return }
        if (!loaded) {
          atlasPromise ??= loadOriginalAssets(signal).catch(err => { atlasPromise = null; throw err })
          const atlas = await atlasPromise
          if (signal.aborted) return
          if (!loaded) { renderer.setAssets(atlas); loaded = true }
          if (read.signal.aborted) return
        }
        const nextMap = decodeTerrain(frame.map, changed ? undefined : decoded)
        const sameLayer = !changed && decoded === nextMap && layer && layer.rules === rules
        decoded = nextMap
        if (!sameLayer || nextMap.changed) {
          terrainRev++
          layer = {
            source: lifetime, revision: `${frame.player}:${terrainRev}`, rules,
            width: nextMap.width, height: nextMap.height, explored: nextMap.explored, visible: nextMap.visible,
            heightAt: tile => nextMap.elevation[tile]!, kindAt: tile => nextMap.terrain[tile]!,
          }
        }
      }
      current = frame
      failures = 0
      problem('')
      update(frame)
      if (changed) home()
      else if (autoDirector && frame.map) {
        const now = Date.now()
        if (now - lastActionJump >= 3500) {
          const hotspot = frame.map.items.find(it => it.kind === 'arrow' || it.sprite.includes('strike:'))
          if (hotspot) {
            lastActionJump = now
            const rect = canvas.getBoundingClientRect()
            camera.x = rect.width / 2 - hotspot.view.x * camera.zoom
            camera.y = rect.height / 2 - hotspot.view.y * camera.zoom
          }
        }
      }
      draw()
      if (frame.status !== 'over') timer = setTimeout(refresh, frame.status === 'running' ? 250 : 1000)
    }
    catch (error) {
      decoded = undefined
      if (read.signal.aborted) return
      failures++
      problem(failures < 4 ? 'Reconnecting to the match…' : error instanceof Error ? error.message : 'Cannot load the match.')
      if (failures < 4) timer = setTimeout(refresh, 1000 * failures)
    }
  }
  function follow(next: number) {
    if (!current?.views.some(v => v.player === next)) return
    player = next
    void refresh()
  }
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) stopRead()
    else void refresh()
  }, { signal })
  window.addEventListener('online', () => { failures = 0; void refresh() }, { signal })
  void refresh()
  return {
    home, zoom, follow,
    setAutoDirector(enabled: boolean) { autoDirector = enabled },
    retry() { failures = 0; void refresh() },
    dispose() {
      lifetime.abort()
      stopRead()
      cancelAnimationFrame(drawing)
      resize.disconnect()
      renderer.dispose()
    },
  }
}
