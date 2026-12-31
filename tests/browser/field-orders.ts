import { closeSharedBrowsers, launch, navigate } from '@stacksjs/testing/browser'
import { mkdir, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { audit, save, type Point } from '@stacksjs/ts-game-engine/simulation'
import { restoreLocalGame } from '../../resources/game/local-game'
import { fieldOrders } from '../fixtures/field-orders'
import { playUrl, signInCookie } from './session'

const base = Bun.argv[2] ?? 'http://127.0.0.1:3450/'
const shots = resolve('storage/framework/runtime/shots')
await mkdir(shots, { recursive: true })
const key = 'the-settlers-iii-remake:account:guest:storage:gold-checkpoint:checkpoint'
const { s, swords, bow } = fieldOrders()
const text = JSON.stringify(save(s))
const sha256 = Bun.SHA256.hash(text, 'hex')
s.dispose()
const { cdp, close } = await launch({ viewport: { width: 390, height: 844, deviceScaleFactor: 1 } })
const steps: string[] = []
let failure: string | undefined
const panel = '.orders-panel'
const controls = '.map-controls'
async function check(label: string, expression: string, ms = 5000) {
  const deadline = performance.now() + ms
  while (!await cdp.evaluate<boolean>(expression)) {
    if (performance.now() > deadline) throw new Error(label)
    await Bun.sleep(60)
  }
  steps.push(label)
}
const message = (part: string) => check(part, `document.querySelector('.advisor p')?.textContent.includes(${JSON.stringify(part)})`, 12000)
async function shot(name: string) {
  const { data } = await cdp.send<{ data: string }>('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false })
  await writeFile(resolve(shots, `field-orders-${name}.png`), Buffer.from(data, 'base64'))
}
async function touch(type: string, ...points: Point[]) {
  await cdp.send('Input.dispatchTouchEvent', { type, touchPoints: points.map((p, i) => ({ ...p, id: i + 1 })) })
  await Bun.sleep(65)
}
async function tap(point: Point) {
  await touch('touchStart', point)
  await touch('touchEnd')
}
async function press(key: string, code = key) {
  const windowsVirtualKeyCode = ({ Enter: 13, Escape: 27, ArrowRight: 39 } as Record<string, number>)[key] ?? key.toUpperCase().charCodeAt(0)
  const input = key === 'Enter' ? '\r' : key.length === 1 ? key : ''
  await cdp.send('Input.dispatchKeyEvent', { type: 'keyDown', key, code, windowsVirtualKeyCode, text: input, unmodifiedText: input })
  await cdp.send('Input.dispatchKeyEvent', { type: 'keyUp', key, code, windowsVirtualKeyCode })
  await Bun.sleep(70)
}
async function button(parent: string, label: string) {
  const point = await cdp.evaluate<Point | null>(`(() => {
    const b = [...document.querySelectorAll(${JSON.stringify(parent + ' button')})].find(b => !b.disabled && [b.textContent.trim(),b.getAttribute('aria-label')].includes(${JSON.stringify(label)}))
    if (!b) return null
    b.scrollIntoView({block:'nearest',inline:'nearest',behavior:'instant'})
    const r = b.getBoundingClientRect(), x = r.left + r.width/2, y = r.top + r.height/2
    return b.contains(document.elementFromPoint(x,y)) ? {x,y} : null
  })()`)
  if (!point) throw new Error(`Cannot tap ${label} in ${parent}`)
  await tap(point)
  steps.push(label)
}
async function orders(action: string) {
  await button(controls, 'Orders')
  await button(panel, action)
}
async function inspect(kind: 'forced' | 'waypoint' | 'patrol') {
  await button('header', 'Save')
  await message('Settlement saved on this device.')
  const copy = restoreLocalGame(await cdp.evaluate<string>(`JSON.parse(localStorage.getItem(${JSON.stringify(key)})).current.text`)).session
  try {
    if (audit(copy.context).length) throw new Error('Order broke economy audit')
    const state = (id: number) => copy.state.settlers.get(id)!.soldier!
    if (state(bow).order !== -2) throw new Error('Unmarked bowman received an order')
    for (const id of swords) {
      const soldier = state(id)
      const valid = kind === 'patrol' ? soldier.patrol?.[1] === 43 * 96 + 39 && !soldier.forced
        : soldier.forced && soldier.order === 37 * 96 + 44 && (kind !== 'waypoint' || soldier.route?.[0] === 43 * 96 + 39)
      if (!valid) throw new Error(`Unexpected ${kind} state for soldier ${id} ${JSON.stringify(soldier)}`)
    }
    steps.push(`Restored ${kind} for both swordsmen without moving the bowman`)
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
  const mapCenter = () => cdp.evaluate<Point>(`(() => {
    const canvas = document.querySelector('.island-map')
    canvas.scrollIntoView({block:'center',behavior:'instant'})
    const r = canvas.getBoundingClientRect()
    return {x:r.left+r.width/2, y:r.top+r.height/2}
  })()`)
  let center = await mapCenter()
  const at = (dx: number, dy: number) => ({ x: center.x + dx, y: center.y + dy })
  await check('Touch controls fit the phone', `document.documentElement.scrollWidth <= innerWidth && [...document.querySelectorAll('.map-controls button')].every(b=>b.getBoundingClientRect().height>=44 && b.getBoundingClientRect().width>=44)`)
  await orders('Draw a box')
  await check('Cancel order is readable', `(() => { const b = document.querySelector('.cancel-orders'); return b && b.scrollHeight <= b.clientHeight && b.scrollWidth <= b.clientWidth })()`)
  await touch('touchStart', at(45, 10))
  await touch('touchMove', at(107, 57))
  await touch('touchCancel')
  await check('Cancelled drag left selection mode armed', `!!document.querySelector('.cancel-orders')`)
  await touch('touchStart', at(-60, 0), at(60, 0))
  await touch('touchMove', at(-90, 0), at(90, 0))
  await touch('touchEnd')
  await check('Pinching did not mark a soldier', `!!document.querySelector('.cancel-orders')`)
  await touch('touchStart', at(97, 26))
  await touch('touchMove', at(155, 70))
  await shot('drag')
  await touch('touchEnd')
  await message('Soldiers marked: 2')
  await button(controls, 'Orders')
  await check('Every order has a 44 pixel target', `[...document.querySelectorAll('.orders-panel button')].every(b=>b.getBoundingClientRect().height>=44 && b.getBoundingClientRect().width>=44)`)
  await shot('phone')
  await button(panel, 'Assign group')
  await button('.unit-groups', 'Group 1, 0 soldiers')
  await message('Group 1 holds 2 soldiers.')
  await orders('Add to selection')
  await tap(at(-176, 18))
  await message('Choose the opposite corner')
  await tap(at(-110, 75))
  await message('Soldiers marked: 3')
  await orders('Clear selection')
  await message('Selection cleared.')
  await orders('Group 1, 2 soldiers')
  await message('Group 1 selected.')
  await orders('Ignore enemies')
  await tap(at(132, -40.5))
  await message('Order given to 2 soldiers.')
  await inspect('forced')
  center = await mapCenter()
  await orders('Add waypoint')
  await tap(at(-12, -40.5))
  await inspect('waypoint')
  center = await mapCenter()
  await orders('Patrol')
  await tap(at(-12, -40.5))
  await inspect('patrol')
  await orders('Army roster')
  await check('Keyboard focus follows the roster', "document.activeElement?.textContent.trim() === 'Back to orders'")
  await check('Live orders are visible for both marked swordsmen', `document.querySelectorAll('[data-task=patrol] .troop-mark[aria-pressed=true]').length === 2 && document.querySelector('[data-task=patrol]')?.textContent.includes('39, 43')`)
  await check('Health and duty fit the phone', `[...document.querySelectorAll('.troop-row button')].every(b => b.scrollWidth <= b.clientWidth && b.getBoundingClientRect().height >= 44)`)
  await shot('roster')
  await button('.troop-roster', 'Select field troops')
  await check('The field includes the bowman', `document.querySelectorAll('.troop-mark[aria-pressed=true]').length === 3`)
  const bowLabel = await cdp.evaluate<string>(`document.querySelector('[data-troop="${bow}"] .troop-mark').textContent.trim()`)
  await button('.troop-row', bowLabel)
  await check('Unmark only the bowman', `document.querySelectorAll('.troop-mark[aria-pressed=true]').length === 2 && document.querySelector('[data-troop="${bow}"] .troop-mark')?.getAttribute('aria-pressed') === 'false'`)
  await button('.troop-roster', 'Back to orders')
  await check('The roster button gets focus again', "document.activeElement?.textContent.trim() === 'Army roster'")
  await button(panel, 'Move or attack')
  await button(controls, 'Cancel order')
  await message('Order cancelled.')
  await inspect('patrol')
  await orders('Clear selection')
  const focused = "document.activeElement === document.querySelector('.island-map')"
  await check('Closing Orders focuses the map', focused)
  await press('1', 'Digit1')
  await message('Group 1 selected.')
  await press('o', 'KeyO')
  await check('O opens field orders', "!!document.querySelector('.orders-panel')")
  await press('Escape')
  await check('Escape returns to the map', focused)
  await press('o', 'KeyO')
  await check('The first order has keyboard focus', "document.activeElement?.textContent.trim() === 'Draw a box'")
  await press('Enter')
  await check('Keyboard can arm selection', "!!document.querySelector('.cancel-orders')")
  await press('Enter')
  await message('Choose the opposite corner')
  await press('ArrowRight')
  await press('Escape')
  await message('Order cancelled.')
  await press('o', 'KeyO')
  await check('Keyboard cancellation retained two selected soldiers', "document.querySelector('.orders-panel strong')?.textContent.trim() === '2'")
  await press('Escape')
  await button('header', 'Guide')
  await button('.preferences', 'Reduce motion')
  await button('.preferences', 'Larger text')
  await button('.preferences', 'High contrast borders')
  const accessible = `(() => {
    const hud = document.querySelector('.hud-content')
    return !!document.querySelector('.game-shell[data-large-text=yes][data-contrast=high]')
      && parseFloat(getComputedStyle(document.querySelector('.advisor p')).fontSize) >= 15
      && getComputedStyle(hud).backgroundColor === 'rgb(9, 25, 19)'
      && hud.scrollWidth <= hud.clientWidth
  })()`
  await check('Larger text and contrast apply without sideways scrolling', accessible)
  await shot('guide')
  for (const [lang, title, back, exit] of [
    ['DE', 'Befehle', 'Zurück zur Siedlung', 'Zur Karte'],
    ['FR', 'Ordres', 'Retour à la colonie', 'Retour à la carte'],
  ] as const) {
    if (lang === 'FR') await button('header', 'Hilfe')
    await button('.preferences', lang)
    await button('.guide-panel', back)
    await button(controls, title)
    await check(`${lang} uses the larger text option`, "parseFloat(getComputedStyle(document.querySelector('.orders-panel button')).fontSize) >= 15")
    await check(`${lang} orders fit the phone`, `(() => {
      const p = document.querySelector('.orders-panel')
      return p && p.scrollWidth <= p.clientWidth && p.getBoundingClientRect().right <= innerWidth
        && [...p.querySelectorAll('button')].every(b => b.scrollWidth <= b.clientWidth && b.scrollHeight <= b.clientHeight)
    })()`)
    await shot(lang)
    await button(panel, exit)
  }
  await cdp.send('Page.reload')
  await check('Reload keeps French, large text and high contrast', `document.querySelector('.game-shell[lang=fr]') && ${accessible}`, 18000)
  await check('Reloaded settlement is ready', `!!document.querySelector('.map-controls .open-orders:not(:disabled)')`, 18000)
  await button('header', 'Guide')
  await check('Reduced motion stays on after reloading', `[...document.querySelectorAll('.preferences [aria-pressed=true]')].some(b=>b.textContent.includes('Réduire les animations'))`)
  await button('.guide-panel', 'Retour à la colonie')
  await check('Guide closed before opening orders', `!document.querySelector('.guide-panel')`)
  await button(controls, 'Ordres')
  await check('Restoring clears the marks and keeps the saved group', `document.querySelector('.orders-panel strong')?.textContent.trim() === '0' && document.querySelectorAll('.unit-groups button:disabled').length === 8 && document.querySelector('.unit-groups button')?.getAttribute('aria-label') === 'Groupe 1, 2 soldats'`)
  await button('.unit-groups', 'Groupe 1, 2 soldats')
  await button(controls, 'Ordres')
  await button(panel, 'Liste des soldats')
  await check('The two restored soldiers remain selected in French', `document.querySelectorAll('.troop-mark[aria-pressed=true]').length === 2 && [...document.querySelectorAll('.troop-roster button')].every(b => b.scrollWidth <= b.clientWidth)`)
  await check('Patrols still run after resuming instead of returning to the garrison', `document.querySelectorAll('[data-task=patrol] .troop-mark[aria-pressed=true]').length === 2`)
  await shot('roster-restored')
  await button('.troop-roster', 'Retour aux ordres')
  await button(panel, 'Retour à la carte')
  await cdp.send('Emulation.setDeviceMetricsOverride', { width: 812, height: 375, mobile: true, deviceScaleFactor: 1 })
  await check('Landscape primary and secondary tabs stay at least 44 pixels', `(() => {
    const tabs = [...document.querySelectorAll('.main-menu button,.category-list button')]
    return tabs.length >= 5 && tabs.every(b=>b.getBoundingClientRect().width >= 44 && b.getBoundingClientRect().height >= 44)
  })()`)
  await button('.main-menu', 'Marchandises')
  await button('.category-list', 'Transport')
  await check('The landscape player can see the map beside the transport controls', `(() => {
    const region = document.querySelector('.island-map').getBoundingClientRect()
    const panel = document.querySelector('.hud-content')
    const trade = document.querySelector('.trade-button')?.getBoundingClientRect()
    return trade && trade.bottom <= innerHeight && trade.top >= panel.getBoundingClientRect().top
      && region.top <= 1 && region.bottom >= innerHeight - 1
      && region.left >= panel.getBoundingClientRect().right && panel.scrollWidth <= panel.clientWidth
      && document.documentElement.scrollWidth <= innerWidth
  })()`)
  await shot('landscape')
  await button('.control-center', 'Routes commerciales')
  await check('The dialog is above the sidebar', `(() => {
    const panel = document.querySelector('.trade-panel')
    if (!panel) return false
    const r = panel.getBoundingClientRect()
    return panel.contains(document.elementFromPoint(r.left + 20, r.top + 20))
  })()`)
  await shot('landscape-dialog')
  await button('.trade-panel', 'Retour à la carte')
  await check('Returning from trade focuses the landscape map', focused)
  await check('The map fills the landscape viewport again', `(() => {
    const r = document.querySelector('.island-map').getBoundingClientRect()
    return Math.abs(r.top) <= 1 && Math.abs(r.bottom - innerHeight) <= 1
  })()`)
  if (cdp.errors.length) throw new Error('Browser errors in field orders')
}
catch (error) {
  failure = String(error)
  await shot('failure').catch(() => {})
}
finally {
  await writeFile(resolve(shots, 'field-orders.json'), JSON.stringify({ sha256, steps, failure, errors: [...cdp.errors] }, null, 2))
  await close()
  await closeSharedBrowsers()
}
if (failure) throw new Error(failure)
console.log(`Passed ${steps.length} field order checks.`)
