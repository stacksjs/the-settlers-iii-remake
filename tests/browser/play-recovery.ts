import { closeSharedBrowsers, launch, navigate } from '@stacksjs/testing/browser'
import { mkdir, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { audit, save } from '@stacksjs/ts-game-engine/simulation'
import { restoreLocalGame } from '../../resources/game/local-game'
import { borderPost } from '../fixtures/thieves'
import { touchControls } from './touch-controls'
import { playUrl, signInCookie } from './session'

const base = Bun.argv[2] ?? 'http://127.0.0.1:3450/'
const shots = resolve('storage/framework/runtime/shots')
await mkdir(shots, { recursive: true })
const key = 'the-settlers-iii-remake:account:guest:storage:gold-checkpoint:checkpoint'
const s = borderPost()
const text = JSON.stringify(save(s))
s.dispose()
const sha256 = Bun.SHA256.hash(text, 'hex')
const checkpoint = JSON.stringify({ version: 2, current: { generation: 1, sha256, text } })
const { cdp, close } = await launch({ viewport: { width: 390, height: 844, deviceScaleFactor: 1 } })
const steps: string[] = []
const { check, message, shot, press, button } = touchControls(cdp, shots, 'play-recovery', steps)
const requests = { index: 0, atlas: 0 }
let failure: string | undefined

try {
  const cookie = await signInCookie(base)
  await cdp.send('Network.setCookie', { ...cookie, url: base, httpOnly: true })
  await cdp.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, mobile: true, deviceScaleFactor: 1 })
  await cdp.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 3 })
  await cdp.send('Network.setCacheDisabled', { cacheDisabled: true })
  await cdp.send('Network.setBypassServiceWorker', { bypass: true })
  if (!await navigate(cdp, new URL('login', base).href)) throw new Error('Login did not open')
  const saved = `localStorage.getItem(${JSON.stringify(key)})`
  await cdp.evaluate(`localStorage.setItem(${JSON.stringify(key)}, ${JSON.stringify(checkpoint)}); true`)
  const stop = await cdp.intercept(['atlas-index.packed.json', 'sprites.*.webp'].map(file =>
    ({ urlPattern: '*/images/atlas/' + file, requestStage: 'Request' as const })), async request => {
    const asset = request.request.url.endsWith('.webp') ? 'atlas' : 'index'
    const fail = ++requests[asset] === 1
    await cdp.send(fail ? 'Fetch.failRequest' : 'Fetch.continueRequest', {
      requestId: request.requestId, ...(fail ? { errorReason: 'InternetDisconnected' } : {}),
    })
  })
  try {
    if (!await navigate(cdp, playUrl(base))) throw new Error('Play did not open')
    for (const asset of ['index', 'atlas'] as const) {
      await check(asset + ' failure offers a retry', "!!document.querySelector('#play-retry:enabled')", 12000)
      await check(asset + ' failure keeps construction and save disabled', "document.querySelector('.building-choice')?.disabled && document.querySelector('header button')?.disabled")
      if (await cdp.evaluate(saved) !== checkpoint) throw new Error('A failed launch modified the checkpoint')
      if (requests[asset] !== 1) throw new Error('Unexpected requests for ' + asset)
      await check('Retry is in view and large enough for touch', `(() => {
        const box = document.querySelector('#play-retry').getBoundingClientRect()
        return box.height >= 44 && box.top >= 0 && box.bottom <= innerHeight && box.left >= 0 && box.right <= innerWidth
      })()`)
      if (asset === 'index') {
        await shot('failed')
        await button('.boot-problem', 'Try again')
      }
      else {
        await check('Retry has keyboard focus', "document.activeElement?.id === 'play-retry'")
        await press('Enter')
      }
    }
    await message('Your settlement has been restored.')
    await check('The map takes focus after recovery', "document.activeElement?.classList.contains('island-map')")
    if (requests.index !== 3 || requests.atlas !== 2) throw new Error('Duplicate launch or unexpected asset requests')
  }
  finally {
    await stop()
    await cdp.send('Network.setBypassServiceWorker', { bypass: false })
  }
  await button('.map-controls', 'Pause')
  await button('.main-menu', 'Settlers')
  await button('.category-list', 'Occupations')
  await button('.specialists', 'Thief')
  await check('Only one order after two retries', "document.querySelectorAll('.thief-unit').length === 1")
  await button('header', 'Save')
  await message('Settlement saved on this device.')
  const copy = restoreLocalGame(await cdp.evaluate<string>(`JSON.parse(${saved}).current.text`)).session
  try {
    if (copy.view(1).population !== 12 || copy.view(1).professions.thief !== 1 || copy.view(2).goods.plank !== 6 || audit(copy.context).length) throw new Error('Incorrect restored world')
    steps.push('The recovered save contains the same two settlements and one new thief')
  }
  finally { copy.dispose() }
  const expected = ['Network: net::ERR_INTERNET_DISCONNECTED', 'Failed to load resource: net::ERR_INTERNET_DISCONNECTED']
  if (cdp.errors.length !== 4 || !expected.every(error => cdp.errors.filter(e => e === error).length === 2))
    throw new Error('Unexpected browser errors ' + JSON.stringify(cdp.errors))
}
catch (error) {
  failure = String(error)
  await shot('failure').catch(() => {})
}
finally {
  await writeFile(resolve(shots, 'play-recovery.json'), JSON.stringify({ sha256, steps, requests, failure, errors: [...cdp.errors] }, null, 2))
  await close()
  await closeSharedBrowsers()
}
if (failure) throw new Error(failure)
console.log(`Passed ${steps.length} signed-in recovery checks.`)
