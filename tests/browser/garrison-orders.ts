import { closeSharedBrowsers, launch, navigate } from '@stacksjs/testing/browser'
import { mkdir, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { CampaignProgress } from '../../resources/game/campaigns'
import { audit, save } from '@stacksjs/ts-game-engine/simulation'
import { restoreLocalGame } from '../../resources/game/local-game'
import { createSaveCopy } from '../../resources/game/saved-games'
import { frontier } from '../fixtures/frontier'
import { touchControls } from './touch-controls'
import { playUrl, signInCookie } from './session'

const base = Bun.argv[2] ?? 'http://127.0.0.1:3450/'
const shots = resolve('storage/framework/runtime/shots')
await mkdir(shots, { recursive: true })
const key = 'the-settlers-iii-remake:account:guest:storage:gold-checkpoint:checkpoint'
const { s, tower } = frontier({ opponent: false })
const text = JSON.stringify(save(s))
s.dispose()
const sha256 = Bun.SHA256.hash(text, 'hex')
const port = resolve(shots, 'Frontier.settlers.json')
await writeFile(port, JSON.stringify(createSaveCopy('Frontier', 'Three guards in the western castle and an empty tower in the east.', text, new CampaignProgress())))
const { cdp, close } = await launch({ viewport: { width: 390, height: 844, deviceScaleFactor: 1 } })
const steps: string[] = []
const { check, message, shot, button } = touchControls(cdp, shots, 'garrison-orders', steps)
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
  await check('Review Frontier', "document.querySelector('.save-preview')?.textContent.includes('Frontier')")
  await button('.save-preview', 'Load settlement')
  await message('Settlement saved on this device.')
  async function inspectTower(count: number) {
    await button('.main-menu', 'Settlers')
    await button('.category-list', 'Military')
    const label = await cdp.evaluate<string>(`document.querySelector('[data-fort="${tower.id}"]')?.textContent.trim()`)
    if (!label?.includes(count ? 'Inside ' + count + '/3' : 'Unguarded')) throw new Error('Wrong tower count ' + label)
    await button('.fort-list', label)
    await check('Tower is selected', `document.querySelector('.guard-count')?.textContent.includes('Inside ${count}/3')`)
  }
  await inspectTower(0)
  await button('.guard-post', 'Call infantry · 0/1')
  await check('The arriving guard reserves the infantry place', `document.querySelector('[data-call=infantry]')?.disabled && !!document.querySelector('[data-duty=incoming]')`)
  await button('.guard-post', 'Cancel call')
  await check('The cancelled place is available again', `!!document.querySelector('[data-call=infantry]:enabled') && !document.querySelector('[data-duty=incoming]')`)
  await button('.guard-post', 'Call infantry · 0/1')
  await button('.guard-post', 'Call bowman · 0/2')
  await check('Two inbound and one still in the castle', `document.querySelectorAll('[data-duty=incoming]').length === 2 && document.querySelector('.fort-list').innerText.includes('1/11')`)
  await button('.guard-post', 'Call bowman · 1/2')
  await message('No spare soldiers')
  await check('Refusals are visible beside the controls', `document.querySelector('.guard-post [role=alert]')?.innerText.includes('No spare soldiers')`)
  await check('The roster fits the phone', `(() => {
    const el = document.querySelector('.guard-post')
    return el.scrollWidth <= el.clientWidth && [...el.querySelectorAll('button')].filter(b => b.getClientRects().length).every(b => b.getBoundingClientRect().height >= 44)
  })()`)
  await shot('march')
  await button('header', 'Save')
  await message('Settlement saved on this device.')
  const midway = restoreLocalGame(await cdp.evaluate<string>(`JSON.parse(${saved}).current.text`)).session
  try {
    if (audit(midway.context).length || [...midway.state.settlers.values()].filter(p => p.program?.kind === 'garrison' && p.program.ref === tower.id).length !== 2) throw new Error('Missing assignments in checkpoint')
  }
  finally { midway.dispose() }
  if (!await navigate(cdp, playUrl(base))) throw new Error('Could not reload')
  await message('Your settlement has been restored.')
  await button('.map-controls', 'Pause')
  await inspectTower(0)
  await button('.map-controls', '4x')
  await check('Both guards arrived', `document.querySelectorAll('[data-duty=inside]').length === 2 && document.querySelector('.guard-count')?.textContent.includes('2/3')`, 25000)
  await button('.map-controls', 'Pause')
  await shot('staffed')
  await button('.guard-post', 'Release')
  await check('Only the last guard remains and cannot leave', `document.querySelectorAll('[data-duty=inside]').length === 1 && !!document.querySelector('[data-duty-action=release]:disabled')`)
  if (cdp.errors.length) throw new Error('Unexpected browser errors ' + JSON.stringify(cdp.errors))
}
catch (error) {
  failure = String(error) + ' ' + await cdp.evaluate<string>(`[document.querySelector('.advisor p'), document.querySelector('.guard-post'), document.querySelector('.fort-list')].map(e => e?.textContent.trim()).join(' ')`).catch(() => '')
  await shot('failure').catch(() => {})
}
finally {
  await writeFile(resolve(shots, 'garrison-orders.json'), JSON.stringify({ sha256, steps, failure, errors: [...cdp.errors] }, null, 2))
  await close()
  await closeSharedBrowsers()
}
if (failure) throw new Error(failure)
console.log(`Passed ${steps.length} garrison-orders checks.`)
