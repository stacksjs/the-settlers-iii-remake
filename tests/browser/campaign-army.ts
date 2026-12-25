import { mkdir, writeFile } from 'node:fs/promises'
import { dirname, resolve } from 'node:path'
import process from 'node:process'
import { playUrl, signInArgs } from './session'

const base = Bun.argv[2] ?? 'http://127.0.0.1:3450/'
const defaults = dirname(Bun.resolveSync('@stacksjs/defaults/package.json', process.cwd()))
const driver = resolve(defaults, 'ai/skills/stacks-browse/scripts/browse.ts')
const shots = resolve('storage/framework/runtime/shots')
await mkdir(shots, { recursive: true })

const click = (selector: string, text: string) => ({ action: 'click', selector, text })
const verify = (selector: string, text: string, timeoutMs = 3000) => ({ action: 'assert', selector, text, timeoutMs })
const place = (name: string) => [
  click('.building-choice', name),
  click('.place-suggested', name),
  verify('[role=status]', `${name} site placed.`),
]

const survey = [
  click('button[title*="Send a geologist"]', 'Geologist'),
  click('.place-suggested', 'Survey suggested mountain'),
]
// Start with the preceding missions complete in a fresh browser profile.
// The selected defense map, resources, soldiers and orders all come from Play.
const completed = Array.from({ length: 5 }, (_, i) => `base-roman-0${i + 1}`)
const progress = { version: 1, completed, attempted: completed, lastGroup: 'base-roman', lastOutcomes: Object.fromEntries(completed.map(id => [id, 'won'])) }
const steps = [
  { action: 'evaluate', expression: `localStorage.setItem('settlers-gold-campaign-progress', ${JSON.stringify(JSON.stringify(progress))}); location.assign(${JSON.stringify(playUrl(base))}); true` },
  verify('.new-island:not(:disabled)', 'New settlement', 30000),
  click('.new-island', 'New settlement'),
  click('.restart-panel button', 'Campaigns'),
  verify('[aria-label="Mission briefing"]', '35 minutes'),
  click('.restart-panel button', 'Start Mission'),
  verify('.campaign-name', 'Base Roman 6'),
  click('.map-button', 'Pause'),
  click('.main-menu button', 'Settlers'),
  click('.category-list button', 'Occupations'),
  ...survey,
  click('.map-caption button', 'Set army priorities'),
  verify('[role=status]', 'Army priorities set'),
  verify('.profession-list', 'Builders At Most 4'),
  click('.map-button', '4x'),
  verify('.tutorial-tip', 'Coal mine', 30000),
  click('.map-button', 'Pause'),
  click('.main-menu button', 'Buildings'),
  click('.category-list button', 'Resources'),
  ...place('Coal mine'),
  ...place('Iron mine'),
  ...place('Iron smelting works'),
  click('.category-list button', 'Military'),
  ...place("Weapon smith's works"),
  ...place('Barracks'),
  click('.main-menu button', 'Settlers'),
  click('.category-list button', 'Military'),
  verify('.army-panel button[aria-pressed=true]', 'Recruit automatically'),
  click('.map-button', '4x'),
  verify('.tutorial-tip', 'garrisoned', 30000),
  { action: 'assert', selector: '[data-profession=swordsman][data-troops]:not([data-troops="0"]):not([data-troops="1"])', timeoutMs: 30000 },
  { action: 'evaluate', expression: `(() => {
    const count = Number(document.querySelector('[data-profession=swordsman] strong')?.textContent)
    if (!(count > 1)) throw new Error('No spare swordsman was trained.')
    return count
  })()` },
  click('.army-panel button', 'Mobilize army'),
  verify('.army-panel button[aria-pressed=true]', 'Mobilize army'),
  verify('[role=status]', 'Click open ground'),
  { action: 'press', key: 'h' },
  ...Array.from({ length: 9 }, () => ({ action: 'press', key: 'ArrowDown' })),
  { action: 'press', key: 'Enter' },
  verify('[role=status]', 'Your soldiers march there'),
  { action: 'press', key: 'Escape' },
  verify('.army-panel button[aria-pressed=false]', 'Mobilize army'),
]

const child = Bun.spawn([
  process.execPath, driver, 'scenario', base, ...await signInArgs(base), '--viewport', '1440x960',
  ...steps.flatMap(step => ['--step', JSON.stringify(step)]),
], { stdout: 'pipe', stderr: 'pipe', timeout: 165000 })
const [code, stdout, stderr] = await Promise.all([child.exited, new Response(child.stdout).text(), new Response(child.stderr).text()])
await writeFile(resolve(shots, 'campaign-army.json'), stdout)
if (stderr) console.error(stderr)
if (code !== 0) throw new Error(`Army setup failed. See ${shots}/campaign-army.json`)
console.log('Armed the settlement in the generated Roman defense mission.')
