import { closeSharedBrowsers, launch, navigate } from '@stacksjs/testing/browser'
import { mkdir, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { CampaignProgress } from '../../resources/game/campaigns'
import { audit, save } from '@stacksjs/ts-game-engine/simulation'
import { restoreLocalGame } from '../../resources/game/local-game'
import { createSaveCopy } from '../../resources/game/saved-games'
import { ridgeSurvey } from '../fixtures/ridge'
import { touchControls } from './touch-controls'
import { playUrl, signInCookie } from './session'

const base = Bun.argv[2] ?? 'http://127.0.0.1:3450/'
const shots = resolve('storage/framework/runtime/shots')
await mkdir(shots, { recursive: true })
const key = 'the-settlers-iii-remake:account:guest:storage:gold-checkpoint:checkpoint'
const { s, geo } = ridgeSurvey()
const text = JSON.stringify(save(s))
s.dispose()
const sha256 = Bun.SHA256.hash(text, 'hex')
const port = resolve(shots, 'Ridge survey.settlers.json')
await writeFile(port, JSON.stringify(createSaveCopy('Ridge survey', 'One geologist outside the border and one spare hammer.', text, new CampaignProgress())))
const { cdp, close } = await launch({ viewport: { width: 390, height: 844, deviceScaleFactor: 1 } })
const steps: string[] = []
const { check, message, shot, button, control, press } = touchControls(cdp, shots, 'geologist-orders', steps)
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
  await check('Review Ridge survey', "document.querySelector('.save-preview')?.textContent.includes('Ridge survey')")
  await button('.save-preview', 'Load settlement')
  await message('Settlement saved on this device.')
  const row = '[data-geologist="' + geo.id + '"]'
  const status = (mode: string) => `document.querySelector('${row}')?.dataset.status === '${mode}'`
  async function occupations() {
    await button('.main-menu', 'Settlers')
    await button('.category-list', 'Occupations')
  }
  await occupations()
  await check('An idle surveyor outside the border keeps the hammer', status('away') + ` && !document.querySelector('${row}').textContent.includes('Return to carrying')`)
  await button(row, 'Find')
  await button(row, 'Survey area')
  await button('.map-controls', 'Cancel order')
  await check('Cancelling map targeting preserves the assignment', status('away'))
  await button(row, 'Survey area')
  await control('.place-suggested')
  await check('The assigned survey area is on the explored ridge', status('moving') + ` && document.querySelector('${row}').innerText.includes('28, 28')`)
  await button('.specialists', 'Geologist')
  await press('Enter')
  await check('A second worker reserves the spare hammer', "!!document.querySelector('[data-geologist][data-status=equipping]')")
  await button('[data-status=equipping]', 'Cancel survey')
  await check('Cancelling the second worker leaves the first on duty', status('moving') + ' && document.querySelectorAll("[data-geologist]").length === 1')
  await check('Cancelling also releases the survey tool', `!document.querySelector('.specialists [aria-pressed="true"]')`)
  await button(row, 'Recall')
  await check('The geologist walks home', status('returning'))
  await check('The survey controls fit a phone', `(() => {
    const el = document.querySelector('${row}')
    return el.scrollWidth <= el.clientWidth && [...el.querySelectorAll('button')].filter(b => b.getClientRects().length).every(b => b.getBoundingClientRect().height >= 44)
  })()`)
  await shot('return')
  await button('header', 'Save')
  await message('Settlement saved on this device.')
  const midway = restoreLocalGame(await cdp.evaluate<string>(`JSON.parse(${saved}).current.text`)).session
  try {
    const person = midway.state.settlers.get(geo.id)
    if (audit(midway.context).length || person?.program?.kind !== 'survey-home' || person.tool !== 'hammer') throw new Error('Invalid recall checkpoint')
  }
  finally { midway.dispose() }
  if (!await navigate(cdp, playUrl(base))) throw new Error('Could not reload')
  await message('Your settlement has been restored.')
  await button('.map-controls', '4x')
  await occupations()
  await check('The surveyor arrives on owned ground', status('ready'), 20000)
  await button('.map-controls', 'Pause')
  await button(row, 'Return to carrying')
  await check('The geologist leaves the roster', `!document.querySelector('${row}')`)
  await button('header', 'Save')
  await message('Settlement saved on this device.')
  const final = restoreLocalGame(await cdp.evaluate<string>(`JSON.parse(${saved}).current.text`)).session
  try {
    const carrier = final.state.settlers.get(geo.id)
    if (audit(final.context).length || carrier?.profession !== 'carrier' || carrier.tool || final.state.ledger[1]!.recovered.hammer !== 1)
      throw new Error('The returning worker or recovered hammer was lost')
  }
  finally { final.dispose() }
  if (cdp.errors.length) throw new Error('Unexpected browser errors ' + JSON.stringify(cdp.errors))
}
catch (error) {
  failure = String(error) + ' ' + await cdp.evaluate<string>(`[document.querySelector('.advisor p'), document.querySelector('.survey-unit'), document.querySelector('.specialists')].map(e => e?.textContent.trim()).join(' ')`).catch(() => '')
  await shot('failure').catch(() => {})
}
finally {
  await writeFile(resolve(shots, 'geologist-orders.json'), JSON.stringify({ sha256, steps, failure, errors: [...cdp.errors] }, null, 2))
  await close()
  await closeSharedBrowsers()
}
if (failure) throw new Error(failure)
console.log(`Passed ${steps.length} geologist-orders checks.`)
