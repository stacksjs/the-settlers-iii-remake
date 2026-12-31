import { closeSharedBrowsers, launch, navigate } from '@stacksjs/testing/browser'
import { mkdir, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { CampaignProgress } from '../../resources/game/campaigns'
import { audit, save } from '@stacksjs/ts-game-engine/simulation'
import { restoreLocalGame } from '../../resources/game/local-game'
import { createSaveCopy } from '../../resources/game/saved-games'
import { fieldHospital } from '../fixtures/field-hospital'
import { touchControls } from './touch-controls'
import { playUrl, signInCookie } from './session'

const base = Bun.argv[2] ?? 'http://127.0.0.1:3450/'
const shots = resolve('storage/framework/runtime/shots')
await mkdir(shots, { recursive: true })
const key = 'the-settlers-iii-remake:account:guest:storage:gold-checkpoint:checkpoint'
const { s, soldier, hut } = fieldHospital()
const text = JSON.stringify(save(s))
s.dispose()
const sha256 = Bun.SHA256.hash(text, 'hex')
const port = resolve(shots, 'Patrol.settlers.json')
await writeFile(port, JSON.stringify(createSaveCopy('Patrol', 'A wounded swordsman east of the healer’s hut.', text, new CampaignProgress())))
const { cdp, close } = await launch({ viewport: { width: 390, height: 844, deviceScaleFactor: 1 } })
const steps: string[] = []
const { check, message, shot, button } = touchControls(cdp, shots, 'healer-orders', steps)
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
  await check('Review Patrol', "document.querySelector('.save-preview')?.textContent.includes('Patrol')")
  await button('.save-preview', 'Load settlement')
  await message('Settlement saved on this device.')
  async function army() {
    await button('.main-menu', 'Settlers')
    await button('.category-list', 'Military')
    await check('One wounded soldier with combat damage', `document.querySelectorAll('[data-wounded]').length === 1 && document.querySelector('[data-wounded="${soldier.id}"]')?.textContent.includes('90/100 HP')`)
  }
  await army()
  await check('The hut is staffed', `document.querySelector('[data-hut="${hut.id}"]')?.dataset.status === 'ready'`)
  await button('.clinic', 'Locate')
  await button('.clinic', 'Send to healer')
  await check('The hut and the soldier agree', `document.querySelector('[data-hut]')?.textContent.includes('Patient #${soldier.id}') && document.querySelector('[data-wounded]')?.textContent.includes('Going to hut #${hut.id}')`)
  await check('The clinic fits the phone', `(() => {
    const el = document.querySelector('.clinic')
    return el.scrollWidth <= el.clientWidth && [...el.querySelectorAll('button')].filter(b => b.getClientRects().length).every(b => b.getBoundingClientRect().height >= 44)
  })()`)
  await check('The soldier name and number fit on a single line', `(() => {
    const name = document.querySelector('[data-wounded] strong')
    return name.offsetHeight < 2 * parseFloat(getComputedStyle(name).lineHeight)
  })()`)
  await shot('march')
  const label = await cdp.evaluate<string>(`document.querySelector('[data-hut]')?.textContent.trim()`)
  await button('.clinic', label)
  await check('The selected building shows the patient and radius', `document.querySelector('.clinic-detail')?.textContent.includes('Patient #${soldier.id}') && document.querySelector('.clinic-detail')?.textContent.includes('20 tiles')`)
  await button('header', 'Save')
  await message('Settlement saved on this device.')
  const midway = restoreLocalGame(await cdp.evaluate<string>(`JSON.parse(${saved}).current.text`)).session
  try {
    const patient = midway.state.settlers.get(soldier.id)?.soldier
    if (audit(midway.context).length || patient?.health !== 90 || patient.treatment !== hut.id) throw new Error('Treatment missing from checkpoint')
  }
  finally { midway.dispose() }
  if (!await navigate(cdp, playUrl(base))) throw new Error('Could not reload')
  await message('Your settlement has been restored.')
  await button('.map-controls', 'Pause')
  await army()
  await check('The reservation survived reload', `document.querySelector('[data-hut]')?.dataset.status === 'expected'`)
  await button('.map-controls', '4x')
  await check('Healed at the hut', `!document.querySelector('[data-wounded]') && document.querySelector('.clinic')?.textContent.includes('All soldiers are at full health.')`, 25000)
  await check('The healer is available again', `document.querySelector('[data-hut]')?.dataset.status === 'ready'`, 15000)
  await button('.map-controls', 'Pause')
  await shot('recovered')
  await button('header', 'Save')
  await message('Settlement saved on this device.')
  const after = restoreLocalGame(await cdp.evaluate<string>(`JSON.parse(${saved}).current.text`)).session
  try {
    const patient = after.state.settlers.get(soldier.id)
    if (audit(after.context).length || patient?.soldier?.health !== 100 || patient.soldier.treatment || patient.x > 30) throw new Error('Patient did not recover at the hut')
  }
  finally { after.dispose() }
  if (cdp.errors.length) throw new Error('Unexpected browser errors ' + JSON.stringify(cdp.errors))
}
catch (error) {
  failure = String(error) + ' ' + await cdp.evaluate<string>(`[document.querySelector('.advisor p'), document.querySelector('.clinic-detail'), document.querySelector('.clinic')].map(e => e?.textContent.trim()).join(' ')`).catch(() => '')
  await shot('failure').catch(() => {})
}
finally {
  await writeFile(resolve(shots, 'healer-orders.json'), JSON.stringify({ sha256, steps, failure, errors: [...cdp.errors] }, null, 2))
  await close()
  await closeSharedBrowsers()
}
if (failure) throw new Error(failure)
console.log(`Passed ${steps.length} healer-orders checks.`)
