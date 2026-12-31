import type { Atlas } from './assets'
import { loadFactionOverlay, type LazyFactionId } from './assets'
import type { Replay, Session } from './engine'
import { createReplayPlayer, PUBLISHED_RULES, REPLAY_FORMAT } from './engine'
import { MAX_SAVE_BYTES } from './engine/save'
import { perceivedHeight } from './engine/perception'
import { replayOrders, type ReplayFocus } from './replay-orders'
import { advanceFrameTicks } from './frame-ticks'
import { bindMapGestures } from './map-gestures'
import { playerSlotsForContent } from './player-colors'
import { createRenderer } from './renderer'
import { downloadJSON } from './download-json'

export async function readReplayFile(file: Pick<File, 'size' | 'text'>, signal: AbortSignal): Promise<Replay> {
  signal.throwIfAborted()
  if (file.size > MAX_SAVE_BYTES) throw new Error('Choose a replay up to 64 MiB.')
  const text = await file.text()
  signal.throwIfAborted()
  let replay: Replay
  try { replay = JSON.parse(text) }
  catch { throw new Error('Could not read the replay file.') }
  if (replay?.format !== REPLAY_FORMAT) throw new Error('Choose a replay file. Open saved settlements under Saved games.')
  // The engine checks versions, the starting world and the entire command
  // timeline when opening the viewer, before the first frame is displayed.
  return replay
}

export function downloadReplay(replay: Replay): void {
  const text = JSON.stringify(replay)
  if (new TextEncoder().encode(text).length > MAX_SAVE_BYTES) throw new Error('This recording exceeds the 64 MiB file limit.')
  downloadJSON(`settlement-${replay.start.tick}-${replay.end}.replay.json`, text)
}

export interface ReplayBookmark {
  id: string
  label: string
  tick: number
  time: string
}

export interface ReplayStanding {
  id: number
  name: string
  civilization: string
  population: number
  buildings: number
  soldiers: number
  gold: number
}

export interface PlaybackStatus {
  tick: number
  start: number
  end: number
  speed: number
  time: string
  destination: number | null
  status: string
  failed: boolean
  finished: boolean
  order: string
  previousOrder: number | null
  nextOrder: number | null
  focus: ReplayFocus | null
  outcome: 'won' | 'lost' | null
  following: boolean
  perspective: number
  players: readonly { id: number, name: string, civilization: string }[]
  standings: readonly ReplayStanding[]
  bookmarks: readonly ReplayBookmark[]
}

function showTime(tick: number, rate: number): string {
  const seconds = Math.floor(tick / rate)
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`
}

/** Extracts deterministic highlight chapter bookmarks from a replay's command stream. */
export function extractReplayBookmarks(input: Replay, tickRate = 10): ReplayBookmark[] {
  const start = input.start.tick
  const bookmarks: ReplayBookmark[] = [
    { id: 'start', label: 'Start', tick: start, time: '0:00' },
  ]
  const seen = new Set<string>(['start'])
  const add = (id: string, label: string, tick: number) => {
    if (seen.has(id) || tick < start || tick > input.end) return
    seen.add(id)
    bookmarks.push({ id, label, tick, time: showTime(tick - start, tickRate) })
  }

  const commands = 'commands' in input ? input.commands : input.submissions.map(s => s.command)
  for (const cmd of commands) {
    if (cmd.type === 'build' && cmd.building === 'barracks') add('barracks', 'First Barracks', cmd.tick)
    else if (cmd.type === 'attack' || cmd.type === 'attack-siege') add('clash', 'First Attack', cmd.tick)
    else if (cmd.type === 'cast') add('spell', 'First Spell', cmd.tick)
    else if (cmd.type === 'build-ship') add('naval', 'First Ship', cmd.tick)
    else if (cmd.type === 'diplomacy' || cmd.type === 'negotiate') add('diplomacy', 'Diplomacy', cmd.tick)
  }

  if (input.end - start >= tickRate * 90) {
    add('finale', 'Final Minute', Math.max(start, input.end - tickRate * 60))
  }
  return bookmarks.sort((a, b) => a.tick - b.tick)
}

/** Each seek reuses verified progress or restarts from the original snapshot.
 * Bound work per frame so a long seek can be interrupted from the controls. */
export function createTimeline(input: Replay) {
  const recording = structuredClone(input)
  const open = () => createReplayPlayer(recording, PUBLISHED_RULES)
  let player = open()
  const orders = replayOrders(recording, player.world())
  let focus: ReplayFocus | null = null
  let order = ''
  let following = true
  const start = player.world().state.tick
  const rate = player.world().rules.tickRate
  const bookmarks = extractReplayBookmarks(recording, rate)
  let perspective = 1
  let speed = 0, fraction = 0, destination: number | null = null
  let progress = player.advance(0)
  const end = start + progress.total
  const status = (): PlaybackStatus => {
    const { result, tick } = progress
    const state = player.world().state
    const outcome = perspective > 0
      ? state.mission?.outcome[perspective]
      : (Object.values(state.mission?.outcome ?? {}).includes('won') ? 'won' : state.mission?.outcome[1])
    const standings: ReplayStanding[] = state.players.map(p => ({
      id: p.id, name: p.name, civilization: p.civilization,
      population: 0, buildings: 0, soldiers: 0, gold: 0,
    }))
    for (const s of state.settlers.values()) {
      const row = standings[s.owner - 1]
      if (!row) continue
      row.population++
      if (s.soldier) row.soldiers++
    }
    for (const b of state.buildings.values()) {
      const row = standings[b.owner - 1]
      if (row) row.buildings++
    }
    for (const st of state.stacks.values()) {
      if (st.good !== 'gold') continue
      const row = standings[st.owner - 1]
      if (row) row.gold += st.amount
    }
    return {
      start, end, tick, speed, destination, following, perspective, bookmarks,
      players: state.players.map(p => ({ id: p.id, name: p.name, civilization: p.civilization })),
      standings,
      ...orders.around(tick),
      focus: focus && { ...focus },
      outcome: result?.ok && (outcome === 'won' || outcome === 'lost') ? outcome : null,
      time: `${showTime(tick - start, rate)} / ${showTime(end - start, rate)}`,
      order,
      status: result?.ok ? `Verified · ${result.checksum}`
        : result ? `Replay stopped at tick ${result.tick}. ${result.detail ?? `Expected ${result.expected}, got ${result.actual}.`}`
        : destination !== null ? `Seeking to tick ${destination}` : speed ? 'Playing' : 'Paused',
      failed: !!result && !result.ok, finished: !!result,
    }
  }
  function pause() { speed = 0; destination = null; fraction = 0 }
  function seek(target: number) {
    if (!Number.isSafeInteger(target) || target < start || target > end) throw new RangeError('Choose a tick within this recording.')
    pause()
    if (target < progress.tick || (progress.result && !progress.result.ok)) {
      const fresh = open()
      player.dispose()
      player = fresh
      focus = null
      order = ''
      progress = player.advance(0)
    }
    if (target > progress.tick) destination = target
  }
  return {
    status, seek,
    follow(value: boolean) { following = value },
    setPerspective(value: number) { perspective = value },
    world: () => player.world(),
    speed(value: number) {
      if (![0, 0.5, 1, 2, 4, 8].includes(value)) throw new RangeError('Unknown playback speed.')
      pause()
      if (!progress.result) speed = value
    },
    advance(ms: number) {
      if (progress.result || (destination === null && !speed)) return false
      if (destination === null) fraction = Math.min(rate * 2, fraction + ms * speed * rate / 1000)
      const ticks = destination === null ? Math.floor(fraction) : destination - progress.tick
      return advanceFrameTicks(ticks, () => {
        const resolve = orders.prepare(player.world())
        progress = player.advance(1)
        if (resolve && (!progress.result || progress.result.ok)) {
          focus = resolve() ?? focus
          const latest = player.world().state.results.findLast(r => (perspective === 0 || r.player === perspective) && r.tick === progress.tick - 1)
          if (latest) {
            const actor = perspective === 0 ? `P${latest.player} · ` : ''
            order = `${actor}${latest.type.replaceAll('-', ' ')} · tick ${latest.tick}${latest.ok ? '' : ' · refused'}`
          }
        }
        if (destination === null) fraction--
        if (progress.result || progress.tick === destination) { pause(); return false }
        return true
      }) > 0
    },
    dispose() { player.dispose() },
  }
}

/** Playback has its own camera, input, simulation and terrain cache.
 * The live settlement owns the atlas and supplies animation frame times. */
export function mountReplay(canvas: HTMLCanvasElement, atlas: Atlas, input: Replay, update: (status: PlaybackStatus) => void) {
  const timeline = createTimeline(input)
  const lifetime = new AbortController()
  const { signal } = lifetime
  try {
    const renderer = createRenderer(canvas)
    signal.addEventListener('abort', () => renderer.dispose(), { once: true })
    const initial = timeline.world()
    renderer.setPlayerSlots(playerSlotsForContent(initial.identity.content, initial.state.players.length, atlas.playerSlots))
    renderer.setAssets(atlas)
    const neededFactions: LazyFactionId[] = []
    for (const civ of ['amazon', 'egyptian', 'asian'] as const) {
      if (!initial.state.players.some(p => p.civilization === civ)) continue
      const probeKey = civ === 'amazon' ? 'amazon/soldier:bowman-2' : `building:${civ}/castle`
      if (!atlas.overlays?.some(ov => ov.frames.has(probeKey))) neededFactions.push(civ)
    }
    let overlayLoaded = neededFactions.length === 0
    if (neededFactions.length) {
      canvas.dataset.overlayReady = 'false'
      void Promise.all(neededFactions.map(civ => loadFactionOverlay(civ, signal))).then(loaded => {
        if (signal.aborted) return
        let added = false
        for (const ov of loaded) {
          if (!ov) continue
          if (!atlas.overlays) atlas.overlays = atlas.overlay ? [atlas.overlay] : []
          if (!atlas.overlays.includes(ov)) {
            atlas.overlays.push(ov)
            added = true
          }
        }
        if (added) renderer.setAssets(atlas)
        overlayLoaded = true
        // Always mark dirty even if renderer.ts attached the overlay first so the replay canvas repaints.
        dirty = true
      })
    }
    else {
      canvas.dataset.overlayReady = 'true'
    }
    const camera = renderer.camera
    let dirty = true, previous: Session | null = null
    let viewPlayer = 1
    let centeredOrder: number | null = null
    let lastCamX = camera.x, lastCamY = camera.y, lastCamZoom = camera.zoom
    function home() {
      const world = timeline.world()
      const map = world.state.map
      let center: { x: number, y: number } | undefined
      for (const b of world.state.buildings.values()) {
        if (b.owner !== viewPlayer) continue
        if (b.type === 'castle') { center = b; break }
        center ??= b
      }
      if (!center) {
        for (const s of world.state.settlers.values()) {
          if (s.owner === viewPlayer) { center = s; break }
        }
      }
      center ??= { x: Math.floor(map.width / 2), y: Math.floor(map.height / 2) }
      renderer.home(center, map.elevation[center.y * map.width + center.x])
      dirty = true
    }
    function centerSettlement() {
      timeline.follow(false)
      home()
    }
    const { zoom } = bindMapGestures(canvas, camera, signal, {
      changed() {
        if (camera.zoom === lastCamZoom && (camera.x !== lastCamX || camera.y !== lastCamY)) timeline.follow(false)
        dirty = true
      },
    })
    function jumpOrder(direction: 'previous' | 'next') {
      const status = timeline.status()
      const target = direction === 'previous' ? status.previousOrder : status.nextOrder
      if (target === null) return
      timeline.seek(target)
      dirty = true
    }
    canvas.addEventListener('keydown', event => {
      if (event.ctrlKey || event.metaKey || event.altKey) return
      if (event.key === 'ArrowUp') camera.y += 40
      else if (event.key === 'ArrowDown') camera.y -= 40
      else if (event.key === 'ArrowLeft') camera.x += 40
      else if (event.key === 'ArrowRight') camera.x -= 40
      else if (event.key === '+' || event.key === '=') zoom(1.15)
      else if (event.key === '-' || event.key === '_') zoom(1 / 1.15)
      else if (event.key === ' ') timeline.speed(timeline.status().speed ? 0 : 1)
      else if (event.key === '[') jumpOrder('previous')
      else if (event.key === ']') jumpOrder('next')
      else if (event.key.toLowerCase() === 'h') centerSettlement()
      else return
      if (event.key.startsWith('Arrow')) timeline.follow(false)
      event.preventDefault()
      dirty = true
    }, { signal })
    const resize = new ResizeObserver(() => { renderer.resize(); dirty = true })
    resize.observe(canvas)
    signal.addEventListener('abort', () => resize.disconnect(), { once: true })
    renderer.resize()
    home()
    update(timeline.status())
    return {
      home: centerSettlement, zoom,
      follow() {
        timeline.follow(!timeline.status().following)
        centeredOrder = null
        dirty = true
      },
      jumpOrder,
      players() {
        return timeline.world().state.players.map(p => ({ id: p.id, name: p.name, civilization: p.civilization }))
      },
      perspective(player: number) {
        const count = timeline.world().state.players.length
        if (player < 0 || player > count) return
        viewPlayer = player
        timeline.setPerspective(player)
        if (player > 0) home()
        dirty = true
      },
      speed(value: number) { timeline.speed(value); dirty = true },
      seek(tick: number) { timeline.seek(tick); dirty = true },
      frame(ms: number, reduceMotion: boolean) {
        if (!timeline.advance(ms) && !dirty) return
        const world = timeline.world(), tick = world.state.tick
        const status = timeline.status()
        if (previous !== world) {
          renderer.invalidate()
          centeredOrder = null
          if (status.following && !status.focus) home()
        }
        const focus = status.focus
        if (status.following && focus && focus.tick !== centeredOrder) {
          const { map, players } = world.state
          const tile = focus.y * map.width + focus.x
          const player = players[Math.max(0, viewPlayer - 1)] ?? players[0]!
          renderer.home(focus, viewPlayer === 0 || player.explored[tile] ? (viewPlayer === 0 ? map.elevation[tile]! : perceivedHeight(map, player, tile)) : 0)
          centeredOrder = focus.tick
        }
        lastCamX = camera.x; lastCamY = camera.y; lastCamZoom = camera.zoom
        renderer.draw(world, { player: Math.max(1, viewPlayer), revealAll: viewPlayer === 0, cursor: null, selected: null, tool: null, placement: null, time: (tick / world.rules.tickRate) * 1000, reduceMotion })
        previous = world
        dirty = false
        if (overlayLoaded) canvas.dataset.overlayReady = 'true'
        update(status)
      },
      dispose() { lifetime.abort(); timeline.dispose() },
    }
  }
  catch (error) { lifetime.abort(); timeline.dispose(); throw error }
}
export type ReplayViewer = ReturnType<typeof mountReplay>
