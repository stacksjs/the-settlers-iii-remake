import { closeSharedBrowsers, launch, navigate } from '@stacksjs/testing/browser'
import { mkdir, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { audit, save } from '@stacksjs/ts-game-engine/simulation'
import { restoreLocalGame } from '../../resources/game/local-game'
import { smithies } from '../fixtures/smithies'
import { playUrl, signInCookie } from './session'
import { touchControls } from './touch-controls'

const base = Bun.argv[2] ?? 'http://127.0.0.1:3450/'
const shots = resolve('storage/framework/runtime/shots')
await mkdir(shots, { recursive: true })
const s = smithies()
const text = JSON.stringify(save(s))
s.dispose()
const sha256 = Bun.SHA256.hash(text, 'hex')
const key = 'the-settlers-iii-remake:account:guest:storage:gold-checkpoint:checkpoint'
const checkpoint = JSON.stringify({ version: 2, current: { generation: 1, sha256, text } })
const viewport = { width: 390, height: 844, deviceScaleFactor: 1 }
const { cdp, close } = await launch({ viewport })
const steps: string[] = []
const { check, message, shot, button, control } = touchControls(cdp, shots, 'smithies', steps)
let failure: string | undefined
const open = async () => {
  if (!await navigate(cdp, playUrl(base))) throw new Error('Play did not open')
  await message('Your settlement has been restored.')
  await button('.map-controls', 'Pause')
  await button('.main-menu', 'Goods')
  await button('.category-list', 'Tools and weapons')
}
async function queue(goods: string) {
  await check('Queue ' + goods, `Array.from(document.querySelectorAll('.smith-queue [data-order]'), e => e.dataset.order).join(',') === '${goods}'`)
}
async function saved() {
  await button('header', 'Save')
  await message('Settlement saved on this device.')
  const game = restoreLocalGame(await cdp.evaluate<string>(`JSON.parse(localStorage.getItem('${key}')).current.text`))
  if (audit(game.session.context).length) throw new Error('Invalid physical inventory')
  return game.session
}
try {
  await cdp.send('Network.setCookie', { ...await signInCookie(base), url: base, httpOnly: true })
  await cdp.send('Emulation.setDeviceMetricsOverride', { ...viewport, mobile: true })
  await cdp.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 3 })
  if (!await navigate(cdp, new URL('login', base).href)) throw new Error('Login did not open')
  await cdp.evaluate(`localStorage.setItem('${key}', ${JSON.stringify(checkpoint)}); true`)
  await open()
  await check('Two workshops listed', "document.querySelectorAll('[data-workshop]').length === 2")
  await button('.smith-options', '5')
  await control('[data-craft=shovel] .smith-order')
  await queue('shovel,shovel,shovel,shovel,shovel')
  await button('.smith-options', '1')
  await control('[data-craft=hammer] .smith-order')
  await button('.smith-options', 'Weapons')
  await control('[data-craft=bow] .smith-order')
  await queue('shovel,shovel,shovel,shovel,shovel,hammer,bow')
  await button('[data-order=hammer]', 'First')
  await queue('hammer,shovel,shovel,shovel,shovel,shovel,bow')
  await button('[data-order=shovel]', 'Cancel')
  await queue('hammer,shovel,shovel,shovel,shovel,bow')
  await control('[data-craft=bow] .smith-weight button:last-child')
  await check('Bow enters the ordinary rotation', "document.querySelector('[data-craft=bow] meter').value === 1")
  await check('Phone controls fit and have touch targets', `(() => {
    const panel = document.querySelector('.smith-panel')
    return panel.scrollWidth <= panel.clientWidth && [...panel.querySelectorAll('button')].every(b=>b.getBoundingClientRect().height>=44 && b.getBoundingClientRect().width>=44)
  })()`)
  await button('header', 'Guide')
  await button('.preferences', 'Larger text')
  await button('.preferences', 'DE')
  await check('German queue labels and large text fit', "document.querySelector('.smith-panel h3').textContent.includes('Eilaufträge') && document.querySelector('[data-order=hammer]').textContent.includes('Streichen') && document.querySelector('.smith-panel').scrollWidth <= document.querySelector('.smith-panel').clientWidth")
  await button('.preferences', 'FR')
  await check('French queue and order descriptions fit', "document.querySelector('.smith-panel h3').textContent.includes('Commandes prioritaires') && document.querySelector('[data-craft=bow] .smith-order').getAttribute('aria-label').includes('Commander') && document.querySelector('.smith-panel').scrollWidth <= document.querySelector('.smith-panel').clientWidth")
  await button('.preferences', 'EN')
  await button('.preferences', 'Larger text')
  await button('.guide-panel', 'Back to the settlement')
  await cdp.evaluate("document.querySelector('.smith-queue').scrollIntoView({block:'center',behavior:'instant'}); true")
  await shot('queue')
  const copy = await saved()
  const settings = copy.state.players[0]!.settings
  if (settings.urgentTools.join(',') !== 'hammer,shovel,shovel,shovel,shovel,bow' || settings.toolWeights.bow !== 1) throw new Error('Saved queue differs from controls')
  copy.dispose()
  await open()
  await queue('hammer,shovel,shovel,shovel,shovel,bow')
  await button('.map-controls', '4x')
  await check('Two different urgent items in progress', "!!document.querySelector('[data-workshop=toolsmith][data-making=hammer]') && !!document.querySelector('[data-workshop=weaponsmith][data-making=bow]')", 18000)
  await button('.map-controls', 'Pause')
  await queue('shovel,shovel,shovel,shovel')
  await button('[data-order=shovel]', 'Cancel')
  await queue('shovel,shovel,shovel')
  await button('.map-controls', '4x')
  await check('Both smiths return to regular work', "!!document.querySelector('[data-workshop=toolsmith][data-making=axe]') && !document.querySelector('.smith-queue')", 20000)
  await button('.map-controls', 'Pause')
  const finished = await saved()
  const ledger = finished.state.ledger[1]!
  if (ledger.produced.shovel !== 3 || ledger.produced.hammer !== 1 || !ledger.produced.bow || !ledger.produced.sword || !ledger.produced.spear || ledger.consumed.iron !== ledger.consumed.coal)
    throw new Error('Wrong production ' + JSON.stringify(ledger.produced))
  finished.dispose()
  await control('[data-workshop=toolsmith]')
  await check('Selecting the workshop opens inspection', "!!document.querySelector('.inspector .building-status')")
  if (cdp.errors.length) throw new Error('Unexpected browser errors ' + JSON.stringify(cdp.errors))
}
catch (error) {
  failure = String(error)
  await shot('failure').catch(() => {})
}
finally {
  await writeFile(resolve(shots, 'smithies.json'), JSON.stringify({ viewport, steps, sha256, failure, errors: [...cdp.errors] }, null, 2))
  await close()
  await closeSharedBrowsers()
}
if (failure) throw new Error(failure)
console.log(`Passed ${steps.length} smithy checks.`)
