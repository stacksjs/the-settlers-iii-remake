import { describe, expect, test } from 'bun:test'
import { join } from 'node:path'
import vm from 'node:vm'
import { compileSharedScreenBundle } from '@stacksjs/stx/native'
import { audit } from '@stacksjs/ts-game-engine/simulation'
import { createNativeSettlement, NATIVE_PRESETS } from '../../resources/game/native-surface'

interface NativeNode {
  id: string
  type: string
  props?: Record<string, unknown>
  events?: Record<string, string>
  children?: Array<NativeNode | string>
}

function findByTestID(node: NativeNode | null, testID: string): NativeNode | null {
  if (!node) return null
  if (node.props?.testID === testID) return node
  for (const child of node.children ?? []) {
    if (typeof child !== 'string') {
      const hit = findByTestID(child, testID)
      if (hit) return hit
    }
  }
  return null
}

function collectText(node: NativeNode | null): string {
  if (!node) return ''
  const parts: string[] = []
  if (typeof node.props?.text === 'string') parts.push(node.props.text)
  if (typeof node.props?.title === 'string') parts.push(node.props.title)
  for (const child of node.children ?? [])
    parts.push(typeof child === 'string' ? child : collectText(child))
  return parts.join('')
}

function applyOp(root: NativeNode | null, op: Record<string, unknown>): NativeNode | null {
  if (!root) return null
  const id = typeof op.id === 'string' ? op.id : ''
  const visit = (node: NativeNode): boolean => {
    if (node.id === id) {
      if (op.op === 'updateNode' && op.patch && typeof op.patch === 'object') {
        const patch = op.patch as Record<string, unknown>
        if (Array.isArray(patch.children)) node.children = patch.children as Array<NativeNode | string>
        if (patch.props && typeof patch.props === 'object') node.props = { ...(node.props ?? {}), ...(patch.props as Record<string, unknown>) }
        if (patch.events && typeof patch.events === 'object') node.events = { ...(node.events ?? {}), ...(patch.events as Record<string, string>) }
      }
      else if (op.op === 'setText' && typeof op.text === 'string') {
        node.children = [op.text]
      }
      return true
    }
    for (const child of node.children ?? []) {
      if (typeof child !== 'string' && visit(child)) return true
    }
    return false
  }
  visit(root)
  return root
}

function createOfflineNativeHarness(routeName: string) {
  let doc: NativeNode | null = null
  let onHostMessage: ((raw: string) => void) | null = null
  const presented: Array<{ surface: string, width: number, height: number, copy: Uint32Array }> = []
  const timers: Array<ReturnType<typeof setTimeout>> = []
  const intervals: Array<ReturnType<typeof setInterval>> = []

  const handleBridge = (raw: unknown) => {
    const msg = (typeof raw === 'string' ? JSON.parse(raw) : raw) as { type?: string, payload?: Record<string, unknown> }
    if (msg.type === 'RENDER' && msg.payload?.document) {
      doc = JSON.parse(JSON.stringify(msg.payload.document)) as NativeNode
    }
    else if (msg.type === 'MUTATE' && Array.isArray(msg.payload?.operations)) {
      for (const op of msg.payload.operations as Array<Record<string, unknown>>)
        doc = applyOp(doc, op)
    }
  }

  const sandbox: Record<string, unknown> = {
    console,
    setTimeout: (fn: (...args: unknown[]) => void, ms?: number, ...args: unknown[]) => {
      const h = setTimeout(fn, ms, ...args); timers.push(h); return h
    },
    clearTimeout,
    setInterval: (fn: (...args: unknown[]) => void, ms?: number, ...args: unknown[]) => {
      const h = setInterval(fn, ms, ...args); intervals.push(h); return h
    },
    clearInterval,
    queueMicrotask,
    Promise,
    URL,
    URLSearchParams,
    TextEncoder,
    TextDecoder,
    structuredClone,
    performance,
    crypto,
    JSON,
    Math,
    Date,
    Object,
    Array,
    Map,
    Set,
    WeakMap,
    WeakSet,
    Symbol,
    RegExp,
    Error,
    TypeError,
    RangeError,
    Number,
    String,
    Boolean,
    BigInt,
    Int8Array,
    Uint8Array,
    Uint8ClampedArray,
    Int16Array,
    Uint16Array,
    Int32Array,
    Uint32Array,
    Float32Array,
    Float64Array,
    ArrayBuffer,
    DataView,
    fetch: () => { throw new Error('Network fetch is forbidden in offline native mode') },
    craft: {
      capabilities: { renderSurface: true },
      renderSurface: {
        present(surface: string, pixels: Uint32Array, width: number, height: number) {
          presented.push({ surface, width, height, copy: new Uint32Array(pixels) })
          return true
        },
      },
    },
    __STX_NATIVE_ROUTE__: routeName,
    __stxNativeBridge: {
      capabilities: ['renderSurface'],
      send: handleBridge,
      postMessage: handleBridge,
      onMessage(cb: (raw: string) => void) { onHostMessage = cb },
    },
  }
  sandbox.globalThis = sandbox
  sandbox.window = sandbox
  sandbox.self = sandbox

  async function fire(node: NativeNode | null, eventName: string, nativeEvent: Record<string, unknown> = {}) {
    const handlerId = node?.events?.[eventName]
    expect(handlerId).toBeTruthy()
    onHostMessage!(JSON.stringify({ type: 'EVENT', payload: { handlerId, nativeEvent } }))
    await new Promise(resolve => setTimeout(resolve, 0))
  }

  function cleanup() {
    for (const t of timers) clearTimeout(t)
    for (const i of intervals) clearInterval(i)
  }

  return {
    sandbox,
    presented,
    fire,
    cleanup,
    get doc() { return doc },
  }
}

describe('shared native settlement controller and RenderSurface frames (S3-023)', () => {
  test('produces deterministic checksums, pixel frames, multi-building construction, and verified checkpoints', () => {
    const a = createNativeSettlement({ seed: 5, width: 48, height: 48 })
    const b = createNativeSettlement({ seed: 5, width: 48, height: 48 })
    try {
      expect(a.snapshot().checksum).toBe(b.snapshot().checksum)
      expect(a.snapshot().auditIssues).toBe(0)
      expect(a.snapshot().territoryTiles).toBeGreaterThan(20)

      const frame0 = a.paintFrame()
      expect(frame0.width).toBe(48 + Math.ceil(48 / 2))
      expect(frame0.height).toBe(48)
      expect(frame0.pixels).toBeInstanceOf(Uint32Array)
      expect(frame0.pixels.length).toBe(frame0.width * frame0.height)
      expect(frame0.pixels[0]! >>> 24).toBe(0xFF)
      const uniqueColors = new Set(frame0.pixels)
      expect(uniqueColors.size).toBeGreaterThan(3)

      const afterSawmillA = a.buildSawmill()
      const afterSawmillB = b.buildSawmill()
      expect(afterSawmillA.buildings).toBe(2)
      expect(afterSawmillA.checksum).toBe(afterSawmillB.checksum)

      const afterWoodcutterA = a.build('woodcutter')
      const afterWoodcutterB = b.build('woodcutter')
      expect(afterWoodcutterA.buildings).toBe(3)
      expect(afterWoodcutterA.checksum).toBe(afterWoodcutterB.checksum)

      const steppedA = a.advance(10)
      const steppedB = b.advance(10)
      expect(steppedA.tick).toBe(12)
      expect(steppedA.checksum).toBe(steppedB.checksum)
      expect(audit(a.session.context)).toEqual([])

      // Switching minimap territory mode changes pixels cleanly without mutating simulation checksum.
      const beforeModeHash = a.snapshot().checksum
      const playersFrame = new Uint32Array(a.paintFrame().pixels)
      a.setTerritoryMode('topographic')
      const topoFrame = a.paintFrame().pixels
      expect(a.snapshot().checksum).toBe(beforeModeHash)
      let diffs = 0
      for (let i = 0; i < playersFrame.length; i++) {
        if (playersFrame[i] !== topoFrame[i]) diffs++
      }
      expect(diffs).toBeGreaterThan(0)

      const verified = a.saveAndVerify()
      expect(verified.ok).toBe(true)
      expect(verified.checksum).toBe(verified.restoredChecksum)
      expect(verified.replayTicks).toBe(12)

      const afterReset = a.reset()
      expect(afterReset.tick).toBe(0)
      expect(afterReset.buildings).toBe(1)
    }
    finally {
      a.dispose()
      b.dispose()
    }
  })

  test('loads all five presets across Roman, Egyptian, Asian, and Amazon rulesets cleanly', () => {
    const controller = createNativeSettlement()
    try {
      const seenCivs = new Set<string>()
      for (const preset of NATIVE_PRESETS) {
        const snap = controller.loadPreset(preset.id)
        seenCivs.add(snap.civilizationId)
        expect(snap.presetId).toBe(preset.id)
        expect(snap.auditIssues).toBe(0)
        expect(snap.buildings).toBe(1)
        const afterBuild = controller.build('woodcutter')
        expect(afterBuild.buildings).toBe(2)
        const verification = controller.saveAndVerify()
        expect(verification.ok).toBe(true)
      }
      expect(seenCivs).toEqual(new Set(['roman', 'egyptian', 'asian', 'amazon']))
    }
    finally {
      controller.dispose()
    }
  })

  test('executes compiled resources/native/Game.stx offline with RenderSurface frames, native events, lifecycle, and checksum parity', async () => {
    const root = join(import.meta.dir, '../..')
    const screenFile = join(root, 'resources/native/Game.stx')
    const compiled = await compileSharedScreenBundle(screenFile, { root, minify: false })
    const errors = (compiled.diagnostics ?? []).filter(d => (d.level as string) === 'error')
    expect(errors).toEqual([])
    expect(compiled.code).toContain('RenderSurface')
    expect(compiled.code).not.toContain('"WebView"')

    const harness = createOfflineNativeHarness('Game')
    const reference = createNativeSettlement({ seed: 5, width: 48, height: 48 })
    try {
      const ctx = vm.createContext(harness.sandbox)
      vm.runInContext(compiled.code, ctx, { filename: 'Game.js', timeout: 5000 })

      expect(harness.doc).not.toBeNull()
      const surface = findByTestID(harness.doc, 'settlement-surface')
      expect(surface?.type).toBe('RenderSurface')
      expect(collectText(findByTestID(harness.doc, 'hud-checksum'))).toContain(reference.snapshot().checksum)

      // 1. Surface ready presents initial frame
      await harness.fire(surface, 'onReady', { width: 480, height: 320, scale: 2, pixelWidth: 960, pixelHeight: 640 })
      expect(harness.presented.length).toBe(1)
      expect(harness.presented[0]!.surface).toBe('settlement')
      expect(collectText(findByTestID(harness.doc, 'hud-surface'))).toContain('Surface: ready')

      // 2. Native input: place sawmill + step 5 ticks -> matches independent reference checksum & updates pixels
      await harness.fire(findByTestID(harness.doc, 'btn-sawmill'), 'onPress')
      await harness.fire(findByTestID(harness.doc, 'btn-step'), 'onPress')
      reference.buildSawmill()
      const expected = reference.advance(5)
      expect(collectText(findByTestID(harness.doc, 'hud-buildings'))).toBe('2')
      expect(collectText(findByTestID(harness.doc, 'hud-tick'))).toBe(`Tick: ${expected.tick}`)
      expect(collectText(findByTestID(harness.doc, 'hud-checksum'))).toBe(`Hash: ${expected.checksum}`)
      expect(harness.presented.length).toBe(3)

      let changedPixels = 0
      const firstFrame = harness.presented[0]!.copy
      const latestFrame = harness.presented.at(-1)!.copy
      for (let i = 0; i < firstFrame.length; i++) {
        if (firstFrame[i] !== latestFrame[i]) changedPixels++
      }
      expect(changedPixels).toBeGreaterThan(0)

      // 3. Switch minimap layer + speed controls
      await harness.fire(findByTestID(harness.doc, 'btn-map-topo'), 'onPress')
      expect(collectText(findByTestID(harness.doc, 'hud-surface'))).toContain('Layer: topographic')
      await harness.fire(findByTestID(harness.doc, 'btn-speed'), 'onPress')
      expect(collectText(findByTestID(harness.doc, 'btn-speed'))).toContain('2x')

      // 4. Save & replay verification inside native screen
      await harness.fire(findByTestID(harness.doc, 'btn-verify'), 'onPress')
      expect(collectText(findByTestID(harness.doc, 'hud-status'))).toContain(`Verified save & replay (${expected.checksum})`)

      // 5. Surface loss pauses presentation; restore resumes it
      const countBeforeLoss = harness.presented.length
      await harness.fire(surface, 'onLost', { reason: 'background' })
      expect(collectText(findByTestID(harness.doc, 'hud-surface'))).toContain('Surface: lost')
      await harness.fire(findByTestID(harness.doc, 'btn-step'), 'onPress')
      expect(harness.presented.length).toBe(countBeforeLoss)

      await harness.fire(surface, 'onRestored', { width: 480, height: 320, scale: 2, pixelWidth: 960, pixelHeight: 640 })
      expect(collectText(findByTestID(harness.doc, 'hud-surface'))).toContain('Surface: ready')
      expect(harness.presented.length).toBe(countBeforeLoss + 1)

      // 6. Reset returns to initial state
      await harness.fire(findByTestID(harness.doc, 'btn-reset'), 'onPress')
      expect(collectText(findByTestID(harness.doc, 'hud-tick'))).toBe('Tick: 0')
      expect(collectText(findByTestID(harness.doc, 'hud-buildings'))).toBe('1')
    }
    finally {
      harness.cleanup()
      reference.dispose()
    }
  })

  test('compiles and executes Economy, Campaigns, and Settings native screens offline with zero WebViews', async () => {
    const root = join(import.meta.dir, '../..')
    const screens = [
      { name: 'Economy', file: 'resources/native/Economy.stx', titleId: 'economy-title', actionId: 'btn-econ-advance', expectText: 'Advanced 10 ticks' },
      { name: 'Campaigns', file: 'resources/native/Campaigns.stx', titleId: 'campaigns-title', actionId: 'btn-preset-amazon', expectText: 'Amazon Sanctuary' },
      { name: 'Settings', file: 'resources/native/Settings.stx', titleId: 'settings-title', actionId: 'btn-civ-egyptian', expectText: 'Egyptian' },
    ] as const

    for (const screen of screens) {
      const compiled = await compileSharedScreenBundle(join(root, screen.file), { root, minify: false })
      const errors = (compiled.diagnostics ?? []).filter(d => (d.level as string) === 'error')
      expect(errors).toEqual([])
      expect(compiled.code).not.toContain('"WebView"')

      const harness = createOfflineNativeHarness(screen.name)
      try {
        const ctx = vm.createContext(harness.sandbox)
        vm.runInContext(compiled.code, ctx, { filename: `${screen.name}.js`, timeout: 5000 })
        expect(harness.doc).not.toBeNull()
        expect(findByTestID(harness.doc, screen.titleId)).not.toBeNull()

        await harness.fire(findByTestID(harness.doc, screen.actionId), 'onPress')
        expect(collectText(harness.doc)).toContain(screen.expectText)
      }
      finally {
        harness.cleanup()
      }
    }
  }, 20_000)
})
