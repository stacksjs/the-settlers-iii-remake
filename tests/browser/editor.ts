import { mkdir, writeFile } from 'node:fs/promises'
import { dirname, resolve } from 'node:path'
import process from 'node:process'
import { signInArgs } from './session'

const base = Bun.argv[2] ?? 'http://127.0.0.1:3450/'
const url = new URL('editor', base).href
const defaults = dirname(Bun.resolveSync('@stacksjs/defaults/package.json', process.cwd()))
const driver = resolve(defaults, 'ai/skills/stacks-browse/scripts/browse.ts')
const shots = resolve('storage/framework/runtime/shots')
await mkdir(shots, { recursive: true })
const steps = [
  { action: 'click', selector: 'canvas' },
  { action: 'assert', selector: '[role=status]', text: 'Applied terrain' },
  { action: 'click', selector: '#play-scenario' },
  { action: 'assert', selector: '.restart-panel', text: 'Custom Settlement Map', timeoutMs: 30000 },
  { action: 'assert', selector: '.campaign-name', text: 'Generated landscape' },
  { action: 'click', selector: '.restart-panel button', text: 'Cancel' },
  { action: 'assert', selector: '.campaign-name', text: 'Generated landscape' },
  { action: 'click', selector: 'header button', text: 'New settlement' },
  { action: 'click', selector: '.restart-panel button', text: 'Play Custom Scenario' },
  { action: 'assert', selector: '.campaign-name', text: 'Custom scenario' },
  { action: 'click', selector: 'header button', text: 'New settlement' },
  { action: 'fill', selector: '#custom-json', value: '{' },
  { action: 'click', selector: '.restart-panel button', text: 'Play Custom Scenario' },
  { action: 'assert', selector: '#map-seed-error', text: 'Scenario JSON is malformed' },
  { action: 'assert', selector: '.campaign-name', text: 'Custom scenario' },
]
const child = Bun.spawn([
  process.execPath, driver, 'scenario', url, ...await signInArgs(base), '--viewport', '1440x960',
  ...steps.flatMap(step => ['--step', JSON.stringify(step)]),
], { stdout: 'pipe', stderr: 'pipe', timeout: 120000 })
const [code, stdout, stderr] = await Promise.all([child.exited, new Response(child.stdout).text(), new Response(child.stderr).text()])
await writeFile(resolve(shots, 'editor.json'), stdout)
if (stderr) console.error(stderr)
if (code !== 0) throw new Error(`Editor browser acceptance failed. See ${shots}/editor.json`)
