import { closeSharedBrowsers, launch, navigate } from '@stacksjs/testing/browser'
import { mkdir, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { DEMO_ARCHIVE, DEMO_INVENTORY } from '../../scripts/maps'
import { playUrl, signInCookie } from './session'
import { touchControls } from './touch-controls'

const base = Bun.argv[2] ?? 'http://127.0.0.1:3450/'
if (!await Bun.file(DEMO_ARCHIVE).exists()) throw new Error('Supply the original US demo archive.')
const shots = resolve('storage/framework/runtime/shots')
await mkdir(shots, { recursive: true })
const viewport = { width: 390, height: 844, deviceScaleFactor: 1 }
const { cdp, close } = await launch({ viewport })
const steps: string[] = []
const { check, button, control, shot } = touchControls(cdp, shots, 'demo-library', steps)
const choices = '.demo-library'
const fileInput = '#demo-archive-file'
const review = '[data-map-review]'
const any = (selector: string) => `!!document.querySelector('${selector}')`
const text = (selector: string, value: string) => `document.querySelector('${selector}')?.textContent.includes(${JSON.stringify(value)})`
const ready = "document.querySelectorAll('[data-demo-map]:enabled').length === 3"
const saved = text(choices, 'Three maps saved')
const fileReady = any(fileInput + ':enabled')
const status = text('[role=status]', 'Settlement saved on this device')
async function open() {
  if (!await navigate(cdp, playUrl(base))) throw new Error('Play did not open')
  await check('Game ready', any('.new-island:enabled'), 60000)
  await button('.map-controls', 'Pause')
  await control('.new-island')
  await button('.restart-panel', 'Custom map')
}
async function selectFile(file: string) {
  const { root } = await cdp.send<{ root: { nodeId: number } }>('DOM.getDocument')
  const { nodeId } = await cdp.send<{ nodeId: number }>('DOM.querySelector', { nodeId: root.nodeId, selector: fileInput })
  await cdp.send('DOM.setFileInputFiles', { nodeId, files: [file] })
}
async function choose(id: string, details: string) {
  await control(`[data-demo-map="${id}"]`)
  await check(id + ' review', text(review, details), 30000)
}
try {
  await cdp.send('Network.setCookie', { ...await signInCookie(base), url: base, httpOnly: true })
  await cdp.send('Emulation.setDeviceMetricsOverride', { ...viewport, mobile: true })
  await cdp.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 3 })
  await open()
  await check('Ready for a local demo', fileReady, 12000)
  await selectFile(DEMO_INVENTORY)
  await check('Wrong file leaves the picker available', fileReady + ' && ' + text(choices, 'Could not verify'))
  await selectFile(DEMO_ARCHIVE)
  await check('Three session maps with no automatic start', ready + ' && !' + any(review) + ' && ' + text(choices, 'until you reload'), 30000)
  await check('Phone choices fit and meet the touch target', `[...document.querySelectorAll('[data-demo-map]')].every(b => {
    const r = b.getBoundingClientRect()
    return r.height >= 44 && r.left >= 0 && r.right <= innerWidth && b.scrollWidth <= b.clientWidth
  })`)
  await shot('choices')
  await choose('tutorial', '256 × 256')
  await check('Tutorial terrain uses a duel', text(review, 'Defeat rival player 2'))
  await control('[data-training-choice] input')
  await check('Opt-in guide replaces the duel', text('[data-training-summary]', '15 tasks') + ' && !' + text(review, 'Defeat rival player 2'))
  await control('[data-training-choice] input')
  await check('Duel restored without reimport', text(review, 'Defeat rival player 2'))
  await button(review, 'Discard map')
  await choose('multi', '640 × 640')
  await check('Team options for four players', "document.querySelectorAll('#map-teams option').length > 1 && document.querySelectorAll('[data-map-seat]').length === 4")
  await button(review, 'Cancel')
  await check('Cancel keeps the live game paused', "[...document.querySelectorAll('.map-controls button')].some(b => b.textContent.trim() === 'Play')")
  await control('.new-island')
  await check('Same session retains choices', ready)
  await button(choices, 'Keep maps')
  await check('Storage confirmed after write', saved + ' && ' + ready, 15000)
  await open()
  await check('Three maps restored on a fresh page', saved + ' && ' + ready, 15000)
  await choose('tutorial', '256 × 256')
  await control('[data-training-choice] input')
  await button(review, 'Start map')
  const guide = '[data-training-guide]'
  await check('Training autosaved', status + ' && ' + text(guide, '0/15'), 35000)
  await check('Map links to the active lesson', text('[data-training-open]', 'Produce logs'))
  await control('[data-training-open]')
  await check('Lesson is visible on a phone', `(() => {
    const r = document.querySelector('[data-training-guide]').getBoundingClientRect()
    return r.top >= 0 && r.bottom <= innerHeight && r.left >= 0 && r.right <= innerWidth
  })()`)
  await shot('training')
  for (const building of ['Woodcutter', 'Sawmill', 'Stonecutter']) {
    await check('Offer ' + building, text('[data-training-build]', building))
    await control('[data-training-build]')
    await check('Place ' + building, any('.map-caption .place-suggested:not([data-training-open])'))
    await control('.map-caption .place-suggested:not([data-training-open])')
  }
  await check('First three sites placed', '!' + any('[data-training-build]'))
  await button('.map-controls', '4x')
  await check('Production completes the first lesson', text(guide, 'Garrison four towers'), 95000)
  await button('.map-controls', 'Pause')
  await button('header', 'Save')
  await check('Training saved', status, 15000)
  if (!await navigate(cdp, playUrl(base))) throw new Error('Training reload failed')
  await check('Training progress restored', text(guide, '1/15') + ' && ' + text(guide, 'Garrison four towers'), 60000)
  await control('[data-training-open]')
  await shot('border')
  await control('.new-island')
  await control('[data-restart-game]')
  await check('Restart explains autosave replacement', text('[data-restart-confirm]', 'replaces your autosave'))
  await button('[data-restart-confirm]', 'Cancel')
  await check('Cancel preserves progress', text(guide, '1/15') + ' && !' + any('[data-restart-confirm]'))
  await control('.new-island')
  await control('[data-restart-game]')
  await button('[data-restart-confirm]', 'Restart this game')
  await check('Exact training opening restored paused', text(guide, '0/15') + ' && ' + text('[data-training-build]', 'Woodcutter') + ' && ' + text('.day', '0:00') + ' && ' + text('.map-controls', 'Play'), 30000)
  await check('Fresh opening saved', status, 30000)
  await control('.new-island')
  await button('.restart-panel', 'Custom map')
  await check('Demo picker restored after training', ready, 15000)
  await choose('single', '448 × 448')
  await check('Authored Amazons objective', text(review, 'Defeat player 2') + ' && ' + text(review, 'amazon'))
  await check('Readable briefing', text('[data-map-story]', 'destroy every Roman tower'))
  await control('[data-map-hint] summary')
  await check('Localized hint', text('[data-map-hint] p', 'heavier weapons'))
  await shot('mission')
  await button(review, 'Start map')
  await check('Mission autosaved', status, 40000)
  await check('Amazon settlement started', text('.brand small', 'AMAZON SETTLEMENT'))
  await control('.new-island')
  await button(choices, 'Remove maps')
  await check('Picker reset on removal', fileReady + ' && !(' + ready + ')')
  await button('.restart-panel', 'Cancel')
  await open()
  await check('Removal survives reload', fileReady + ' && !(' + ready + ')')
  await button('.restart-panel', 'Cancel')
  await check('Removing originals preserves the loaded settlement', text('.brand small', 'AMAZON SETTLEMENT'))
  await button('header', 'Guide')
  await check('Map name and briefing survive without stored originals', text('[data-map-guide] h2', 'Amazons against Rome') + ' && ' + text('[data-map-story]', 'destroy every Roman tower'))
  await control('[data-map-hint] summary')
  await button('.preferences', 'FR')
  await check('French mission and hint', text('[data-map-story]', 'les tours romaines') + ' && ' + text('[data-map-hint] p', 'armes plus lourdes'))
  await button('.preferences', 'DE')
  await check('German mission and hint', text('[data-map-story]', 'römischen Türme') + ' && ' + text('[data-map-hint] p', 'schwerere Waffen'))
  await control('[data-original-text] summary')
  await check('Original text and hint retained', text('[data-original-text]', 'Die Römer haben es gewagt') + ' && ' + text('[data-original-text]', 'Unsere Kundschafter'))
  await button('.preferences', 'EN')
  if (cdp.errors.length) throw new Error('Unexpected browser errors ' + JSON.stringify(cdp.errors))
  console.log(`Passed ${steps.length} demo library checks.`)
}
catch (error) {
  await shot('failure').catch(() => {})
  throw error
}
finally {
  await writeFile(resolve(shots, 'demo-library.json'), JSON.stringify({ steps }, null, 2))
  await close()
  await closeSharedBrowsers()
}
