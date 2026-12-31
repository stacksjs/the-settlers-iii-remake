import type { RulesProfile } from '@stacksjs/ts-game-engine/simulation'
import { closeSharedBrowsers, launch, navigate } from '@stacksjs/testing/browser'
import { mkdir, mkdtemp, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import process from 'node:process'
import { createSession, describeMap, ROMAN_ENGINEERING as rules, save } from '@stacksjs/ts-game-engine/simulation'
import { playUrl, signInCookie } from './session'

// A ferry and a party beside it take a long game to reach, so this check starts from a settlement that has them,
// saved the way the page saves. Everything after that is the real mouse: Embark, Sail and a click across the
// water, then Land and a click on the far shore.
const base = process.argv[2] ?? 'http://127.0.0.1:3450/'
const url = playUrl(base)
const shots = resolve('storage/framework/runtime/shots')
await mkdir(shots, { recursive: true })
const directory = await mkdtemp(resolve(shots, 'ferry-crossing-'))
const SAVE_KEY = 'the-settlers-iii-remake:account:guest:storage:gold-checkpoint:checkpoint'
const WIDTH = 96, FAR = 43
/** Soldiers beside the ferry, one inland who must stay behind. */
const PARTY = [{ x: 32, y: 45 }, { x: 32, y: 46 }, { x: 32, y: 47 }, { x: 31, y: 46 }]
const INLAND = { x: 20, y: 52 }

/** Grass with a sea across x = 34..42. */
function strait(profile: RulesProfile) {
  const map = describeMap(profile, { width: WIDTH, height: WIDTH, base: 'grass', seed: 13, features: [] })
  const water = profile.terrain.findIndex(t => t.id === 'water')
  for (let y = 0; y < WIDTH; y++) for (let x = 34; x <= 42; x++) map.terrain[y * WIDTH + x] = water
  return map
}
function settlement(): { text: string, ship: number, party: number[], inland: number } {
  const s = createSession({
    rules, seed: 5, map: strait(rules),
    players: [
      { name: 'West', civilization: 'roman', controller: 'human', start: { x: 24, y: 44 }, settlers: {}, scenario: { buildings: [{ type: 'castle', x: 24, y: 44 }], settlers: [...PARTY, INLAND].map(p => ({ profession: 'swordsman', ...p })) } },
      { name: 'East', civilization: 'roman', controller: 'human', start: { x: 84, y: 20 }, settlers: {}, scenario: { buildings: [{ type: 'castle', x: 84, y: 20 }], settlers: [] } },
    ],
  })
  if (Object.keys(s.skipped).length) throw new Error(`Ferry crossing: the prepared settlement skipped ${JSON.stringify(s.skipped)}`)
  const ship = { id: s.state.nextId++, x: 34, y: 46, dir: 3 as const, next: -1, path: [], step: 0, stepTicks: 0, owner: 1, kind: 'ferry' as const, health: 200, order: -1, passengers: [], cargo: [] }
  ;(s.state.ships ??= []).push(ship)
  const soldiers = [...s.state.settlers.values()].filter(p => p.owner === 1 && p.soldier)
  const inland = soldiers.find(p => p.x === INLAND.x && p.y === INLAND.y)
  if (soldiers.length !== PARTY.length + 1 || !inland) throw new Error('Ferry crossing: the prepared soldiers are not where they were placed')
  return { text: JSON.stringify(save(s)), ship: ship.id, party: soldiers.filter(p => p !== inland).map(p => p.id), inland: inland.id }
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
    if (performance.now() >= deadline) { steps.push({ action: 'assert', label, ok: false }); throw new Error(`Ferry crossing: ${label}`) }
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
  if (!p) throw new Error(`Ferry crossing: no visible "${text}" button`)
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
interface Saved { state: { ships?: { id: number, x: number, y: number, next: number, path: number[], passengers: number[] }[], settlers: { id: number, x: number, y: number, aboard?: number }[] } }
const saved = () => cdp.evaluate<string>(`JSON.parse(localStorage.getItem(${JSON.stringify(SAVE_KEY)})).current.text`).then(text => JSON.parse(text) as Saved)
const saveNow = async (label: string) => {
  await clickButton('header', 'Save')
  await check(label, `(${status}).includes('Settlement saved on this device.')`, 5000)
  return saved()
}
const fleet = `document.querySelector('[aria-label=Fleet]')?.textContent ?? ''`
const pressed = (text: string) => `[...document.querySelectorAll('[aria-label=Fleet] button')].find(b => b.textContent.trim() === ${JSON.stringify(text)})?.getAttribute('aria-pressed')`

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
  await clickButton('.main-menu', 'Settlers')
  await clickButton('.category-list', 'Military')
  await check('the fleet lists the empty ferry', `(${fleet}).includes('ferry #${start.ship} (0 aboard)')`)

  // Embark takes the four beside the ferry and leaves the soldier inland ashore.
  await clickButton('[aria-label=Fleet]', 'Embark')
  await check('four settlers board', `(${status}) === '${PARTY.length} settlers boarded ferry #${start.ship}.' && (${fleet}).includes('(${PARTY.length} aboard)')`)
  await clickButton('[aria-label=Fleet]', 'Embark')
  await check('a second Embark finds nobody in reach', `(${status}) === 'Bring soldiers, pioneers or geologists to the shore beside the ferry first.'`)
  const boarded = await saveNow('the boarding is saved')
  const aboard = boarded.state.ships?.find(ship => ship.id === start.ship)?.passengers ?? []
  if ([...aboard].sort((a, b) => a - b).join() !== [...start.party].sort((a, b) => a - b).join()) throw new Error(`Ferry crossing: aboard are ${aboard.join()}, not the party ${start.party.join()}`)
  steps.push({ action: 'assert', label: 'the saved ferry carries exactly the party beside it', ok: true })

  // Sail: a click across the water sends the ferry to the far side.
  await clickButton('[aria-label=Fleet]', 'Sail')
  await check('Sail is pressed', `${pressed('Sail')} === 'true'`)
  let sailing = ''
  for (const p of await mapPoints({ dx: 420, dy: 20 }, 22, 14)) {
    await mouse(p.x, p.y)
    await Bun.sleep(30)
    const text = await cdp.evaluate<string>(status)
    const to = /^Vessel #\d+ sailing to \((\d+), (\d+)\)\.$/.exec(text)
    if (to && Number(to[1]) >= 40) { sailing = text; steps.push({ action: 'click', label: `across the water at ${Math.round(p.x)},${Math.round(p.y)}: ${text}`, ok: true }); break }
    if (to) await clickButton('[aria-label=Fleet]', 'Sail')
  }
  if (!sailing) throw new Error('Ferry crossing: no click on the map sent the ferry across the water')
  await check('the accepted order releases Sail', `${pressed('Sail')} === 'false'`)

  await check('Land is disabled while sailing', `[...document.querySelectorAll('[aria-label=Fleet] button')].some(b => b.textContent.trim() === 'Land' && b.disabled)`)
  // The crossing is played, not skipped: the game runs until the ferry lies off the far shore.
  await clickButton('.map-region', 'Play')
  let arrived: Saved | null = null
  for (let i = 0; i < 40 && !arrived; i++) {
    await Bun.sleep(1000)
    const now = await saveNow(`the crossing is saved (${i + 1})`)
    const ferry = now.state.ships?.find(ship => ship.id === start.ship)
    if (ferry && ferry.x >= 40 && ferry.next < 0 && ferry.path.length === 0) arrived = now
  }
  if (!arrived) throw new Error('Ferry crossing: the ferry did not reach the far side in 40 seconds')
  steps.push({ action: 'assert', label: 'the ferry lies off the far shore with its party aboard', ok: true })
  await clickButton('.map-region', 'Pause')

  // Land: a click on the far shore sets the party down there.
  await clickButton('[aria-label=Fleet]', 'Land')
  await check('Land is pressed', `${pressed('Land')} === 'true'`)
  let landed = ''
  for (const p of await mapPoints({ dx: 50, dy: 8 }, 22, 14)) {
    await mouse(p.x, p.y)
    await Bun.sleep(30)
    const text = await cdp.evaluate<string>(status)
    if (/^Ferry #\d+ disembarking near \(\d+, \d+\)\.$/.test(text)) { landed = text; steps.push({ action: 'click', label: `far shore at ${Math.round(p.x)},${Math.round(p.y)}: ${text}`, ok: true }); break }
    if (await cdp.evaluate<string | null>(pressed('Land')) !== 'true') throw new Error(`Ferry crossing: a refused click disarmed Land (${text})`)
  }
  if (!landed) throw new Error('Ferry crossing: no click on the map landed the party')
  await check('the ferry is empty again', `(${fleet}).includes('ferry #${start.ship} (0 aboard)')`)

  const bytes = Buffer.from((await cdp.send<{ data: string }>('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false })).data, 'base64')
  await writeFile(resolve(directory, 'ferry-crossing.png'), bytes)
  capture = { sha256: new Bun.CryptoHasher('sha256').update(bytes).digest('hex'), bytes: bytes.length }

  const after = await saveNow('the landing is saved')
  const party = after.state.settlers.filter(p => start.party.includes(p.id)), stayed = after.state.settlers.find(p => p.id === start.inland)
  if (party.length !== PARTY.length || party.some(p => p.aboard !== undefined || p.x < FAR)) throw new Error(`Ferry crossing: the party is not ashore on the far side: ${JSON.stringify(party.map(p => [p.x, p.y, p.aboard ?? null]))}`)
  if (!stayed || stayed.aboard !== undefined || stayed.x >= 34) throw new Error('Ferry crossing: the soldier inland did not stay on the home side')
  steps.push({ action: 'assert', label: 'all four stand on the far shore and the soldier inland stayed home', ok: true })
  if (cdp.errors.length) throw new Error('Ferry crossing browser recorded console, request or protocol errors')
}
catch (error) {
  failure = `${String(error)}; ${JSON.stringify(await cdp.evaluate(`({ status: ${status}, fleet: document.querySelector('[aria-label=Fleet]')?.textContent.slice(0, 200) })`).catch(() => null))}`
}
finally {
  await writeFile(resolve(shots, 'ferry-crossing.json'), `${JSON.stringify({ schemaVersion: 1, ok: failure === null, error: failure, steps, errors: [...cdp.errors] }, null, 2)}\n`)
  await writeFile(resolve(shots, 'ferry-crossing-media.json'), `${JSON.stringify({ schemaVersion: 1, captures: [capture], rasterPublication: 'withheld-pending-redistribution-evidence' }, null, 2)}\n`)
  await close()
  await closeSharedBrowsers()
}
if (failure) throw new Error(failure)
console.log('Embark, Sail and Land carry a party across the water by mouse.')
