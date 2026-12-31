import { closeSharedBrowsers, launch, navigate } from '@stacksjs/testing/browser'
import { mkdir, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { CampaignProgress, createCampaignSession } from '../../resources/game/campaigns'
import { audit } from '@stacksjs/ts-game-engine/simulation'
import { createLocalGame, restoreLocalGame } from '../../resources/game/local-game'
import { site } from '../fixtures/engine'
import { playUrl, signInCookie } from './session'
import { touchControls } from './touch-controls'

const base = Bun.argv[2] ?? 'http://127.0.0.1:3450/'
const shots = resolve('storage/framework/runtime/shots')
await mkdir(shots, { recursive: true })

// The inspector protects castles. Set up a settlement that lost its castle
// using the simulation's demolition order, then play from its surviving fort.
const slot = 'base-roman-01'
const { session } = createCampaignSession(slot)
const game = createLocalGame(session)
const castle = session.view(1).buildings.find(b => b.owner === 1 && b.type === 'castle')!
const building = 'small-tower'
if (game.send('build', { building, ...site(session, building, castle) })) throw new Error('Tower order failed')
const tower = [...session.state.buildings.values()].find(b => b.owner === 1 && b.type === building)!
while (tower.phase !== 'active' && session.state.tick < 3000) game.advance(1)
if (tower.phase !== 'active' || game.send('demolish', { building: castle.id })) throw new Error('Could not prepare the last tower')
game.advance(20)
if (session.view(1).mission?.outcome !== 'playing' || audit(session.context).length) throw new Error('Invalid starting settlement')
const text = game.save()
session.dispose()
const sha256 = Bun.SHA256.hash(text, 'hex')
const key = 'the-settlers-iii-remake:account:guest:storage:gold-checkpoint:checkpoint'
const checkpoint = JSON.stringify({ version: 2, current: { generation: 1, sha256, text } })
const viewport = { width: 390, height: 844, deviceScaleFactor: 1 }
const { cdp, close } = await launch({ viewport })
const steps: string[] = []
const { check, message, shot, button, control } = touchControls(cdp, shots, 'campaign-defeat', steps)
const savedText = `JSON.parse(localStorage.getItem('${key}')).current.text`
const outcome = `JSON.parse(${savedText}).state.mission.outcome[1]`
const progress = async () => CampaignProgress.restore(await cdp.evaluate(`JSON.parse(localStorage.getItem('settlers-gold-campaign-progress'))`))
let failure: string | undefined
try {
  await cdp.send('Network.setCookie', { ...await signInCookie(base, 'fourth'), url: base, httpOnly: true })
  await cdp.send('Emulation.setDeviceMetricsOverride', { ...viewport, mobile: true })
  await cdp.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 3 })
  if (!await navigate(cdp, new URL('login', base).href)) throw new Error('Login did not open')
  await cdp.evaluate(`localStorage.setItem('${key}', ${JSON.stringify(checkpoint)}); true`)
  if (!await navigate(cdp, playUrl(base))) throw new Error('Play did not open')
  await message('Your settlement has been restored.')
  await control('.history-button')
  const entry = '.history-entries button[aria-label*="guard tower" i]'
  await check('History contains the active tower', `!!document.querySelector('${entry}')`)
  await control(entry)
  await check('Inspect the last fort', "document.querySelector('.inspector h2')?.textContent.includes('guard tower')")
  await control('.tear-down')
  await check('Last fort warning', "document.querySelector('.demolition-panel [role=alert]')?.textContent.includes('last completed fort')")
  await check('Warning controls fit and are at least 44 pixels high', `[...document.querySelectorAll('.demolition-panel button')].every(b => {
    const r = b.getBoundingClientRect()
    return r.height >= 44 && r.top >= 0 && r.bottom <= innerHeight && r.left >= 0 && r.right <= innerWidth
  })`)
  await shot('warning')
  await control('.keep-building')
  await check('Keeping it leaves the campaign running', "!!document.querySelector('.objectives[data-outcome=playing]') && !!document.querySelector('.tear-down')")
  await control('.tear-down')
  await control('.confirm-demolition')
  const lost = "document.querySelector('#mission-over[data-outcome=lost]')?.textContent.includes('Your settlement has fallen.') && !document.querySelector('#mission-over')?.textContent.includes('Next Mission')"
  await check('Defeat offers no advance', lost)
  await check('The autosave includes the failed objective before the periodic save', `${outcome} === 'lost'`)
  const restored = restoreLocalGame(await cdp.evaluate<string>(savedText))
  if (restored.session.state.mission?.objectives.primary !== 'failed' || audit(restored.session.context).length) throw new Error('Invalid defeat checkpoint')
  restored.session.dispose()
  const failed = await progress()
  if (failed.lastOutcomes[slot] !== 'lost' || failed.isUnlocked('base-roman-02')) throw new Error('Defeat advanced the campaign')
  if (!await navigate(cdp, playUrl(base))) throw new Error('Reload failed')
  await check('Reload preserves defeat', lost, 15000)
  await check('The result and retry controls are fully visible', `(() => {
    const card = document.querySelector('#mission-over'), r = card.getBoundingClientRect()
    const map = document.querySelector('.map-region').getBoundingClientRect()
    return r.top >= Math.max(map.top, 0) && r.bottom <= Math.min(map.bottom, innerHeight)
      && r.left >= 0 && r.right <= innerWidth && card.scrollHeight <= card.clientHeight
      && [...card.querySelectorAll('button')].every(b => b.getBoundingClientRect().height >= 44)
  })()`)
  await shot('retry')
  await button('#mission-over', 'Play Again')
  await check('Retry starts the same mission', `document.querySelector('.campaign-name')?.textContent.includes('Base Roman 1') && !!document.querySelector('.objectives[data-outcome=playing]') && ${outcome} === 'playing'`, 10000)
  const retry = restoreLocalGame(await cdp.evaluate<string>(savedText))
  if (!retry.session.view(1).buildings.some(b => b.owner === 1 && b.type === 'castle') || audit(retry.session.context).length) throw new Error('Retry failed to rebuild the starting settlement')
  retry.session.dispose()
  const restarted = await progress()
  if (restarted.lastOutcomes[slot] !== 'playing' || restarted.isUnlocked('base-roman-02')) throw new Error('Retry advanced the campaign')
  if (cdp.errors.length) throw new Error('Browser errors during defeat and retry')
}
catch (error) { failure = String(error) }
finally {
  await writeFile(resolve(shots, 'campaign-defeat.json'), JSON.stringify({ viewport, steps, sha256, failure, errors: [...cdp.errors] }, null, 2))
  await close()
  await closeSharedBrowsers()
}
if (failure) throw new Error(failure)
console.log(`Passed ${steps.length} defeat and retry checks.`)
