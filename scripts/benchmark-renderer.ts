#!/usr/bin/env bun
/**
 * Draws a grown four-player world with the real atlas in Chrome and reports the
 * cost of each kind of frame. Every scenario also hashes the pixels it drew, so
 * two checkouts can be compared for identical output as well as speed.
 *
 * Usage: bun scripts/benchmark-renderer.ts [--world land|sea] [--json]
 */
import { dirname, resolve } from 'node:path'
import process from 'node:process'

const root = resolve(import.meta.dir, '..'), assets = resolve(root, 'public/assets/settlers-original'), atlases = resolve(root, 'public/images/atlas')
const bundle = await Bun.build({ entrypoints: [resolve(import.meta.dir, 'lib/renderer-benchmark.ts')], target: 'browser' })
if (!bundle.success) throw new AggregateError(bundle.logs, 'The renderer benchmark did not build')
const js = await bundle.outputs[0]!.text()
const chosen = Bun.argv.indexOf('--world'), worlds = chosen > 0 ? [Bun.argv[chosen + 1]!] : ['land', 'sea']
const server = Bun.serve({ hostname: '127.0.0.1', port: 0, fetch(request) {
  const path = new URL(request.url).pathname
  if (path === '/benchmark.js') return new Response(js, { headers: { 'Content-Type': 'text/javascript' } })
  if (path.startsWith('/assets/settlers-original/') && !path.includes('..')) return new Response(Bun.file(resolve(assets, path.slice('/assets/settlers-original/'.length))))
  if (path.startsWith('/images/atlas/') && !path.includes('..')) return new Response(Bun.file(resolve(atlases, path.slice('/images/atlas/'.length))))
  return new Response('<!doctype html><canvas style="width:1440px;height:900px"></canvas><pre id="result">Preparing</pre><script type="module" src="/benchmark.js"></script>', { headers: { 'Content-Type': 'text/html' } })
} })
try {
  const driver = resolve(dirname(Bun.resolveSync('@stacksjs/defaults/package.json', root)), 'ai/skills/stacks-browse/scripts/browse.ts')
  const steps = [
    { action: 'assert', selector: '#result', text: '"ok":', timeoutMs: 30000 },
    { action: 'evaluate', expression: 'JSON.parse(document.querySelector("#result").textContent)' },
  ]
  interface Result { ok: boolean, error?: string, rows: Record<string, unknown>[] }
  const find = (value: unknown): Result | null => {
    if (!value || typeof value !== 'object') return null
    if ('ok' in value && 'rows' in value) return value as Result
    for (const child of Object.values(value)) { const hit = find(child); if (hit) return hit }
    return null
  }
  const result: Result = { ok: true, rows: [] }
  // One page at a time, so neither world competes with the other for the processor.
  for (const world of worlds) {
    const child = Bun.spawn([process.execPath, driver, 'scenario', `http://127.0.0.1:${server.port}/?world=${world}`, '--viewport', '1500x1000', ...steps.flatMap(step => ['--step', JSON.stringify(step)])], { stdout: 'pipe', stderr: 'pipe', timeout: 60000 })
    const [code, out, err] = await Promise.all([child.exited, new Response(child.stdout).text(), new Response(child.stderr).text()])
    const page = code === 0 ? find(JSON.parse(out)) : null
    if (!page?.ok) throw new Error(`The ${world} benchmark failed: ${page?.error ?? (err || out)}`)
    result.rows.push(...page.rows)
  }
  if (Bun.argv.includes('--json')) console.log(JSON.stringify(result))
  else console.table(result.rows)
}
finally { server.stop(true) }
