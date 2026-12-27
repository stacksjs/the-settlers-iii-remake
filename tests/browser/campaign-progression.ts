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
const steps = [
  verify('.new-island:not(:disabled)', 'New settlement', 20000),
  click('.new-island', 'New settlement'),
  click('.restart-panel button', 'Campaigns'),
  { action: 'fill', selector: '#campaign-group', value: 'base-roman' },
  verify('[aria-label="Mission briefing"]', '10 gold bars'),
  click('.restart-panel button', 'Start Mission'),
  verify('.campaign-name', 'Base Roman 1'),
  click('.map-button', 'Pause'),
  click('.main-menu button', 'Settlers'),
  click('.category-list button', 'Occupations'),
  ...survey,
  ...survey,
  click('.map-button', '4x'),
  verify('.tutorial-tip', 'Choose Gold mine', 30000),
  click('.map-button', 'Pause'),
  click('.main-menu button', 'Buildings'),
  click('.category-list button', 'Resources'),
  ...place('Gold mine'),
  verify('.tutorial-tip', 'Choose Coal mine', 30000),
  ...place('Coal mine'),
  ...place('Gold smelting works'),
  click('.category-list button', 'Misc.'),
  ...place('Storage area'),
  click('header button', 'Save'),
  verify('[role=status]', 'Settlement saved on this device.', 5000),
  { action: 'evaluate', expression: 'location.reload(); true' },
  verify('[role=status]', 'Your settlement has been restored.', 15000),
  verify('.campaign-name', 'Base Roman 1'),
  click('.map-button', '4x'),
  verify('.goal-progress', '5 / 10', 30000),
  verify('#mission-over', 'Victory', 30000),
  click('#mission-over button', 'Next Mission'),
  verify('.campaign-name', 'Base Roman 2'),
  verify('.objectives', 'tiles of territory'),
  click('.main-menu button', 'Buildings'),
  click('.category-list button', 'Military'),
  click('.building-choice', 'Small guard tower'),
  { action: 'press', key: 'Enter' },
  verify('[role=status]', 'site placed.'),
  click('.map-button', '4x'),
  verify('#mission-over', 'Victory', 30000),
  click('#mission-over button', 'Next Mission'),
  verify('.campaign-name', 'Base Roman 3'),
  click('.new-island', 'New settlement'),
  click('.restart-panel button', 'Campaigns'),
  verify('.restart-panel', 'of 73 missions completed'),
  verify('.story-arc-pill[aria-pressed="true"]', '2/8'),
  verify('[aria-label="Mission briefing"]', 'Base Roman 3'),
  click('.restart-panel button', 'Cancel'),
  click('.map-button', 'Pause'),
  click('.main-menu button', 'Buildings'),
  click('.category-list button', 'Military'),
  ...place('Barracks'),
  click('.category-list button', 'Misc.'),
  ...place('Shipyard'),
  click('.main-menu button', 'Settlers'),
  click('.category-list button', 'Military'),
  ...Array.from({ length: 5 }, () => click('button[aria-label="Recruit a swordsman"]', 'Recruit')),
  click('.map-button', '4x'),
  verify('.inspector button', 'Build ferry', 30000),
  click('.inspector button', 'Build ferry'),
  verify('[data-profession=swordsman] strong', '5', 30000),
  verify('[data-ship=ferry]', '0 Aboard', 30000),
  click('[data-ship=ferry] button', 'Find'),
  click('[data-ship=ferry] button', 'Rally'),
  verify('[data-ship=ferry]', '4 Ready To Board', 30000),
  click('[data-ship=ferry] button', 'Embark'),
  verify('[data-ship=ferry]', '4 Aboard'),
  verify('.tutorial-tip', 'Land'),
]

const child = Bun.spawn([
  process.execPath, driver, 'scenario', playUrl(base), ...await signInArgs(base), '--viewport', '1440x960',
  ...steps.flatMap(step => ['--step', JSON.stringify(step)]),
], { stdout: 'pipe', stderr: 'pipe', timeout: 275000 })
const [code, stdout, stderr] = await Promise.all([child.exited, new Response(child.stdout).text(), new Response(child.stderr).text()])
await writeFile(resolve(shots, 'campaign-progression.json'), stdout)
if (stderr) console.error(stderr)
if (code !== 0) throw new Error(`Campaign progression failed. See ${shots}/campaign-progression.json`)
console.log('Completed the gold and territory missions and boarded a ferry in Base Roman 3.')
