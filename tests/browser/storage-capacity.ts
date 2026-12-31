import { closeSharedBrowsers, launch, navigate } from '@stacksjs/testing/browser'
import { mkdir, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { audit, createSession, describeMap, GOLD_ENGINEERING, save } from '@stacksjs/ts-game-engine/simulation'
import { restoreLocalGame } from '../../resources/game/local-game'
import { order } from '../fixtures/engine'
import { playUrl, signInCookie } from './session'
import { touchControls } from './touch-controls'

const base = Bun.argv[2] ?? 'http://127.0.0.1:3450/'
const shots = resolve('storage/framework/runtime/shots')
await mkdir(shots, { recursive: true })
const rules = GOLD_ENGINEERING
const start = { x: 40, y: 40 }
const goods = ['log', 'fish', 'bread', 'stone', 'coal', 'grain']
const s = createSession({
  rules, seed: 42, map: describeMap(rules, { width: 96, height: 96, base: 'grass', features: [] }),
  players: [{ name: 'Two stores', civilization: 'roman', start, scenario: {
    buildings: [{ type: 'castle', ...start }, { type: 'storage', x: 28, y: 35 }],
    settlers: Array.from({ length: 8 }, (_, i) => ({ profession: 'carrier', x: 38 + i, y: 47 })),
  } }],
  piles: [...goods, 'plank'].map((good, i) => ({ x: 38 + i, y: 49, good, amount: good === 'plank' ? 2 : 1 })),
})
const area = [...s.state.buildings.values()].find(b => b.type === 'storage')!.id
order(s, 'suspend', { building: area, suspended: true })
order(s, 'settings', { settings: { stored: goods } })
s.advance(500)
const text = JSON.stringify(save(s))
s.dispose()
const sha256 = Bun.SHA256.hash(text, 'hex')
const key = 'the-settlers-iii-remake:account:guest:storage:gold-checkpoint:checkpoint'
const checkpoint = JSON.stringify({ version: 2, current: { generation: 1, sha256, text } })
const viewport = { width: 390, height: 844, deviceScaleFactor: 1 }
const { cdp, close } = await launch({ viewport })
const steps: string[] = []
const { check, message, shot, button, control } = touchControls(cdp, shots, 'storage-capacity', steps)
let failure: string | undefined
const open = async () => {
  if (!await navigate(cdp, playUrl(base))) throw new Error('Play did not open')
  await message('Your settlement has been restored.')
  await button('.map-controls', 'Pause')
  await button('.stocks', 'plank · 2')
}
try {
  await cdp.send('Network.setCookie', { ...await signInCookie(base), url: base, httpOnly: true })
  await cdp.send('Emulation.setDeviceMetricsOverride', { ...viewport, mobile: true })
  await cdp.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 3 })
  if (!await navigate(cdp, new URL('login', base).href)) throw new Error('Login did not open')
  await cdp.evaluate(`localStorage.setItem('${key}', ${JSON.stringify(checkpoint)}); true`)
  await open()
  await check('Six different goods block new piles at the castle', "document.querySelector('[data-store][data-space=\"0\"]')?.textContent.includes('6/6')")
  await check('The other storage area has space and shows how to resume', "document.querySelector('.storage-space .menu-note')?.textContent.includes('Resume deliveries') && document.querySelector('[data-space=\"48\"]')?.textContent.includes('Deliveries paused')")
  await control('.storage-policy')
  await check('Storage requested', "document.querySelector('.storage-policy')?.getAttribute('aria-pressed') === 'true'")
  await message('Storage requested for plank. Resume deliveries')
  await shot('waiting')
  const fits = `(() => {
    const panel = document.querySelector('.storage-space')
    return panel.scrollWidth <= panel.clientWidth && [...panel.querySelectorAll('button')].every(b => b.getBoundingClientRect().height >= 44 && b.getBoundingClientRect().width >= 44)
  })()`
  await button('header', 'Guide')
  await button('.preferences', 'Larger text')
  await button('.preferences', 'DE')
  await check('German storage names fit', `document.querySelector('.storage-space h3').textContent.includes('Lagerplatz') && ${fits}`)
  await button('.preferences', 'FR')
  await check('French storage names fit', `document.querySelector('.storage-space h3').textContent.includes('Espace de stockage') && ${fits}`)
  await button('.preferences', 'EN')
  await button('.preferences', 'Larger text')
  await button('.guide-panel', 'Back to the settlement')
  await control('[data-store="' + area + '"]')
  await check('The inspector has focus and has six free piles', "document.activeElement?.classList.contains('inspector') && document.querySelector('.storage-detail')?.textContent.includes('0/6')")
  await button('.inspector', 'Resume deliveries')
  await message('Deliveries resumed.')
  await check('Accepting goods clears the warning', "!document.querySelector('.storage-space .menu-note') && document.querySelector('.inspector .toggle-work')?.textContent.trim() === 'Pause deliveries'")
  await button('.map-controls', '4x')
  const delivered = `document.querySelector('[data-store="${area}"][data-space="46"]')?.textContent.includes('In storage 2') && !document.querySelector('[data-place=ground]')`
  await check('Both planks arrive at the reopened storage area', delivered, 15000)
  await button('.map-controls', 'Pause')
  await button('.inspector', 'Pause deliveries')
  await control('.storage-policy')
  await message('No new storage trips for plank.')
  await check('Stopping storage keeps delivered goods', `document.querySelector('.storage-policy')?.getAttribute('aria-pressed') === 'false' && ${delivered}`)
  await button('header', 'Save')
  await message('Settlement saved on this device.')
  const copy = restoreLocalGame(await cdp.evaluate<string>(`JSON.parse(localStorage.getItem('${key}')).current.text`)).session
  const piles = [...copy.state.stacks.values()].filter(p => p.role === 'storage')
  if (piles.length !== 7 || !piles.some(p => p.building === area && p.good === 'plank' && p.amount === 2)
    || !copy.state.buildings.get(area)?.suspended || copy.state.players[0]!.settings.stored.includes('plank') || audit(copy.context).length)
    throw new Error('Saved storage does not match the inventory')
  copy.dispose()
  await open()
  await check('Piles and the delivery pause survive reload', `${delivered} && document.querySelector('[data-store="${area}"]').textContent.includes('Deliveries paused')`)
  await control('[data-store="' + area + '"]')
  await shot('restored')
  if (cdp.errors.length) throw new Error('Unexpected browser errors ' + JSON.stringify(cdp.errors))
}
catch (error) {
  failure = String(error)
  await shot('failure').catch(() => {})
}
finally {
  await writeFile(resolve(shots, 'storage-capacity.json'), JSON.stringify({ viewport, steps, sha256, failure, errors: [...cdp.errors] }, null, 2))
  await close()
  await closeSharedBrowsers()
}
if (failure) throw new Error(failure)
console.log(`Passed ${steps.length} storage checks.`)
