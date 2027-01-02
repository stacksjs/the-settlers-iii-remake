import { mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises'
import { dirname, resolve } from 'node:path'
import process from 'node:process'
import { checkListRendering } from './render-check'
import { playUrl, signInArgs } from './session'

const base = Bun.argv[2] ?? 'http://127.0.0.1:3450/'
const defaults = dirname(Bun.resolveSync('@stacksjs/defaults/package.json', process.cwd()))
const driver = resolve(defaults, 'ai/skills/stacks-browse/scripts/browse.ts')
const shots = resolve('storage/framework/runtime/shots')
await mkdir(shots, { recursive: true })
const capture = resolve(await mkdtemp(resolve(shots, 'tutorial-')), 'tutorial.png')

const click = (selector: string, text: string) => ({ action: 'click', selector, text })
const verify = (selector: string, text: string, timeoutMs = 3000) => ({ action: 'assert', selector, text, timeoutMs })
const place = (name: string) => [
  click('.building-choice', name),
  click('.place-suggested', name),
  verify('[role=status]', `${name} site placed.`),
]

// Drive the generated Roman campaign tutorial without a keyboard. The original
// demo map has its own scenario. Wait for simulated milestones, not fixed delays.
const plank = '.profession-list li:nth-child(2)'
const steps = [
  verify('.new-island:not(:disabled)', 'New settlement', 10000),
  click('.new-island', 'New settlement'),
  click('.restart-panel button', 'Campaigns'),
  click('.restart-panel button', 'Start Mission'),
  verify('.tutorial-tip', 'Woodcutter'),
  click('.map-button', 'Pause'),
  { action: 'evaluate', expression: `(() => {
    const overview = document.querySelector('.overview-map')
    overview.dataset.beforeBuilding = overview.toDataURL()
    return true
  })()` },
  ...place("Woodcutter's hut"),
  verify('.inspector h2', "Woodcutter's hut"),
  { action: 'evaluate', expression: `(() => {
    const overview = document.querySelector('.overview-map')
    if (overview.toDataURL() === overview.dataset.beforeBuilding) throw new Error('Paused construction left the overview unchanged')
    delete overview.dataset.beforeBuilding
    return { pausedConstructionVisible: true }
  })()` },
  verify('.tutorial-tip', 'Sawmill'),
  ...place('Sawmill'),
  verify('.inspector h2', 'Sawmill'),
  verify('.site-position', 'Site 2 of 2'),
  verify('.supply-list', 'On site'),
  click('.priority-site', 'Build first'),
  verify('.site-position', 'Site 1 of 2'),
  { action: 'evaluate', expression: `(() => {
    const sites = [...document.querySelectorAll('.site-list button')].map(button => button.innerText)
    if (sites.length !== 2 || !sites[0].includes('Sawmill')) throw new Error('Wrong queue order ' + JSON.stringify(sites))
    return sites
  })()` },
  click('.site-list button', 'Woodcutter'),
  verify('.inspector h2', "Woodcutter's hut"),
  verify('.site-position', 'Site 2 of 2'),
  click('.site-list button', 'Sawmill'),
  verify('.inspector h2', 'Sawmill'),
  verify('.tutorial-tip', 'Storage area'),
  click('.history-button', 'History'),
  verify('.history-panel', 'Game paused'),
  verify('.history-entries', 'Sawmill site placed'),
  click('.history-filters button', 'Military'),
  verify('.history-empty', 'No recent events'),
  click('.history-filters button', 'Settlement'),
  verify('.history-entries', 'Woodcutter'),
  { action: 'evaluate', expression: `(() => {
    const panel = document.querySelector('.history-panel')
    const entries = panel.querySelector('.history-entries')
    const times = [...entries.querySelectorAll('.history-time')].map(el => el.textContent)
    if (entries.scrollWidth > entries.clientWidth || panel.scrollWidth > panel.clientWidth
      || times.length < 2 || times.some(time => !/^\\d+:\\d\\d$/.test(time))
      || [...panel.querySelectorAll('button')].some(b => b.getBoundingClientRect().height < 44 || b.getBoundingClientRect().width < 44))
      throw new Error('History timestamps or phone controls do not fit')
    return { visibleTimes: times, width: panel.clientWidth }
  })()` },
  click('.history-entries button[aria-label*="Woodcutter"]', 'Inspect'),
  { action: 'assert', selector: '.history-panel', absent: true },
  verify('.inspector h2', "Woodcutter's hut"),
  verify('.map-button[aria-pressed=true]', 'Play'),
  verify('.advisor p', 'Woodcutter'),
  click('.category-list button', 'Misc.'),
  ...place('Storage area'),
  verify('.tutorial-tip', 'Transport'),
  click('.main-menu button', 'Goods'),
  click('.category-list button', 'Transport'),
  verify(plank, 'Plank'),
  click(`${plank} button`, 'Store'),
  verify(`${plank} button`, 'Stored'),
  click('.map-button', '4x'),
  verify('.objectives[data-outcome=playing] .complete', 'woodcutter', 30000),
  click('.map-button', 'Pause'),
  click('header button', 'Save'),
  verify('[role=status]', 'Settlement saved on this device.', 5000),
  { action: 'evaluate', expression: 'location.reload(); true' },
  verify('[role=status]', 'Your settlement has been restored.', 10000),
  verify('.objectives[data-outcome=playing] .complete', 'woodcutter'),
  click('.history-button', 'History'),
  verify('.history-entries', "Woodcutter's hut completed"),
  click('.history-panel button', 'Back to the settlement'),
  click('.map-button', '4x'),
  verify('.tutorial-tip', '/ 57'),
  verify('#mission-over', 'Victory', 30000),
  click('#mission-over button', 'Play Again'),
  verify('.objectives[data-outcome=playing]', '57 planks'),
  verify('.tutorial-tip', 'Woodcutter'),
  verify('.settlement-count', '1 building'),
  click('.new-island', 'New settlement'),
  click('.restart-panel button', 'Campaigns'),
  verify('.restart-panel', '1 of 73 missions completed'),
  click('.restart-panel button', 'Cancel'),
  click('header button', 'Guide'),
  click('.preferences button', 'DE'),
  verify('header button', 'Hilfe'),
  verify('.guide-panel h2', 'Jede Ware braucht einen Träger.'),
  verify('.guide-panel', 'Pioniere erweitern die Grenze'),
  click('.preferences button', 'Bewegung reduzieren'),
  verify('.preferences button[aria-pressed=true]', 'Bewegung reduzieren'),
  { action: 'evaluate', expression: 'location.reload(); true' },
  verify('header button', 'Hilfe', 10000),
  verify('.history-button', 'Chronik'),
  verify('.building-choice', 'Holzfällerhütte', 10000),
  click('header button', 'Hilfe'),
  verify('.preferences button[aria-pressed=true]', 'Bewegung reduzieren'),
  click('.preferences button', 'Größere Schrift'),
  click('.guide-panel button', 'Zurück zur Siedlung'),
  verify('.tutorial-tip', 'Holzfällerhütte'),
  verify('.objectives', '57 auf Vorrat'),
  click('.new-island', 'Neue Siedlung'),
  click('.restart-panel button', 'Kampagnen'),
  verify('.restart-panel', '1 von 73 Missionen'),
  verify('[data-briefing]', 'Einlagern'),
  { action: 'fill', selector: '#campaign-group', value: 'base-roman' },
  verify('[data-briefing]', '10 Goldbarren'),
  verify('#campaign-mission', 'Gesperrt'),
  click('.restart-panel button', 'Abbrechen'),
  click('header button', 'Hilfe'),
  click('.preferences button', 'FR'),
  verify('header button', 'Sauvegarder'),
  verify('.history-button', 'Journal'),
  verify('.building-choice', 'Scierie'),
  verify('.preferences button[aria-pressed=true]', 'Réduire les animations'),
  verify('.guide-panel h2', 'Chaque marchandise doit être transportée.'),
  click('.guide-panel button', 'Retour à la colonie'),
  verify('.map-location', 'Colonie romaine'),
  verify('.objectives', '57 en réserve'),
  click('.new-island', 'Nouvelle colonie'),
  click('.restart-panel button', 'Campagnes'),
  { action: 'fill', selector: '#campaign-group', value: 'tutorial' },
  verify('[data-briefing]', 'Stocker'),
  verify('.restart-panel', 'Rejouer la mission'),
  { action: 'evaluate', expression: `(() => {
    const el = document.querySelector('.restart-panel')
    if (el.scrollWidth > el.clientWidth || document.documentElement.scrollWidth > innerWidth)
      throw new Error('Translated setup overflows the phone ' + JSON.stringify({ panel: [el.scrollWidth, el.clientWidth], page: [document.documentElement.scrollWidth, innerWidth], wide: [...document.querySelectorAll('body *')].filter(n => { const r = n.getBoundingClientRect(); const b = el.contains(n) ? el.getBoundingClientRect().right : innerWidth; return r.width && r.right > b - (el.contains(n) ? 17 : 0) }).map(n => [n.tagName, String(n.className).slice(0, 60), Math.round(n.getBoundingClientRect().left), Math.round(n.getBoundingClientRect().right), n.scrollWidth, (n.textContent || '').trim().slice(0, 40)]).slice(0, 60) }))
    return el.clientWidth
  })()` },
  click('.restart-panel button', 'Rejouer la mission'),
  verify('.tutorial-tip', 'Ressources'),
  click('.map-button', 'Pause'),
  verify('.overview-modes button', 'Territoires par joueur'),
  verify('.building-choice', 'planche ×'),
  click('.building-choice', 'Cabane de Bûcheron'),
  click('.place-suggested', 'Construire ici'),
  verify('.advisor p', 'Chantier ouvert'),
  verify('.inspector', 'Zone de travail'),
  verify('.inspector', 'rayon de 7 cases'),
  // Waiting for materials or already moving them, depending on the tick the game was paused on.
  verify('.inspector .building-status', 'atériaux'),
  verify('.tutorial-tip', 'scierie'),
  click('.building-choice', 'Scierie'),
  click('.place-suggested', 'Scierie'),
  verify('.tutorial-tip', 'entrepôt'),
  click('.category-list button', 'Divers'),
  click('.building-choice', 'Entrepôt'),
  click('.place-suggested', 'Entrepôt'),
  verify('.tutorial-tip', 'Stocker'),
  click('.main-menu button', 'Marchandises'),
  click('.category-list button', 'Transport'),
  verify('[data-transport="plank"]', 'Planche'),
  click('[data-transport="plank"] button', 'Stocker'),
  verify('[data-transport="plank"] button[aria-pressed=true]', 'Stocké'),
  verify('.tutorial-tip', 'Reprendre'),
  { action: 'evaluate', expression: `(() => {
    const list = document.querySelector('.transport-order')
    const row = list.querySelector('[data-transport="plank"]')
    if (list.scrollWidth > list.clientWidth || [...row.querySelectorAll('button')].some(b => b.getBoundingClientRect().height < 44)) throw new Error('Translated transport controls do not fit')
    return list.clientWidth
  })()` },
  click('.map-button', '4x'),
  verify('.tutorial-tip', '/ 57'),
  verify('.objectives[data-outcome=playing] .complete', 'bûcheron', 30000),
  verify('#mission-over', 'Victoire', 30000),
  click('#mission-over button', 'Rejouer'),
  verify('.tutorial-tip', 'Ressources'),
]

const child = Bun.spawn([
  process.execPath, driver, 'scenario', playUrl(base), ...await signInArgs(base), '--viewport', '390x844', '--out', capture,
  ...steps.flatMap(step => ['--step', JSON.stringify(step)]),
], { stdout: 'pipe', stderr: 'pipe', timeout: 180000 })
const [code, stdout, stderr] = await Promise.all([child.exited, new Response(child.stdout).text(), new Response(child.stderr).text()])
await writeFile(resolve(shots, 'tutorial.json'), stdout)
if (stderr) console.error(stderr)
if (code !== 0) throw new Error(`Tutorial acceptance failed. See ${shots}/tutorial.json`)
checkListRendering(stdout)
const bytes = await readFile(capture)
if (bytes.length < 24 || bytes.subarray(0, 8).toString('hex') !== '89504e470d0a1a0a' || bytes.toString('ascii', 12, 16) !== 'IHDR') throw new Error('Tutorial acceptance did not produce a new PNG')
await writeFile(resolve(shots, 'tutorial-media.json'), `${JSON.stringify({
  schemaVersion: 1,
  screenshot: { sha256: new Bun.CryptoHasher('sha256').update(bytes).digest('hex'), bytes: bytes.length, width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20) },
  inputDelivery: 'Browser driver clicks and document reload at phone width.',
  evidenceLimit: 'Generated tutorial, suggested sites, storage, checkpoint restoration, victory, replay and completion tracking in Chrome. Physical touch input and original mission fidelity remain unverified.',
  rasterPublication: 'withheld-pending-redistribution-evidence',
}, null, 2)}\n`)
console.log('Generated tutorial passed at phone width, including checkpoint restoration, victory and replay.')
