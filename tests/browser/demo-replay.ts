import { closeSharedBrowsers, launch, navigate } from '@stacksjs/testing/browser'
import assert from 'node:assert/strict'
import { mkdir, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { TRAINING_MAP } from '../../resources/game/demo-training'
import { PUBLISHED_RULES, verify } from '@stacksjs/ts-game-engine/simulation'
import { readReplayFile } from '../../resources/game/replay-viewer'
import { playUrl, signInCookie } from './session'
import { touchControls } from './touch-controls'

const base = Bun.argv[2] ?? 'http://127.0.0.1:3450/'
if (!Bun.argv[3]) throw new Error('Supply the path to 04-Victory.replay.json from demo-practice.ts or demo-training.ts.')
const file = resolve(Bun.argv[3])
const tape = await readReplayFile(Bun.file(file), new AbortController().signal)
const result = verify(tape, PUBLISHED_RULES)
assert.ok(result.ok)
const shots = resolve('storage/framework/runtime/shots')
await mkdir(shots, { recursive: true })
const viewport = { width: 390, height: 844, deviceScaleFactor: 1 }
const { cdp, close } = await launch({ viewport })
const steps: string[] = []
const training = tape.start.content.digest === TRAINING_MAP
const suite = training ? 'training-replay' : 'demo-replay'
const { check, button, shot } = touchControls(cdp, shots, suite, steps)
const controls = '.replay-controls'
const follow = '.replay-navigation button:nth-child(2)'
const attack = `document.querySelector('.replay-focus')?.textContent.includes('${training ? '101, 42' : '138, 35'}')`
const frame = () => cdp.evaluate<number>(`(() => {
  const canvas = document.querySelector('.replay-stage canvas')
  const data = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data
  let value = 0
  for (let i = 0; i < data.length; i += 68) value = Math.imul(value, 31) + data[i] | 0
  return value
})()`)
try {
  await cdp.send('Network.setCookie', { ...await signInCookie(base), url: base, httpOnly: true })
  await cdp.send('Emulation.setDeviceMetricsOverride', { ...viewport, mobile: true })
  await cdp.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 3 })
  if (!await navigate(cdp, playUrl(base))) throw new Error('Play did not open')
  await check('Game ready', "!!document.querySelector('.new-island:enabled')", 30000)
  await button('.map-controls', 'Pause')
  await button('header', 'Saved games')
  await button('.saves-panel', 'Replays')
  await check('Replay file control ready', "!!document.querySelector('#replay-file:enabled')")
  const { root } = await cdp.send<{ root: { nodeId: number } }>('DOM.getDocument')
  const { nodeId } = await cdp.send<{ nodeId: number }>('DOM.querySelector', { nodeId: root.nodeId, selector: '#replay-file' })
  await cdp.send('DOM.setFileInputFiles', { nodeId, files: [file] })
  await check('Paused without revealing an unexecuted order', "document.querySelector('.replay-status')?.textContent.includes('Paused') && !document.querySelector('.replay-focus')", 30000)
  await check('All order controls fit on a phone', `[...document.querySelectorAll('.replay-navigation button')].every(b => {
    const box = b.getBoundingClientRect()
    return box.height >= 44 && box.left >= 0 && box.right <= innerWidth && b.scrollWidth <= b.clientWidth
  })`)
  await button(controls, 'Next order')
  await check('Follow centers the visible attack', attack)
  await check('Replay overlays ready', "document.querySelector('.replay-stage canvas')?.dataset.overlayReady === 'true'", 15000)
  await cdp.evaluate('new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve(true))))')
  await shot('attack')
  const view = await frame()
  const point = await cdp.evaluate<{ x: number, y: number }>(`(() => {
    const rect = document.querySelector('.replay-stage canvas').getBoundingClientRect()
    return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 }
  })()`)
  for (const [type, dx] of [['touchStart', 0], ['touchMove', 32], ['touchMove', 65], ['touchEnd', 0]] as const) {
    await cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x: point.x + dx, y: point.y, id: 1 }] })
    await Bun.sleep(75)
  }
  await check('Dragging releases the camera', `!!document.querySelector('${follow}[aria-pressed=false]')`)
  assert.notEqual(await frame(), view)
  await button(controls, 'Follow orders')
  await check('Return to the attack after a drag', `${attack} && !!document.querySelector('${follow}[aria-pressed=true]')`)
  await cdp.evaluate('new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve(true))))')
  assert.equal(await frame(), view)
  await button(controls, 'Center')
  await check('Manual centering releases the camera', `!!document.querySelector('${follow}[aria-pressed=false]')`)
  assert.notEqual(await frame(), view)
  await button(controls, 'Follow orders')
  await check('Restore the attack view', `${attack} && !!document.querySelector('${follow}[aria-pressed=true]')`)
  await cdp.evaluate('new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve(true))))')
  assert.equal(await frame(), view)
  await button(controls, '4x')
  await check('Victory matches Bun', `document.querySelector('.replay-status')?.textContent.includes('${result.checksum}') && document.querySelector('.replay-outcome')?.textContent.includes('Victory')`, 30000 + (tape.end - tape.start.tick) * 30)
  await shot('victory')
  await button(controls, 'Previous order')
  await check('Back at the order with no outcome', `${attack} && !document.querySelector('.replay-outcome') && document.querySelector('.replay-tick')?.textContent.includes('Tick ${tape.start.tick + 1} /')`, 20000)
  await button(controls, 'Restart')
  await check('No stale attack after restart', "!document.querySelector('.replay-focus') && !document.querySelector('.replay-outcome')", 20000)
  await button(controls, 'Close replay')
  await check('Replay closed', "!!document.querySelector('.recording-panel') && !document.querySelector('.replay-controls')")
  console.log(`Passed ${steps.length} checks through ${tape.end} at ${result.checksum}.`)
}
catch (error) {
  await shot('failure').catch(() => {})
  throw error
}
finally {
  await writeFile(resolve(shots, suite + '.json'), JSON.stringify({ steps, checksum: result.checksum }, null, 2))
  await close()
  await closeSharedBrowsers()
}
