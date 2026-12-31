import { closeSharedBrowsers, launch, navigate } from '@stacksjs/testing/browser'
import { mkdir, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { audit, save } from '@stacksjs/ts-game-engine/simulation'
import { restoreLocalGame } from '../../resources/game/local-game'
import { templeSettlement } from '../fixtures/priests'
import { touchControls } from './touch-controls'
import { playUrl, signInCookie } from './session'

const base = Bun.argv[2] ?? 'http://127.0.0.1:3450/'
const shots = resolve('storage/framework/runtime/shots')
await mkdir(shots, { recursive: true })
const key = 'the-settlers-iii-remake:account:guest:storage:gold-checkpoint:checkpoint'
const { s, large, priest, desert } = templeSettlement()
const text = JSON.stringify(save(s))
const sha256 = Bun.SHA256.hash(text, 'hex')
s.dispose()
const { cdp, close } = await launch({ viewport: { width: 390, height: 844, deviceScaleFactor: 1 } })
const steps: string[] = []
let failure: string | undefined
const panel = '.prayers'
const controls = '.map-controls'
const { check, message, shot, press, button } = touchControls(cdp, shots, 'priest-orders', steps)

async function select(spell: string) {
  await cdp.evaluate(`(() => {
    const select = document.querySelector('.spell-select')
    select.value = ${JSON.stringify(spell)}
    select.dispatchEvent(new Event('change', { bubbles: true }))
  })()`)
  await check('Selected ' + spell, `document.querySelector('.prayer-description')?.dataset.spell === ${JSON.stringify(spell)}`)
}
async function inspect(converted: boolean) {
  await button('header', 'Save')
  await message('Settlement saved on this device.')
  const copy = restoreLocalGame(await cdp.evaluate<string>(`JSON.parse(localStorage.getItem(${JSON.stringify(key)})).current.text`)).session
  try {
    if (audit(copy.context).length) throw new Error('Economy audit failed')
    const active = copy.state.settlers.get(priest.id)?.cast
    const target = desert.y * copy.state.map.width + desert.x
    const terrain = copy.rules.terrain[copy.state.map.terrain[target]!]!.id
    if (converted) {
      if (terrain !== 'grass' || active || copy.view(1).religion?.manna !== 0) throw new Error('Desert or manna was incorrect after restore')
      steps.push('Desert became grass, exactly 20 manna spent')
    }
    else {
      if (terrain !== 'desert' || active?.spell !== 'grassland-galore' || active.tile !== target || copy.view(1).religion?.manna !== 10) throw new Error('Incorrect travel order')
      steps.push('Travel order saved, manna still available')
    }
  }
  finally { copy.dispose() }
}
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
  await cdp.evaluate("document.querySelector('.island-map').focus()")
  for (let i = 40; i < large.y; i++) await press('ArrowDown')
  await press('Enter')
  await button('.military-workplace', 'Divine interventions')
  await check('Physical offerings and eight choices', "document.querySelector('.prayers')?.dataset.manna === '20' && document.querySelectorAll('.spell-select option').length === 8")
  await select('conversion')
  await check('Cannot spend 40 manna with only 20', "document.querySelector('.prayer-aim').disabled && document.querySelector('.prayers').innerText.includes('Need 20 more manna')")
  await select('magic-eye')
  await shot('panel')
  await button(panel, 'Choose target')
  await check('Cursor starts at the selected priest', `document.querySelector('.island-map').getAttribute('aria-label').includes('${priest.x}, ${priest.y}')`)
  await check('Aiming locks both choices', "document.querySelector('.priest-select').disabled && document.querySelector('.spell-select').disabled")
  await button(controls, 'Cancel order')
  await check('Cancelling unlocks both choices', "!document.querySelector('.priest-select').disabled && !document.querySelector('.spell-select').disabled")
  await button(panel, 'Choose target')
  await button('.map-caption', 'Cast')
  await check('Six second eye and raised cost', "document.querySelector('.timed-spell')?.innerText.includes('6 s') && document.querySelector('.prayer-description').innerText.includes('11 Manna')")
  await select('grassland-galore')
  async function dispatch() {
    await button(panel, 'Choose target')
    for (let i = priest.x; i < desert.x; i++) await press('ArrowRight')
    for (let i = priest.y; i > desert.y; i--) await press('ArrowUp')
    await press('Enter')
    await check('Priest dispatched', `document.querySelector('.prayer-order')?.innerText.includes('${desert.x}, ${desert.y}')`)
  }
  await dispatch()
  await button(panel, 'Stop priest')
  await check('Cancellation leaves 10 manna', "!document.querySelector('.prayer-order') && document.querySelector('.prayers').dataset.manna === '10'")
  await dispatch()
  await inspect(false)
  await button('header', 'Load')
  await message('Saved settlement restored.')
  await check('Priest order survives restoration', "!!document.querySelector('.prayer-order')")
  await button(controls, '4x')
  await check('Cast on arrival', "document.querySelector('.prayers')?.dataset.manna === '0' && !document.querySelector('.prayer-order') && !document.querySelector('.timed-spell')", 18000)
  await button(controls, 'Pause')
  await check('Outcome reports terrain change', "document.querySelector('.prayer-result')?.innerText.includes('desert became grass')")
  await check('Controls fit the mobile panel', "document.documentElement.scrollWidth <= innerWidth && [...document.querySelectorAll('.prayers button,.prayers select')].every(b => b.offsetHeight >= 44 && b.getBoundingClientRect().right <= innerWidth)")
  await cdp.evaluate("document.querySelector('.prayer-result').scrollIntoView({block:'center'})")
  await shot('outcome')
  await inspect(true)
  if (cdp.errors.length) throw new Error('Browser errors in priest orders')
}
catch (error) {
  failure = String(error)
  console.error(await cdp.evaluate("document.querySelector('.prayers')?.innerText ?? document.querySelector('.advisor')?.innerText"))
  await shot('failure').catch(() => {})
}
finally {
  await writeFile(resolve(shots, 'priest-orders.json'), JSON.stringify({ sha256, steps, failure, errors: [...cdp.errors] }, null, 2))
  await close()
  await closeSharedBrowsers()
}
if (failure) throw new Error(failure)
console.log(`Passed ${steps.length} priest checks.`)
