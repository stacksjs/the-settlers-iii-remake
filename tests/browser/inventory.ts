import { closeSharedBrowsers, launch, navigate } from '@stacksjs/testing/browser'
import { mkdir, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { CampaignProgress } from '../../resources/game/campaigns'
import { createSaveCopy } from '../../resources/game/saved-games'
import { audit, save, statistics } from '@stacksjs/ts-game-engine/simulation'
import { restoreLocalGame } from '../../resources/game/local-game'
import { anchors, order, place, session, until } from '../fixtures/engine'
import { loadedRoutes } from '../fixtures/trade-network'
import { touchControls } from './touch-controls'
import { playUrl, signInCookie } from './session'

const base = Bun.argv[2] ?? 'http://127.0.0.1:3450/'
const shots = resolve('storage/framework/runtime/shots')
await mkdir(shots, { recursive: true })
const key = 'the-settlers-iii-remake:account:guest:storage:gold-checkpoint:checkpoint'
const { s } = loadedRoutes()
const text = JSON.stringify(save(s))
s.dispose()
const sha256 = Bun.SHA256.hash(text, 'hex')
const checkpoint = JSON.stringify({ version: 2, current: { generation: 1, sha256, text } })
const mill = session({ goods: { stone: 10, plank: 8, hammer: 2, saw: 1, log: 2 }, settlers: { carrier: 12 } })
order(mill, 'settings', { settings: { distribution: { log: { sawmill: 0 } } } })
const sawmill = place(mill, 'sawmill', anchors.west)
until(mill, () => mill.state.buildings.get(sawmill)?.shortage === 'inputs', 1200)
const millText = JSON.stringify(save(mill))
const millHash = Bun.SHA256.hash(millText, 'hex')
const stalled = resolve(shots, 'stalled-mill.settlers.json')
await writeFile(stalled, JSON.stringify(createSaveCopy('Stalled sawmill', 'Missing log delivery', millText, new CampaignProgress())))
mill.dispose()
const { cdp, close } = await launch({ viewport: { width: 390, height: 844, deviceScaleFactor: 1 } })
const steps: string[] = []
const { check, message, shot, button } = touchControls(cdp, shots, 'inventory', steps)
let failure: string | undefined

async function verifyPanel(good: string, place: string, count: number, target: number) {
  await check('Open inventory for ' + good, `document.querySelector('.inventory-detail[data-good="${good}"]')?.getClientRects().length > 0`)
  await check(good + ' shows current mission stock', `document.querySelector('.stock-goal')?.textContent.includes('${count} / ${target}')`)
  await check(good + ' shows cargo on ' + place, `!!document.querySelector('.stock-row[data-place="${place}"]')`)
  await check('Locations account for the entire stock of ' + good, `(() => {
    const rows = [...document.querySelectorAll('.inventory-detail .stock-row strong')]
    const total = +document.querySelector('[data-stock=total]').textContent
    return rows.reduce((n, row) => n + Number(row.textContent), 0) === total
      && total === Number(document.querySelector('.stocks [data-good="${good}"] strong').textContent)
  })()`)
  await check('Controls fit on the phone', `(() => {
    const detail = document.querySelector('.inventory-detail')
    return detail.scrollWidth <= detail.clientWidth + 1 && document.documentElement.scrollWidth <= innerWidth
      && [...detail.querySelectorAll('button')].every(b => b.getBoundingClientRect().height >= 44)
  })()`)
}
try {
  const cookie = await signInCookie(base)
  await cdp.send('Network.setCookie', { ...cookie, url: base, httpOnly: true })
  await cdp.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, mobile: true, deviceScaleFactor: 1 })
  await cdp.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 3 })
  await cdp.send('Network.setCacheDisabled', { cacheDisabled: true })
  if (!await navigate(cdp, new URL('login', base).href)) throw new Error('Login did not open')
  const saved = `localStorage.getItem(${JSON.stringify(key)})`
  await cdp.evaluate(`localStorage.setItem(${JSON.stringify(key)}, ${JSON.stringify(checkpoint)}); true`)
  if (!await navigate(cdp, playUrl(base))) throw new Error('Play did not open')
  await message('Your settlement has been restored.')
  await button('.map-controls', 'Pause')
  await button('header', 'Save')
  await message('Settlement saved on this device.')
  const copy = restoreLocalGame(await cdp.evaluate<string>(`JSON.parse(${saved}).current.text`)).session
  try {
    const stats = statistics(copy, 1)
    const ship = copy.state.ships![0]!
    const donkey = copy.state.donkeys!.find(d => d.cargo === 'gold')!
    if (ship.cargo.length !== 3 || !donkey || audit(copy.context).length) throw new Error('Expected both routes in progress')
    await button('.stocks', 'stone · 6')
    await verifyPanel('stone', 'ship', 3, 8)
    await check('Free and reserved stone agree with saved stacks', `Number(document.querySelector('[data-stock=free]').textContent) === ${stats.free.stone ?? 0} && Number(document.querySelector('[data-stock=reserved]').textContent) === ${stats.reserved.stone ?? 0}`)
    await check('Inventory takes keyboard focus', "document.activeElement?.classList.contains('inventory-panel')")
    await shot('stone')
    await button('.inventory-detail', 'Show on map · On ships · 3')
    await message(`On ships · 1 of 1 · (${ship.x}, ${ship.y})`)
    await check('Map takes keyboard focus', "document.activeElement?.classList.contains('island-map')")
    await button('.inventory-detail', 'All goods')
    await button('.inventory-list', 'gold')
    await verifyPanel('gold', 'donkey', 4, 6)
    await button('.inventory-detail', 'Show on map · On donkeys · 1')
    await message(`On donkeys · 1 of 1 · (${donkey.x}, ${donkey.y})`)
    await button('.main-menu', 'Settlers')
    const crew = stats.occupations.carrier!
    await check('Carrier assignments agree with the saved jobs', `document.querySelector('[data-profession=carrier] strong')?.textContent.trim() === '${crew.working} / ${crew.total}'`)
    await button('.category-list', 'Production statistics')
    await check('Production includes all gold and stone', `(() => {
      const stock = good => [...document.querySelectorAll('.production-table tbody tr')].find(row => row.querySelector('th').textContent.trim() === good)?.querySelector('[data-figure=stock]').textContent
      return stock('gold') === '5' && stock('stone') === '6'
    })()`)
  }
  finally { copy.dispose() }
  await button('.stocks', 'gold · 5')
  await button('.map-controls', '4x')
  await check('Gold reaches its destination and counts toward the goal', "document.querySelector('.stock-goal')?.textContent.includes('5 / 6') && !document.querySelector('[data-place=donkey]')", 15000)
  await button('.map-controls', 'Pause')
  await verifyPanel('gold', 'ground', 5, 6)
  await button('.stocks', 'stone · 6')
  await check('Unloaded stone counts toward the goal', "document.querySelector('.stock-goal')?.textContent.includes('6 / 8') && !document.querySelector('[data-place=ship]')")
  await button('header', 'Save')
  await message('Settlement saved on this device.')
  if (!await navigate(cdp, playUrl(base))) throw new Error('Reload failed')
  await message('Your settlement has been restored.')
  await button('.stocks', 'stone · 6')
  await verifyPanel('stone', 'ground', 6, 8)
  // A second real settlement has stock on the ground but a disabled delivery share.
  await button('header', 'Saved games')
  await check('Import is available', "!!document.querySelector('#save-file:enabled')")
  const { root } = await cdp.send<{ root: { nodeId: number } }>('DOM.getDocument')
  const { nodeId } = await cdp.send<{ nodeId: number }>('DOM.querySelector', { nodeId: root.nodeId, selector: '#save-file' })
  await cdp.send('DOM.setFileInputFiles', { nodeId, files: [stalled] })
  await check('Review stalled sawmill', "document.querySelector('.save-preview')?.textContent.includes('Stalled sawmill')")
  await button('.save-preview', 'Load settlement')
  await message('Settlement saved on this device.')
  await button('.stocks', 'log · 2')
  await check('The log inventory identifies the blocked sawmill', `document.querySelector('.stock-needs [data-building="${sawmill}"]')?.textContent.includes('Deliveries off for log')`)
  const label = await cdp.evaluate<string>("document.querySelector('.stock-needs button').textContent.trim()")
  await shot('shortage')
  await button('.stock-needs', label)
  await check('The sawmill inspector takes focus', "document.activeElement?.classList.contains('inspector') && document.querySelector('.inspector h2')?.textContent.includes('Sawmill')")
  await button('.supply-row', 'Inventory · log')
  await check('The missing supply links back to its inventory', "document.activeElement?.classList.contains('inventory-panel') && document.querySelector('.inventory-detail')?.dataset.good === 'log'")
  await button('.stock-needs', label)
  await button('.supply-row', 'Enable deliveries to all · Sawmill')
  await button('.map-controls', '4x')
  await check('The alert clears as real logs turn into planks', "Number(document.querySelector('.stocks [data-good=plank] strong')?.textContent) > 5 && !document.querySelector('.stock-needs button')", 18000)
  await button('.map-controls', 'Pause')
  await button('header', 'Save')
  await message('Settlement saved on this device.')
  const repaired = restoreLocalGame(await cdp.evaluate<string>(`JSON.parse(${saved}).current.text`)).session
  try {
    const stats = statistics(repaired, 1)
    if (repaired.state.players[0]?.settings.distribution?.log?.sawmill !== 1 || !(stats.produced.plank && stats.consumed.log) || audit(repaired.context).length)
      throw new Error('Log delivery and production did not survive the checkpoint')
    steps.push('Repaired deliveries, log consumption and plank production survived a save')
  }
  finally { repaired.dispose() }
  if (cdp.errors.length) throw new Error('Unexpected browser errors ' + JSON.stringify(cdp.errors))
}
catch (error) {
  failure = String(error)
  await shot('failure').catch(() => {})
}
finally {
  await writeFile(resolve(shots, 'inventory.json'), JSON.stringify({ sha256, millHash, steps, failure, errors: [...cdp.errors] }, null, 2))
  await close()
  await closeSharedBrowsers()
}
if (failure) throw new Error(failure)
console.log(`Passed ${steps.length} inventory checks.`)
