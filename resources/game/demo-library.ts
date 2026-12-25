import type { DemoMapId, DemoMaps } from './demo-maps'
import { DEMO_MAPS, readDemoArchive, verifyDemoMaps } from './demo-maps'

// One atomic record in a separate device database. Do not consume the
// settlement autosave's localStorage allowance or send files to the server.
function deviceMaps(action: 'read' | 'keep' | 'remove', maps?: DemoMaps): Promise<unknown> {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open('settlers-iii-demo-maps', 1)
    open.onupgradeneeded = () => open.result.createObjectStore('maps')
    open.onerror = () => reject(open.error)
    open.onblocked = () => reject(new Error('Device storage is busy in another tab.'))
    open.onsuccess = () => {
      const db = open.result
      try {
        const tx = db.transaction('maps', action === 'read' ? 'readonly' : 'readwrite')
        const store = tx.objectStore('maps')
        const request = action === 'read' ? store.get('demo') : action === 'keep' ? store.put(maps, 'demo') : store.delete('demo')
        tx.oncomplete = () => resolve(request.result)
        tx.onerror = () => reject(tx.error)
        tx.onabort = () => reject(tx.error)
      }
      catch (error) { reject(error) }
      finally { db.close() }
    }
  })
}

export interface DemoLibraryStatus {
  ready: boolean
  saved: boolean
  busy: boolean
  problem: 'archive' | 'storage' | 'damaged' | 'remove' | null
}

export function createDemoLibrary(publish: (status: DemoLibraryStatus) => void, storage = deviceMaps) {
  let maps: DemoMaps | undefined
  let saved = false, busy = false
  let problem: DemoLibraryStatus['problem'] = null
  function update() { publish({ ready: !!maps, saved, busy, problem }) }
  async function run(operation: () => Promise<void>, onError: DemoLibraryStatus['problem']) {
    if (busy) return
    busy = true
    problem = null
    update()
    try { await operation() }
    catch { problem = onError }
    finally {
      busy = false
      update()
    }
  }
  return {
    async restore() {
      if (maps || saved) return
      await run(async () => {
        const stored = await storage('read')
        if (stored === undefined) return
        saved = true
        try { maps = await verifyDemoMaps(stored) }
        catch { problem = 'damaged' }
      }, 'storage')
    },
    async open(file: Pick<File, 'size' | 'arrayBuffer'>, signal: AbortSignal) {
      if (maps || saved) return
      await run(async () => {
        try {
          const read = await readDemoArchive(file, signal)
          if (!signal.aborted) maps = read
        }
        catch (error) { if (!signal.aborted) throw error }
      }, 'archive')
    },
    select(id: DemoMapId) {
      const entry = DEMO_MAPS.find(m => m.id === id)
      if (!maps || !entry || busy) throw new Error('Choose the demo again.')
      return { bytes: maps[id].slice(), path: entry.path }
    },
    async keep() {
      if (!maps || saved) return
      await run(async () => {
        await storage('keep', maps)
        saved = true
      }, 'storage')
    },
    async remove() {
      await run(async () => {
        if (saved) await storage('remove')
        maps = undefined
        saved = false
      }, 'remove')
    },
  }
}
