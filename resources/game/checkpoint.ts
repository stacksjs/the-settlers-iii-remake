import type { BrowserPlatform } from 'craft-native/browser'
import { sha256 } from './engine/hash'
import { MAX_SAVE_BYTES } from './engine/save'
import { withoutRestartPoint } from './restart-point'
import { compressSave, decompressSave, storageFull } from './save-compression'

export const SAVE_PROTECTED = 'Saving is paused. Choose Load to retry or New settlement to replace the saved game.'

/** Craft's public atomic Storage operations. Native hosts and Web Locks own serialization. */
export interface CheckpointStore {
  get: (key: string, signal: AbortSignal) => Promise<unknown>
  setIfAbsent: (key: string, value: unknown, signal: AbortSignal) => Promise<boolean>
  compareAndSet: (key: string, expected: unknown, value: unknown, signal: AbortSignal) => Promise<boolean>
}

export function browserCheckpointStore(host: BrowserPlatform): CheckpointStore {
  return {
    get: (key, signal) => host.call('Storage', 'get', [key], signal),
    setIfAbsent: (key, value, signal) => host.call('Storage', 'setIfAbsent', [key, value], signal) as Promise<boolean>,
    compareAndSet: (key, expected, value, signal) => host.call('Storage', 'compareAndSet', [key, expected, value], signal) as Promise<boolean>,
  }
}
export interface Head { version: 1, slot: 'a' | 'b', generation: number, sha256: string, bytes: number }
interface Payload { generation: number, sha256: string, text: string }
interface Packed { generation: number, sha256: string, gzip: string }
type Stored = Payload | Packed
interface Record { version: 2 | 3, current: Stored, previous: Stored | null }

// Leave small checkpoints in the original format. Large terrain and fog grids
// compress well and must fit alongside a second generation in browser storage.
async function pack(value: Stored, signal: AbortSignal, minimum = 2_000_000): Promise<Stored> {
  if ('gzip' in value || value.text.length < minimum) return value
  const gzip = await compressSave(value.text, signal)
  return gzip ? { generation: value.generation, sha256: value.sha256, gzip } : value
}

interface Snapshot { raw: unknown, packed?: Packed, current: Payload | null, generation: number, error?: string }
export type SaveResult = { ok: true, generation: number, restartOmitted?: boolean } | { ok: false, reason: 'protected' | 'storage' | 'verify' | 'disposed' | 'superseded', message: string }
interface SaveJob { kind: 'save', text: string, waiters: ((result: SaveResult) => void)[] }
interface LoadJob { kind: 'load', accept?: (text: string) => void, resolve: (text: string | null) => void, reject: (error: unknown) => void }

/** One conditional commit contains both the current and previous verified payload. */
export function createCheckpoints(store: CheckpointStore, prefix: string, legacyKey?: string) {
  const lifetime = new AbortController()
  let running: Promise<void> | null = null, conflicted = false
  let observed: Snapshot | null = null, protectedSave = false
  const queue: (SaveJob | LoadJob)[] = []
  const key = (name: string): string => `${prefix}:${name}`
  async function readValue(name: string): Promise<unknown> {
    lifetime.signal.throwIfAborted()
    const value = await store.get(name, lifetime.signal)
    lifetime.signal.throwIfAborted()
    return value
  }
  const disposed = (): SaveResult => ({ ok: false, reason: 'disposed', message: 'The game was closed while the checkpoint was being written.' })
  const conflict = (): SaveResult => ({ ok: false, reason: 'superseded', message: 'Another game session changed the checkpoint. Reload this page before saving again.' })
  const payload = (value: unknown): Payload | null => {
    if (!value || typeof value !== 'object') return null
    const candidate = value as Payload
    return Number.isSafeInteger(candidate.generation) && candidate.generation >= 0 && typeof candidate.text === 'string'
      && sha256(candidate.text) === candidate.sha256 ? { generation: candidate.generation, sha256: candidate.sha256, text: candidate.text } : null
  }

  /** Read-only migration from the previous two-slot protocol. */
  async function legacy(): Promise<Payload | null> {
    const raw = await readValue(key('head'))
    let head: Head | null = null
    if (typeof raw === 'string') {
      try {
        const value = JSON.parse(raw) as Head
        if (value.version === 1 && (value.slot === 'a' || value.slot === 'b') && Number.isSafeInteger(value.generation) && value.generation >= 0 && /^[0-9a-f]{64}$/.test(value.sha256)) head = value
      }
      catch { /* An intact slot can recover an unreadable legacy head. */ }
    }
    const slots = await Promise.all((['a', 'b'] as const).map(async (slot) => {
      const raw = await readValue(key(slot))
      try { return { slot, value: typeof raw === 'string' ? payload(JSON.parse(raw)) : null } }
      catch { return { slot, value: null } }
    }))
    const preferred = head && slots.find(entry => entry.slot === head.slot && entry.value?.generation === head.generation && entry.value.sha256 === head.sha256)
    const fallback = slots.filter(entry => entry.value && (!head || entry.value.generation <= head.generation)).sort((a, b) => b.value!.generation - a.value!.generation)[0]
    const chosen = preferred || fallback
    if (chosen?.value) return chosen.value
    if (legacyKey) {
      const text = await readValue(legacyKey)
      if (typeof text === 'string') return { generation: 0, sha256: sha256(text), text }
    }
    return null
  }

  async function read(): Promise<Snapshot> {
    const raw = await readValue(key('checkpoint'))
    if (raw === null || raw === undefined) {
      const current = await legacy()
      return { raw: null, current, generation: current?.generation ?? 0 }
    }
    if (typeof raw !== 'object' || ![2, 3].includes((raw as Record).version)) return { raw, current: null, generation: 0, error: 'The saved checkpoint format is not supported.' }
    const record = raw as Record
    if (record.version === 3 && typeof DecompressionStream === 'undefined')
      throw new Error('This device cannot open compressed settlements.')
    const verify = async (stored: Stored | null) => {
      const packed = record.version === 3 && stored && typeof stored === 'object' && 'gzip' in stored ? stored : undefined
      const current = payload(packed ? { generation: packed.generation, sha256: packed.sha256, text: await decompressSave(packed.gzip, lifetime.signal) } : stored)
      return current ? { current, packed } : null
    }
    const verified = await verify(record.current) ?? await verify(record.previous)
    if (!verified) return { raw, current: null, generation: 0, error: 'The saved checkpoint failed verification.' }
    const generation = Math.max(verified.current.generation, Number.isSafeInteger(record.current?.generation) && record.current.generation >= 0 ? record.current.generation : 0)
    return { raw, ...verified, generation }
  }

  async function write(text: string): Promise<SaveResult> {
    if (lifetime.signal.aborted) return disposed()
    if (protectedSave) return { ok: false, reason: 'protected', message: SAVE_PROTECTED }
    if (conflicted) return conflict()
    try {
      // Commit against what this session loaded or last committed. Reading a
      // newer checkpoint here would allow older in-memory game state to win.
      const saved = observed ?? await read()
      if (lifetime.signal.aborted) return disposed()
      if (saved.error) throw new Error(saved.error)
      observed = saved
      const generation = saved.generation + 1
      if (!Number.isSafeInteger(generation)) return { ok: false, reason: 'verify', message: 'The checkpoint generation is invalid. The previous checkpoint is kept.' }
      const current = { generation, sha256: sha256(text), text }
      const { signal } = lifetime
      const stored = await pack(current, signal)
      const previous = saved.packed ?? (saved.current && await pack(saved.current, signal))
      const commit = (record: Record) => {
        signal.throwIfAborted()
        return saved.raw === null
          ? store.setIfAbsent(key('checkpoint'), record, signal)
          : store.compareAndSet(key('checkpoint'), saved.raw, record, signal)
      }
      let next: Record = { version: 'gzip' in stored || (previous && 'gzip' in previous) ? 3 : 2, current: stored, previous }
      let committed: boolean
      try { committed = await commit(next) }
      catch (error) {
        if (!storageFull(error)) throw error
        // Keep the original CAS target and both generations. Another window
        // may commit while the smaller payloads are being compressed.
        const retry = await pack(stored, signal, 1024)
        const backup = previous && await pack(previous, signal, 1024)
        if (retry === stored && backup === previous) throw error
        next = { version: 3, current: retry, previous: backup }
        committed = await commit(next)
      }
      if (signal.aborted) return disposed()
      if (typeof committed !== 'boolean') throw new Error('Storage returned an invalid conditional commit result')
      if (!committed) { conflicted = true; return conflict() }
      observed = { raw: next, current, generation, packed: 'gzip' in next.current ? next.current : undefined }
      return { ok: true, generation }
    }
    catch (error) {
      if (lifetime.signal.aborted) return disposed()
      if (storageFull(error)) {
        // Reuse the same observed CAS target and previous generation.
        // A compacted save cannot enter this fallback a second time.
        const progress = withoutRestartPoint(text)
        if (progress !== text) {
          const result = await write(progress)
          return result.ok ? { ...result, restartOmitted: true } : result
        }
      }
      return { ok: false, reason: 'storage', message: storageFull(error) ? 'Device storage is full. The previous checkpoint is kept.' : 'Device storage refused the checkpoint. The previous checkpoint is kept.' }
    }
  }

  function drain(): void {
    if (running || !queue.length) return
    const job = queue.shift()!
    const execute = async (): Promise<void> => {
      if (job.kind === 'save') {
        const result = await write(job.text)
        for (const done of job.waiters) done(result)
      }
      else {
        try {
          const saved = await read()
          lifetime.signal.throwIfAborted()
          observed = saved
          conflicted = false
          if (saved.error) throw new Error(saved.error)
          // Validate and adopt before any queued background or closing save can run.
          if (saved.current) job.accept?.(saved.current.text)
          protectedSave = false
          job.resolve(saved.current?.text ?? null)
        }
        catch (error) { protectedSave = true; job.reject(error) }
      }
    }
    running = execute().finally(() => { running = null; drain() })
  }
  async function flush(): Promise<void> { while (running || queue.length) { drain(); await running } }

  return {
    /** Coalesces pending requests; each success follows one actual atomic commit. */
    save(text: string): Promise<SaveResult> {
      if (lifetime.signal.aborted) return Promise.resolve(disposed())
      if (text.length > MAX_SAVE_BYTES) return Promise.resolve({ ok: false, reason: 'verify', message: 'The settlement is too large to restore. The previous checkpoint is kept.' })
      return new Promise((resolve) => {
        const pending = queue.at(-1)
        if (pending?.kind === 'save') { pending.text = text; pending.waiters.push(resolve) }
        else queue.push({ kind: 'save', text, waiters: [resolve] })
        drain()
      })
    },
    /** Loads form an ordering boundary, so later saves cannot rewind their session base. */
    load(accept?: (text: string) => void): Promise<string | null> {
      if (lifetime.signal.aborted) return Promise.reject(lifetime.signal.reason)
      return new Promise((resolve, reject) => {
        queue.push({ kind: 'load', accept, resolve, reject })
        drain()
      })
    },
    /** Only after the player confirms New settlement. Keep the original CAS target. */
    allowReplacement(): void {
      if (observed?.error) delete observed.error
      protectedSave = false
    },
    flush,
    dispose(): void {
      lifetime.abort()
      for (const pending of queue.splice(0)) {
        if (pending.kind === 'load') pending.reject(lifetime.signal.reason)
        else for (const done of pending.waiters) done({ ok: false, reason: 'superseded', message: 'The game was closed before the checkpoint was written.' })
      }
    },
  }
}
export type Checkpoints = ReturnType<typeof createCheckpoints>
