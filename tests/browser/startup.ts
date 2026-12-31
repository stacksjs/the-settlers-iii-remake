import { closeSharedBrowsers, launch, navigate } from '@stacksjs/testing/browser'
import { mkdir, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'

const base = Bun.argv[2] ?? 'http://127.0.0.1:3450/'
const shots = resolve('storage/framework/runtime/shots')
await mkdir(shots, { recursive: true })
const { cdp, close } = await launch({ viewport: { width: 1280, height: 800, deviceScaleFactor: 1 } })
const runs = []
try {
  for (const cold of [true, false, false]) {
    await cdp.send('Network.setCacheDisabled', { cacheDisabled: cold })
    if (!await navigate(cdp, base)) throw new Error('Failed to load the guest settlement')
    const result = await cdp.evaluate<{ readyMs: number, assets: { name: string, decoded: number, transfer: number }[] }>(`(async () => {
      const ready = () => document.querySelector('#demo-stock')?.textContent.includes('plank 30')
        && !!document.querySelector('[role=toolbar] button:enabled')
      const limit = performance.now() + 30000
      while (!ready()) {
        if (performance.now() > limit) throw new Error(document.querySelector('#demo-message')?.textContent ?? 'Demo timed out')
        await new Promise(resolve => setTimeout(resolve, 50))
      }
      await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))
      const assets = performance.getEntriesByType('resource')
        .filter(e => e.name.includes('/assets/settlers-original/') || e.name.includes('/images/atlas/'))
        .map(e => ({ name: new URL(e.name).pathname.split('/').pop(), decoded: e.decodedBodySize, transfer: e.transferSize }))
      return { readyMs: Math.round(performance.now()), assets }
    })()`)
    const index = result.assets.filter(a => a.name === 'manifest.json' || a.name === 'atlas-index.json' || a.name === 'atlas-index.packed.json')
    const atlas = result.assets.filter(a => a.name.startsWith('sprites.'))
    if (index.length !== 1 || atlas.length !== 1) throw new Error('Expected a single index and atlas per navigation')
    const sample = { cold, readyMs: result.readyMs, index: index[0], atlas: atlas[0], requests: result.assets.length }
    if ((sample.index?.name !== 'atlas-index.json' && sample.index?.name !== 'atlas-index.packed.json') || sample.index.decoded > 2_000_000) throw new Error('Unexpected atlas index ' + JSON.stringify(index))
    runs.push(sample)
    console.log(JSON.stringify(sample))
  }
  if (cdp.errors.length) throw new Error('Browser startup errors')
}
finally {
  await writeFile(resolve(shots, 'startup.json'), JSON.stringify({ runs, errors: [...cdp.errors] }, null, 2))
  await close()
  await closeSharedBrowsers()
}
