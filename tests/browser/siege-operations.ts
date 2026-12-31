import { closeSharedBrowsers, launch, navigate } from '@stacksjs/testing/browser'
import { mkdir, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { audit, save } from '@stacksjs/ts-game-engine/simulation'
import { restoreLocalGame } from '../../resources/game/local-game'
import { siegeField } from '../fixtures/siege'
import { touchControls } from './touch-controls'
import { playUrl, signInCookie } from './session'

const base = Bun.argv[2] ?? 'http://127.0.0.1:3450/'
const shots = resolve('storage/framework/runtime/shots')
await mkdir(shots, { recursive: true })
const key = 'the-settlers-iii-remake:account:guest:storage:gold-checkpoint:checkpoint'
const { s, hall, tower } = siegeField()
const text = JSON.stringify(save(s))
const sha256 = Bun.SHA256.hash(text, 'hex')
s.dispose()
const { cdp, close } = await launch({ viewport: { width: 390, height: 844, deviceScaleFactor: 1 } })
const steps: string[] = []
let failure: string | undefined
const panel = '.army-panel .siege-unit'
const factory = '.inspector .siege-unit'
const controls = '.map-controls'
const { check, message, shot, press, button } = touchControls(cdp, shots, 'siege-operations', steps)

async function inspect(destroyed: boolean) {
  await button('header', 'Save')
  await message('Settlement saved on this device.')
  const copy = restoreLocalGame(await cdp.evaluate<string>(`JSON.parse(localStorage.getItem(${JSON.stringify(key)})).current.text`)).session
  try {
    if (audit(copy.context).length) throw new Error('Economy audit failed')
    const cat = copy.state.siege?.[0]
    if (copy.state.siege?.length !== 1 || !cat || cat.kind !== 'catapult') throw new Error('Incorrect catapult count')
    if (copy.state.ledger[1]?.consumed.stone !== 10 || copy.state.ledger[1]?.consumed.iron !== 2) throw new Error('Mismatched consumption')
    if (destroyed) {
      if (copy.state.buildings.has(tower.id) || cat.attack || cat.ammo !== 7) throw new Error('Wrong target or ammunition after three shots')
      steps.push('Tower fell to three stones, seven left, checkpoint restored')
    }
    else {
      if (cat.attack !== tower.id || cat.ammo !== 10) throw new Error('Missing attack order')
      steps.push('Attack on the visible tower survived save and restore')
    }
  }
  finally { copy.dispose() }
}
const status = (value: string, ms = 8000) => check(value, `document.querySelector('${panel}')?.dataset.status === '${value}'`, ms)
const queue = (value: number, ms = 5000) => check('Queued ' + value, `document.querySelector('${factory}')?.dataset.queued === '${value}'`, ms)
try {
  const cookie = await signInCookie(base)
  await cdp.send('Network.setCookie', { ...cookie, url: base, httpOnly: true })
  await cdp.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, mobile: true, deviceScaleFactor: 1 })
  await cdp.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 3 })
  if (!await navigate(cdp, new URL('login', base).href)) throw new Error('Login did not open')
  await cdp.evaluate(`localStorage.setItem(${JSON.stringify(key)}, ${JSON.stringify(JSON.stringify({ version: 2, current: { generation: 1, sha256, text } }))}); true`)
  if (!await navigate(cdp, playUrl(base))) throw new Error('Play did not open')
  await message('Your settlement has been restored.')
  await button(controls, 'Pause')
  await shot('workshop')
  await cdp.evaluate("document.querySelector('.island-map').focus()")
  for (let i = 24; i < hall.x; i++) await press('ArrowRight')
  for (let i = 24; i < hall.y; i++) await press('ArrowDown')
  await press('Enter')
  await queue(0)
  await button(factory, 'Build siege engine')
  await button(factory, 'Build siege engine')
  await queue(2)
  await button(factory, 'Cancel last')
  await queue(1)
  await shot('hall')
  await button(controls, '4x')
  await queue(0, 30000)
  await button(controls, 'Pause')
  await button(factory, 'Siege engines (1)')
  await status('empty')
  await check('Empty engines cannot bombard', `[...document.querySelectorAll('${panel} button')].some(b => b.disabled && b.textContent.trim() === 'Bombard')`)
  await button(panel, 'Find')
  await check('Map focus after locating the engine', "document.activeElement.matches('.island-map')")
  await button(panel, 'Resupply')
  await status('resupply')
  await button(panel, 'Stop')
  await button(controls, '4x')
  await status('empty')
  await button(panel, 'Resupply')
  await status('ready', 20000)
  await button(controls, 'Pause')
  await check('Ten loaded, two still available', `document.querySelector('${panel}').innerText.includes('10/10') && document.querySelector('${panel}').innerText.includes('Available 2')`)
  await button(panel, 'Move')
  await press('ArrowRight')
  await press('ArrowRight')
  await press('Enter')
  await status('moving')
  await button(panel, 'Stop')
  await button(panel, 'Bombard')
  await check('Only visible tower is suggested', "document.querySelector('.island-map').getAttribute('aria-label').includes('62, 28')")
  await button(controls, 'Cancel order')
  await button(panel, 'Bombard')
  await button('.map-caption', 'Bombard')
  await status('approach')
  await check('Target health is visible', `document.querySelector('${panel}').innerText.includes('100/100')`)
  await inspect(false)
  await button('header', 'Load')
  await message('Saved settlement restored.')
  await status('approach')
  await button(controls, '4x')
  await status('firing', 30000)
  await button(panel, 'Find')
  await Bun.sleep(180)
  await shot('fire')
  await status('ready', 15000)
  await button(controls, 'Pause')
  await check('Seven stones remain and hidden castle is unavailable', `document.querySelector('${panel}').dataset.ammo === '7' && [...document.querySelectorAll('${panel} button')].some(b => b.disabled && b.textContent.trim() === 'Bombard')`)
  await inspect(true)
  await check('Controls fit the mobile panel', `document.documentElement.scrollWidth <= innerWidth && [...document.querySelectorAll('${panel} button')].every(b => b.offsetHeight >= 44 && b.getBoundingClientRect().right <= innerWidth)`)
  if (cdp.errors.length) throw new Error('Browser errors in siege operations')
}
catch (error) {
  failure = String(error)
  await shot('failure').catch(() => {})
}
finally {
  await writeFile(resolve(shots, 'siege-operations.json'), JSON.stringify({ sha256, steps, failure, errors: [...cdp.errors] }, null, 2))
  await close()
  await closeSharedBrowsers()
}
if (failure) throw new Error(failure)
console.log(`Passed ${steps.length} siege checks.`)
