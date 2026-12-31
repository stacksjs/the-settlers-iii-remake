import { closeSharedBrowsers, launch, navigate } from '@stacksjs/testing/browser'
import { mkdir, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { audit, save } from '@stacksjs/ts-game-engine/simulation'
import { restoreLocalGame } from '../../resources/game/local-game'
import { borderPost, lookout, stash } from '../fixtures/thieves'
import { touchControls } from './touch-controls'
import { playUrl, signInCookie } from './session'

const base = Bun.argv[2] ?? 'http://127.0.0.1:3450/'
const shots = resolve('storage/framework/runtime/shots')
await mkdir(shots, { recursive: true })
const key = 'the-settlers-iii-remake:account:guest:storage:gold-checkpoint:checkpoint'
const s = borderPost()
const text = JSON.stringify(save(s))
const sha256 = Bun.SHA256.hash(text, 'hex')
s.dispose()
const { cdp, close } = await launch({ viewport: { width: 390, height: 844, deviceScaleFactor: 1 } })
const steps: string[] = []
let failure: string | undefined
const panel = '.thief-unit'
const controls = '.map-controls'
const { check, message, shot, press, button } = touchControls(cdp, shots, 'thief-orders', steps)

const status = (mode: string) => `document.querySelector('.thief-unit')?.dataset.status === '${mode}'`
async function readSave(carrying: boolean) {
  await button('header', 'Save')
  await message('Settlement saved on this device.')
  const copy = restoreLocalGame(await cdp.evaluate<string>(`JSON.parse(localStorage.getItem(${JSON.stringify(key)})).current.text`)).session
  try {
    const agent = copy.view(1).settlers.find(p => p.thief)
    if (!agent || audit(copy.context).length) throw new Error('Invalid settlement')
    if (copy.state.ledger[1]!.gained?.plank !== 1 || copy.state.ledger[2]!.lost?.plank !== 1) throw new Error('Goods changed hands incorrectly')
    if (carrying) {
      if (agent.cargo !== 'plank' || !agent.thief?.returning) throw new Error('Lost the return order')
      steps.push('Save retains the plank and return order')
    }
    else {
      if (agent.cargo || !copy.view(1).stacks.some(st => st.good === 'plank' && st.owner === 1 && st.amount === 1 && copy.state.map.owner[st.tile] === 1)) throw new Error('Missing delivery')
      steps.push('One plank delivered on owned land')
    }
  }
  finally { copy.dispose() }
}
async function dispatch(action: string, target: { x: number, y: number }) {
  await button(panel, action)
  const label = await cdp.evaluate<string>("document.querySelector('.island-map').getAttribute('aria-label')")
  const from = label.match(/Tile (\d+), (\d+)/)
  if (!from) throw new Error(label)
  const dx = target.x - Number(from[1]), dy = target.y - Number(from[2])
  for (let i = 0; i < Math.abs(dx); i++) await press(dx > 0 ? 'ArrowRight' : 'ArrowLeft')
  for (let i = 0; i < Math.abs(dy); i++) await press(dy > 0 ? 'ArrowDown' : 'ArrowUp')
  await press('Enter')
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
  await button('.main-menu', 'Settlers')
  await button('.category-list', 'Occupations')
  await button('.specialists', 'Thief')
  await check('Recruited and marked', status('home') + " && document.querySelector('.thief-unit button').getAttribute('aria-pressed') === 'true'")
  await button(panel, 'Find')
  await check('Map centered on recruit', "document.querySelector('.island-map').getAttribute('aria-label').includes('48, 46')")
  await button(panel, 'Steal')
  await press('Escape')
  await check('Escape cancelled aiming', status('home'))
  await dispatch('Steal', lookout)
  await check('Raid underway', status('raiding'))
  await button(panel, 'Recall thief')
  await button(controls, '4x')
  await check('Recall stops the raid', status('home'))
  await button(controls, 'Pause')
  await dispatch('Move thief', lookout)
  await button(controls, '4x')
  await check('Disguised at lookout', status('scouting') + " && document.querySelector('.thief-unit').innerText.includes('69, 46')", 10000)
  await button(controls, 'Pause')
  await check('Cannot dismiss abroad', "!document.querySelector('.thief-unit').innerText.includes('Thief to carrier')")
  await dispatch('Steal', stash)
  await button(controls, '4x')
  await check('Plank on the return trip', status('returning') + " && document.querySelector('.thief-unit').dataset.cargo === 'plank'")
  await button(controls, 'Pause')
  await check('Cannot steal twice', "[...document.querySelectorAll('.thief-unit button')].find(b => b.textContent.trim() === 'Steal')?.disabled")
  await cdp.evaluate("document.querySelector('.thief-unit').scrollIntoView({block:'center'})")
  await shot('cargo')
  await readSave(true)
  await button('header', 'Load')
  await message('Saved settlement restored.')
  await check('Load keeps the return order', status('returning'))
  await button(controls, '4x')
  await check('Delivered', status('home') + " && document.querySelector('.thief-unit').innerText.includes('Goods delivered')", 12000)
  await button(controls, 'Pause')
  await readSave(false)
  await check('Touch controls fit', "document.documentElement.scrollWidth <= innerWidth && [...document.querySelectorAll('.thief-unit button')].every(b => b.offsetHeight >= 44 && b.getBoundingClientRect().right <= innerWidth)")
  await cdp.evaluate("document.querySelector('.thief-unit').scrollIntoView({block:'center'})")
  await shot('home')
  await button(panel, 'Thief to carrier')
  await check('Returned to carrying', "!document.querySelector('.thief-unit')")
  if (cdp.errors.length) throw new Error('Browser errors in thief orders')
}
catch (error) {
  failure = String(error)
  console.error(await cdp.evaluate("document.querySelector('.thief-unit')?.innerText ?? document.querySelector('.advisor')?.innerText"))
  await shot('failure').catch(() => {})
}
finally {
  await writeFile(resolve(shots, 'thief-orders.json'), JSON.stringify({ sha256, steps, failure, errors: [...cdp.errors] }, null, 2))
  await close()
  await closeSharedBrowsers()
}
if (failure) throw new Error(failure)
console.log(`Passed ${steps.length} thief checks.`)
