import { closeSharedBrowsers, launch, navigate } from '@stacksjs/testing/browser'
import { mkdir, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { audit, save } from '@stacksjs/ts-game-engine/simulation'
import { restoreLocalGame } from '../../resources/game/local-game'
import { order } from '../fixtures/engine'
import { workforceScenario } from '../fixtures/workforce'
import { playUrl, signInCookie } from './session'
import { touchControls } from './touch-controls'

const base = Bun.argv[2] ?? 'http://127.0.0.1:3450/'
const shots = resolve('storage/framework/runtime/shots')
await mkdir(shots, { recursive: true })
const s = workforceScenario()
order(s, 'specialists', { profession: 'pioneer', count: 1, x: 50, y: 50 })
s.advance(175)
const text = JSON.stringify(save(s))
s.dispose()
const sha256 = Bun.SHA256.hash(text, 'hex')
const key = 'the-settlers-iii-remake:account:guest:storage:gold-checkpoint:checkpoint'
const checkpoint = JSON.stringify({ version: 2, current: { generation: 1, sha256, text } })
const viewport = { width: 390, height: 844, deviceScaleFactor: 1 }
const { cdp, close } = await launch({ viewport })
const steps: string[] = []
const { check, message, shot, button, control } = touchControls(cdp, shots, 'carrier-reserve', steps)
let failure: string | undefined
const open = async () => {
  if (!await navigate(cdp, playUrl(base))) throw new Error('Play did not open')
  await message('Your settlement has been restored.')
  await button('.map-controls', 'Pause')
  await button('.main-menu', 'Settlers')
  await button('.category-list', 'Occupations')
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
  await check('The pioneer left three carriers with no room for a job change', "document.querySelector('.labor-summary')?.dataset.available === '0' && document.querySelector('.labor-summary')?.dataset.minimum === '3'")
  await control('[data-limit=carriers] button:last-of-type')
  await check('Rounding the 85% reserve up to four does not cancel ongoing work', "document.querySelector('.labor-summary').dataset.minimum === '4' && document.querySelector('.labor-summary p').textContent.includes('Below the minimum')")
  await control('[data-limit=carriers] button:first-of-type')
  await control('[data-limit=builders] button:first-of-type')
  await control('[data-limit=diggers] button:last-of-type')
  await check('The three settings are independent', `document.querySelector('[data-limit=carriers]').textContent.includes('75%') &&
    document.querySelector('[data-limit=builders]').textContent.includes('11') && document.querySelector('[data-limit=diggers]').textContent.includes('9')`)
  await shot('limits')
  await button('header', 'Guide')
  await button('.preferences', 'Larger text')
  await button('.preferences', 'DE')
  const fits = `(() => {
    const panel = document.querySelector('.labor-limits')
    return panel.scrollWidth <= panel.clientWidth && [...panel.querySelectorAll('button')].every(b => b.getBoundingClientRect().height>=44 && b.getBoundingClientRect().width>=44)
  })()`
  await check('German limits and touch targets fit', `document.querySelector('[data-limit=builders]').textContent.includes('Bauarbeiter') && ${fits}`)
  await button('.preferences', 'FR')
  await check('French limits and touch targets fit', `document.querySelector('[data-limit=diggers]').textContent.includes('terrassiers') && ${fits}`)
  await button('.preferences', 'EN')
  await button('.preferences', 'Larger text')
  await button('.guide-panel', 'Back to the settlement')
  await control('.needs-panel button')
  await check('The workplace explains how to free a carrier', "document.querySelector('.release-carrier')?.textContent.includes('50%') && document.querySelector('.building-status')?.textContent.includes('Too few carriers')")
  await shot('workplace')
  await control('.release-carrier')
  await check('The last two carriers stay in the reserve', "document.querySelector('.labor-summary[data-minimum]')?.dataset.minimum === '2' && !document.querySelector('.release-carrier')")
  await button('.map-controls', '4x')
  await check('The staffed hut produces timber', "Number(document.querySelector('.stocks [data-good=log] strong')?.textContent) > 0", 28000)
  await button('.map-controls', 'Pause')
  const copy = await saved()
  const settings = copy.state.players[0]!.settings
  const people = copy.view(1).professions
  if (settings.carrierRatio !== 50 || settings.builderLimit !== 11 || settings.diggerLimit !== 9 ||
    people.carrier !== 2 || people.woodcutter !== 1 || people.pioneer !== 1 || !copy.state.ledger[1]!.produced.log)
    throw new Error('Settlement no longer matches the controls')
  copy.dispose()
  await open()
  await check('Reload keeps the new job and reserve', "document.querySelector('.labor-summary')?.dataset.minimum === '2' && document.querySelector('.labor-summary')?.dataset.available === '0' && document.querySelector('[data-limit=carriers]').textContent.includes('50%')")
  if (cdp.errors.length) throw new Error('Unexpected browser errors ' + JSON.stringify(cdp.errors))
}
catch (error) {
  failure = String(error)
  await shot('failure').catch(() => {})
}
finally {
  await writeFile(resolve(shots, 'carrier-reserve.json'), JSON.stringify({ viewport, steps, sha256, failure, errors: [...cdp.errors] }, null, 2))
  await close()
  await closeSharedBrowsers()
}
if (failure) throw new Error(failure)
console.log(`Passed ${steps.length} carrier reserve checks.`)
