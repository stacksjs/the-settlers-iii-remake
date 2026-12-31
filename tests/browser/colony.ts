import { closeSharedBrowsers, launch, navigate } from '@stacksjs/testing/browser'
import { mkdir, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { CampaignProgress } from '../../resources/game/campaigns'
import { audit, save } from '@stacksjs/ts-game-engine/simulation'
import { restoreLocalGame } from '../../resources/game/local-game'
import { createSaveCopy } from '../../resources/game/saved-games'
import { colonyPort } from '../fixtures/colony'
import { touchControls } from './touch-controls'
import { playUrl, signInCookie } from './session'

const base = Bun.argv[2] ?? 'http://127.0.0.1:3450/'
const shots = resolve('storage/framework/runtime/shots')
await mkdir(shots, { recursive: true })
const key = 'the-settlers-iii-remake:account:guest:storage:gold-checkpoint:checkpoint'
const { s, ferry } = colonyPort()
const text = JSON.stringify(save(s))
s.dispose()
const sha256 = Bun.SHA256.hash(text, 'hex')
const port = resolve(shots, 'Westport.settlers.json')
await writeFile(port, JSON.stringify(createSaveCopy('Westport', 'A Roman port with a ferry, a cargo ship and an unclaimed shore to the east.', text, new CampaignProgress())))
const { cdp, close } = await launch({ viewport: { width: 390, height: 844, deviceScaleFactor: 1 } })
const steps: string[] = []
const { check, message, press, shot, button } = touchControls(cdp, shots, 'colony', steps)
let failure: string | undefined

try {
  const cookie = await signInCookie(base)
  await cdp.send('Network.setCookie', { ...cookie, url: base, httpOnly: true })
  await cdp.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, mobile: true, deviceScaleFactor: 1 })
  await cdp.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 3 })
  await cdp.send('Network.setCacheDisabled', { cacheDisabled: true })
  if (!await navigate(cdp, new URL('login', base).href)) throw new Error('Login did not open')
  const saved = `localStorage.getItem(${JSON.stringify(key)})`
  if (!await navigate(cdp, playUrl(base))) throw new Error('Play did not open')
  await check('The settlement is ready', "[...document.querySelectorAll('header button:enabled')].some(b => b.textContent.trim() === 'Saved games')", 25000)
  await button('header', 'Saved games')
  await check('Import is available', "!!document.querySelector('#save-file:enabled')")
  const { root } = await cdp.send<{ root: { nodeId: number } }>('DOM.getDocument')
  const { nodeId } = await cdp.send<{ nodeId: number }>('DOM.querySelector', { nodeId: root.nodeId, selector: '#save-file' })
  await cdp.send('DOM.setFileInputFiles', { nodeId, files: [port] })
  await check('Review Westport', "document.querySelector('.save-preview')?.textContent.includes('Westport')")
  await button('.save-preview', 'Load settlement')
  await message('Settlement saved on this device.')
  const boat = '[data-ship=ferry]'
  await button('.main-menu', 'Settlers')
  await button('.category-list', 'Military')
  await button(boat, 'Gather pioneer')
  await message('Pioneer called')
  for (let i = 0; i < 5; i++) await button(boat, 'Call carrier')
  await check('The ferry panel fits the phone', `(() => {
    const panel = document.querySelector('[data-ship=ferry] .shore-party')
    return panel.scrollWidth <= panel.clientWidth + 1 && document.documentElement.scrollWidth <= innerWidth
      && [...panel.querySelectorAll('button')].every(b => b.getBoundingClientRect().height >= 44)
  })()`)
  await shot('gather')
  await button('.map-controls', '4x')
  await check('The pioneers and carriers reach the beach', `document.querySelector('[data-ship=ferry]').textContent.includes('Board pioneers (1)') && document.querySelector('[data-ship=ferry]').textContent.includes('(5 aboard)')`, 20000)
  await button(boat, 'Board pioneers (1)')
  await check('All six are aboard', `document.querySelector('[data-ship=ferry]').textContent.includes('(6 aboard)')`)
  await button(boat, 'Sail')
  for (let x = ferry.x; x < 54; x++) await press('ArrowRight')
  await press('Enter')
  await check('The ferry stops at the far shore', `!!document.querySelector('[data-ship=ferry][data-x="54"][data-sailing=no]')`, 15000)
  await button(boat, 'Land nearby')
  await check('All passengers land', `document.querySelector('[data-ship=ferry]').textContent.includes('(0 aboard)')`)
  await button('.category-list', 'Occupations')
  await button('[data-pioneer]', 'Claim here')
  await message('Pioneer orders sent')
  await check('Pioneer claims the island', `!!document.querySelector('[data-pioneer][data-home=yes]')`, 10000)
  await shot('claim')
  await button('.map-controls', 'Pause')
  await button('header', 'Save')
  await message('Settlement saved on this device.')
  const copy = restoreLocalGame(await cdp.evaluate<string>(`JSON.parse(${saved}).current.text`)).session
  try {
    const land = copy.state.map.owner.some((owner, tile) => owner === 1 && tile % 96 >= 55)
    const people = [...copy.state.settlers.values()].filter(s => !s.aboard && s.x >= 55)
    if (!land || people.length !== 6 || people.filter(p => p.profession === 'carrier').length !== 5 || audit(copy.context).length)
      throw new Error('Crew or land missing from the saved settlement')
    steps.push('Claim and six settlers survived the checkpoint')
  }
  finally { copy.dispose() }
  await button('.map-controls', '4x')
  await check('Pioneer finishes the initial beachhead', `!!document.querySelector('[data-pioneer][data-busy=no]')`, 40000)
  await check('The default plan is a storage area', `document.querySelector('#plot-type')?.value === 'storage'`)
  await button('[data-pioneer]', 'Plan site')
  const confirm = await cdp.evaluate<string>(`[...document.querySelectorAll('.map-caption button')].find(b => b.textContent.includes('Claim suggested site'))?.textContent.trim()`)
  if (!confirm) throw new Error('No suggested site at the landing')
  await shot('preview')
  await button('.map-caption', confirm)
  await message('Site claim ordered')
  await check('A real claim starts', `!!document.querySelector('[data-plot=storage][data-ready=no]')`)
  await button('[data-plot]', 'Find site')
  await shot('plot')
  // The ferry still lies beside the first claim. Centre on it before marking the shore.
  await button('.category-list', 'Military')
  await button(boat, 'Find')
  await button('[data-ship=cargo]', 'Trade routes')
  await button('.trade-panel', 'Mark own shore')
  await message('Choose a delivery tile.')
  await press('ArrowRight')
  await press('Enter')
  await check('The land order returns to the trade panel', "!!document.querySelector('#trade-good')")
  await check('The marked shore still belongs to West', "document.querySelector('.shipment-recipient')?.textContent.includes('Recipient · West')")
  await check('The cargo planner offers the storage area plan', "document.querySelector('.site-cargo')?.textContent.includes('Storage area')")
  await button('.site-cargo', 'Crew already equipped')
  await check('The crew with tools only needs two kinds of building goods', "document.querySelectorAll('.cargo-rows strong').length === 2")
  await button('.cargo-rows', 'Remove')
  await check('Manual removal leaves the other order intact', "document.querySelectorAll('.cargo-rows strong').length === 1 && !document.querySelector('.site-cargo')")
  await button('.cargo-rows', 'Remove')
  await check('An empty manifest can be filled again', "!!document.querySelector('.site-cargo')")
  await button('.site-cargo', 'New crew supplies')
  await check('Tools and materials are ready for review', `['hammer', 'shovel', 'plank', 'stone'].every((good, i) => {
    const row = document.querySelectorAll('.cargo-rows strong')[i]?.textContent.toLowerCase()
    return row?.includes(good) && row?.includes('× ' + (i < 2 ? 1 : 2))
  })`)
  await button('.trade-panel', 'Start route')
  await message('Trade route started.')
  await button('.category-list', 'Occupations')
  await check('The pioneer finishes the building site', `!!document.querySelector('[data-plot=storage][data-ready=yes]')`, 110000)
  await button('[data-plot]', 'Build here')
  await message('Storage area site placed.')
  await check('The island crew completes the store', `!!document.querySelector('.inspector[data-phase=active]')`, 95000)
  await button('.map-controls', 'Pause')
  await button('header', 'Save')
  await message('Settlement saved on this device.')
  const settled = await cdp.evaluate<string>(`JSON.parse(${saved}).current.text`)
  const finished = restoreLocalGame(settled).session
  try {
    const store = [...finished.state.buildings.values()].find(b => b.type === 'storage')
    if (!store || store.x < 55 || store.phase !== 'active' || audit(finished.context).length)
      throw new Error('Missing completed island store or invalid economy')
    const copy = createSaveCopy('Eastbank', 'A new island store east of Westport. Send supplies and expand the timber trade.', settled, new CampaignProgress())
    await writeFile(resolve(shots, 'Eastbank.settlers.json'), JSON.stringify(copy))
    steps.push('The completed store survived a save on the far bank')
  }
  finally { finished.dispose() }
  if (cdp.errors.length) throw new Error('Unexpected browser errors ' + JSON.stringify(cdp.errors))
}
catch (error) {
  failure = String(error) + ' ' + await cdp.evaluate<string>(`[document.querySelector('.advisor p'), document.querySelector('.site-plan'), document.querySelector('.trade-panel [role=alert]')].map(e => e?.textContent.trim()).join(' ')`).catch(() => '')
  await shot('failure').catch(() => {})
}
finally {
  await writeFile(resolve(shots, 'colony.json'), JSON.stringify({ sha256, steps, failure, errors: [...cdp.errors] }, null, 2))
  await close()
  await closeSharedBrowsers()
}
if (failure) throw new Error(failure)
console.log(`Passed ${steps.length} colony checks.`)
