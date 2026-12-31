import type { RulesProfile, Session } from '@stacksjs/ts-game-engine/simulation'
import { closeSharedBrowsers, launch, navigate } from '@stacksjs/testing/browser'
import { mkdir, mkdtemp, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import process from 'node:process'
import { createSession, describeMap, ROMAN_ENGINEERING as rules, save } from '@stacksjs/ts-game-engine/simulation'
import { order, site } from '../fixtures/engine'
import { playUrl, signInCookie } from './session'

// The shipyard, catapult hall and marketplace each take a long game to reach, so this check starts from a saved
// settlement that already has them. Everything after that is the real mouse: each building is clicked on the
// map and each of its order buttons is clicked.
const base = process.argv[2] ?? 'http://127.0.0.1:3450/'
const url = playUrl(base)
const shots = resolve('storage/framework/runtime/shots')
await mkdir(shots, { recursive: true })
const directory = await mkdtemp(resolve(shots, 'vehicle-orders-'))
const SAVE_KEY = 'the-settlers-iii-remake:account:guest:storage:gold-checkpoint:checkpoint'

/** Grass with a sea across x = 34..42. */
function strait(profile: RulesProfile) {
  const map = describeMap(profile, { width: 96, height: 96, base: 'grass', seed: 13, features: [] })
  const water = profile.terrain.findIndex(t => t.id === 'water')
  for (let y = 0; y < 96; y++) for (let x = 34; x <= 42; x++) map.terrain[y * 96 + x] = water
  return map
}
function world(buildings: { type: string, x: number, y: number }[]): Session {
  return createSession({
    rules, seed: 5, map: strait(rules),
    players: [
      { name: 'West', civilization: 'roman', controller: 'human', start: { x: 24, y: 44 }, scenario: { buildings: [{ type: 'castle', x: 24, y: 44 }, ...buildings], settlers: [] } },
      { name: 'East', civilization: 'roman', controller: 'human', start: { x: 84, y: 20 }, scenario: { buildings: [{ type: 'castle', x: 84, y: 20 }], settlers: [] } },
    ],
    piles: [],
  })
}
function settlement(): string {
  const placed: { type: string, x: number, y: number }[] = []
  for (const [type, near] of [['shipyard', { x: 29, y: 49 }], ['catapult-hall', { x: 17, y: 49 }], ['marketplace', { x: 24, y: 52 }]] as const) placed.push({ type, ...site(world(placed), type, near) })
  const s = world(placed)
  for (const p of [...s.state.settlers.values()].filter(p => p.owner === 1 && p.soldier)) order(s, 'move-soldiers', { soldiers: [p.id], x: p.x, y: p.y })
  return JSON.stringify(save(s))
}

const text = settlement()
const sha256 = new Bun.CryptoHasher('sha256').update(text).digest('hex')
const steps: { action: string, label: string, ok: boolean }[] = []
let failure: string | null = null, capture: { sha256: string, bytes: number } | null = null
const { cdp, close } = await launch({ viewport: { width: 1280, height: 800, deviceScaleFactor: 1 } })
const check = async (label: string, expression: string, timeout = 3000) => {
  const deadline = performance.now() + timeout
  for (;;) {
    if (await cdp.evaluate<boolean>(expression)) { steps.push({ action: 'assert', label, ok: true }); return }
    if (performance.now() >= deadline) { steps.push({ action: 'assert', label, ok: false }); throw new Error(`Vehicle orders: ${label}`) }
    await Bun.sleep(25)
  }
}
const mouse = async (x: number, y: number, button: 'left' | 'right' = 'left') => {
  await cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y })
  await cdp.send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button, clickCount: 1 })
  await cdp.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button, clickCount: 1 })
}
const clickButton = async (within: string, text: string) => {
  const p = await cdp.evaluate<{ x: number, y: number } | null>(`(() => { const el=[...document.querySelectorAll(${JSON.stringify(`${within} button`)})].find(b => b.textContent.trim() === ${JSON.stringify(text)}); if (!el || el.disabled) return null; el.scrollIntoView({ block: 'center', inline: 'nearest' }); const r=el.getBoundingClientRect(); const x=r.left+r.width/2, y=r.top+r.height/2; return document.elementFromPoint(x, y) === el || el.contains(document.elementFromPoint(x, y)) ? { x, y } : null; })()`)
  if (!p) throw new Error(`Vehicle orders: no visible "${text}" button`)
  await mouse(p.x, p.y)
  steps.push({ action: 'click', label: text, ok: true })
}
/** Points on the bare map, nearest a starting point first: the map is clicked the way a player hunts for a tile. */
const mapPoints = (from: { dx: number, dy: number }, stepX: number, stepY: number) => cdp.evaluate<{ x: number, y: number }[]>(`(() => {
  const canvas=document.querySelector('.island-map'), r=canvas.getBoundingClientRect(), cx=r.left+r.width/2+${from.dx}, cy=r.top+r.height/2+${from.dy}, points=[];
  for (let y=r.top+6; y<r.bottom-6; y+=${stepY}) for (let x=r.left+6; x<r.right-6; x+=${stepX}) if (document.elementFromPoint(x, y) === canvas) points.push({ x, y });
  return points.sort((a, b) => Math.hypot(a.x-cx, a.y-cy) - Math.hypot(b.x-cx, b.y-cy));
})()`)
const status = `document.querySelector('[role=status]')?.textContent ?? ''`
type Saved = { state: { buildings: { type: string, owner: number, shipQueue?: string[], siegeQueue?: number, tradeRoute?: { orders: { good: string }[] } }[] } }
const saved = () => cdp.evaluate<string>(`JSON.parse(localStorage.getItem(${JSON.stringify(SAVE_KEY)})).current.text`).then(value => JSON.parse(value) as Saved)
/** Clicks over the map, nearest the expected place first, until the inspector names the building. */
const select = async (name: string, from: { dx: number, dy: number }) => {
  for (const p of await mapPoints(from, 26, 18)) {
    await mouse(p.x, p.y)
    await Bun.sleep(30)
    if (await cdp.evaluate<boolean>(`!!document.querySelector('.inspector')?.textContent.includes(${JSON.stringify(name)})`)) { steps.push({ action: 'click', label: `${name} on the map at ${Math.round(p.x)},${Math.round(p.y)}`, ok: true }); return }
  }
  throw new Error(`Vehicle orders: no click on the map selected the ${name}`)
}

try {
  const session = await signInCookie(base)
  await cdp.send('Network.setCookie', { name: session.name, value: session.value, url: base, httpOnly: true })
  // The game writes its own checkpoint when its page is left, so the prepared one is stored from another page
  // of the site before the game is opened.
  if (!await navigate(cdp, new URL('login', base).href)) throw new Error('Production site did not settle')
  await cdp.evaluate(`localStorage.setItem(${JSON.stringify(SAVE_KEY)}, ${JSON.stringify(JSON.stringify({ version: 2, current: { generation: 1, sha256, text } }))}); true`)
  if (!await navigate(cdp, url)) throw new Error('Restored production page did not settle')
  await check('the prepared settlement is restored', `(${status}).includes('Your settlement has been restored.') && !!document.querySelector('.new-island:not(:disabled)')`, 30000)
  await clickButton('.map-region', 'Pause')

  await select('Shipyard', { dx: 150, dy: 90 })
  await clickButton('.inspector', 'Build ferry')
  await check('Build ferry is answered', `(${status}) === 'Ferry construction ordered.'`)
  await clickButton('.inspector', 'Build cargo ship')
  await check('Build cargo ship is answered', `(${status}) === 'Cargo ship construction ordered.'`)

  await select('Catapult hall', { dx: -120, dy: 110 })
  await clickButton('.inspector', 'Build siege engine')
  await check('Build siege engine is answered', `(${status}) === 'Siege engine construction ordered.'`)

  await select('Marketplace', { dx: 40, dy: 170 })
  for (const [label, good] of [['Send planks', 'plank'], ['Send stone', 'stone'], ['Send iron', 'iron'], ['Send gold', 'gold']] as const) {
    await clickButton('.inspector', label)
    await check(`${label} arms the order and says what to click`, `(${status}) === 'Click where the marketplace\\'s donkeys should carry the ${good}.'`)
    // Any tile on the map is a destination; the marketplace's own ground is clicked.
    const [p] = await mapPoints({ dx: -200, dy: -60 }, 26, 18)
    await mouse(p!.x, p!.y)
    await check(`${label} is answered with the clicked tile`, `/^Overland ${good} trade route set to \\(\\d+, \\d+\\)\\.$/.test(${status})`)
  }

  const bytes = Buffer.from((await cdp.send<{ data: string }>('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false })).data, 'base64')
  await writeFile(resolve(directory, 'vehicle-orders.png'), bytes)
  capture = { sha256: new Bun.CryptoHasher('sha256').update(bytes).digest('hex'), bytes: bytes.length }

  // The saved settlement shows what the engine in the page did with the clicks.
  await clickButton('header', 'Save')
  await check('the orders are saved', `(${status}).includes('Settlement saved on this device.')`, 5000)
  const mine = (await saved()).state.buildings.filter(b => b.owner === 1)
  const of = (type: string) => mine.find(b => b.type === type)
  if (JSON.stringify(of('shipyard')?.shipQueue) !== '["ferry","cargo"]') throw new Error(`Vehicle orders: the shipyard's queue is ${JSON.stringify(of('shipyard')?.shipQueue)}`)
  if (of('catapult-hall')?.siegeQueue !== 1) throw new Error(`Vehicle orders: the catapult hall's queue is ${of('catapult-hall')?.siegeQueue}`)
  if (JSON.stringify(of('marketplace')?.tradeRoute?.orders.map(o => o.good)) !== '["gold"]') throw new Error(`Vehicle orders: the marketplace's route is ${JSON.stringify(of('marketplace')?.tradeRoute)}`)
  steps.push({ action: 'assert', label: 'the saved settlement holds a ferry and a cargo ship queued, one siege engine queued and the last trade route', ok: true })
  if (cdp.errors.length) throw new Error('Vehicle orders browser recorded console, request or protocol errors')
}
catch (error) {
  failure = `${String(error)}; ${JSON.stringify(await cdp.evaluate(`({ status: ${status}, inspector: document.querySelector('.inspector')?.textContent.slice(0, 200) })`).catch(() => null))}`
}
finally {
  await writeFile(resolve(shots, 'vehicle-orders.json'), `${JSON.stringify({ schemaVersion: 1, ok: failure === null, error: failure, steps, errors: [...cdp.errors] }, null, 2)}\n`)
  await writeFile(resolve(shots, 'vehicle-orders-media.json'), `${JSON.stringify({ schemaVersion: 1, captures: [capture], rasterPublication: 'withheld-pending-redistribution-evidence' }, null, 2)}\n`)
  await close()
  await closeSharedBrowsers()
}
if (failure) throw new Error(failure)
console.log('The shipyard, catapult hall and marketplace buttons each give their order when clicked.')
