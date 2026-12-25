import { closeSharedBrowsers, launch, navigate } from '@stacksjs/testing/browser'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { resolve } from 'node:path'
import { CampaignProgress } from '../../resources/game/campaigns'
import { createSaveCopy } from '../../resources/game/saved-games'
import { playDemo } from '../../scripts/demo-siege-playthrough'
import { playUrl, signInCookie } from './session'
import { touchControls } from './touch-controls'

const base = Bun.argv[2] ?? 'http://127.0.0.1:3450/'
const shots = resolve('storage/framework/runtime/shots')
await mkdir(shots, { recursive: true })
const viewport = { width: 390, height: 844, deviceScaleFactor: 1 }
const steps: string[] = []
const dir = await mkdtemp(resolve(tmpdir(), 'demo-conquest-'))
const training = Bun.argv[3]
const suite = training ? 'training-conquest' : 'demo-conquest'
const file = training ? resolve(training) : resolve(dir, 'approach.settlers.json')
const title = training ? 'Northern assault' : 'Final approach'
const objective = training ? 'Capture the northern tower' : 'Defeat player 2'
const target = training ? { x: 101, y: 42 } : { x: 138, y: 35 }

async function prepare() {
  const approach = await playDemo()
  const copy = createSaveCopy('Final approach', 'One Roman tower remains', approach, new CampaignProgress())
  await writeFile(file, JSON.stringify(copy))
}

async function finish() {
  const { cdp, close } = await launch({ viewport })
  const { check, button, control, shot, message } = touchControls(cdp, shots, suite, steps)
  try {
    await cdp.send('Network.setCookie', { ...await signInCookie(base), url: base, httpOnly: true })
    await cdp.send('Emulation.setDeviceMetricsOverride', { ...viewport, mobile: true })
    await cdp.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 3 })
    if (!await navigate(cdp, playUrl(base))) throw new Error('Play did not open')
    await check('Game ready', "!!document.querySelector('.new-island:enabled')", 30000)
    await button('.map-controls', 'Pause')
    await button('header', 'Saved games')
    await check('Import ready', "!!document.querySelector('#save-file:enabled')", 20000)
    const { root } = await cdp.send<{ root: { nodeId: number } }>('DOM.getDocument')
    const { nodeId } = await cdp.send<{ nodeId: number }>('DOM.querySelector', { nodeId: root.nodeId, selector: '#save-file' })
    await cdp.send('DOM.setFileInputFiles', { nodeId, files: [file] })
    await check('Final approach verified', `document.querySelector('.save-preview')?.textContent.includes('${title}')`, 30000)
    await button('.save-preview', 'Load settlement')
    await check('Original goal active', `document.querySelector('.objectives[data-outcome=playing]')?.textContent.includes('${objective}')`, 30000)
    await button('.main-menu', 'Settlers')
    await button('.category-list', 'Military')
    await button('.army-panel', 'Mobilize army')
    await button('.army-panel', 'Find enemy fort (1)')
    await check('Only visible fort centered', `document.querySelector('.island-map')?.getAttribute('aria-label')?.includes('Tile ${target.x}, ${target.y}.')`)
    await check('Army order still pending', "!!document.querySelector('.army-panel button[aria-pressed=true][title^=Send]') && document.documentElement.scrollWidth <= innerWidth")
    await shot('target')
    if (training) {
      await control('.open-places')
      await check('Coordinate entry while mobilized', '!!document.querySelector("#place-x")')
      for (const axis of ['x', 'y'] as const) {
        await cdp.evaluate(`document.querySelector('#place-${axis}').select()`)
        await cdp.send('Input.insertText', { text: String(target[axis]) })
      }
      await control('.place-preview')
      await check('The attack is still pending', '!!document.querySelector(".army-panel button[aria-pressed=true][title^=Send]")')
    }
    else await control('.fine-aim')
    await check('Correct order preview', `!!document.querySelector('.aim-panel output[data-x="${target.x}"][data-y="${target.y}"]')`)
    await control('.aim-confirm')
    await message('Your soldiers march to attack.')
    await button('.map-controls', '4x')
    await check('Victory', "document.querySelector('#mission-over[data-outcome=won]')?.textContent.includes('Victory')", 30000)
    await check('Goal complete', "!!document.querySelector('.objectives[data-outcome=won]') && !document.querySelector('.find-enemy-fort')")
    if (training) await check('All training goals complete', "document.querySelectorAll('.objectives li.complete').length === 15 && !document.querySelector('[data-training-guide]')")
    await shot('victory')
    if (training) {
      await button('#mission-over', 'Play Again')
      await check('Shows the name of the map to restart', "document.querySelector('[data-restart-confirm]')?.textContent.includes('Restart Tutorial terrain?')")
      await shot('restart')
      await button('[data-restart-confirm]', 'Cancel')
      await check('Cancel keeps victory', "!!document.querySelector('#mission-over[data-outcome=won]')")
      await button('#mission-over', 'Play Again')
      await button('[data-restart-confirm]', 'Restart this game')
      await check('Practice copy can restart at the true opening', "document.querySelector('[data-training-guide]')?.textContent.includes('0/15') && document.querySelector('.day')?.textContent === '0:00' && !document.querySelector('#mission-over')", 30000)
      await check('Restart waits for Play', "document.querySelector('.map-controls')?.textContent.includes('Play')")
      return
    }
    await button('#mission-over', 'Continue Playing')
    await check('Continue retains the objective result', "!document.querySelector('#mission-over') && !!document.querySelector('.objectives[data-outcome=won]')")
  }
  catch (error) {
    await shot('failure').catch(() => {})
    throw error
  }
  finally {
    await close()
    await closeSharedBrowsers()
  }
}

try {
  if (!training) await prepare()
  Bun.gc(true)
  await finish()
  console.log(`Passed ${steps.length} mobile conquest checks.`)
}
finally {
  await writeFile(resolve(shots, suite + '.json'), JSON.stringify({ steps }, null, 2))
  await rm(dir, { recursive: true, force: true })
}
