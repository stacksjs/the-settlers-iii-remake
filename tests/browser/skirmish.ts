import { mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises'
import { dirname, resolve } from 'node:path'
import process from 'node:process'
import { playUrl, signInArgs } from './session'

const base = Bun.argv[2] ?? 'http://127.0.0.1:3450/'
const url = playUrl(base)
const defaults = dirname(Bun.resolveSync('@stacksjs/defaults/package.json', process.cwd()))
const driver = resolve(defaults, 'ai/skills/stacks-browse/scripts/browse.ts')
const shots = resolve('storage/framework/runtime/shots')
await mkdir(shots, { recursive: true })
const capture = resolve(await mkdtemp(resolve(shots, 'skirmish-')), 'skirmish.png')
// Ordinary controls and a fresh document test mission delivery and checkpoint
// persistence. Combat outcomes are covered at the public session seam.
const configuredMatch = [
  { action: 'assert', selector: '.campaign-name', text: 'Skirmish match', timeoutMs: 30000 },
  { action: 'assert', selector: '.brand small', text: 'AMAZON SETTLEMENT' },
  { action: 'assert', selector: '.map-seed', text: 'Map seed 78123' },
  { action: 'assert', selector: '.objectives[data-outcome=playing]', text: '5735' },
  { action: 'assert', selector: '.goal-progress', text: '/ 5735' },
  { action: 'click', selector: '.main-menu button', text: 'Settlers' },
  { action: 'click', selector: '.category-list button', text: 'Military' },
  { action: 'click', selector: '.army-panel .diplomacy-button', text: 'Diplomacy' },
  { action: 'assert', selector: '[data-partner="4"] .partner-civ', text: 'Romans' },
  { action: 'assert', selector: '[data-partner="2"] .partner-civ', text: 'Egyptians' },
  { action: 'assert', selector: '[data-partner="4"][data-relation=ally] h3', text: 'Ally · Alliance' },
  { action: 'assert', selector: '[data-partner="3"][data-relation=war] h3', text: 'Rival 2 · War' },
]
const steps = [
  { action: 'assert', selector: '.building-choice:disabled', absent: true, timeoutMs: 30000 },
  { action: 'click', selector: 'header button', text: 'New settlement' },
  { action: 'assert', selector: '.restart-panel', text: 'Capture all enemy castles and towers to win.' },
  { action: 'fill', selector: '#map-seed', value: '-1' },
  { action: 'click', selector: '.restart-panel button', text: 'Computer rival' },
  { action: 'assert', selector: '#map-seed-error', text: 'Map seed must be a whole number' },
  { action: 'assert', selector: '.campaign-name', text: 'Generated landscape' },
  { action: 'fill', selector: '#map-seed', value: '2' },
  { action: 'click', selector: '.restart-panel button', text: 'Computer rival' },
  { action: 'assert', selector: '.campaign-name', text: 'Computer rival', timeoutMs: 30000 },
  { action: 'assert', selector: '.map-seed', text: 'Map seed 2' },
  { action: 'assert', selector: '.objectives[data-outcome=playing]', text: 'Capture every enemy castle and tower. Keep at least one of your own.' },
  { action: 'click', selector: '.map-button', text: 'Pause' },
  { action: 'click', selector: 'header button', text: 'Save' },
  { action: 'assert', selector: '[role=status]', text: 'Settlement saved on this device.', timeoutMs: 5000 },
  { action: 'evaluate', expression: 'location.reload(); true' },
  { action: 'assert', selector: '.campaign-name', text: 'Computer rival', timeoutMs: 30000 },
  { action: 'assert', selector: '.map-seed', text: 'Map seed 2' },
  { action: 'assert', selector: '.objectives[data-outcome=playing]', text: 'Capture every enemy castle and tower. Keep at least one of your own.' },
  { action: 'click', selector: 'header button', text: 'New settlement' },
  { action: 'click', selector: '.restart-panel button', text: 'Generated landscape' },
  { action: 'assert', selector: '.campaign-name', text: 'Generated landscape', timeoutMs: 30000 },
  { action: 'assert', selector: '.objectives', absent: true },
  { action: 'click', selector: 'header button', text: 'New settlement' },
  { action: 'click', selector: '.restart-panel button', text: 'Computer rival' },
  { action: 'assert', selector: '.objectives[data-outcome=playing]', text: 'Objectives' },
  { action: 'click', selector: 'header button', text: 'New settlement' },
  { action: 'fill', selector: '#map-seed', value: '-1' },
  { action: 'click', selector: '.restart-panel button', text: 'Skirmish' },
  { action: 'fill', selector: '#skirmish-seed', value: '4294967296' },
  { action: 'click', selector: '.restart-panel button', text: 'Launch Skirmish' },
  { action: 'assert', selector: '#map-seed-error', text: 'Map seed must be a whole number' },
  { action: 'assert', selector: '.campaign-name', text: 'Computer rival' },
  { action: 'fill', selector: '#skirmish-seed', value: '78123' },
  { action: 'fill', selector: '#skirmish-civ', value: 'amazon' },
  { action: 'fill', selector: '#skirmish-teams', value: '2v2' },
  { action: 'fill', selector: '#skirmish-template', value: 'riverlands' },
  { action: 'fill', selector: '#skirmish-size', value: 'medium' },
  { action: 'fill', selector: '#skirmish-resources', value: 'high' },
  { action: 'fill', selector: '#computer-civ-2', value: 'roman' },
  { action: 'fill', selector: '#computer-difficulty-2', value: 'hard' },
  { action: 'fill', selector: '#computer-difficulty-0', value: 'easy' },
  // Switching away and back recreates the two hidden seats from the setup state.
  { action: 'fill', selector: '#skirmish-teams', value: '1v1' },
  { action: 'assert', selector: '#computer-civ-2', absent: true },
  { action: 'fill', selector: '#skirmish-teams', value: '2v2' },
  { action: 'assert', selector: '#computer-civ-2:has(option[value=roman]:checked)' },
  { action: 'assert', selector: '#computer-difficulty-2:has(option[value=hard]:checked)' },
  { action: 'assert', selector: '#computer-difficulty-0:has(option[value=easy]:checked)' },
  { action: 'fill', selector: '#skirmish-victory', value: 'territory' },
  { action: 'click', selector: '.restart-panel button', text: 'Launch Skirmish' },
  ...configuredMatch,
  { action: 'click', selector: '[data-partner="2"] [data-treaty=offerPeace]' },
  { action: 'assert', selector: '[data-partner="2"][data-offered=peace]', text: 'You offered peace.' },
  { action: 'click', selector: '[data-treaty=close]' },
  { action: 'click', selector: '.map-controls button', text: '4x' },
  // An easy opponent considers offers every 240 ticks. Let the world run
  // before reopening Diplomacy, which pauses local play.
  { action: 'wait', ms: 7000 },
  { action: 'click', selector: '.army-panel .diplomacy-button' },
  { action: 'assert', selector: '[data-partner="2"][data-relation=peace] h3', text: 'Rival 1 · Peace' },
  { action: 'click', selector: '[data-treaty=close]' },
  { action: 'click', selector: 'header button', text: 'Save' },
  { action: 'assert', selector: '[role=status]', text: 'Settlement saved on this device.', timeoutMs: 5000 },
  { action: 'evaluate', expression: 'location.reload(); true' },
  ...configuredMatch,
  { action: 'assert', selector: '[data-partner="2"][data-relation=peace] h3', text: 'Rival 1 · Peace' },
  { action: 'assert', selector: '[data-partner="2"] [data-treaty=offerAlliance]' },
  { action: 'click', selector: '[data-treaty=close]' },
  { action: 'click', selector: 'header button', text: 'New settlement' },
  { action: 'click', selector: '[data-restart-game]' },
  { action: 'assert', selector: '[data-restart-confirm]', text: 'Restart Skirmish match?' },
  { action: 'click', selector: '[data-restart-confirm] .primary-button' },
  { action: 'assert', selector: '[data-restart-confirm]', absent: true, timeoutMs: 30000 },
  { action: 'assert', selector: '.day', text: '0:00' },
  { action: 'assert', selector: '.map-controls button', text: 'Play' },
  ...configuredMatch,
  { action: 'assert', selector: '[data-partner="2"][data-relation=war] h3', text: 'Rival 1 · War' },
]
const child = Bun.spawn([
  process.execPath, driver, 'scenario', url, ...await signInArgs(base), '--viewport', '1440x960', '--out', capture,
  ...steps.flatMap(step => ['--step', JSON.stringify(step)]),
], { stdout: 'pipe', stderr: 'pipe', timeout: 210000 })
const [code, stdout, stderr] = await Promise.all([child.exited, new Response(child.stdout).text(), new Response(child.stderr).text()])
await writeFile(resolve(shots, 'skirmish.json'), stdout)
if (stderr) console.error(stderr)
if (code !== 0) throw new Error(`Skirmish browser acceptance failed. See ${shots}/skirmish.json`)
const bytes = await readFile(capture)
if (bytes.length < 24 || bytes.subarray(0, 8).toString('hex') !== '89504e470d0a1a0a' || bytes.toString('ascii', 12, 16) !== 'IHDR') throw new Error('Skirmish acceptance did not produce a new PNG')
await writeFile(resolve(shots, 'skirmish-media.json'), `${JSON.stringify({
  schemaVersion: 1,
  screenshot: { sha256: new Bun.CryptoHasher('sha256').update(bytes).digest('hex'), bytes: bytes.length, width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20) },
  inputDelivery: 'Maintained browser driver clicks and document reload. No session mutation or injected save.',
  evidenceLimit: 'Objective delivery, save/reload and new-game separation. Combat outcomes are tested through public session commands.',
  rasterPublication: 'withheld-pending-redistribution-evidence',
}, null, 2)}\n`)
console.log('Rival objectives and a configured 2v2 skirmish survive reload. Restart restores the original teams and war.')
