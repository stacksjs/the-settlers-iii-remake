import { closeSharedBrowsers, launch, navigate } from '@stacksjs/testing/browser'
import { mkdir, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import process from 'node:process'
import { SeatReader, type SeatPacket } from '@stacksjs/ts-game-engine/netcode/seat-frame'
import { signInCookie } from './session'

// Two signed-in players, two real browsers, one match over Stacks realtime:
// host, join by code, start from the lobby, build on both sides, and confirm
// that each player verifies its own view, including changes of alliance.
const base = process.argv[2] ?? 'http://127.0.0.1:3450/'
const at = (path: string): string => new URL(path, base).href
const shots = resolve('storage/framework/runtime/shots')
await mkdir(shots, { recursive: true })
const steps: { who: string, action: string, label: string, ok: boolean }[] = []

type Cdp = Awaited<ReturnType<typeof launch>>['cdp']
const players = await Promise.all((['default', 'guest'] as const).map(async (who, index) => {
  const { cdp, close } = await launch({ viewport: { width: 1280, height: 800, deviceScaleFactor: 1 } })
  const session = await signInCookie(base, who)
  await cdp.send('Network.setCookie', { name: session.name, value: session.value, url: base, httpOnly: true })
  return { who: index === 0 ? 'host' : 'guest', cdp, close }
}))
const [host, guest] = players as [typeof players[0], typeof players[0]]

const check = async (player: typeof host, label: string, expression: string, timeout = 8000): Promise<void> => {
  const deadline = performance.now() + timeout
  for (;;) {
    if (await player.cdp.evaluate<boolean>(expression)) { steps.push({ who: player.who, action: 'assert', label, ok: true }); return }
    if (performance.now() >= deadline) { steps.push({ who: player.who, action: 'assert', label, ok: false }); throw new Error(`Multiplayer (${player.who}): ${label}`) }
    await Bun.sleep(50)
  }
}
const point = (cdp: Cdp, selector: string, text?: string) => cdp.evaluate<{ x: number, y: number }>(`(() => {
  const els = [...document.querySelectorAll(${JSON.stringify(selector)})].filter(el => !${JSON.stringify(text ?? '')} || el.textContent.includes(${JSON.stringify(text ?? '')}))
  const el = els[0]; if (!el || el.disabled) throw new Error('Missing enabled control ' + ${JSON.stringify(selector + (text ?? ''))})
  el.scrollIntoView({ block: 'center' }); const r = el.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }
})()`)
const click = async (player: typeof host, selector: string, text?: string): Promise<void> => {
  const p = await point(player.cdp, selector, text)
  await player.cdp.send('Input.dispatchMouseEvent', { type: 'mousePressed', ...p, button: 'left', clickCount: 1 })
  await player.cdp.send('Input.dispatchMouseEvent', { type: 'mouseReleased', ...p, button: 'left', clickCount: 1 })
  steps.push({ who: player.who, action: 'click', label: selector + (text ? ` ${text}` : ''), ok: true })
}
/** Saves a screenshot when SHOT_DIR is set, for a person to look at; the checks never depend on it. */
const snap = async (player: typeof host, name: string): Promise<void> => {
  if (!process.env.SHOT_DIR) return
  const shot = await player.cdp.send<{ data: string }>('Page.captureScreenshot', { format: 'png' })
  await Bun.write(resolve(process.env.SHOT_DIR, `${name}.png`), Buffer.from(shot.data, 'base64'))
}
const key = async (player: typeof host, value: string, code: string, virtual: number, text?: string): Promise<void> => {
  await player.cdp.send('Input.dispatchKeyEvent', { type: 'keyDown', key: value, code, windowsVirtualKeyCode: virtual, ...(text ? { text, unmodifiedText: text } : {}) })
  await player.cdp.send('Input.dispatchKeyEvent', { type: 'keyUp', key: value, code, windowsVirtualKeyCode: virtual })
}
const sync = (player: typeof host) => player.cdp.evaluate<{ turn: number, verified: number, resyncs: number, buildings: number }>(`(() => { const el = document.querySelector('#match-sync'); return el ? { turn: Number(el.dataset.turn), verified: Number(el.dataset.verified), resyncs: Number(el.dataset.resyncs), buildings: Number(el.dataset.buildings) } : { turn: -1, verified: -1, resyncs: -1, buildings: -1 } })()`)

try {
  // 1. The host opens a match and gets a code.
  if (!await navigate(host.cdp, at('multiplayer'))) throw new Error('The lobby did not settle')
  await click(host, '#host-match')
  await check(host, 'the host has a five-letter match code', `/^[A-HJ-NP-Z2-9]{5}$/.test(document.querySelector('#room-code')?.textContent.trim() ?? '')`)
  const code = await host.cdp.evaluate<string>(`document.querySelector('#room-code').textContent.trim()`)
  await check(host, 'the host cannot start alone', `document.querySelector('#start-match').disabled`)

  // 2. The guest joins by typing the code.
  if (!await navigate(guest.cdp, at('multiplayer'))) throw new Error('The guest lobby did not settle')
  await click(guest, '#match-code')
  await guest.cdp.send('Input.insertText', { text: code })
  await click(guest, '#join-match')
  await check(guest, 'the guest is seated and waits for the host', `document.querySelector('#waiting-host') && document.querySelector('#room-code').textContent.trim() === ${JSON.stringify(code)}`)
  await check(host, 'the host sees the second seat fill through the live stream', `document.querySelectorAll('#room-code ~ *, ul li').length > 0 && !document.querySelector('#start-match').disabled`, 15000)

  // 3. A guest who leaves frees the seat, and can take it again.
  await click(guest, 'button', 'Leave')
  await check(guest, 'a guest who leaves is back at the choice of host or join', `!!document.querySelector('#join-match') && !document.querySelector('#room-code')`)
  await check(host, 'the host sees the seat free again and cannot start', `document.querySelector('#start-match').disabled && document.body.innerText.includes('Waiting for the second player')`, 15000)
  await click(guest, '#match-code')
  await guest.cdp.send('Input.insertText', { text: code.toLowerCase() })
  await click(guest, '#join-match')
  await check(host, 'the host sees the guest seated again, whatever case the code was typed in', `!document.querySelector('#start-match').disabled`, 15000)

  // 4. The lobby shows both seats.
  await check(guest, 'the guest sees both seats', `document.body.innerText.includes('West castle') && document.body.innerText.includes('East castle')`)

  await snap(host, 'mp-lobby-host')
  // 5. The host starts; both browsers enter the match.
  await click(host, '#start-match')
  for (const player of [host, guest]) await check(player, 'both players enter the match page', `location.pathname === '/play' && location.search.includes('room=${code}')`, 30000)
  for (const player of [host, guest]) await check(player, 'the match boots from the server snapshot', `!!document.querySelector('#match-sync') && !!document.querySelector('.building-choice:not(:disabled)')`, 90000)
  await check(host, 'the host holds the west castle', `document.body.innerText.includes('west castle')`)
  await check(guest, 'the guest holds the east castle', `document.body.innerText.includes('east castle')`)

  // 6. Both players build a woodcutter with the real controls.
  for (const player of [host, guest]) {
    await click(player, '.building-choice', 'Woodcutter')
    await key(player, 'Enter', 'Enter', 13, '\r')
  }
  // Each side sees only its castle and the woodcutter it ordered.
  for (const player of [host, guest]) await check(player, 'each seat sees only its own two buildings', `Number(document.querySelector('#match-sync').dataset.buildings) === 2`, 20000)

  await click(host, '.history-button')
  await check(host, 'history shows the host site and explains that the match is live',
    `document.querySelector('.history-panel')?.textContent.includes('Online match in progress') && document.querySelector('.history-entries')?.textContent.includes('Woodcutter')`)
  const reading = (await sync(host)).verified
  await check(host, 'turns still verify while reading the chronicle',
    `Number(document.querySelector('#match-sync').dataset.verified) >= ${reading + 4} && !!document.querySelector('.history-panel')`, 12000)
  await click(host, '.history-entries button[aria-label*="Woodcutter"]')
  await check(host, 'history closes after selecting the reported site',
    `!document.querySelector('.history-panel')?.getClientRects().length && document.querySelector('.history-button')?.getAttribute('aria-expanded') === 'false'`)
  await check(host, 'the host sees the reported woodcutter in the inspector',
    `document.querySelector('.inspector h2')?.textContent.includes('Woodcutter') && document.querySelector('.inspector h2').getClientRects().length > 0`)
  await check(host, 'keyboard focus returns to the live map', `document.activeElement === document.querySelector('.island-map')`)
  await snap(host, 'mp-match-host')
  await snap(guest, 'mp-match-guest')
  // Keep the decision open across several replacements of the live seat.
  await click(host, '.tear-down')
  await check(host, 'the confirmation names the selected hut', `document.querySelector('.demolition-panel')?.textContent.includes('Woodcutter') && !!document.querySelector('.confirm-demolition')?.getClientRects().length`)
  const asked = (await sync(host)).verified
  await check(host, 'a player can read the confirmation while fresh turns arrive', `Number(document.querySelector('#match-sync').dataset.verified) >= ${asked + 4} && !!document.querySelector('.confirm-demolition')?.getClientRects().length`, 12000)
  await click(host, '.confirm-demolition')
  await check(host, 'the server removes the selected hut', `Number(document.querySelector('#match-sync').dataset.buildings) === 1`, 15000)
  await check(guest, 'the distant demolition does not remove the other player’s hut', `Number(document.querySelector('#match-sync').dataset.buildings) === 2`)
  await click(host, '.building-choice', 'Woodcutter')
  await key(host, 'Enter', 'Enter', 13, '\r')
  await check(host, 'the host builds again after confirmation', `Number(document.querySelector('#match-sync').dataset.buildings) === 2`, 15000)
  // 7. Each browser verifies its own stream without resyncing.
  for (const player of [host, guest]) await check(player, 'the browser verified at least twenty seat updates', `Number(document.querySelector('#match-sync').dataset.verified) >= 20`, 30000)
  const [h, g] = [await sync(host), await sync(guest)]
  steps.push({ who: 'both', action: 'assert', label: `host verified ${h.verified} turns, guest ${g.verified}, resyncs ${h.resyncs}/${g.resyncs}`, ok: h.verified >= 20 && g.verified >= 20 && h.resyncs === 0 && g.resyncs === 0 })
  if (h.resyncs !== 0 || g.resyncs !== 0) throw new Error(`A copy fell out of step: ${h.resyncs}/${g.resyncs} resyncs`)
  // The two copies are within a turn or two of each other.
  if (Math.abs(h.turn - g.turn) > 6) throw new Error(`Copies are ${Math.abs(h.turn - g.turn)} turns apart`)

  // 8. Rejoining delivers new turns without disclosing a remote site.
  await guest.cdp.send('Network.enable')
  await guest.cdp.send('Network.emulateNetworkConditions', { offline: true, latency: 0, downloadThroughput: -1, uploadThroughput: -1 })
  await click(host, '.building-choice', 'Stonecutter')
  await key(host, 'Enter', 'Enter', 13, '\r')
  await check(host, 'the host builds on while the guest is offline', `Number(document.querySelector('#match-sync').dataset.buildings) === 3`, 20000)
  await click(host, '#chat-toggle')
  await check(host, 'a duel offers only public chat', `!!document.querySelector('[data-chat-scope="all"]') && !document.querySelector('[data-chat-scope="team"]') && document.activeElement?.id === 'chat-input'`)
  await host.cdp.send('Input.insertText', { text: 'The quarry is ready' })
  await click(host, '#chat-send')
  const chatLine = `document.querySelectorAll('[data-chat-player="1"]').length === 1 && document.querySelector('.chat-log')?.textContent.includes('The quarry is ready')`
  await check(host, 'the quarry message went through during the outage', chatLine)
  await click(host, '.chat-panel button', 'Back to map')
  await Bun.sleep(4000)
  await guest.cdp.send('Network.emulateNetworkConditions', { offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: -1 })
  const quarryTurn = (await sync(host)).turn
  await check(guest, 'the guest catches up past construction without seeing the distant stonecutter', `Number(document.querySelector('#match-sync').dataset.turn) >= ${quarryTurn} && Number(document.querySelector('#match-sync').dataset.buildings) === 2`, 60000)
  const before = (await sync(guest)).verified
  await check(guest, 'and verifies fresh turns against the server afterwards', `Number(document.querySelector('#match-sync').dataset.verified) >= ${before + 20}`, 30000)

  if ((await sync(guest)).resyncs) throw new Error('Live turns overtook the guest reconnect response.')
  await check(guest, 'reconnection delivers the unread message', `document.querySelector('#chat-toggle .history-count')?.textContent.trim() === '1'`, 20000)
  await click(guest, '#chat-toggle')
  await check(guest, 'the missed message appears once', chatLine)
  await click(guest, '.chat-panel button', 'Back to map')

  // 9. A reload resumes the same match from the server.
  await host.cdp.evaluate(`location.reload(); true`)
  await check(host, 'a reloaded host rejoins the running match', `!!document.querySelector('#match-sync') && Number(document.querySelector('#match-sync').dataset.buildings) === 3`, 60000)
  // The leaving page told the server, which held the match; the returning page said it was back, which resumed it.
  await check(guest, 'the guest is told the match resumed once the host is back', `document.querySelector('[role=status]')?.textContent.trim() === 'All players reconnected. Match resumed.'`, 30000)
  const resumed = (await sync(guest)).verified
  await check(guest, 'and the resumed match plays on', `Number(document.querySelector('#match-sync').dataset.verified) >= ${resumed + 10}`, 30000)

  await click(host, '#chat-toggle')
  await check(host, 'chat survives rejoining the live match', chatLine)
  await click(host, '.chat-panel button', 'Back to map')

  // 9b. A player keeps the match on their device with the header button.
  const KEPT = 'the-settlers-iii-remake:match-save'
  await click(host, '#save-match')
  await check(host, 'saving the match says where it is kept and at which turn', `/^Match ${code} saved on this device at turn \\d+\\. Restore it from the lobby if the server loses the match\\.$/.test(document.querySelector('.advisor [role="status"]')?.textContent.trim() ?? '')`, 10000)
  await check(host, 'the device holds the sealed save and nothing readable of the world', `(() => { const raw = localStorage.getItem(${JSON.stringify(KEPT)}); if (!raw) return false; const save = JSON.parse(raw); return save.version === 1 && save.code === ${JSON.stringify(code)} && save.turn > 0 && typeof save.sealed === 'string' && save.sealed.length > 1000 && !raw.includes('seats') && Object.keys(save).length === 4; })()`)

  // 9c. Both players manage the same treaty through the server, with one
  // playing on the compact layout. Keep the panel open as the other replies.
  const treaty = async (player: typeof host, action: string): Promise<void> => {
    const selector = '.diplomacy-panel [data-treaty="' + action + '"]'
    await check(player, 'can choose ' + action, `!!document.querySelector('${selector}:enabled')`)
    await click(player, selector)
  }
  const terms = (player: typeof host, status: string, offer = '', offered = '') =>
    check(player, 'relation ' + status + ', received ' + (offer || 'none') + ', sent ' + (offered || 'none'), `!!document.querySelector('.diplomacy-panel [data-relation="${status}"][data-offer="${offer}"][data-offered="${offered}"]')`)
  await click(host, '.main-menu button[aria-label="Settlers"]')
  await check(host, 'the military category is available', `!!document.querySelector('.category-list button[aria-label="Military"]')`)
  await click(host, '.category-list button[aria-label="Military"]')
  await check(host, 'diplomacy is available in military', `!!document.querySelector('.army-panel .diplomacy-button')`)
  await click(host, '.army-panel .diplomacy-button')
  await terms(host, 'war')
  await guest.cdp.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, mobile: true, deviceScaleFactor: 1 })
  await treaty(host, 'offerAlliance')
  await terms(host, 'war', '', 'ally')
  await check(guest, 'an incoming offer opens from the dispatch', `!!document.querySelector('.incoming-offers')`)
  await click(guest, '.incoming-offers')
  await terms(guest, 'war', 'ally')
  await check(guest, 'treaty controls fit the phone and have full touch targets', `(() => {
    const panel = document.querySelector('.diplomacy-panel')
    return panel.scrollWidth <= panel.clientWidth && panel.getBoundingClientRect().right <= innerWidth
      && [...panel.querySelectorAll('button')].every(b => b.getBoundingClientRect().height >= 44)
  })()`)
  await check(guest, 'the offer excludes unrelated map instructions', `!document.querySelector('.diplomacy-panel').textContent.includes('Select a building')`)
  await snap(guest, 'mp-offer')
  await treaty(guest, 'peaceOnly')
  for (const player of [host, guest]) await terms(player, 'peace')
  await treaty(host, 'offerAlliance')
  await terms(guest, 'peace', 'ally')
  await treaty(guest, 'decline')
  for (const player of [host, guest]) await terms(player, 'peace')
  await check(host, 'the sender sees the refusal without leaving diplomacy', `document.querySelector('.diplomacy-panel [role=status]')?.textContent.includes('declined')`)
  await treaty(guest, 'offerAlliance')
  await terms(host, 'peace', 'ally')
  await treaty(guest, 'withdraw')
  for (const player of [host, guest]) await terms(player, 'peace')
  await treaty(guest, 'offerAlliance')
  await terms(host, 'peace', 'ally')
  await treaty(host, 'accept')
  for (const player of [host, guest]) await terms(player, 'ally')
  for (const player of [host, guest]) await check(player, 'shared sight reveals both settlements', "Number(document.querySelector('#match-sync').dataset.buildings) === 5")
  await treaty(host, 'endAlliance')
  for (const player of [host, guest]) await check(player, 'ending the alliance removes live updates from the other settlement', `Number(document.querySelector('#match-sync').dataset.buildings) === ${player === host ? 3 : 2}`)
  for (const player of [host, guest]) await terms(player, 'peace')
  await treaty(guest, 'declareWar')
  await treaty(guest, 'cancel')
  await terms(host, 'peace')
  await treaty(guest, 'declareWar')
  await treaty(guest, 'confirm')
  for (const player of [host, guest]) {
    await terms(player, 'war')
    await treaty(player, 'close')
    if ((await sync(player)).resyncs) throw new Error('Treaty changes required a resync.')
  }

  // 10. When one side loses its last castle the match ends: victory for one screen, defeat for the other.
  const csrf = async (cookie: string) => {
    const response = await fetch(at('login'), { redirect: 'manual' })
    const token = response.headers.getSetCookie().find(value => value.startsWith('X-CSRF-Token='))!.split(';')[0]!.slice('X-CSRF-Token='.length)
    return { cookie: `${cookie}; X-CSRF-Token=${token}`, token: decodeURIComponent(token) }
  }
  const asGuest = await signInCookie(base, 'guest')
  const credentials = await csrf(`${asGuest.name}=${asGuest.value}`)
  const api = (path: string, init: RequestInit = {}) => fetch(at(`api/multiplayer/rooms/${code}${path}`), { ...init, headers: { 'content-type': 'application/json', cookie: credentials.cookie, 'X-CSRF-Token': credentials.token } })
  const snapshot = await (await api('/snapshot')).json() as { envelope: SeatPacket }
  const world = new SeatReader(2).open(snapshot.envelope)
  if ([...world.state.buildings.values()].some(b => b.owner !== 2) || world.state.players[0]?.visible.some(Boolean)) throw new Error('Hidden settlement is still live')
  if (!world.state.players[1]?.memory?.buildings.some(b => b.owner === 1 && b.type === 'stonecutter')) throw new Error('Previously seen stonecutter was forgotten')
  steps.push({ who: 'guest', action: 'assert', label: 'Snapshot holds the last observation of the distant stonecutter', ok: true })
  const castle = [...world.state.buildings.values()].find(b => b.owner === 2 && b.type === 'castle')!
  world.dispose()
  const order = await api('/orders', { method: 'POST', body: JSON.stringify({ type: 'demolish', fields: { building: castle.id } }) })
  steps.push({ who: 'guest', action: 'order', label: `demolish own castle answered ${order.status}`, ok: order.ok })
  await check(host, 'the host sees victory when the opponent has no castle left', `document.querySelector('#match-over')?.dataset.outcome === 'won' && document.querySelector('#match-over').innerText.includes('Victory')`, 30000)
  await snap(host, 'mp-over-host')
  await check(guest, 'the guest sees defeat', `document.querySelector('#match-over')?.dataset.outcome === 'lost' && document.querySelector('#match-over').innerText.includes('Defeat')`, 30000)

  // 11. The lobby offers the kept match. The server still holds it, so an older copy is refused and the kept
  // save stays; the player can discard it.
  if (!await navigate(host.cdp, at('multiplayer'))) throw new Error('The lobby did not settle')
  await check(host, 'the lobby offers the kept match by its code', `document.querySelector('#kept-match h2')?.textContent.trim() === 'Saved match ${code}'`, 15000)
  await click(host, '#restore-match')
  await check(host, 'restoring a match the server still holds is refused in words', `document.querySelector('#mp-problem')?.textContent.trim() === 'This match is still held by the server. Rejoin it instead of restoring a save.'`, 10000)
  await check(host, 'and the kept save stays', `!!document.querySelector('#kept-match') && !!localStorage.getItem(${JSON.stringify(KEPT)})`)
  await click(host, '#discard-match')
  await check(host, 'discarding removes it from the lobby and the device', `!document.querySelector('#kept-match') && localStorage.getItem(${JSON.stringify(KEPT)}) === null`)

  await writeFile(resolve(shots, 'multiplayer.json'), `${JSON.stringify({ code, host: h, guest: g, steps }, null, 2)}\n`)
  console.log(`An online match passed in two browsers: ${h.verified}/${g.verified} turns verified against the server, no resync, shared sight only during alliance, a dropped connection recovered, a reload rejoined, and the match ended in victory and defeat.`)
}
catch (error) {
  const states = await Promise.all([host, guest].map(player => player.cdp.evaluate<string>(`JSON.stringify({
    path: location.pathname + location.search,
    sync: document.querySelector('#match-sync')?.dataset,
    dispatch: document.querySelector('.advisor [role="status"]')?.textContent,
    treaty: document.querySelector('.diplomacy-panel')?.innerText,
    history: document.querySelector('.history-panel')?.getClientRects().length,
    expanded: document.querySelector('.history-button')?.getAttribute('aria-expanded'),
    inspector: document.querySelector('.inspector h2')?.textContent,
    selectedBuilding: document.querySelector('.building-choice[aria-pressed="true"]')?.textContent,
    focused: document.activeElement?.className,
    text: document.body.innerText.slice(0, 400),
  })`).catch(() => 'unavailable')))
  // Record only this seat's turn and outcomes. Never record session headers.
  const authoritative = await host.cdp.evaluate(`(async () => {
    const code = new URLSearchParams(location.search).get('room')
    if (!code) return null
    const response = await fetch('/api/multiplayer/rooms/' + encodeURIComponent(code) + '/snapshot')
    if (!response.ok) return { status: response.status }
    const frame = (await response.json()).envelope
    return { turn: frame.n, tick: frame.tick, results: JSON.parse(frame.parts.results) }
  })()`).catch(() => null)
  await writeFile(resolve(shots, 'multiplayer.json'), `${JSON.stringify({ steps, states, authoritative, error: error instanceof Error ? error.message : String(error) }, null, 2)}\n`)
  throw error
}
finally {
  await Promise.all(players.map(player => player.close()))
  await closeSharedBrowsers()
}
