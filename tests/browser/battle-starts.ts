import { closeSharedBrowsers, launch, navigate } from '@stacksjs/testing/browser'
import { mkdir, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { audit } from '@stacksjs/ts-game-engine/simulation'
import { restoreLocalGame } from '../../resources/game/local-game'
import { touchControls } from './touch-controls'
import { playUrl, signInCookie } from './session'

const base = Bun.argv[2] ?? 'http://127.0.0.1:3450/'
const shots = resolve('storage/framework/runtime/shots')
await mkdir(shots, { recursive: true })
const key = 'the-settlers-iii-remake:account:guest:storage:gold-checkpoint:checkpoint'
const { cdp, close } = await launch({ viewport: { width: 390, height: 844, deviceScaleFactor: 1 } })
const steps: string[] = []
const { check, message, shot, button } = touchControls(cdp, shots, 'battle-starts', steps)
let failure: string | undefined

try {
  const cookie = await signInCookie(base)
  await cdp.send('Network.setCookie', { ...cookie, url: base, httpOnly: true })
  await cdp.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, mobile: true, deviceScaleFactor: 1 })
  await cdp.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 3 })
  await cdp.send('Network.setCacheDisabled', { cacheDisabled: true })
  if (!await navigate(cdp, new URL('login', base).href)) throw new Error('Login did not open')
  const saved = `localStorage.getItem(${JSON.stringify(key)})`
  if (!await navigate(cdp, playUrl(base))) throw new Error('Play did not open')
  await check('The settlement is ready', "[...document.querySelectorAll('header button:enabled')].some(b => b.textContent.trim() === 'Saved games')", 25000)
  await button('header', 'New settlement')
  await button('.restart-panel', 'Skirmish')
  await check('Workers are the default', "document.querySelector('#skirmish-army')?.value === 'none'")
  await cdp.evaluate(`(() => {
    const field = document.querySelector('#skirmish-army')
    field.value = 'patrol'
    field.dispatchEvent(new Event('input', {bubbles:true}))
    field.dispatchEvent(new Event('change', {bubbles:true}))
    const seed = document.querySelector('#skirmish-seed')
    seed.value = '71'
    seed.dispatchEvent(new Event('input', {bubbles:true}))
    return true
  })()`)
  await check('The player knows the composition', "[...document.querySelectorAll('.guide-note')].some(p=>p.getClientRects().length && p.textContent.includes('3 swordsmen'))")
  await button('.restart-panel', 'Launch Skirmish')
  await message('Settlement saved on this device.')
  await button('.map-controls', 'Pause')
  await check('The army panel opens with seven soldiers', `[...document.querySelectorAll('[data-troops]')].reduce((n,el)=>n+Number(el.dataset.troops),0) === 7`)
  await check('The new skirmish has the chosen seed', "document.querySelector('.map-seed')?.textContent.includes('71')")
  await button('header', 'Save')
  await message('Settlement saved on this device.')
  const checkpoint = () => cdp.evaluate<string>(`JSON.parse(${saved}).current.text`)
  const patrol = await checkpoint()
  await button('header', 'New settlement')
  await button('.restart-panel', 'Quick play')
  await button('.restart-panel', 'Play High Meadow')
  await check('The opening progresses', "document.querySelector('progress[aria-label]')?.value > 0")
  await button('.restart-panel', 'Cancel battle')
  await check('Cancel keeps the player on the same map', "![...document.querySelectorAll('.restart-panel')].some(p=>p.getClientRects().length) && document.querySelector('.map-seed')?.textContent.includes('71')")
  if (await checkpoint() !== patrol) throw new Error('Cancellation replaced the autosave')
  await button('header', 'New settlement')
  await button('.restart-panel', 'Play High Meadow')
  await check('Play opens at the wounded patrol', `document.querySelector('[data-wounded="58"]')?.textContent.includes('190/200 HP')`, 60000)
  await check('Paused for the rescue', `[...document.querySelectorAll('.map-controls [aria-pressed=true]')].some(b=>b.textContent.trim()==='Play')`)
  await message('Settlement saved on this device.')
  const battle = restoreLocalGame(await checkpoint())
  try {
    if (battle.session.checksum() !== '549f5e92' || audit(battle.session.context).length) throw new Error('Unexpected opening')
  }
  finally { battle.session.dispose() }
  await check('The rescue order is visible directly on the map', `(() => {
    const b = document.querySelector('.map-caption button')
    if (!b?.textContent.includes('Send #58 to healer')) return false
    const r = b.getBoundingClientRect()
    return r.height >= 44 && b.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2))
  })()`)
  await shot('rescue')
  if (!await navigate(cdp, playUrl(base))) throw new Error('Reload failed')
  await message('Your settlement has been restored.')
  await check('Reload preserves the decision and the battle name', `document.querySelector('.map-location')?.textContent.includes('High Meadow') && document.querySelector('.map-caption button')?.textContent.includes('Send #58 to healer')`)
  await button('.main-menu', 'Settlers')
  await button('.category-list', 'Military')
  for (const response of ['Group 1 selected.', 'Centered on group 1.']) {
    await button('.map-controls', 'Orders')
    await button('.unit-groups', 'Group 1, 2 soldiers')
    await message(response)
  }
  await button('.map-caption', 'Send #58 to healer')
  await check('There is no duplicate order after treatment starts', "!document.querySelector('.map-caption button')")
  await check('The wounded pikeman reserved a bed', `document.querySelector('.clinic')?.textContent.includes('Patient #58')`)
  await button('.map-controls', '4x')
  await check('The pikeman reached the healer', `!document.querySelector('[data-wounded="58"]') && document.querySelector('.clinic')?.textContent.includes('Patient #58') === false`, 50000)
  await button('.map-controls', 'Pause')
  await button('header', 'Save')
  await message('Settlement saved on this device.')
  const after = restoreLocalGame(await checkpoint())
  try {
    const patient = after.session.state.settlers.get(58)?.soldier
    if (audit(after.session.context).length || patient?.health !== 200 || patient.treatment) throw new Error('Pikeman did not recover')
  }
  finally { after.session.dispose() }
  await button('header', 'New settlement')
  await button('.restart-panel', 'Restart this game')
  await button('[data-restart-confirm]', 'Restart this game')
  await check('Restart returns the wounded patrol and rescue decision', `document.querySelector('[data-wounded="58"]')?.textContent.includes('190/200 HP') && document.querySelector('.map-caption button')?.textContent.includes('Send #58 to healer')`, 30000)
  await message('Settlement saved on this device.')
  const retry = restoreLocalGame(await checkpoint())
  try {
    if (retry.session.checksum() !== '549f5e92' || retry.troops.groupSizes().slice(0, 3).join() !== '2,4,6')
      throw new Error('Unexpected patrol or group sizes after restart')
  }
  finally { retry.session.dispose() }
  const recordings = Bun.argv[3]
  if (recordings) {
    await button('header', 'Saved games')
    await button('.saves-panel', 'Replays')
    for (const [file, checksum, victory] of [
      ['High-Meadow.replay.json', '2b09192e', false],
      ['High-Meadow-Victory.replay.json', '41c7d680', true],
    ] as const) {
      await check('Replay file control ready', '!!document.querySelector("#replay-file:enabled")')
      const { root } = await cdp.send<{ root: { nodeId: number } }>('DOM.getDocument')
      const { nodeId } = await cdp.send<{ nodeId: number }>('DOM.querySelector', { nodeId: root.nodeId, selector: '#replay-file' })
      await cdp.send('DOM.setFileInputFiles', { nodeId, files: [resolve(recordings, file)] })
      await check(file + ' opens paused', "document.querySelector('.replay-status')?.textContent.includes('Paused')", 30000)
      await cdp.evaluate(`(() => {
        const bar = document.querySelector('.replay-controls input[type=range]')
        bar.value = bar.max
        bar.dispatchEvent(new Event('change', { bubbles: true }))
      })()`)
      await check(file + ' verifies at ' + checksum, `document.querySelector('.replay-status')?.textContent.includes('${checksum}')`, 120000)
      await check('Only the conquest ends in victory', victory
        ? "document.querySelector('.replay-outcome')?.textContent.includes('Victory')"
        : "!document.querySelector('.replay-outcome')")
      await shot(victory ? 'victory-replay' : 'rescue-replay')
      await button('.replay-controls', 'Close replay')
    }
  }
  if (cdp.errors.length) throw new Error('Unexpected browser errors ' + JSON.stringify(cdp.errors))
}
catch (error) {
  failure = String(error) + ' ' + await cdp.evaluate<string>(`[document.querySelector('.advisor p'), document.querySelector('#map-seed-error'), document.querySelector('.clinic')].map(e => e?.textContent.trim()).join(' ')`).catch(() => '')
  await shot('failure').catch(() => {})
}
finally {
  await writeFile(resolve(shots, 'battle-starts.json'), JSON.stringify({ steps, failure, errors: [...cdp.errors] }, null, 2))
  await close()
  await closeSharedBrowsers()
}
if (failure) throw new Error(failure)
console.log(`Passed ${steps.length} battle-starts checks.`)
