import type { RulesProfile, Session } from '@stacksjs/ts-game-engine/simulation'
import { closeSharedBrowsers, launch, navigate } from '@stacksjs/testing/browser'
import { mkdir, mkdtemp, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import process from 'node:process'
import { createSession, describeMap, ROMAN_ENGINEERING as rules, save } from '@stacksjs/ts-game-engine/simulation'
import { tileOf } from '@stacksjs/ts-game-engine/simulation/context'
import { order, site, until } from '../fixtures/engine'
import { playUrl, signInCookie } from './session'

// A landing dock, a free cargo ship and a claimed far shore take a long game to reach, so this check starts from
// a settlement that already has them, saved the way the page saves. Everything after that is the real mouse:
// the dock is clicked on the map, a landing button is clicked, and the shore is clicked.
const base = process.argv[2] ?? 'http://127.0.0.1:3450/'
const url = playUrl(base)
const shots = resolve('storage/framework/runtime/shots')
await mkdir(shots, { recursive: true })
const directory = await mkdtemp(resolve(shots, 'shore-landing-'))
const SAVE_KEY = 'the-settlers-iii-remake:account:guest:storage:gold-checkpoint:checkpoint'
const shore = { x: 45, y: 45 }

/** Grass with a sea across x = 34..42. */
function strait(profile: RulesProfile) {
  const map = describeMap(profile, { width: 96, height: 96, base: 'grass', seed: 13, features: [] })
  const water = profile.terrain.findIndex(t => t.id === 'water')
  for (let y = 0; y < 96; y++) for (let x = 34; x <= 42; x++) map.terrain[y * 96 + x] = water
  return map
}
function world(buildings: { type: string, x: number, y: number }[], piles: { good: string, amount: number, x: number, y: number }[]): Session {
  return createSession({
    rules, seed: 5, map: strait(rules),
    players: [
      { name: 'West', civilization: 'roman', controller: 'human', start: { x: 24, y: 44 }, scenario: { buildings: [{ type: 'castle', x: 24, y: 44 }, ...buildings], settlers: [{ profession: 'pioneer', x: shore.x + 1, y: shore.y - 1 }, { profession: 'pioneer', x: shore.x + 1, y: shore.y + 1 }] } },
      { name: 'East', civilization: 'roman', controller: 'human', start: { x: 84, y: 20 }, scenario: { buildings: [{ type: 'castle', x: 84, y: 20 }], settlers: [] } },
    ],
    piles,
  })
}
function settlement(): { text: string, dock: { x: number, y: number }, ship: number } {
  const at = site(world([], []), 'harbor', { x: 29, y: 48 })
  const s = world([{ type: 'harbor', ...at }], [{ good: 'plank', amount: 4, x: at.x - 3, y: at.y + 3 }, { good: 'stone', amount: 4, x: at.x - 3, y: at.y + 4 }])
  const ship = { id: s.state.nextId++, x: 36, y: at.y, dir: 3 as const, next: -1, path: [], step: 0, stepTicks: 0, owner: 1, kind: 'cargo' as const, health: 200, order: -1, passengers: [], cargo: [] }
  ;(s.state.ships ??= []).push(ship)
  // The soldiers stay where they stand, and the pioneers claim the far shore.
  for (const p of [...s.state.settlers.values()].filter(p => p.owner === 1 && p.soldier)) order(s, 'move-soldiers', { soldiers: [p.id], x: p.x, y: p.y })
  order(s, 'specialists', { profession: 'pioneer', x: shore.x + 1, y: shore.y, count: 2 })
  until(s, () => [-1, 0, 1].every(dy => s.state.map.owner[tileOf(s.context, { x: shore.x, y: shore.y + dy })] === 1), 6000, false)
  return { text: JSON.stringify(save(s)), dock: at, ship: ship.id }
}

const start = settlement()
const sha256 = new Bun.CryptoHasher('sha256').update(start.text).digest('hex')
const steps: { action: string, label: string, ok: boolean }[] = []
let failure: string | null = null, capture: { sha256: string, bytes: number } | null = null
const { cdp, close } = await launch({ viewport: { width: 1280, height: 800, deviceScaleFactor: 1 } })
const check = async (label: string, expression: string, timeout = 3000) => {
  const deadline = performance.now() + timeout
  for (;;) {
    if (await cdp.evaluate<boolean>(expression)) { steps.push({ action: 'assert', label, ok: true }); return }
    if (performance.now() >= deadline) { steps.push({ action: 'assert', label, ok: false }); throw new Error(`Shore landing: ${label}`) }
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
  if (!p) throw new Error(`Shore landing: no visible "${text}" button`)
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
const saved = () => cdp.evaluate<string>(`JSON.parse(localStorage.getItem(${JSON.stringify(SAVE_KEY)})).current.text`).then(text => JSON.parse(text) as { state: { ships?: { id: number, route?: { toTile?: number, orders: unknown[] }, cargo: unknown[] }[] } })

try {
  const session = await signInCookie(base)
  await cdp.send('Network.setCookie', { name: session.name, value: session.value, url: base, httpOnly: true })
  // The game writes its own checkpoint when its page is left, so the prepared one is stored from another page
  // of the site before the game is opened.
  if (!await navigate(cdp, new URL('login', base).href)) throw new Error('Production site did not settle')
  await cdp.evaluate(`localStorage.setItem(${JSON.stringify(SAVE_KEY)}, ${JSON.stringify(JSON.stringify({ version: 2, current: { generation: 1, sha256, text: start.text } }))}); true`)
  if (!await navigate(cdp, url)) throw new Error('Restored production page did not settle')
  await check('the prepared settlement is restored', `(${status}).includes('Your settlement has been restored.') && !!document.querySelector('.new-island:not(:disabled)')`, 30000)
  await clickButton('.map-region', 'Pause')

  // The dock stands south-east of the castle the map opens on.
  let found = false
  for (const p of await mapPoints({ dx: 160, dy: 90 }, 26, 18)) {
    await mouse(p.x, p.y)
    await Bun.sleep(30)
    if (await cdp.evaluate<boolean>(`!!document.querySelector('.inspector')?.textContent.includes('Landing dock')`)) { found = true; steps.push({ action: 'click', label: `landing dock on the map at ${Math.round(p.x)},${Math.round(p.y)}`, ok: true }); break }
  }
  if (!found) throw new Error('Shore landing: no click on the map selected the landing dock')
  await check('a selected landing dock offers the three landings', `['Land planks and stone', 'Land planks', 'Land stone'].every(text => [...document.querySelectorAll('.inspector button')].some(b => b.textContent.trim() === text))`)

  const pressed = (text: string) => `[...document.querySelectorAll('.inspector button')].find(b => b.textContent.trim() === ${JSON.stringify(text)})?.getAttribute('aria-pressed')`
  await clickButton('.inspector', 'Land planks')
  await check('Land planks is pressed and explains the next click', `${pressed('Land planks')} === 'true' && (${status}).includes('Click open land of your own beside the water.')`)
  await clickButton('.inspector', 'Land stone')
  await check('Land stone replaces it', `${pressed('Land stone')} === 'true' && ${pressed('Land planks')} === 'false'`)
  await clickButton('.inspector', 'Land planks and stone')
  await check('Land planks and stone replaces it', `${pressed('Land planks and stone')} === 'true' && ${pressed('Land stone')} === 'false'`)

  // Clicks on water and on the home side are refused and keep the order armed; the first click on the claimed
  // far shore is accepted and names the ship and the place.
  let refused = 0, landed = ''
  for (const p of await mapPoints({ dx: 420, dy: 20 }, 22, 14)) {
    await mouse(p.x, p.y)
    await Bun.sleep(30)
    const text = await cdp.evaluate<string>(status)
    if (/^Cargo ship #\d+ will land 8 plank and 8 stone near \(\d+, \d+\)\.$/.test(text)) { landed = text; steps.push({ action: 'click', label: `far shore at ${Math.round(p.x)},${Math.round(p.y)}: ${text}`, ok: true }); break }
    if (text.includes('Choose') || text.includes('not connected')) refused++
    if (await cdp.evaluate<string | null>(pressed('Land planks and stone')) !== 'true') throw new Error(`Shore landing: a refused click disarmed the order (${text})`)
  }
  if (!landed) throw new Error(`Shore landing: no click on the map landed the goods; ${refused} were refused`)
  if (!refused) throw new Error('Shore landing: no click was refused before the far shore, so refusals went unchecked')
  steps.push({ action: 'assert', label: `${refused} clicks off the far shore were refused and kept the order armed`, ok: true })
  await check('the accepted landing releases the button', `${pressed('Land planks and stone')} === 'false'`)
  const place = /near \((\d+), (\d+)\)/.exec(landed)!
  if (Number(place[1]) < 43 || Number(place[1]) > 50) throw new Error(`Shore landing: goods were sent to (${place[1]}, ${place[2]}), which is not the far shore`)

  const bytes = Buffer.from((await cdp.send<{ data: string }>('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false })).data, 'base64')
  await writeFile(resolve(directory, 'shore-landing.png'), bytes)
  capture = { sha256: new Bun.CryptoHasher('sha256').update(bytes).digest('hex'), bytes: bytes.length }

  // The saved settlement shows what the engine in the page did with the click.
  await clickButton('header', 'Save')
  await check('the order is saved', `(${status}).includes('Settlement saved on this device.')`, 5000)
  const ordered = (await saved()).state.ships?.find(ship => ship.id === start.ship)
  if (ordered?.route?.toTile !== Number(place[2]) * 96 + Number(place[1]) || ordered.route.orders.length !== 2) throw new Error(`Shore landing: the cargo ship holds no route to the clicked shore: ${JSON.stringify(ordered?.route)}`)
  steps.push({ action: 'assert', label: 'the cargo ship holds a route to the clicked tile with both goods', ok: true })
  if (cdp.errors.length) throw new Error('Shore landing browser recorded console, request or protocol errors')
}
catch (error) {
  failure = `${String(error)}; ${JSON.stringify(await cdp.evaluate(`({ status: ${status}, inspector: document.querySelector('.inspector')?.textContent.slice(0, 200) })`).catch(() => null))}`
}
finally {
  await writeFile(resolve(shots, 'shore-landing.json'), `${JSON.stringify({ schemaVersion: 1, ok: failure === null, error: failure, steps, errors: [...cdp.errors] }, null, 2)}\n`)
  await writeFile(resolve(shots, 'shore-landing-media.json'), `${JSON.stringify({ schemaVersion: 1, captures: [capture], rasterPublication: 'withheld-pending-redistribution-evidence' }, null, 2)}\n`)
  await close()
  await closeSharedBrowsers()
}
if (failure) throw new Error(failure)
console.log('A landing dock\'s buttons and a click on the far shore send a cargo ship there with planks and stone.')
