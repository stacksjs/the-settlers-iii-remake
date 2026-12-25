import { closeSharedBrowsers } from '@stacksjs/testing/browser'
import { mkdir, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { onlinePlayers } from './online-player'
import { matchOrder } from './session'
import { touchControls } from './touch-controls'

const base = Bun.argv[2] ?? 'http://127.0.0.1:3450/'
const shots = resolve('storage/framework/runtime/shots')
await mkdir(shots, { recursive: true })
const steps: string[] = []
const { browsers, open } = onlinePlayers(base, shots, 'watch', steps)

let failure: string | undefined
try {
  const host = await open('default')
  await host.check('Watching defaults to off', "document.querySelector('#host-sharing')?.value === 'off'")
  await host.fill('host-sharing', 'map')
  await host.button('main', 'Host a match')
  await host.check('Spectator invite is separate', "!!document.querySelector('#copy-watch')")
  const code = await host.cdp.evaluate<string>("document.querySelector('#room-code').textContent.trim()")
  const guest = await open('guest')
  await guest.join(code, 'roman')
  const viewer = await open('fourth')
  await viewer.fill('match-code', code.toLowerCase())
  await viewer.control('#watch-match')
  const state = "document.querySelector('#watch-status')?.dataset.state"
  const turn = "Number(document.querySelector('#watch-map')?.dataset.turn)"
  const who = "document.querySelector('#watch-map')?.dataset.player"
  await viewer.check('The host is the only shared view while waiting', `${state} === 'lobby' && document.querySelectorAll('[data-follow]').length === 1 && !!document.querySelector('[data-follow="1"]')`, 30000)
  // A quiet lobby must survive longer than the API server's ten-second idle timeout.
  await Bun.sleep(12000)
  await guest.control('#share-seat')
  await viewer.check('A guest can share', "!!document.querySelector('[data-follow=\"2\"]')", 10000)
  await guest.control('#share-seat')
  await viewer.check('Revocation removes the view', "!document.querySelector('[data-follow=\"2\"]')", 10000)
  await guest.control('#share-seat')
  await host.check('Watcher takes no seat and both players share', `document.querySelector('#room-capacity')?.textContent.includes('2 of 2') && document.querySelector('[data-seat="2"]')?.textContent.includes('Sharing map')`, 15000)
  await host.button('main', 'Start the match')
  const paint = `(() => {
    const el = document.querySelector('#watch-map')
    if (!el || el.width < 250 || el.height < 175) return false
    const pixels = el.getContext('2d').getImageData(0,0,el.width,el.height).data
    let lit = 0
    for (let i=0;i<pixels.length;i+=32) if (pixels[i+1] > 65) lit++
    return lit > 1200
  })()`
  await viewer.check('The shared castle and terrain are painted', `${state} === 'running' && ${turn} >= 5 && ${paint}`, 90000)
  await viewer.check('Watcher has no orders, chat or match save', "!document.querySelector('#chat-toggle,#save-match,.building-choice,.island-map')")
  await viewer.check('Viewer controls fit on the phone', `document.documentElement.scrollWidth <= innerWidth && [...document.querySelectorAll('button,a')].every(b => b.getBoundingClientRect().height >= 44)`)
  await viewer.shot('host')
  await viewer.control('[data-follow="2"]')
  await viewer.check('The viewer can switch to a consenting player', `${who} === '2' && document.querySelector('footer')?.textContent.includes('Team 2') && ${paint}`, 20000)
  await viewer.button('footer', 'Zoom in')
  await viewer.control('#watch-map')
  await viewer.press('ArrowRight')
  await viewer.button('footer', 'Center')
  await viewer.shot('guest')
  for (const p of [host, guest]) await p.check('Both participants verify live turns', "Number(document.querySelector('#match-sync')?.dataset.verified) >= 8", 60000)
  await guest.control('.leave-match')
  await viewer.check('Leaving a seat pauses the shared view', `${state} === 'paused'`, 15000)
  const frozen = await viewer.cdp.evaluate<number>(turn)
  await guest.fill('match-code', code)
  await guest.control('#join-match')
  await viewer.check('The returning player resumes the same map', `${state} === 'running' && ${who} === '2' && ${turn} > ${frozen}`, 60000)
  await guest.check('Guest is back in the simulation', "Number(document.querySelector('#match-sync')?.dataset.verified) >= 5", 60000)
  const before = await viewer.cdp.evaluate<number>(turn)
  await viewer.cdp.send('Network.enable')
  await viewer.cdp.send('Network.emulateNetworkConditions', { offline: true, latency: 0, downloadThroughput: -1, uploadThroughput: -1 })
  await viewer.check('An outage is visible', "document.querySelector('[role=alert]')?.textContent.includes('Reconnecting')", 12000)
  await viewer.cdp.send('Network.emulateNetworkConditions', { offline: false, latency: 250, downloadThroughput: -1, uploadThroughput: -1 })
  await viewer.check('Camera catches up under latency without pausing the match', `${turn} > ${before + 3} && ${who} === '2' && !document.querySelector('[role=alert]')`, 18000)
  await guest.button('.main-menu', 'Settlers')
  await guest.button('.category-list', 'Military')
  const building = await guest.cdp.evaluate<number>("Number(document.querySelector('[data-fort]')?.dataset.fort)")
  if (!building || !(await matchOrder(base, guest.who, code, 'demolish', { building })).ok) throw new Error('Could not relinquish castle')
  await viewer.check('The watched side lost', `${state} === 'over' && document.querySelector('#watch-status')?.textContent.includes('Defeat')`, 30000)
  await viewer.control('[data-follow="1"]')
  await viewer.check('Switching after the result shows the winner', `${who} === '1' && document.querySelector('#watch-status')?.textContent.includes('Victory')`, 10000)
  await viewer.control('a[href="/multiplayer"]')
  await viewer.check('Viewer can return to lobby', "!!document.querySelector('#watch-match')", 30000)
  for (const p of [host, guest]) await p.check('Observers do not disrupt either simulation', "document.querySelector('#match-sync')?.dataset.resyncs === '0' && !!document.querySelector('#match-over')")
  for (const p of [host, guest, viewer]) {
    const errors = p.cdp.errors.filter(text => !text.includes('ERR_INTERNET_DISCONNECTED'))
    if (errors.length) throw new Error('Browser error in ' + p.who + ' ' + errors[0]?.slice(0, 180))
  }
}
catch (error) {
  failure = String(error)
  for (const [index, browser] of browsers.entries()) await touchControls(browser.cdp, shots, 'watch-' + index, steps).shot('failure').catch(() => {})
}
finally {
  await writeFile(resolve(shots, 'watch.json'), JSON.stringify({ steps, failure }, null, 2))
  await Promise.all(browsers.map(browser => browser.close()))
  await closeSharedBrowsers()
}
if (failure) throw new Error(failure)
console.log(`Passed ${steps.length} spectator checks in three browsers.`)
