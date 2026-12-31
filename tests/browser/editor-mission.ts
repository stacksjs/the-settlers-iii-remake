import { closeSharedBrowsers, launch, navigate } from '@stacksjs/testing/browser'
import { mkdir, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import type { Point } from '@stacksjs/ts-game-engine/simulation'
import { signInCookie } from './session'

const base = Bun.argv[2] ?? 'http://127.0.0.1:3450/'
const shots = resolve('storage/framework/runtime/shots')
await mkdir(shots, { recursive: true })
let sha256 = '', productionSha256 = ''
const { cdp, close } = await launch({ viewport: { width: 390, height: 844, deviceScaleFactor: 1 } })
const steps: string[] = []
let failure: string | undefined
async function check(label: string, expression: string, ms = 5000) {
  const deadline = performance.now() + ms
  while (!await cdp.evaluate<boolean>(expression)) {
    if (performance.now() > deadline) throw new Error(label)
    await Bun.sleep(60)
  }
  steps.push(label)
}
async function shot(name: string) {
  const { data } = await cdp.send<{ data: string }>('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false })
  await writeFile(resolve(shots, `editor-mission-${name}.png`), Buffer.from(data, 'base64'))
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
    b.scrollIntoView({block:'center',inline:'nearest',behavior:'instant'})
    const r = b.getBoundingClientRect(), x = r.left + r.width/2, y = r.top + r.height/2
    return b.contains(document.elementFromPoint(x,y)) ? {x,y} : null
  })()`)
  if (!point) throw new Error(`Cannot tap ${label} in ${parent}`)
  await tap(point)
  steps.push(label)
}

async function set(selector: string, value: string) {
  const actual = await cdp.evaluate<string>(`(() => {
    const el = document.querySelector(${JSON.stringify(selector)})
    if (!el) return 'missing'
    el.value = ${JSON.stringify(value)}
    el.dispatchEvent(new Event('input',{ bubbles:true }))
    el.dispatchEvent(new Event('change',{ bubbles:true }))
    return el.value
  })()`)
  if (actual !== value) throw new Error(`${selector} expected ${value}, got ${actual}`)
  await Bun.sleep(90)
  steps.push(selector + ' = ' + value)
}
async function paint(x: number, y: number) {
  const center = await cdp.evaluate<Point>(`(() => {
    const canvas = document.querySelector('canvas')
    canvas.scrollIntoView({block:'center',behavior:'instant'})
    const r = canvas.getBoundingClientRect()
    return {x:r.left+r.width*(${x}+0.5)/48, y:r.top+r.height*(${y}+0.5)/48}
  })()`)
  await tap(center)
}
const status = (msg: string) => check(msg, `document.querySelector('[role=status]').textContent.includes(${JSON.stringify(msg)})`)
const tab = (name: string) => button('.tabs', name)
const tools = (name: string) => button('.tools', name)
const editorUrl = new URL('editor', base).href
try {
  const cookie = await signInCookie(base)
  await cdp.send('Network.setCookie', { ...cookie, url: base, httpOnly: true })
  await cdp.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, mobile: true, deviceScaleFactor: 1 })
  await cdp.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 3 })
  if (!await navigate(cdp, editorUrl)) throw new Error('Editor did not open')
  await check('Editor ready', "document.querySelectorAll('.tabs button').length === 4", 20000)
  await shot('phone')
  await check('Phone fits', 'document.documentElement.scrollWidth <= innerWidth')
  await tab('Files')
  await set('#template', 'riverlands')
  await set('#seats', '4')
  await tools('Create map')
  await tools('Replace map and clear history')
  await status('New map ready')
  await tab('Players')
  await tools('P4')
  await check('Fourth seat is Amazon', "document.querySelector('#race').value === 'amazon'")
  await set('#race', 'asian')
  await set('#team', '1')
  await set('#stock', '28')
  await button('.workshop', 'Check opening')
  await status('Opening and save verified')
  await check('Players panel fits phone', 'document.documentElement.scrollWidth <= innerWidth')
  await shot('players')
  await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 920, mobile: false, deviceScaleFactor: 1 })
  await tab('Files')
  await tools('Export JSON')
  await check('Generated map retains four players and supply changes', `(() => {
    const d = JSON.parse(document.querySelector('#scenario-json').value)
    const p = d.players[3]
    return d.name === 'Riverlands 41' && d.deposits.length && p.civilization === 'asian' && p.team === 1 && p.goods.plank === 28
  })()`)
  await shot('generated')
  await set('#template', 'blank')
  await tools('Create map')
  await tools('Replace map and clear history')
  await set('#scenario-name', 'Forest watch')
  await tab('Land')
  await check('Terrain choices available', "document.querySelectorAll('.terrain button').length === 9")
  await cdp.evaluate("document.querySelector('canvas').focus()")
  await press('ArrowRight')
  await check('Keyboard cursor', "document.querySelector('#col').value === '25'")
  await press('Enter')
  await status('Applied terrain at (25, 24)')
  await tools('Undo')
  await tools('Place')
  await paint(28, 14)
  await status('Applied object at (28, 14)')
  await tab('Players')
  await check('Site selection', "document.querySelector('#site').value === 'woodcutter'")
  await tools('Place')
  await paint(22, 12)
  await status('Applied site at (22, 12)')
  await tab('Goals')
  await tools('Add goal')
  await set('#goal-kind', 'goods')
  await tools('Add goal')
  await set('#deadline', '3')
  await tools('Undo')
  await check('Time limit removed', "document.querySelector('#deadline').value === '0'")
  await tools('Redo')
  await check('Two objectives and time limit', "document.querySelectorAll('.goal').length === 2 && document.querySelector('#deadline').value === '3'")
  await shot('objectives')
  await tab('Files')
  await tools('Export JSON')
  const raw = await cdp.evaluate<string>("document.querySelector('#scenario-json').value")
  sha256 = Bun.SHA256.hash(raw, 'hex')
  await set('#scenario-name', 'Other')
  await tools('Import JSON')
  await status('Imported "Forest watch"')
  await tools('Export JSON')
  await check('Export and import match', `document.querySelector('#scenario-json').value === ${JSON.stringify(raw)}`)
  await button('.workshop', 'Review in Play')
  await check('Review in Play', "document.querySelector('#custom-json')?.value.includes('Forest watch')", 30000)
  await check('Mission briefing lists goals and deadline', "document.querySelector('#custom-json').closest('.restart-panel').innerText.includes('Stock log × 1 · 3 min limit')")
  await button('.restart-panel', 'Play Custom Scenario')
  await check('Live goal and timer', "document.querySelector('.goal-progress')?.textContent.includes('0 / 1 · Time left')", 10000)
  await button('.map-controls', '4x')
  await shot('game')
  await check('Built the site and gathered a log', "document.querySelector('#mission-over')?.dataset.outcome === 'won'", 70000)
  await shot('won')
  if (!await navigate(cdp, editorUrl)) throw new Error('Cannot return to editor')
  await check('Editor reopened', "document.querySelectorAll('.tabs button').length === 4", 20000)
  await tab('Files')
  await tools('Reopen last review')
  await status('Imported "Forest watch"')
  await check('Starter mission is offered', "document.querySelector('#template').value === 'forest-watch'")
  await tools('Create map')
  await tools('Replace map and clear history')
  await tools('Export JSON')
  await check('Starter mission matches hand-built map', `document.querySelector('#scenario-json').value === ${JSON.stringify(raw)}`)
  // The four opening logs meet the stock target as soon as the mission
  // starts. A production target still needs a woodcutter to fell the tree.
  await tab('Players')
  await set('#good', 'log')
  await set('#stock', '4')
  await tab('Goals')
  await set('#goal-kind', 'produce')
  await set('#goal-good', 'log')
  await tools('Add goal')
  await check('Produce and stock are distinct objectives', "document.querySelectorAll('.goal').length === 3 && document.querySelector('.tools').textContent.includes('Produce log × 1')")
  await tab('Files')
  await tools('Export JSON')
  productionSha256 = Bun.SHA256.hash(await cdp.evaluate<string>("document.querySelector('#scenario-json').value"), 'hex')
  await button('.workshop', 'Review in Play')
  await check('Production in briefing', "document.querySelector('#custom-json')?.closest('.restart-panel').innerText.includes('Produce log × 1')", 30000)
  await button('.restart-panel', 'Play Custom Scenario')
  await check('The four opening logs are present', "document.querySelector('.stocks [data-good=log] strong')?.textContent === '4'", 10000)
  await button('.map-controls', 'Pause')
  await button('.stocks', 'log · 4')
  await check('The production meter excludes opening stock', `(() => {
    const meter = document.querySelector('.stock-goal meter[aria-label="Mission production · 0 / 1"]')
    return meter?.value === 0 && meter.max === 1 && document.querySelector('.inventory-detail [data-stock=total]').textContent === '4'
      && document.querySelector('.inventory-detail').textContent.includes('Starting supplies and imports are excluded')
  })()`)
  await shot('production')
  await button('.map-controls', '4x')
  await check('A new log completes the production goal', "document.querySelector('#mission-over')?.dataset.outcome === 'won' && document.querySelector('.stocks [data-good=log] strong')?.textContent === '5'", 70000)
  if (cdp.errors.length) throw new Error('Browser errors in scenario editor')
}
catch (error) {
  failure = String(error)
  await shot('failure').catch(() => {})
}
finally {
  await writeFile(resolve(shots, 'editor-mission.json'), JSON.stringify({ sha256, productionSha256, steps, failure, errors: [...cdp.errors] }, null, 2))
  await close()
  await closeSharedBrowsers()
}
if (failure) throw new Error(failure)
console.log(`Passed ${steps.length} editor mission checks.`)
