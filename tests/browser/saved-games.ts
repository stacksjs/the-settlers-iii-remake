import { closeSharedBrowsers, launch, navigate } from '@stacksjs/testing/browser'
import { mkdir, mkdtemp, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { resolve } from 'node:path'
import { CampaignProgress } from '../../resources/game/campaigns'
import type { Replay } from '@stacksjs/ts-game-engine/simulation'
import { PUBLISHED_RULES, verify } from '@stacksjs/ts-game-engine/simulation'
import { createLocalGame, restoreLocalGame } from '../../resources/game/local-game'
import { createSaveCopy, readSaveFile } from '../../resources/game/saved-games'
import { anchors, order, place, session, until } from '../fixtures/engine'
import { borderWatch } from '../fixtures/border-watch'
import { playUrl, signInCookie } from './session'

const base = Bun.argv[2] ?? 'http://127.0.0.1:3450/'
const shots = resolve('storage/framework/runtime/shots')
await mkdir(shots, { recursive: true })
const downloads = await mkdtemp(resolve(tmpdir(), 'settlement-export-'))
const { cdp, close } = await launch({ viewport: { width: 1280, height: 800, deviceScaleFactor: 1 } })
const steps: string[] = []
let failure: string | undefined
async function check(message: string, inspect: () => Promise<boolean>, timeout = 5000) {
  const deadline = performance.now() + timeout
  while (!await inspect()) {
    if (performance.now() >= deadline) throw new Error(message)
    await Bun.sleep(50)
  }
  steps.push(message)
}
const visible = (selector: string, text = '', timeout = 5000) => check(`${selector} shows ${text}`, () => cdp.evaluate<boolean>(`[...document.querySelectorAll(${JSON.stringify(selector)})].some(el => el.getClientRects().length && el.textContent.includes(${JSON.stringify(text)}))`), timeout)
async function click(panel: string, label: string) {
  const at = await cdp.evaluate<{ x: number, y: number } | null>(`(async () => {
    const button = [...document.querySelectorAll(${JSON.stringify(panel + ' button')})].find(b => b.textContent.trim() === ${JSON.stringify(label)} && !b.disabled)
    if (!button) return null
    button.scrollIntoView({block:'center', inline:'nearest', behavior:'instant'})
    // Wait two frames so Chrome's compositor and ReplayViewer's ResizeObserver settle before hit-testing.
    await new Promise(requestAnimationFrame)
    await new Promise(requestAnimationFrame)
    const r = button.getBoundingClientRect(), x = r.left + r.width/2, y = r.top + r.height/2
    return button.contains(document.elementFromPoint(x,y)) ? { x, y } : null
  })()`)
  if (!at) throw new Error(`Cannot click ${label} in ${panel}`)
  for (const type of ['mousePressed', 'mouseReleased'])
    await cdp.send('Input.dispatchMouseEvent', { type, ...at, button: 'left', clickCount: 1 })
  steps.push(label)
  await Bun.sleep(90)
}
async function capture(name: string) {
  const screen = await cdp.send<{ data: string }>('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false })
  await writeFile(resolve(shots, `saved-games-${name}.png`), Buffer.from(screen.data, 'base64'))
}
const panel = '.saves-panel'
const back = () => click(panel, 'Back to game')
async function open() {
  await click('header', 'Saved games')
  await visible('#save-file:not(:disabled)')
}
async function saveAs(name: string) {
  await cdp.evaluate(`document.querySelector('#save-name').focus()`)
  await cdp.send('Input.insertText', { text: name })
  await visible('.saves-panel .primary-button:not(:disabled)', 'Save a copy')
  await click(panel, 'Save a copy')
}
async function upload(path: string, selector = '#save-file') {
  const { root } = await cdp.send<{ root: { nodeId: number } }>('DOM.getDocument')
  const { nodeId } = await cdp.send<{ nodeId: number }>('DOM.querySelector', { nodeId: root.nodeId, selector })
  await cdp.send('DOM.setFileInputFiles', { nodeId, files: [path] })
}
try {
  const cookie = await signInCookie(base, 'third')
  await cdp.send('Network.setCookie', { ...cookie, url: base, httpOnly: true })
  await cdp.send('Page.setDownloadBehavior', { behavior: 'allow', downloadPath: downloads })
  if (!await navigate(cdp, playUrl(base))) throw new Error('Play did not open')
  await visible('.new-island:not(:disabled)', '', 20000)
  await click('header', 'New settlement')
  await click('.restart-panel', 'Campaigns (73)')
  await cdp.evaluate(`(() => {
    const group = document.querySelector('#campaign-group')
    group.value = 'base-roman'
    group.dispatchEvent(new Event('change', { bubbles: true }))
  })()`)
  await visible('[aria-label="Mission briefing"]', '10 gold bars')
  await check('The mission button shows its entire label', () => cdp.evaluate<boolean>(`(() => {
    const b = [...document.querySelectorAll('.restart-panel .primary-button')].find(el => el.textContent === 'Start Mission')
    return b && b.scrollWidth <= b.clientWidth && b.scrollHeight <= b.clientHeight && b.getBoundingClientRect().width > 80
  })()`))
  await click('.restart-panel', 'Start Mission')
  await visible('.campaign-name', 'Base Roman 1')
  await open()
  await click(panel, 'Replays')
  await click('.recording-panel', 'Start recording')
  await visible('header button[data-recording=true]')
  await click('.main-menu', 'Settlers')
  await click('.category-list', 'Occupations')
  await click('.specialists', 'Geologist')
  await click('.map-caption', 'Survey suggested mountain')
  await Bun.sleep(550)
  await open()
  await click(panel, 'Replays')
  await click('.recording-panel', 'Stop recording')
  await click('.recording-panel', 'Download replay')
  const findReplay = async () => (await readdir(downloads)).find(name => name.endsWith('.replay.json'))
  await check('The browser downloaded the recording', async () => !!await findReplay())
  const recording = resolve(downloads, (await findReplay())!)
  const replay: Replay = await Bun.file(recording).json()
  const verified = verify(replay, PUBLISHED_RULES)
  if (!verified.ok || verified.ticks < 2 || replay.version !== 2 || !replay.submissions.some(s => s.command.player === 1))
    throw new Error('Bun could not reproduce the recorded survey.')
  steps.push(`Bun verified ${verified.ticks} browser ticks with checksum ${verified.checksum}`)
  await click('.recording-panel', 'Watch replay')
  await visible('.replay-status', 'Paused')
  await click('.replay-controls', 'Step')
  await visible('.replay-tick', `Tick ${replay.start.tick + 1} /`)
  await click('.replay-controls', '4x')
  await visible('.replay-status', verified.checksum, 15000)
  await capture('replay')
  await cdp.evaluate(`(() => {
    const slider = document.querySelector('.replay-controls input[type=range]')
    slider.value = String(Number(slider.min) + 1)
    slider.dispatchEvent(new Event('change', { bubbles: true }))
  })()`)
  await visible('.replay-tick', `Tick ${replay.start.tick + 1} /`)
  await click('.replay-controls', 'Restart')
  await visible('.replay-tick', `Tick ${replay.start.tick} /`)
  await click('.replay-controls', 'Play')
  await visible('.replay-status', verified.checksum, 15000)
  await click('.replay-controls', 'Close replay')
  const altered = resolve(downloads, 'altered.json')
  replay.checksums[0] = replay.checksums[0] === '00000000' ? 'ffffffff' : '00000000'
  await writeFile(altered, JSON.stringify(replay))
  await upload(altered, '#replay-file')
  await visible('.replay-status', 'Paused')
  await click('.replay-controls', 'Step')
  await visible('.replay-status[data-failed=true]', `Replay stopped at tick ${replay.start.tick}.`, 15000)
  await click('.replay-controls', 'Close replay')
  await click('.recording-panel', 'Start recording')
  await visible('.recording-panel [role=alert]', 'replaces the last recording')
  await click('.recording-panel', 'Cancel')
  await click(panel, 'Saved games')
  await saveAs('Ridge')
  await visible('.save-list', 'Ridge')
  await saveAs('Ridge')
  await visible('.saves-panel [role=alert]', 'already in use')
  await click('.save-list', 'Download')
  const file = resolve(downloads, 'Ridge.settlers.json')
  await check('The browser downloaded the campaign', () => Bun.file(file).exists())
  const live = restoreLocalGame((await Bun.file(file).json()).text)
  try {
    if (live.session.state.tick !== replay.end || live.session.checksum() !== verified.checksum)
      throw new Error('Replay playback changed the live settlement.')
    steps.push('The live game stayed at the original tick and checksum through both playbacks.')
  }
  finally { live.session.dispose() }
  await back()
  await click('header', 'New settlement')
  await click('.restart-panel', 'Quick play')
  await click('.restart-panel', 'Play Egyptians')
  await visible('.brand small', 'EGYPTIAN SETTLEMENT')
  await open()
  // Leave the existing named save in place while this isolated Chrome
  // profile runs out of space, then use the recovery action in the dialog.
  const reserve = `save-test-${crypto.randomUUID()}-`
  try {
    const filled = await cdp.evaluate<boolean>(`(() => {
      let index = 0
      for (const size of [65536, 4096, 256]) {
        for (; index < 300; index++) {
          try { localStorage.setItem('${reserve}' + index, 'x'.repeat(size)) }
          catch (error) { if (error.name !== 'QuotaExceededError') throw error; break }
        }
      }
      return index < 300
    })()`)
    if (!filled) throw new Error('Did not reach the browser storage quota.')
    await saveAs('Delta')
    await visible('.saves-panel [role=alert]', 'Choose Download current game')
    await visible('.save-list', 'Ridge')
    await click(panel, 'Download current game')
    const rescue = Bun.file(resolve(downloads, 'Delta.settlers.json'))
    await check('Downloaded with device storage full', () => rescue.exists())
    const saved = await readSaveFile(rescue, new AbortController().signal)
    const restored = restoreLocalGame(saved.text)
    try {
      if (saved.name !== 'Delta' || restored.session.state.players[0]?.civilization !== 'egyptian')
        throw new Error('The downloaded game was not the Egyptian settlement.')
      steps.push('Restored the unsaved Egyptian settlement from the downloaded file')
    }
    finally { restored.session.dispose() }
  }
  finally {
    await cdp.evaluate(`Object.keys(localStorage).filter(k => k.startsWith('${reserve}')).forEach(k => localStorage.removeItem(k))`)
  }
  await click(panel, 'Save a copy')
  await visible('.save-list', 'Delta')
  await capture('desktop')
  await back()
  await click('header', 'Save')
  await visible('[role=status]', 'Settlement saved on this device.')
  if (!await navigate(cdp, playUrl(base))) throw new Error('Play did not reload')
  await visible('.new-island:not(:disabled)', '', 20000)
  await visible('.brand small', 'EGYPTIAN SETTLEMENT')
  await open()
  await visible('.save-list', 'Ridge')
  await visible('.save-list', 'Delta')
  await click('.save-list li:last-child', 'Load')
  await visible('.save-preview', 'Ridge')
  await click('.save-preview', 'Cancel')
  await visible('.brand small', 'EGYPTIAN SETTLEMENT')
  await click('.save-list li:last-child', 'Load')
  await click('.save-preview', 'Load settlement')
  await visible('.campaign-name', 'Base Roman 1')
  await visible('.map-button[aria-pressed=true]', 'Play')
  await open()
  await click('.save-list li:last-child', 'Remove')
  await click('.save-preview', 'Remove copy')
  await visible('.saves-panel [role=status]', 'Copy removed.')
  await check('Only Delta remains', () => cdp.evaluate<boolean>(`document.querySelectorAll('.save-list li').length === 1 && document.querySelector('.save-list strong').textContent === 'Delta'`))
  await click('.save-list', 'Load')
  await click('.save-preview', 'Load settlement')
  await visible('.brand small', 'EGYPTIAN SETTLEMENT')
  await cdp.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, mobile: true, deviceScaleFactor: 1 })
  await check('All phone header controls fit without horizontal scrolling', () => cdp.evaluate<boolean>(`(() => {
    const nav = document.querySelector('header nav')
    return nav.scrollWidth <= nav.clientWidth && nav.getBoundingClientRect().right <= innerWidth && [...nav.querySelectorAll('button')].every(b => b.getBoundingClientRect().height >= 44)
  })()`))
  await open()
  await capture('phone')
  await click(panel, 'Replays')
  await upload(recording, '#replay-file')
  await visible('.replay-status', 'Paused')
  await check('The phone replay controls fit and have touch targets', () => cdp.evaluate<boolean>(`(() => {
    const panel = document.querySelector('.saves-panel')
    return panel.scrollWidth <= panel.clientWidth && [...panel.querySelectorAll('.replay-buttons button')].every(b => {
      const rect = b.getBoundingClientRect()
      return rect.width >= 44 && rect.height >= 44 && b.scrollWidth <= b.clientWidth
    })
  })()`))
  const midpoint = await cdp.evaluate<{ x: number, y: number }>(`(() => {
    const canvas = document.querySelector('.replay-stage canvas')
    canvas.scrollIntoView({block:'center',behavior:'instant'})
    const box = canvas.getBoundingClientRect()
    return { x: box.left + box.width / 2, y: box.top + box.height / 2 }
  })()`)
  const frame = () => cdp.evaluate<number>(`(() => {
    const canvas = document.querySelector('.replay-stage canvas')
    const bytes = canvas.getContext('2d').getImageData(0,0,canvas.width,canvas.height).data
    let hash = 0
    for (let i = 0; i < bytes.length; i += 68) hash = Math.imul(hash, 31) + bytes[i] | 0
    return hash
  })()`)
  const beforeZoom = await frame()
  await cdp.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 2 })
  for (const [type, span] of [['touchStart', 40], ['touchMove', 75], ['touchEnd', 0]] as const) {
    const touchPoints = span ? [-1, 1].map((sign, i) => ({ id: i + 1, x: midpoint.x + sign * span, y: midpoint.y })) : []
    await cdp.send('Input.dispatchTouchEvent', { type, touchPoints })
  }
  await check('Pinching changes the paused replay image', async () => await frame() !== beforeZoom)
  await visible('.replay-tick', `Tick ${replay.start.tick} /`)
  await visible('.replay-status', 'Paused')
  await cdp.send('Emulation.setTouchEmulationEnabled', { enabled: false })
  await click('.replay-controls', '4x')
  await visible('.replay-status', verified.checksum, 15000)
  await capture('replay-phone')
  await click('.replay-controls', 'Close replay')
  await visible('.brand small', 'EGYPTIAN SETTLEMENT')
  await click(panel, 'Saved games')
  const broken = resolve(downloads, 'broken.json')
  await writeFile(broken, '{')
  await upload(broken)
  await visible('.saves-panel [role=alert]', 'unreadable')
  await visible('.brand small', 'EGYPTIAN SETTLEMENT')
  const watch = borderWatch()
  const warningFile = resolve(downloads, 'border-watch.settlers.json')
  try {
    const game = createLocalGame(watch)
    const copy = createSaveCopy('Border watch', 'Two visible soldiers', game.save(), new CampaignProgress())
    await writeFile(warningFile, JSON.stringify(copy))
    steps.push(`Border watch checksum ${watch.checksum()}`)
  }
  finally { watch.dispose() }
  await upload(warningFile)
  await visible('.save-preview', 'Border watch')
  await click('.save-preview', 'Load settlement')
  await visible('.invader-warning', 'Enemy units on your land (2)')
  await check('The full enemy warning fits above the dispatch and beside History', () => cdp.evaluate<boolean>(`(() => {
    const button = document.querySelector('.invader-warning')
    const rect = button.getBoundingClientRect()
    const range = document.createRange()
    range.selectNodeContents(button)
    const text = range.getBoundingClientRect()
    return rect.height >= 44 && text.left >= rect.left && text.right <= rect.right && text.bottom <= rect.bottom
      && rect.bottom <= document.querySelector('.advisor p').getBoundingClientRect().top
      && rect.right <= document.querySelector('.history-button').getBoundingClientRect().left
  })()`))
  for (const position of ['30, 42', '52, 38', '30, 42']) {
    await click('.advisor', 'Enemy units on your land (2)')
    await visible(`.island-map[aria-label*="Tile ${position}."]`)
    await visible('.map-button[aria-pressed=true]', 'Play')
  }
  await capture('border-watch')
  await open()
  await upload(file)
  await visible('.save-preview', 'Ridge')
  await click('.save-preview', 'Load settlement')
  await visible('.map-location', 'Base Roman 1')
  await check('The previous settlement warning cleared', () => cdp.evaluate<boolean>(`!document.querySelector('.invader-warning')?.getClientRects().length`))
  await visible('.map-button[aria-pressed=true]', 'Play')
  // Exercise live recovery on the phone through an ordinary imported save.
  const stalled = session({ goods: { stone: 10, plank: 8, hammer: 2, saw: 1, log: 2 }, settlers: { carrier: 12 } })
  const stalledFile = resolve(downloads, 'stalled.settlers.json')
  try {
    order(stalled, 'settings', { settings: { builderLimit: 0, distribution: { log: { sawmill: 0 } } } })
    const id = place(stalled, 'sawmill', anchors.west)
    until(stalled, () => [...stalled.state.stacks.values()].filter(p => p.building === id).reduce((sum, p) => sum + p.amount, 0) === 7, 800)
    const copy = createSaveCopy('Idle mill', 'Waiting for a builder', createLocalGame(stalled).save(), new CampaignProgress())
    await writeFile(stalledFile, JSON.stringify(copy))
  }
  finally { stalled.dispose() }
  await open()
  await upload(stalledFile)
  await visible('.save-preview', 'Idle mill')
  await click('.save-preview', 'Load settlement')
  await visible('.needs-panel button', 'Builder limit is zero')
  const alert = await cdp.evaluate<string>(`document.querySelector('.needs-panel button').textContent.trim()`)
  await click('.needs-panel', alert)
  await visible('.inspector h2', 'Sawmill')
  await visible('.island-map[aria-label*="Tile 30, 42."]')
  await visible('.site-position', 'Site 1 of 1')
  await check('Opening a workplace keeps the inspector visible on the phone', () => cdp.evaluate<boolean>(`(() => {
    const button = document.querySelector('.enable-crew')
    const r = button.getBoundingClientRect()
    return r.top >= 0 && r.bottom <= innerHeight && button.contains(document.elementFromPoint(r.left + r.width/2, r.top + r.height/2))
  })()`))
  await capture('stalled')
  await click('.inspector', 'Set builder limit to 1')
  await click('.map-controls', '4x')
  await visible('.building-status', 'Deliveries off for log', 30000)
  await visible('.supply-list', 'Available elsewhere 2')
  await click('.inspector', 'Enable deliveries to all · Sawmill')
  await check('The first plank is on the doorstep and the alert cleared', () => cdp.evaluate<boolean>(`[...document.querySelectorAll('.stock-list li')].some(li => /output plank/i.test(li.textContent) && /[12]\\//.test(li.textContent)) && !document.querySelector('.needs-panel button')?.getClientRects().length`), 15000)
  await capture('resumed')
  const temple = session({ goods: { stone: 30, plank: 30, hammer: 3, wine: 10, sword: 1 }, settlers: { carrier: 26 } })
  const templeFile = resolve(downloads, 'promotions.settlers.json')
  try {
    place(temple, 'small-temple', anchors.west)
    place(temple, 'barracks', anchors.south)
    until(temple, () => temple.state.players[0]!.religion?.manna === 10, 9000)
    // Finish the offering cooldown so the shortage points to this temple.
    temple.advance(605)
    const copy = createSaveCopy('Temple', 'First promotion', createLocalGame(temple).save(), new CampaignProgress())
    await writeFile(templeFile, JSON.stringify(copy))
  }
  finally { temple.dispose() }
  await open()
  await upload(templeFile)
  await visible('.save-preview', 'Temple')
  await click('.save-preview', 'Load settlement')
  await visible('.needs-panel button', 'Waiting for wine')
  await click('.needs-panel', await cdp.evaluate<string>(`document.querySelector('.needs-panel button').textContent.trim()`))
  await visible('.military-workplace', 'Manna 10')
  await click('.military-workplace', 'Recruitment and promotions')
  await visible('.army-panel:focus', 'Manna 10')
  const swords = '.army-panel li[data-profession="swordsman"]'
  await click(swords, 'Promote')
  await visible(swords, 'rank 2')
  await visible('.army-panel', 'Manna 0')
  await click(swords, 'Recruit')
  await click('.map-controls', '4x')
  await visible(swords + '[data-troops="1"]', 'rank 2', 15000)
  await capture('promoted')
  if (cdp.errors.length) throw new Error('Console errors during save checks.')
}
catch (error) {
  failure = String(error)
  const diag = await cdp.evaluate<string>(`JSON.stringify({
    replayStatus: document.querySelector('.replay-status')?.textContent ?? null,
    replayFailedAttr: document.querySelector('.replay-status')?.getAttribute('data-failed') ?? null,
    replayTick: document.querySelector('.replay-tick')?.textContent ?? null,
    alerts: [...document.querySelectorAll('[role=alert]')].map(e => e.textContent?.trim()),
  })`).catch(() => '')
  if (diag) steps.push(`diag ${diag}`)
  await capture('failure').catch(() => {})
}
finally {
  await writeFile(resolve(shots, 'saved-games.json'), JSON.stringify({ steps, failure, errors: [...cdp.errors] }, null, 2))
  await close()
  await closeSharedBrowsers()
  await rm(downloads, { recursive: true, force: true })
}
if (failure) throw new Error(failure)
console.log(`Passed ${steps.length} saved game checks, including a file round trip.`)
