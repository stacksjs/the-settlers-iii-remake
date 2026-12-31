import { closeSharedBrowsers, launch, navigate } from '@stacksjs/testing/browser'
import { existsSync } from 'node:fs'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { resolve } from 'node:path'
import { CampaignProgress } from '../../resources/game/campaigns'
import { audit } from '@stacksjs/ts-game-engine/simulation'
import { openSaveCopy, readSaveFile } from '../../resources/game/saved-games'
import { DEMO_ARCHIVE, loadDemoMaps } from '../../scripts/maps'
import { decodeOriginalMap, REFERENCE_NAMES } from '../../scripts/lib/s3-map'
import { makeCrowdedIsland, makeFrontierMap, makeMultiFactionMapBytes, teamPresets } from '../fixtures/original-map'
import { playUrl, signInCookie } from './session'
import { touchControls } from './touch-controls'

const base = Bun.argv[2] ?? 'http://127.0.0.1:3450/'
const shots = resolve('storage/framework/runtime/shots')
await mkdir(shots, { recursive: true })
const demo = existsSync(DEMO_ARCHIVE) && !Bun.env.SYNTHETIC_MAP
const teamMap = Bun.env.TEAM_MAP === '1'
if (teamMap && !demo) throw new Error('TEAM_MAP requires the supplied demo archive.')
const single = demo && !teamMap
const source = teamMap ? 'Map/MULTI/Demo.map' : 'Map/SINGLE/demo.map'
const bytes = demo ? (await loadDemoMaps()).maps.find(m => m.path === source)!.bytes : makeMultiFactionMapBytes(undefined, false, teamPresets, [1, 2])
const { questText, questTip } = decodeOriginalMap(bytes)
if (demo) Bun.gc(true)
const viewport = { width: 390, height: 844, deviceScaleFactor: 1 }
const { cdp, close } = await launch({ viewport })
const steps: string[] = []
const { check, button, control, shot, press } = touchControls(cdp, shots, 'original-map', steps)
const dir = await mkdtemp(resolve(tmpdir(), 'map-review-'))
let failure: string | undefined
let archiveChars: number | undefined
let downloadBytes: number | undefined
const libraryKey = "Object.keys(localStorage).find(k => k.endsWith(':storage:named-settlements'))"
const crosswise = 'Crosswise · P1 + P4 vs P2 + P3'
async function chooseSeat(selector: string, value: string) {
  await cdp.evaluate(`(() => {
    const input = document.querySelector('${selector}')
    input.value = '${value}'
    input.dispatchEvent(new Event('change', { bubbles: true }))
  })()`)
  await check(selector + ' = ' + value, `document.querySelector('${selector}')?.value === '${value}'`)
}
async function selectTeams(index: number, expected: string) {
  await cdp.evaluate(`(() => {
    const select = document.querySelector('#map-teams')
    select.value = '${index}'
    select.dispatchEvent(new Event('change', { bubbles: true }))
  })()`)
  await check(expected, `document.querySelector('#map-teams')?.value === '${index}' && ` + text('[data-starting-teams]', expected))
}
const named = "document.querySelector('.save-list')?.textContent"
async function openSaves() {
  await button('header', 'Saved games')
  await check('Named saves ready', "!!document.querySelector('#save-file:enabled')", 20000)
}
async function upload(name: string, data: Uint8Array) {
  const path = resolve(dir, name)
  await writeFile(path, data)
  const { root } = await cdp.send<{ root: { nodeId: number } }>('DOM.getDocument')
  const { nodeId } = await cdp.send<{ nodeId: number }>('DOM.querySelector', { nodeId: root.nodeId, selector: '#original-map-file' })
  await cdp.send('DOM.setFileInputFiles', { nodeId, files: [path] })
}
const path = resolve(dir, 'Harbor-crossing.settlers.json')

// Close Chrome before restoring a second full-size world in the test process.
async function verifyDownload() {
  const file = Bun.file(path)
  if (demo) Bun.gc(true)
  const copy = await readSaveFile(file, new AbortController().signal)
  downloadBytes = file.size
  if (demo) Bun.gc(true)
  const { game } = openSaveCopy(copy, new CampaignProgress())
  try {
    if (copy.name !== 'Harbor crossing' || game.briefing?.mapName !== 'Harbor' || game.briefing.questText !== questText
      || game.briefing.questTip !== questTip || audit(game.session.context).length)
      throw new Error('The exported game lost the imported mission or failed the simulation audit.')
    if (single) {
      const neutral = [...game.session.state.stacks.values()].filter(p => !p.owner)
      if (neutral.length !== 15 || neutral.reduce((sum, p) => sum + p.amount, 0) !== 120)
        throw new Error('The downloaded game lost its unclaimed supplies.')
      steps.push('All 120 unclaimed goods survived the portable save')
    }
    if (teamMap) {
      if (game.briefing.opening?.resources !== 'high' || game.briefing.opening.army !== 'patrol')
        throw new Error('The downloaded settlement lost the opening settings.')
      for (const { id } of game.session.state.players) {
        const troops = [...game.session.state.settlers.values()].filter(s => s.owner === id && s.soldier)
        const created = game.session.state.ledger[id]!.created
        if (troops.length !== 7 || created.plank !== 45 || created.stone !== 40)
          throw new Error(`P${id} lost the selected patrol or supplies.`)
      }
      steps.push('All four settlements received high supplies and seven soldiers')
    }
    else if (game.briefing.opening) throw new Error('A stock preset replaced an authored settlement.')
    if (!single) {
      const { diplomacy } = game.session.state
      if (game.briefing.startingTeams !== crosswise || diplomacy?.['1:4'] !== 'ally' || diplomacy['2:3'] !== 'ally' || diplomacy['1:2'] !== 'war')
        throw new Error('The downloaded game lost the chosen teams.')
      if (game.lineup.map(p => p.civilization).join() !== 'egyptian,roman,asian,amazon' || game.lineup.map(p => p.policy).join() !== 'human,hard,normal,easy')
        throw new Error('The downloaded settlement lost a civilization or difficulty.')
      steps.push('Portable save restores all four civilizations and computer settings')
      steps.push('The portable save opens with both crosswise alliances')
    }
    steps.push('Downloaded a verified portable settlement with its briefing and hint')
  }
  finally { game.session.dispose() }
}

const status = "document.querySelector('[role=status]')?.textContent"
const review = "document.querySelector('[data-map-review]')"
const text = (selector: string, value: string) => `document.querySelector('${selector}')?.textContent.replace(/\\s+/g,' ').includes(${JSON.stringify(value.replace(/\s+/g, ' '))})`
try {
  await cdp.send('Page.setDownloadBehavior', { behavior: 'allow', downloadPath: dir })
  await cdp.send('Network.setCookie', { ...await signInCookie(base), url: base, httpOnly: true })
  await cdp.send('Emulation.setDeviceMetricsOverride', { ...viewport, mobile: true })
  await cdp.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 3 })
  if (!await navigate(cdp, playUrl(base))) throw new Error('Play did not open')
  await check('Game ready', "!!document.querySelector('.new-island:enabled')", 20000)
  await button('.map-controls', 'Pause')
  await control('.new-island')
  await button('.restart-panel', 'Custom map')
  await upload('Broken.map', bytes.slice(0, 6))
  await check('Recoverable file error', "!!document.querySelector('#map-seed-error')?.textContent.length")
  const unsupported = new Uint8Array(119)
  unsupported[21] = unsupported[22] = 1
  unsupported[23] = 254
  await upload('Unscored.s3m', makeMultiFactionMapBytes(unsupported))
  await check('Broken objective offers only unscored play', `${review}?.textContent.includes('Play as sandbox') && ${review}.textContent.includes('254') && !${review}.textContent.includes('Start map')`)
  await button('[data-map-review]', 'Discard map')
  await check('Discard restores custom options', `!${review} && !!document.querySelector('#custom-json')`)
  if (!demo) {
    for (const discard of [true, false]) {
      await upload('Island.map', makeCrowdedIsland())
      await check('Small island review ready', text('[data-map-review]', 'Island'))
      await chooseSeat('#map-resources', 'high')
      await chooseSeat('#map-army', 'patrol')
      await button('[data-map-review]', 'Play as sandbox')
      await check('No partial patrol launches', text('#map-seed-error', 'too little room') + " && document.querySelector('#map-army')?.value === 'patrol'")
      if (discard) {
        await button('[data-map-review]', 'Discard map')
        await check('Discard clears the failed start', "!document.querySelector('#map-seed-error, [data-map-review]') && !!document.querySelector('#custom-json')")
      }
    }
    await chooseSeat('#map-resources', 'low')
    await check('Smaller settlement clears the error', "!document.querySelector('#map-seed-error') && document.querySelector('#map-army')?.value === 'patrol'")
    await button('[data-map-review]', 'Play as sandbox')
    await check('Retry starts with all seven soldiers', "!document.querySelector('[data-map-review]') && [...document.querySelectorAll('.army-panel [data-troops]')].reduce((sum,item)=>sum+Number(item.dataset.troops),0)===7")
    await button('.map-controls', 'Pause')
    await control('.new-island')
    await check('Custom map selection reopened', "!!document.querySelector('#original-map-file')")
    await upload('Frontier.map', makeFrontierMap())
    await check('Placed scouts and unclaimed goods are disclosed', text('[data-map-review]', 'Placed settlers count') + ' && ' + text('[data-map-review]', 'Unclaimed goods'))
    await button('[data-map-review]', 'Play as sandbox')
    await check('Frontier is active', text('.campaign-name', 'Frontier'))
    await button('.map-controls', 'Pause')
    await button('.main-menu', 'Settlers')
    await button('.category-list', 'Occupations')
    await button('.thief-unit', 'Find')
    await check('The authored thief is still on the original tile', "document.querySelector('.island-map').getAttribute('aria-label').includes('46, 39')")
    async function borderGold() {
      for (let i = 0; i < 4; i++) await press('ArrowRight')
      await press('ArrowUp')
      await check('Keyboard identifies the unclaimed gold', "document.querySelector('.island-map').getAttribute('aria-label').includes('Unclaimed gold × 8')")
      await press('Enter')
    }
    await borderGold()
    await check('The advisor explains how to use the pile', text('.advisor p', 'Claim the land or send a thief'))
    await button('.thief-unit', 'Steal')
    await borderGold()
    await button('.map-controls', '4x')
    await check('One good brought back to the settlement', text('.thief-unit', 'Goods delivered'), 12000)
    await button('.map-controls', 'Pause')
    await button('.thief-unit', 'Find')
    const tile = await cdp.evaluate<string>("document.querySelector('.island-map').getAttribute('aria-label')")
    const from = tile.match(/Tile (\d+), (\d+)/)
    if (!from) throw new Error(tile)
    for (let i = Number(from[1]); i < 50; i++) await press('ArrowRight')
    await check('The rest of the gold is still at the border', "document.querySelector('.island-map').getAttribute('aria-label').includes('Unclaimed gold × 7')")
    await control('.new-island')
    await check('Import available after recovery', "!!document.querySelector('#original-map-file')")
  }
  const production = new Uint8Array(119)
  production[109] = production[110] = 1
  production[112] = REFERENCE_NAMES.stacks.indexOf('TRUNK')
  await upload('Logging.map', makeMultiFactionMapBytes(production, true))
  await check('Production review distinguishes opening logs from new output', text('[data-map-review]', 'Produce log × 1') + ' && ' + text('[data-map-review]', 'Starting supplies and imports do not count.'))
  await button('[data-map-review]', 'Discard map')
  await upload('Harbor.map', bytes)
  if (teamMap) await check('The supplied four-player map opened', text('[data-map-review]', '640 × 640 · 4 players'), 30000)
  else {
    await check('Briefing before start', text('[data-map-review]', questText!), 20000)
    await control('[data-map-review] summary')
    await check('Complete mission hint', text('[data-map-review] details', questTip!))
  }
  await check('Review fits phone', "document.querySelector('.restart-panel').scrollWidth <= document.querySelector('.restart-panel').clientWidth")
  await check('Correct goal', text('[data-map-review]', single ? 'Defeat player 2' : 'Defeat team P3 + P4'))
  if (teamMap) {
    await check('Default medium resources', text('.map-opening', '38 workers, 30 planks and 26 stone'))
    await chooseSeat('#map-resources', 'low')
    await chooseSeat('#map-army', 'patrol')
    await check('Low resources and patrol', text('.map-opening', '28 workers, 20 planks and 18 stone') + ' && ' + text('.map-opening', '3 swordsmen, 2 pikemen and 2 bowmen'))
    await check('Starting controls fit a phone', "document.querySelectorAll('.map-opening select').length === 2 && [...document.querySelectorAll('.map-opening select')].every(el=>el.getBoundingClientRect().height>=44 && el.getBoundingClientRect().right<=innerWidth)")
    await cdp.evaluate("document.querySelector('.map-opening').scrollIntoView({block:'center',behavior:'instant'})")
    await shot('opening')
  }
  else await check('Authored placements keep their supplies', "!document.querySelector('#map-resources, #map-army')")
  if (single) await check('Fleet and unclaimed supplies disclosed', text('[data-map-review]', '1 starting ship.') + ' && ' + text('[data-map-review]', 'Unclaimed goods stay on the map.') + " && !document.querySelector('[data-map-review]').textContent.includes('pile on unowned land')")
  if (!single) {
    await check('Four selectable layouts', "document.querySelectorAll('#map-teams option').length === 4")
    await chooseSeat('#map-civ-1', 'asian')
    await chooseSeat('#map-level-2', 'easy')
    await selectTeams(1, 'West vs. East · P1 + P3 vs P2 + P4')
    await check('No objective to defeat ally 3', "document.querySelector('[data-map-review] ol').children.length === 1 && document.querySelector('[data-map-review] ol').textContent.includes('Defeat team P2 + P4')")
    await selectTeams(2, '4 Alone · P1 vs P2 vs P3 vs P4')
    await check('Three independent opponents', "document.querySelector('[data-map-review] ol').children.length === 3")
  }
  await button('[data-map-review]', 'Cancel')
  await check('Cancel keeps previous game paused', "[...document.querySelectorAll('.map-controls button')].some(b=>b.textContent.trim()==='Play') && document.querySelector('.new-island').getAttribute('aria-expanded') === 'false'")
  await control('.new-island')
  await upload('Harbor.map', bytes)
  await check('Same map can be selected again', text('[data-map-review]', 'Harbor'), 20000)
  if (!single) {
    await check('New import resets layout', text('[data-starting-teams]', 'North vs. South · P1 + P2 vs P3 + P4'))
    await check('Cancellation resets players', "document.querySelector('#map-civ-1')?.value === 'roman' && document.querySelector('#map-level-2')?.value === 'normal'")
    if (teamMap) {
      await check('Cancellation resets the opening', "document.querySelector('#map-resources')?.value === 'medium' && document.querySelector('#map-army')?.value === 'none'")
      await chooseSeat('#map-resources', 'high')
      await chooseSeat('#map-army', 'patrol')
    }
    await chooseSeat('#map-civ-1', 'egyptian')
    if (teamMap) {
      await chooseSeat('#map-civ-3', 'asian')
      await chooseSeat('#map-civ-4', 'amazon')
    }
    else await check('Fixed players are preserved', "!document.querySelector('#map-civ-3') && !document.querySelector('#map-civ-4')")
    await chooseSeat('#map-level-2', 'hard')
    await chooseSeat('#map-level-4', 'easy')
    await selectTeams(3, crosswise)
    if (teamMap) await check('Layout keeps the high supplies and patrol', text('.map-opening', '52 workers, 45 planks and 40 stone') + " && document.querySelector('#map-army').value === 'patrol'")
    await check('Allied seat keeps its difficulty', text('[data-map-seat="4"]', 'Ally') + " && document.querySelector('#map-level-4').value === 'easy' && document.querySelector('#map-civ-1').value === 'egyptian'")
    await check('Controls fit a phone', "[...document.querySelectorAll('.map-seat select')].every(el=>el.getBoundingClientRect().height>=44 && el.getBoundingClientRect().right<=innerWidth)")
    await cdp.evaluate("document.querySelector('.map-seats').scrollIntoView({block:'center',behavior:'instant'})")
    await shot('teams')
  }
  if (single) await check('Authored seats are fixed', "document.querySelectorAll('[data-map-seat]').length === 2 && !document.querySelector('#map-civ-1') && !document.querySelector('#map-civ-2')")
  await button('[data-map-review]', 'Start map')
  await check('Import autosaved', `${status}?.includes('Settlement saved on this device')`, 20000)
  if (teamMap) await check('Patrol opens the military roster', "[...document.querySelectorAll('.army-panel [data-troops]')].reduce((sum,item)=>sum+Number(item.dataset.troops),0)===7")
  if (!single) await check('Egyptian settlement started', text('.brand small', 'EGYPTIAN SETTLEMENT'))
  if (demo) {
    const record = "JSON.parse(localStorage.getItem('the-settlers-iii-remake:account:guest:storage:gold-checkpoint:checkpoint'))"
    await check('Large checkpoint stored compactly', `${record}?.current?.gzip?.length < 1000000`)
    await button('header', 'Save')
    await check('Two compact generations fit together', `${record}?.previous?.gzip?.length < 1000000`, 20000)
  }
  await openSaves()
  await control('#save-name')
  await cdp.send('Input.insertText', { text: 'Harbor crossing' })
  await button('.saves-panel', 'Save a copy')
  await check('Named save request finished', `${named}?.includes('Harbor crossing') || !!document.querySelector('.saves-panel [role=alert]')?.textContent`, 25000)
  const failed = await cdp.evaluate<string>("document.querySelector('.saves-panel [role=alert]')?.textContent || ''")
  if (failed) throw new Error(failed)
  archiveChars = await cdp.evaluate<number>(`localStorage.getItem(${libraryKey})?.length || 0`)
  if (demo && (!archiveChars || archiveChars >= 1000000)) throw new Error('Large named save was not compact')
  await button('.saves-panel', 'Back to game')
  if (!await navigate(cdp, playUrl(base))) throw new Error('Reload failed')
  await check('Imported save restored', `${status}?.includes('Your settlement has been restored')`, 30000)
  await button('.map-controls', 'Pause')
  await openSaves()
  if (!single) await check('Egyptian settlement restored', text('.brand small', 'EGYPTIAN SETTLEMENT'))
  await check('The named map survived reload', `${named}?.includes('Harbor crossing')`)
  await button('.save-list', 'Download')
  const deadline = performance.now() + 25000
  while (!existsSync(path) && performance.now() < deadline) await Bun.sleep(80)
  if (!existsSync(path)) throw new Error('The portable save did not download.')
  await button('.save-list', 'Load')
  await check('The named save preview keeps its map name', text('.save-preview', 'Harbor'), 20000)
  await button('.save-preview', 'Load settlement')
  await check('The manual copy opened paused', "!document.querySelector('.save-preview') && [...document.querySelectorAll('.map-controls button')].some(b=>b.textContent.trim()==='Play')", 20000)
  if (single) {
    await button('.main-menu', 'Settlers')
    await button('.category-list', 'Military')
    await check('Restored ferry on its starting tile', "document.querySelector('[data-ship=ferry]')?.dataset.x === '83'")
    await button('[data-ship=ferry]', 'Find')
  }
  await check('Map name in the HUD', text('.campaign-name', 'Harbor'))
  await button('header', 'Guide')
  await check('The guide retained the map name', text('[data-map-guide]', 'Harbor'))
  if (teamMap) await check('Guide shows starting resources and troops', text('[data-map-opening]', 'Starting resources · High · 7 soldiers each'))
  if (!single) await check('The guide retained computer settings', text('[data-map-lineup]', 'P2 · Romans · hard') + ' && ' + text('[data-map-lineup]', 'P4 · Amazons · easy'))
  if (!single) await check('The guide retained the selected teams', text('[data-map-guide]', crosswise))
  if (!teamMap) {
    await check('Briefing survived reload', text('[data-map-guide]', questText!))
    await control('[data-map-guide] summary')
    await check('Retained mission hint', text('[data-map-guide] details', questTip!))
  }
  if (cdp.errors.length) throw new Error('Unexpected browser errors ' + JSON.stringify(cdp.errors))
}
catch (error) {
  failure = String(error) + ' ' + await cdp.evaluate(status)
  await shot('failure').catch(() => {})
}
finally {
  await close()
  await closeSharedBrowsers()
  if (!failure) {
    try { await verifyDownload() }
    catch (error) { failure = String(error) }
  }
  await rm(dir, { recursive: true, force: true })
  await writeFile(resolve(shots, teamMap ? 'original-map-teams.json' : 'original-map.json'), JSON.stringify({ viewport, steps, failure, demo, teamMap, archiveChars, downloadBytes, errors: [...cdp.errors] }, null, 2))
}
if (failure) throw new Error(failure)
console.log(`Passed ${steps.length} original map checks.`)
