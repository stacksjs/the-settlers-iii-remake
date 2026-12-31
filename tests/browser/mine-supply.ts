import { closeSharedBrowsers, launch, navigate } from '@stacksjs/testing/browser'
import { mkdir, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { audit, save } from '@stacksjs/ts-game-engine/simulation'
import { restoreLocalGame } from '../../resources/game/local-game'
import { order, until } from '../fixtures/engine'
import { miners, shaft, vein } from '../fixtures/miners'
import { playUrl, signInCookie } from './session'
import { touchControls } from './touch-controls'

const base = Bun.argv[2] ?? 'http://127.0.0.1:3450/'
const shots = resolve('storage/framework/runtime/shots')
await mkdir(shots, { recursive: true })
const { session: s, mine } = miners()
order(s, 'settings', { settings: { distribution: Object.fromEntries(['bread', 'meat', 'fish'].map(g => [g, { [mine.type]: 0 }])) } })
until(s, () => mine.shortage === 'food', 500)
s.state.players[0]!.signs.push({ good: 'coal', tile: vein.y * s.state.map.width + vein.x, amount: 3, until: 5000 })
const text = JSON.stringify(save(s))
s.dispose()
const sha256 = Bun.SHA256.hash(text, 'hex')
const key = 'the-settlers-iii-remake:account:guest:storage:gold-checkpoint:checkpoint'
const checkpoint = JSON.stringify({ version: 2, current: { generation: 1, sha256, text } })
const viewport = { width: 390, height: 844, deviceScaleFactor: 1 }
const { cdp, close } = await launch({ viewport })
const steps: string[] = []
const { check, message, shot, button, control, press } = touchControls(cdp, shots, 'mine-supply', steps)
let failure: string | undefined
const open = async () => {
  if (!await navigate(cdp, playUrl(base))) throw new Error('Play did not open')
  await message('Your settlement has been restored.')
  await button('.map-controls', 'Pause')
  await control('.needs-panel button')
  await check('Mine inspection opens', "!!document.querySelector('.mine-panel')")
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
  await check('Hungry mine lists alternate meals with preferred bread first', `document.querySelector('.building-status').textContent.includes('Food deliveries are off') &&
    document.querySelectorAll('[data-meal]').length === 3 &&
    document.querySelector('[data-meal]').textContent.includes('10 descents') &&
    document.querySelector('[data-meal=meat]').textContent.includes('2 descents')`)
  await button('.mine-shift', 'Use survey sign (38, 40)')
  await check('Mine moves to a surveyed vein', "document.querySelector('.working-area').textContent.includes('tile 38, 40')")
  await control('[data-meal=bread] .smith-weight button:last-child')
  await check('Bread deliveries enabled', "document.querySelector('[data-meal=bread]').dataset.share === '1'")
  await check('Touch targets fit the phone', `(() => {
    const panel = document.querySelector('.mine-panel')
    return panel.scrollWidth <= panel.clientWidth && [...panel.querySelectorAll('button')].every(b => b.getBoundingClientRect().height >= 44 && b.getBoundingClientRect().width >= 44)
  })()`)
  await shot('meals')
  await control('[data-meal=bread] .smith-name')
  await check('Bread inventory links back to the mine', "!!document.querySelector('.stock-needs button')")
  await control('.stock-needs button')
  await button('.category-list', 'Distribution')
  await check('Distribution offers bread', "!!document.querySelector('.distribution option[value=bread]')")
  await cdp.evaluate("document.querySelector('.distribution select').focus(); true")
  await press('b', 'KeyB')
  await check('Only local mine types receive bread', "document.querySelector('.distribution select').value === 'bread' && document.querySelectorAll('[data-consumer]').length === 3 && !!document.querySelector('[data-consumer=coal-mine] .deficit')")
  await control('[data-consumer=coal-mine] button:last-child')
  await check('Inspector tracks distribution changes', "document.querySelector('[data-meal=bread]').dataset.share === '2'")
  await shot('shares')
  await button('header', 'Guide')
  await button('.preferences', 'Larger text')
  const fits = "[...document.querySelectorAll('.distribution,.mine-panel')].every(p => p.scrollWidth <= p.clientWidth)"
  await button('.preferences', 'DE')
  await check('German food and share controls fit', `document.querySelector('[data-meal=bread]').textContent.includes('10 Abstiege') && document.querySelector('.distribution .deficit').textContent.includes('Bevorzugt') && ${fits}`)
  await button('.preferences', 'FR')
  await check('French food and share controls fit', `document.querySelector('[data-meal=bread]').textContent.includes('10 descentes') && document.querySelector('.distribution .deficit').textContent.includes('Préféré') && ${fits}`)
  await button('.preferences', 'EN')
  await button('.preferences', 'Larger text')
  await button('.guide-panel', 'Back to the settlement')
  await button('.map-controls', '4x')
  await check('Three descents exhaust the new vein', "document.querySelector('.building-status')?.textContent.includes('Deposit exhausted') && document.querySelector('.mine-panel').dataset.remaining === '7'", 30000)
  await button('.map-controls', 'Pause')
  const copy = await saved()
  const amount = (x: number) => copy.state.map.resourceAmount[shaft.y * copy.state.map.width + x]
  if (amount(shaft.x) !== 6 || amount(vein.x) || copy.state.ledger[1]!.produced.coal !== 3 || copy.state.players[0]!.settings.distribution?.bread?.['coal-mine'] !== 2)
    throw new Error('Wrong deposit, share or inventory in save')
  copy.dispose()
  await open()
  await check('The exhausted vein stays selected across reload', "document.querySelector('.working-area').textContent.includes('tile 38, 40') && document.querySelector('.mine-panel').dataset.remaining === '7'")
  await button('.mine-shift', 'Return to shaft')
  await check('Return to the original working area', "document.querySelector('.working-area').textContent.includes('tile 33, 40')")
  await button('.map-controls', '4x')
  await check('Remaining meals power more descents', "Number(document.querySelector('.mine-panel')?.dataset.remaining) <= 5", 20000)
  await button('.map-controls', 'Pause')
  const finished = await saved()
  const ledger = finished.state.ledger[1]!
  if (!(ledger.produced.coal! >= 4) || ledger.consumed.bread !== 1) throw new Error('Wrong output or meal count')
  finished.dispose()
  if (cdp.errors.length) throw new Error('Unexpected browser errors ' + JSON.stringify(cdp.errors))
}
catch (error) {
  failure = String(error)
  await shot('failure').catch(() => {})
}
finally {
  await writeFile(resolve(shots, 'mine-supply.json'), JSON.stringify({ viewport, steps, sha256, failure, errors: [...cdp.errors] }, null, 2))
  await close()
  await closeSharedBrowsers()
}
if (failure) throw new Error(failure)
console.log(`Passed ${steps.length} mine supply checks.`)
