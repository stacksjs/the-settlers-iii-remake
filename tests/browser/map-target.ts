import { closeSharedBrowsers, launch, navigate } from '@stacksjs/testing/browser'
import { mkdir, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { newSession } from '../../resources/game/controller'
import { audit, save } from '@stacksjs/ts-game-engine/simulation'
import { restoreLocalGame } from '../../resources/game/local-game'
import { touchControls } from './touch-controls'
import { playUrl, signInCookie } from './session'

const base = Bun.argv[2] ?? 'http://127.0.0.1:3450/'
const shots = resolve('storage/framework/runtime/shots')
await mkdir(shots, { recursive: true })
const key = 'the-settlers-iii-remake:account:guest:storage:gold-checkpoint:checkpoint'
const s = newSession(43)
const castle = [...s.state.buildings.values()][0]!
const text = JSON.stringify(save(s))
s.dispose()
const sha256 = Bun.SHA256.hash(text, 'hex')
const { cdp, close } = await launch({ viewport: { width: 390, height: 844, deviceScaleFactor: 1 } })
const steps: string[] = []
const { check, message, shot, button, control, press } = touchControls(cdp, shots, 'map-target', steps)
const aim = 'document.querySelector(".aim-panel output")'
const at = (x: number, y: number) => `${aim}?.dataset.x === "${x}" && ${aim}?.dataset.y === "${y}"`
const sizes = `(() => {
  const panel = document.querySelector('.aim-panel')
  if (!panel || panel.scrollWidth > panel.clientWidth || panel.getBoundingClientRect().right > innerWidth) return false
  if (panel.querySelector('output')?.getBoundingClientRect().height > 30) return false
  const buttons = [...panel.querySelectorAll('button')]
  return buttons.length === 8 && buttons.every(b => {
    const r = b.getBoundingClientRect()
    return r.width >= 44 && r.height >= 44 && b.scrollWidth <= b.clientWidth
  })
})()`
const choose = async () => {
  await control('.building-choice[title]:first-child')
  await check('Construction can be cancelled from the map', '!!document.querySelector(".cancel-orders")')
  await control('.fine-aim')
  await check('All six directions and confirmation fit', sizes)
}
async function fill(id: string, text: string) {
  await cdp.evaluate(`document.getElementById(${JSON.stringify(id)}).select()`)
  await cdp.send('Input.insertText', { text })
}
const dialogFits = `(() => {
  const box = document.querySelector('[data-map-places]')
  return box && box.scrollWidth <= box.clientWidth && [...box.querySelectorAll('input,button')].every(el => {
    const r = el.getBoundingClientRect()
    return r.width >= 44 && r.height >= 44 && r.left >= 0 && r.right <= innerWidth
  })
})()`
let failure: string | undefined
try {
  const cookie = await signInCookie(base)
  await cdp.send('Network.setCookie', { ...cookie, url: base, httpOnly: true })
  await cdp.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, mobile: true, deviceScaleFactor: 1 })
  await cdp.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 3 })
  if (!await navigate(cdp, new URL('login', base).href)) throw new Error('Login did not open')
  await cdp.evaluate(`localStorage.setItem(${JSON.stringify(key)}, ${JSON.stringify(JSON.stringify({ version: 2, current: { generation: 1, sha256, text } }))}); true`)
  if (!await navigate(cdp, playUrl(base))) throw new Error('Play did not open')
  await message('Your settlement has been restored.')
  await button('.map-controls', 'Pause')
  await choose()
  const { x, y } = await cdp.evaluate<{ x: number, y: number }>(`({x:Number(${aim}.dataset.x), y:Number(${aim}.dataset.y)})`)
  await control('.aim-location')
  await check('Tile entry opens on the active preview', `document.querySelector('#place-x')?.value === "${x}" && document.querySelector('#place-y')?.value === "${y}"`)
  await fill('place-name', 'Timber')
  await control('.place-save')
  await check('The saved place appears with its coordinates', `document.querySelector('.place-visit')?.textContent.includes('Timber') && ${dialogFits}`)
  await shot('places')
  await fill('place-x', '9999')
  await check('Out-of-bounds tiles cannot be visited', '!!document.querySelector(".place-preview:disabled")')
  await fill('place-x', '0')
  await fill('place-y', '0')
  await control('.place-preview')
  await check('Visiting an unexplored corner keeps construction in preview', at(0, 0) + ' && !!document.querySelector(".aim-confirm:disabled") && document.activeElement.matches(".island-map")')
  await press('g', 'KeyG')
  await check('The map shortcut reopens saved places', dialogFits)
  await control('.place-visit')
  await check('Returning to a saved place restores the target', at(x, y))
  await button('.aim-panel', 'Northwest')
  await check('Northwest moves one tile', at(x - 1, y - 1))
  await button('.aim-panel', 'Southeast')
  await check('Returning to the suggested tile preserves the preview', at(x, y))
  await button('.map-controls', 'Center on the castle')
  await check('An occupied site cannot be confirmed', at(castle.x, castle.y) + ' && !!document.querySelector(".aim-confirm:disabled")')
  await message('Leave room for nearby buildings.')
  await shot('blocked')
  const p = await cdp.evaluate<{ x: number, y: number }>(`(() => {
    const canvas = document.querySelector('.island-map')
    canvas.scrollIntoView({block:'center', behavior:'instant'})
    const r = canvas.getBoundingClientRect()
    return {x:r.left + r.width/2 + 80, y:r.top + r.height/2}
  })()`)
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [p] })
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
  await check('A tap changes the preview without placing a site', `${aim} && !(${at(castle.x, castle.y)})`)
  await cdp.evaluate(`(() => {
    const canvas = document.querySelector('.island-map')
    for (let i = 0; i < 120; i++) canvas.dispatchEvent(new KeyboardEvent('keydown', {key:'ArrowLeft', bubbles:true}))
  })()`)
  await check('West is disabled at the map edge', `${aim}?.dataset.x === '0' && document.querySelector('.aim-step[aria-label="West"]')?.disabled`)
  await check('The red target ring is visible between the toolbar and dispatch', `(() => {
    const canvas = document.querySelector('.island-map')
    const r = canvas.getBoundingClientRect()
    const top = Math.ceil(document.querySelector('.aim-panel').getBoundingClientRect().bottom - r.top)
    const bottom = Math.floor(document.querySelector('.advisor').getBoundingClientRect().top - r.top)
    const pixels = canvas.getContext('2d').getImageData(0, top, canvas.width, bottom - top).data
    let red = 0
    for (let i = 0; i < pixels.length; i += 4)
      if (pixels[i] === 255 && pixels[i + 1] === 152 && pixels[i + 2] === 118) red++
    return red > 30
  })()`)
  await shot('edge')
  await press('ArrowRight')
  await check('Keyboard and touch share a cursor', `${aim}?.dataset.x === '1'`)
  await button('.map-controls', 'Cancel order')
  await check('Cancellation returns to inspection and restores focus', `!document.querySelector('.aim-panel,.building-choice[aria-pressed=true]') && document.activeElement.matches('.island-map')`)
  await choose()
  await check('The available site was preserved', at(x, y) + ' && !!document.querySelector(".aim-confirm:enabled")')
  await shot('ready')
  await control('.aim-confirm')
  await message('site placed.')
  await check('Confirmation releases the tool', '!!document.querySelector(".open-orders") && !document.querySelector(".aim-panel")')
  await button('header', 'Save')
  await message('Settlement saved on this device.')
  const restored = restoreLocalGame(await cdp.evaluate<string>(`JSON.parse(localStorage.getItem(${JSON.stringify(key)})).current.text`))
  const final = restored.session
  try {
    if (JSON.stringify(restored.places.list()) !== JSON.stringify([{ x, y, name: 'Timber' }])) throw new Error('Place missing from save')
    steps.push('The saved place follows the settlement')
    const sites = [...final.state.buildings.values()].filter(b => b.type !== 'castle')
    if (audit(final.context).length || sites.length !== 1 || sites[0]?.x !== x || sites[0]?.y !== y) throw new Error('The saved settlement does not match the confirmed site')
    steps.push('Only the confirmed site was saved and the inventory audit passed')
  }
  finally { final.dispose() }
  await control('.open-places')
  await check('Places open from the minimap without an order', dialogFits)
  await control('.place-remove')
  await check('Removing a saved place updates the list', '!document.querySelector(".place-visit")')
  await press('Escape')
  await check('Escape returns to inspection', '!document.querySelector("[data-map-places]") && document.activeElement.matches(".island-map")')
  await button('header', 'Guide')
  await button('.preferences', 'Larger text')
  await button('.preferences', 'High contrast borders')
  for (const [lang, back, cancel, build] of [
    ['DE', 'Zurück zur Siedlung', 'Befehl abbrechen', 'Bauen'],
    ['FR', 'Retour à la colonie', 'Annuler l’ordre', 'Construire'],
  ] as const) {
    if (lang === 'FR') await button('header', 'Hilfe')
    await button('.preferences', lang)
    await button('.guide-panel', back)
    if (lang === 'FR') await cdp.send('Emulation.setDeviceMetricsOverride', { width: 320, height: 640, mobile: true, deviceScaleFactor: 1 })
    await choose()
    await check(lang + ' shows a localized building name and action in large text', `(() => {
      const name = document.querySelector('.aim-name')
      return name && name.textContent === document.querySelector('.building-choice strong').textContent
        && parseFloat(getComputedStyle(name).fontSize) >= 15
        && document.querySelector('.aim-confirm').textContent.trim() === ${JSON.stringify(build)}
    })()`)
    await shot(lang)
    await control('.aim-location')
    await check(lang + ' coordinate entry fits in large text', dialogFits)
    await shot(lang + '-places')
    await press('Escape')
    await check('Closing places keeps the active tool', sizes + ' && !document.querySelector("[data-map-places]")')
    await button('.map-controls', cancel)
  }
  if (cdp.errors.length) throw new Error('Unexpected browser errors')
}
catch (error) {
  failure = String(error)
  await shot('failure').catch(() => {})
}
finally {
  await writeFile(resolve(shots, 'map-target.json'), JSON.stringify({ sha256, steps, failure, errors: [...cdp.errors] }, null, 2))
  await close()
  await closeSharedBrowsers()
}
if (failure) throw new Error(failure)
console.log(`Passed ${steps.length} map targeting checks.`)
