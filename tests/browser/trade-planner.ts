import { closeSharedBrowsers, launch, navigate } from '@stacksjs/testing/browser'
import { mkdir, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { CampaignProgress } from '../../resources/game/campaigns'
import { audit, save } from '@stacksjs/ts-game-engine/simulation'
import { restoreLocalGame } from '../../resources/game/local-game'
import { createSaveCopy } from '../../resources/game/saved-games'
import { order, until } from '../fixtures/engine'
import { tradingWorld } from '../fixtures/trade-network'
import { playUrl, signInCookie } from './session'

const base = Bun.argv[2] ?? 'http://127.0.0.1:3450/'
const shots = resolve('storage/framework/runtime/shots')
await mkdir(shots, { recursive: true })
const key = 'the-settlers-iii-remake:account:guest:storage:gold-checkpoint:checkpoint'
const { s, market, inland, east, west, ship } = tradingWorld()
const text = JSON.stringify(save(s))
const sha256 = Bun.SHA256.hash(text, 'hex')
order(s, 'sea-route', { ship: ship.id, fromHarbor: west.id, toHarbor: east.id, orders: [{ good: 'stone', amount: 3 }] })
until(s, () => ship.x >= 44 && ship.cargo.length > 0, 3000, false)
order(s, 'demolish', { building: west.id })
until(s, () => !ship.route, 500, false)
const stranded = JSON.stringify(save(s))
const strandedSha256 = Bun.SHA256.hash(stranded, 'hex')
const strandedCount = ship.cargo.length
if (!strandedCount) throw new Error('Expected cargo aboard the stranded ship')
s.dispose()
const { cdp, close } = await launch({ viewport: { width: 1280, height: 800, deviceScaleFactor: 1 } })
const steps: string[] = []
let failure: string | undefined
async function check(message: string, inspect: () => Promise<boolean>, timeout = 5000) {
  const deadline = performance.now() + timeout
  while (!await inspect()) {
    if (performance.now() >= deadline) throw new Error(message)
    await Bun.sleep(50)
  }
  steps.push(message)
}
const visible = (selector: string, text = '', timeout = 5000) => check(`${selector} shows ${text}`, () => cdp.evaluate<boolean>(`[...document.querySelectorAll(${JSON.stringify(selector)})].some(el => el.getClientRects().length && el.textContent.includes(${JSON.stringify(text)}))`), timeout)
async function click(panel: string, label: string) {
  const at = await cdp.evaluate<{ x: number, y: number } | null>(`(() => {
    const button = [...document.querySelectorAll(${JSON.stringify(panel + ' button')})].find(b => !b.disabled && [b.textContent.trim(), b.getAttribute('aria-label')].includes(${JSON.stringify(label)}))
    if (!button) return null
    button.scrollIntoView({block:'center', inline:'nearest', behavior:'instant'})
    const r = button.getBoundingClientRect(), x = r.left + r.width/2, y = r.top + r.height/2
    return button.contains(document.elementFromPoint(x,y)) ? { x, y } : null
  })()`)
  if (!at) throw new Error(`Cannot click ${label} in ${panel}`)
  for (const type of ['mousePressed', 'mouseReleased'])
    await cdp.send('Input.dispatchMouseEvent', { type, ...at, button: 'left', clickCount: 1 })
  steps.push(label)
  await Bun.sleep(90)
}
async function capture(name: string) {
  const screen = await cdp.send<{ data: string }>('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false })
  await writeFile(resolve(shots, `trade-planner-${name}.png`), Buffer.from(screen.data, 'base64'))
}
const dialog = '.trade-panel'
const board = '.active-routes'
async function open() {
  await click('.control-center', 'Trade routes')
  await visible(dialog, 'Loading order')
}
async function cargo(good: string, amount: number) {
  await cdp.evaluate(`(() => {
    const choice = document.querySelector('#trade-good')
    choice.value = ${JSON.stringify(good)}
    choice.dispatchEvent(new Event('change', { bubbles: true }))
    const number = document.querySelector('#trade-quantity')
    number.value = '${amount}'
    number.dispatchEvent(new Event('input', { bubbles: true }))
  })()`)
  await visible('.loading-stock', good)
  await click('.cargo-inputs', 'Add goods')
}
async function keyPress(key: string) {
  for (const type of ['keyDown', 'keyUp']) await cdp.send('Input.dispatchKeyEvent', { type, key, code: key })
}
async function checkpoint() {
  await click('header', 'Save')
  await visible('.advisor p', 'Settlement saved on this device.')
  return restoreLocalGame(await cdp.evaluate<string>(`JSON.parse(localStorage.getItem(${JSON.stringify(key)})).current.text`)).session
}
try {
  const cookie = await signInCookie(base)
  await cdp.send('Network.setCookie', { ...cookie, url: base, httpOnly: true })
  if (!await navigate(cdp, new URL('login', base).href)) throw new Error('Login did not open')
  await cdp.evaluate(`localStorage.setItem(${JSON.stringify(key)}, ${JSON.stringify(JSON.stringify({ version: 2, current: { generation: 1, sha256, text } }))}); true`)
  if (!await navigate(cdp, playUrl(base))) throw new Error('Play did not open')
  await visible('.advisor p', 'Your settlement has been restored.', 15000)
  await click('.map-controls', 'Pause')
  await click('.main-menu', 'Goods')
  await click('.category-list', 'Transport')
  await open()
  await click('.trade-origins', `Dock #${west.id} (${west.x}, ${west.y})`)
  await click('.trade-targets', `Dock #${east.id} (${east.x}, ${east.y})`)
  await visible('.shipment-recipient', 'Recipient · Rome')
  await cargo('gold', 0)
  await visible('.trade-panel [role=alert]', 'Enter a whole number')
  await cargo('gold', 1)
  await cargo('stone', 3)
  await click('.cargo-rows', 'Move up')
  await visible('.cargo-rows .trade-line:first-child', 'stone × 3')
  await capture('desktop')
  await click(dialog, 'Start route')
  await visible('.advisor p', 'Trade route started.')
  await open()
  await visible(board, 'stone × 3, gold × 1')
  await click('.trade-origins', `Market #${market.id} (${market.x}, ${market.y})`)
  await click('.trade-targets', `Market #${inland.id} (${inland.x}, ${inland.y})`)
  await visible('.shipment-recipient', 'Recipient · Rome')
  await click('.trade-waypoints', 'Add waypoint (0/8)')
  await visible('.advisor p', 'Choose a waypoint')
  await keyPress('Escape')
  await visible('.trade-waypoints', 'Add waypoint (0/8)')
  await click('.trade-waypoints', 'Add waypoint (0/8)')
  await click('.map-controls', 'Cancel order')
  await visible('.trade-waypoints', 'Add waypoint (0/8)')
  await click('.trade-waypoints', 'Add waypoint (0/8)')
  await keyPress('ArrowDown')
  await keyPress('Enter')
  await visible('.trade-waypoints', 'Add waypoint (1/8)')
  const firstStop = await cdp.evaluate<string>("document.querySelector('.trade-waypoints .trade-line span').textContent")
  await click('.trade-waypoints', 'Add waypoint (1/8)')
  await click('.map-caption', 'Fine aim')
  await click('.aim-panel', 'East')
  await click('.map-controls', 'Cancel order')
  await visible('.trade-waypoints', 'Add waypoint (1/8)')
  await visible('.trade-waypoints', firstStop)
  await click('.trade-waypoints', 'Add waypoint (1/8)')
  await click('.map-caption', 'Fine aim')
  await click('.aim-panel', 'Southwest')
  const secondStop = await cdp.evaluate<string>("document.querySelector('.aim-panel output').textContent.trim()")
  await click('.aim-panel', 'Confirm')
  await visible('.trade-waypoints', 'Add waypoint (2/8)')
  await visible('.trade-waypoints', '2. (' + secondStop + ')')
  await click('.trade-waypoints .trade-line:last-of-type', 'Remove')
  await visible('.trade-waypoints', firstStop)
  await visible('.trade-waypoints', 'Add waypoint (1/8)')
  await click('.cargo-inputs', 'Repeat')
  await cargo('gold', 1)
  await visible('.cargo-rows', 'gold × ∞')
  await click(dialog, 'Start route')
  await visible('.advisor p', 'Trade route started.')
  const initial = await checkpoint()
  try {
    const route = initial.state.buildings.get(market.id)?.tradeRoute
    if (route?.recipient !== 1 || initial.state.ships?.find(sh => sh.id === ship.id)?.route?.recipient !== 1)
      throw new Error('The checkpoint lost a trade recipient')
    if (route?.orders[0]?.remaining !== -1 || route.targetBuilding !== inland.id || route.waypoints?.length !== 1) throw new Error('The checkpoint lost the land orders')
    if (initial.state.ships?.find(sh => sh.id === ship.id)?.route?.orders[0]?.remaining !== 3) throw new Error('The checkpoint lost the sea orders')
  }
  finally { initial.dispose() }
  await cdp.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, mobile: true, deviceScaleFactor: 1 })
  await check('The control center has moved below the map', () => cdp.evaluate<boolean>(`document.querySelector('.control-center').getBoundingClientRect().top >= document.querySelector('.island-map').getBoundingClientRect().bottom - 1`))
  // Chrome applies the mobile viewport and the responsive controls on separate
  // frames. Wait for the resized page before aiming the first mouse press.
  await cdp.evaluate(`new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve(true))))`)
  await open()
  await click(board, 'Pause')
  await visible(board, 'Paused')
  await check('The routes fit on the phone', () => cdp.evaluate<boolean>(`(() => {
    const panel = document.querySelector('.trade-panel')
    return panel.scrollWidth <= panel.clientWidth && panel.getBoundingClientRect().right <= innerWidth
      && [...panel.querySelectorAll('button')].every(b => b.getBoundingClientRect().height >= 44)
  })()`))
  await capture('phone')
  await click(board, 'Resume')
  await click(board, 'End route')
  await click(dialog, 'Back to map')
  const vessel = `.live-trade[data-vessel="${ship.id}"]`
  const position = await cdp.evaluate<string>(`document.querySelector('${vessel} button').textContent.trim()`)
  await click(vessel, position)
  const coordinates = position.slice(position.indexOf('(') + 1, -1)
  await check('Transport locates the vessel on the map', () => cdp.evaluate<boolean>(`document.activeElement === document.querySelector('.island-map') && document.activeElement.getAttribute('aria-label').includes('Tile ${coordinates}.')`))
  await click('.map-controls', '4x')
  await visible(vessel, 'Sailing', 18000)
  await visible(vessel, 'In transit')
  await check('The sea route clears on delivery', () => cdp.evaluate<boolean>(`!document.querySelector('${vessel}')`), 20000)
  await click('.map-controls', 'Pause')
  const delivered = await checkpoint()
  try {
    const far = (good: string) => [...delivered.state.stacks.values()].filter(p => p.good === good && p.tile % 96 >= 55).reduce((n, p) => n + p.amount, 0)
    if (audit(delivered.context).length) throw new Error('Trade broke conservation')
    if (delivered.state.buildings.get(market.id)?.tradeRoute || far('stone') !== 3 || far('gold') !== 1) throw new Error('Wrong amounts at destination')
    steps.push('Three stone and one gold arrived, and the caravan stopped')
  }
  finally { delivered.dispose() }

  // Recall a second load while the ship is under way. No gold may disappear.
  await open()
  await click('.trade-targets', `Dock #${east.id} (${east.x}, ${east.y})`)
  await click('.cargo-inputs', 'Repeat')
  await cargo('gold', 2)
  await click(dialog, 'Start route')
  await click('.map-controls', '4x')
  await visible(vessel, 'Sailing', 20000)
  // Sailing begins while a ship can still unload immediately at its home berth.
  await check('The returning load has left the dock', () => cdp.evaluate<boolean>(`(() => {
    const ship = document.querySelector('${vessel}')
    const x = Number(ship?.querySelector('button')?.dataset.x)
    return ship?.textContent.includes('Sailing') && x >= 44 && x <= 49
  })()`), 20000)
  await open()
  await click(board, 'Stop and return cargo')
  await visible(board, 'Returning')
  await capture('return')
  await click(dialog, 'Back to map')
  await visible('.map-button[aria-pressed=true]', '4x')
  await check('The recalled ship is free after unloading', () => cdp.evaluate<boolean>(`!document.querySelector('${vessel}')`), 20000)
  const recalled = await checkpoint()
  try {
    const boat = recalled.state.ships?.find(sh => sh.id === ship.id)
    if (!boat || boat.route || boat.cargo.length || boat.x >= 45 || audit(recalled.context).length) throw new Error('Cargo ship did not return safely')
  }
  finally { recalled.dispose() }
  const file = resolve(shots, 'stranded.settlers.json')
  await writeFile(file, JSON.stringify(createSaveCopy('Stranded ship', 'Lost dock', stranded, new CampaignProgress())))
  await click('header', 'Saved games')
  await visible('#save-file:not(:disabled)')
  const { root } = await cdp.send<{ root: { nodeId: number } }>('DOM.getDocument')
  const { nodeId } = await cdp.send<{ nodeId: number }>('DOM.querySelector', { nodeId: root.nodeId, selector: '#save-file' })
  await cdp.send('DOM.setFileInputFiles', { nodeId, files: [file] })
  await visible('.save-preview', 'Stranded ship')
  await click('.save-preview', 'Load settlement')
  await visible('.advisor p', 'Settlement saved on this device.')
  await open()
  const destination = `Dock #${east.id} (${east.x}, ${east.y})`
  await click('.trade-origins', destination)
  await click(dialog, `Unload ship #${ship.id} · ${destination}`)
  // The interrupted ship reached the surviving berth before dropping its route.
  // The recovery order can unload immediately, even with the clock paused.
  await visible('.trade-ships button:not(:disabled)', `(${ship.x}, ${ship.y})`)
  await click(dialog, 'Back to map')
  await visible('.map-button[aria-pressed=true]', 'Play')
  const recovered = await checkpoint()
  try {
    const boat = recovered.state.ships?.find(sh => sh.id === ship.id)
    const stone = [...recovered.state.stacks.values()].filter(p => p.good === 'stone' && p.tile % 96 >= 55).reduce((n, p) => n + p.amount, 0)
    if (!boat || boat.route || boat.cargo.length || stone !== strandedCount || audit(recovered.context).length) throw new Error('Stranded cargo lost during recovery')
    steps.push('All stranded stone reached the replacement dock')
  }
  finally { recovered.dispose() }
  if (cdp.errors.length) throw new Error('Console errors in the trade planner')
}
catch (error) {
  failure = String(error)
  await capture('failure').catch(() => {})
}
finally {
  await writeFile(resolve(shots, 'trade-planner.json'), JSON.stringify({ sha256, strandedSha256, steps, failure, errors: [...cdp.errors] }, null, 2))
  await close()
  await closeSharedBrowsers()
}
if (failure) throw new Error(failure)
console.log(`Passed ${steps.length} trade planner checks.`)
