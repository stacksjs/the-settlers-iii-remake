import type { Command, Session } from './engine'
import { audit, createSession, describeMap, observe, record, restore, ROMAN_ENGINEERING, save, verify } from './engine'
import { minimapPixels, minimapSize } from './minimap'

type Recorder = ReturnType<typeof record>

export interface NativeSettlementSnapshot {
  civilization: string
  tick: number
  checksum: string
  logs: number
  planks: number
  stone: number
  hammers: number
  settlers: number
  buildings: number
  auditIssues: number
  verified: boolean
  lastAction: string
}

export interface NativeSettlementFrame {
  pixels: Uint32Array
  width: number
  height: number
}

export interface NativeSettlementOptions {
  seed?: number
  width?: number
  height?: number
}

/**
 * Shared deterministic Roman settlement controller and 0xAARRGGBB framebuffer
 * renderer for `<RenderSurface>` across native Craft hosts (macOS, iOS,
 * Android) and browser canvases.
 */
export function createNativeSettlement(options: NativeSettlementOptions = {}) {
  const rules = ROMAN_ENGINEERING
  const seed = options.seed ?? 5
  const mapWidth = options.width ?? 48
  const mapHeight = options.height ?? 48

  let session: Session
  let recorder: Recorder
  let nextSeq = 0
  let lastAction = 'Settlement founded'
  let verified = true
  let frameBuffer: Uint32Array | null = null
  let frameWidth = 0
  let frameHeight = 0

  function createFresh(): void {
    const map = describeMap(rules, {
      width: mapWidth,
      height: mapHeight,
      base: 'grass',
      seed,
      features: [
        { kind: 'object', id: 'tree', x: 16, y: 18, radius: 5, density: 0.7 },
        { kind: 'object', id: 'stone', x: 30, y: 20, radius: 3, density: 0.8 },
        { kind: 'terrain', id: 'water', x: 38, y: 34, radius: 5 },
      ],
    })
    session = createSession({
      rules,
      map,
      seed,
      players: [{ name: 'Rome', civilization: 'roman', start: { x: 24, y: 24 } }],
    })
    recorder = record(session)
    nextSeq = 0
    lastAction = 'Settlement founded'
    verified = audit(session.context).length === 0
  }

  createFresh()

  function snapshot(): NativeSettlementSnapshot {
    const view = session.view(1)
    let settlers = 0
    for (const count of Object.values(view.professions))
      settlers += count
    return {
      civilization: 'Roman',
      tick: session.state.tick,
      checksum: session.checksum(),
      logs: view.goods.log ?? 0,
      planks: view.goods.plank ?? 0,
      stone: view.goods.stone ?? 0,
      hammers: view.goods.hammer ?? 0,
      settlers,
      buildings: session.state.buildings.size,
      auditIssues: audit(session.context).length,
      verified,
      lastAction,
    }
  }

  function advance(ticks = 5): NativeSettlementSnapshot {
    if (!Number.isInteger(ticks) || ticks < 1 || ticks > 5000)
      throw new RangeError('Ticks must be an integer between 1 and 5000.')
    recorder.advance(ticks)
    lastAction = `Advanced ${ticks} tick${ticks === 1 ? '' : 's'}`
    return snapshot()
  }

  function enqueue(type: string, fields: Record<string, unknown>): NativeSettlementSnapshot {
    const command = { ...fields, tick: session.state.tick, player: 1, seq: nextSeq++, type } as Command
    const rejected = recorder.enqueue(command)
    if (rejected) {
      lastAction = rejected.reason ?? 'Order refused'
      return snapshot()
    }
    recorder.advance(1)
    const outcome = session.state.results.at(-1)
    lastAction = outcome?.ok ? `Executed ${type}` : (outcome?.reason ?? 'Order refused')
    return snapshot()
  }

  function buildSawmill(): NativeSettlementSnapshot {
    const startX = 24
    const startY = 24
    for (let radius = 3; radius <= 12; radius++) {
      for (let dy = -radius; dy <= radius; dy++) {
        for (let dx = -radius; dx <= radius; dx++) {
          if (Math.abs(dx) !== radius && Math.abs(dy) !== radius) continue
          const x = startX + dx
          const y = startY + dy
          if (session.placement(1, 'sawmill', x, y) !== null) continue
          const before = session.state.buildings.size
          const next = enqueue('build', { building: 'sawmill', x, y })
          if (next.buildings > before) {
            lastAction = `Placed sawmill at (${x}, ${y})`
            return next
          }
        }
      }
    }
    lastAction = 'No clear sawmill site nearby'
    return snapshot()
  }

  function saveAndVerify(): { ok: boolean, checksum: string, restoredChecksum: string, replayTicks: number, snapshot: NativeSettlementSnapshot } {
    const envelope = JSON.parse(JSON.stringify(save(session)))
    const restored = restore(envelope, rules)
    const checksum = session.checksum()
    const restoredChecksum = restored.checksum()
    const replay = verify(recorder.replay(), rules)
    const issues = audit(session.context).length + audit(restored.context).length
    restored.dispose()
    verified = checksum === restoredChecksum && replay.ok && replay.checksum === checksum && issues === 0
    lastAction = verified
      ? `Verified save & replay (${checksum})`
      : `Verification mismatch (${checksum} vs ${restoredChecksum})`
    return {
      ok: verified,
      checksum,
      restoredChecksum,
      replayTicks: replay.ok ? replay.ticks : replay.tick,
      snapshot: snapshot(),
    }
  }

  function reset(): NativeSettlementSnapshot {
    session.dispose()
    createFresh()
    return snapshot()
  }

  /** Renders the live player observation into 0xAARRGGBB words for `<RenderSurface>`. */
  function paintFrame(): NativeSettlementFrame {
    const observation = observe(session, 1)
    const size = minimapSize(observation.width, observation.height)
    const rgba = minimapPixels(observation, { territory: 'players', settlers: 'all', buildings: true })
    const pixelCount = size.width * size.height
    if (!frameBuffer || frameWidth !== size.width || frameHeight !== size.height) {
      frameBuffer = new Uint32Array(pixelCount)
      frameWidth = size.width
      frameHeight = size.height
    }
    const BACKDROP_ARGB = 0xFF0C0A09
    for (let i = 0, j = 0; i < pixelCount; i++, j += 4) {
      const a = rgba[j + 3]!
      if (a === 0) {
        frameBuffer[i] = BACKDROP_ARGB
      }
      else {
        const r = rgba[j]!
        const g = rgba[j + 1]!
        const b = rgba[j + 2]!
        frameBuffer[i] = ((a << 24) | (r << 16) | (g << 8) | b) >>> 0
      }
    }
    return { pixels: frameBuffer, width: frameWidth, height: frameHeight }
  }

  function dispose(): void {
    session.dispose()
  }

  return {
    get session() { return session },
    snapshot,
    advance,
    enqueue,
    buildSawmill,
    saveAndVerify,
    reset,
    paintFrame,
    dispose,
  }
}
