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
const { browsers, open } = onlinePlayers(base, shots, 'team-lobby', steps)

let failure: string | undefined
try {
  const host = await open('default')
  await host.check('Chat offers public and team messages by default', "document.querySelector('#host-chat')?.value === 'all'")
  for (const [policy, notice] of [['off', 'Chat is off'], ['team', 'Team chat only']] as const) {
    await host.fill('host-chat', policy)
    await host.button('main', 'Host a match')
    await host.check('Host can set chat to ' + policy, `document.querySelector('#room-chat')?.textContent.includes('${notice}')`)
    await host.button('main', 'Leave')
  }
  await host.fill('host-chat', 'all')
  await host.fill('host-players', '4')
  await host.check('Four players automatically select a skirmish', "!!document.querySelector('#host-army')")
  await host.fill('host-template', 'riverlands')
  await host.fill('host-size', 'medium')
  await host.fill('host-resources', 'low')
  await host.fill('host-army', 'patrol')
  await host.fill('host-victory', 'territory')
  await host.fill('host-seed', '-1')
  await host.button('main', 'Host a match')
  await host.check('Invalid seed keeps the setup editable', "document.querySelector('#mp-problem')?.textContent.includes('whole number')")
  await host.fill('host-seed', '0')
  await host.button('main', 'Host a match')
  await host.check('Host sees the actual match', `document.querySelector('#room-settings')?.textContent.includes('Riverlands · 128 × 128 · low resources · 7 soldiers each · Control 35%') && document.body.innerText.includes('Map seed 0')`)
  await host.check('The host opened all four seats', "document.querySelector('#room-capacity')?.textContent.includes('1 of 4')")
  const code = await host.cdp.evaluate<string>("document.querySelector('#room-code').textContent.trim()")
  const guest = await open('guest')
  await guest.join(code, 'egyptian')
  await guest.fill('seat-team', '1')
  await host.check('The same team cannot start', `document.querySelector('#start-match')?.disabled && document.querySelector('#start-problem')?.textContent.includes('opposing')`, 15000)
  const third = await open('third')
  await third.join(code, 'asian')
  await guest.button('main', 'Leave')
  await guest.check('Seat released', "!!document.querySelector('#join-match')")
  await third.check('After a departure my seat moves but my team stays', `document.querySelector('[data-seat="2"][data-team="2"]')?.textContent.includes('(you)') && document.querySelector('#seat-team')?.value === '2'`, 15000)
  const fourth = await open('fourth')
  await fourth.join(code, 'amazon')
  await fourth.fill('seat-team', '2')
  await guest.join(code, 'egyptian')
  await guest.fill('seat-team', '1')
  await fourth.fill('seat-civ', 'roman')
  await host.check('A guest can revise their civilization', `document.querySelector('[data-seat="3"]')?.textContent.includes('Romans')`, 15000)
  await fourth.fill('seat-civ', 'amazon')
  const players = [host, third, fourth, guest]
  for (const p of players) {
    await p.check(p.who + ' sees the agreed teams, civilizations and places', `document.querySelector('#room-capacity')?.textContent.includes('4 of 4') &&
      document.body.innerText.includes('gold-engineering') && document.querySelector('#room-chat')?.textContent.includes('everyone or your starting team') &&
      ['Romans', 'Asians', 'Amazons', 'Egyptians'].every((c,i) => {
        const seat = document.querySelector('[data-seat="' + (i+1) + '"]')
        return seat?.textContent.includes(c) && seat.dataset.team === '1221'[i] && seat.textContent.includes(['Northwest','Southeast','Northeast','Southwest'][i])
      })`, 15000)
  }
  await host.check('Seat badges match the player colors on the map', `[...document.querySelectorAll('[data-seat] > span:first-child')].map(el=>getComputedStyle(el).backgroundColor).join('|') === 'rgb(247, 16, 0)|rgb(16, 140, 247)|rgb(247, 247, 0)|rgb(41, 181, 82)'`)
  await fourth.check('The phone fits all four seats', 'document.documentElement.scrollWidth <= innerWidth && [...document.querySelectorAll("select")].every(s=>s.getBoundingClientRect().height >= 44)')
  for (const p of [host, fourth]) await p.cdp.evaluate("document.querySelector('#room-code').scrollIntoView({block:'center'});true")
  await fourth.shot('room')
  await host.shot('room')
  await host.button('main', 'Start the match')
  for (const [index, p] of players.entries()) {
    await p.check(p.who + ' enters the assigned castle', `document.querySelector('.settlement-heading h1')?.textContent.includes('${['Northwest','Southeast','Northeast','Southwest'][index]} · Team ${'1221'[index]}') && document.querySelector('.goal-progress')?.textContent.includes('5735')`, 90000)
    await p.check(p.who + ' verifies live turns', `Number(document.querySelector('#match-sync')?.dataset.verified) >= 5 && document.querySelector('#match-sync')?.dataset.resyncs === '0'`, 30000)
    await p.check('Each seat sees only two allied forts', "Number(document.querySelector('#match-sync')?.dataset.buildings) === 2")
    await p.button('.main-menu', 'Settlers')
    await p.button('.category-list', 'Military')
    await p.check('Seven starting soldiers', `[...document.querySelectorAll('[data-troops]')].reduce((n,el)=>n+Number(el.dataset.troops),0)===7`)
    await p.button('.army-panel', 'Diplomacy')
    await p.check(p.who + ' has one ally and two enemies', `document.querySelectorAll('[data-relation=ally]').length === 1 && document.querySelectorAll('[data-relation=war]').length === 2`)
    await p.button('.diplomacy-panel', 'Back to map')
  }
  const badge = "Number(document.querySelector('#chat-toggle .history-count')?.textContent ?? 0)"
  const log = "document.querySelector('.chat-log')?.textContent"
  const turns = "Number(document.querySelector('#match-sync')?.dataset.verified)"
  const before = await host.cdp.evaluate<number>(turns)
  await host.control('#chat-toggle')
  await host.check('Team is selected and names the one recipient', `document.querySelector('#chat-audience')?.textContent.trim() === 'Starting teammates only. Browser Guest' && document.activeElement?.id === 'chat-input'`)
  await host.fill('chat-input', 'Cover <b>the bridge</b> & the east bank')
  await host.press('Enter')
  await guest.check('Only the teammate gets a team notification', badge + ' === 1', 12000)
  for (const p of [third, fourth]) {
    await p.check('The other team has no notification or message', `(async () => {
      const response = await fetch('/api/multiplayer/rooms/${code}/chat')
      return ${badge} === 0 && response.ok && (await response.json()).team.length === 0
    })()`)
  }
  await guest.control('#chat-toggle')
  await guest.check('Message appears once as plain text', `${log}?.includes('Cover <b>the bridge</b> & the east bank') && !document.querySelector('.chat-log b') && document.querySelectorAll('[data-chat-player="1"]').length === 1`)
  await guest.control('.chat-panel summary')
  await guest.control('[data-chat-mute="1"]')
  await guest.check('Muting hides earlier messages', "!document.querySelector('[data-chat-player]')")
  await guest.button('.chat-panel', 'Back to map')
  await host.fill('chat-input', 'Keep this private')
  await host.control('[data-chat-scope="all"]')
  await host.check('Switching to everyone leaves the private draft behind', `document.querySelector('#chat-input')?.value === '' && document.querySelector('#chat-audience')?.textContent.includes('Browser Pine')`)
  await host.fill('chat-input', 'Good luck!')
  await host.button('.chat-panel', 'Send')
  await fourth.check('A public message reaches the phone', badge + ' === 1', 12000)
  await fourth.control('#chat-toggle')
  await fourth.check('Phone opens the unread conversation', `${log}?.includes('Good luck!') && !${log}.includes('bridge') && document.documentElement.scrollWidth <= innerWidth && [...document.querySelectorAll('.chat-panel button:not(details button)')].every(b => b.getBoundingClientRect().height >= 44)`)
  await fourth.shot('chat')
  await fourth.control('[data-chat-scope="team"]')
  await fourth.fill('chat-input', 'Defend the north')
  await fourth.button('.chat-panel', 'Send')
  await third.check('Both conversations count toward unread', badge + ' === 2', 12000)
  await third.control('#chat-toggle')
  await third.check('Team two sees only its own plan', `${log}?.includes('Defend the north') && !${log}.includes('bridge') && !${log}.includes('Good luck!')`)
  await host.control('[data-chat-scope="team"]')
  await host.check('The private draft survives public chat', `document.querySelector('#chat-input')?.value === 'Keep this private' && !${log}.includes('north') && ${turns} > ${before}`)
  await guest.check('Muted players do not raise unread counts', badge + ' === 0')
  await host.shot('chat')
  for (const p of [host, third, fourth]) await p.button('.chat-panel', 'Back to map')
  // The two opponents relinquish their own forts through ordinary player
  // orders. The first fall must not end the match while an ally survives.
  for (const p of [third, fourth]) {
    const building = await p.cdp.evaluate<number>("Number(document.querySelector('[data-fort]')?.dataset.fort)")
    if (!building || !(await matchOrder(base, p.who, code, 'demolish', { building })).ok) throw new Error('Could not relinquish castle')
    if (p === third) {
      await p.check('One lost castle still leaves the team in play', "Number(document.querySelector('#match-sync')?.dataset.buildings) === 1 && !document.querySelector('#match-over')", 30000)
    }
  }
  for (const p of players) {
    const winner = p === host || p === guest
    await p.check(p.who + ' sees the team result', `document.querySelector('#match-over')?.dataset.outcome === '${winner ? 'won' : 'lost'}' && document.querySelector('#match-over p')?.textContent.includes('${winner ? 'controls the last forts' : 'lost its last fort'}') && document.querySelector('#match-sync')?.dataset.resyncs === '0'`, 30000)
  }
  await host.control('#chat-toggle')
  await host.check('Finished chat is read only', `${log}?.includes('bridge') && !document.querySelector('#chat-input')`)
  for (const p of players) {
    if (p.cdp.errors.length) throw new Error('Browser errors in ' + p.who + ' match ' + JSON.stringify([...p.cdp.errors]).slice(0, 480))
  }
}
catch (error) {
  failure = String(error)
  for (const [index, browser] of browsers.entries()) await touchControls(browser.cdp, shots, 'team-lobby-' + index, steps).shot('failure').catch(() => {})
}
finally {
  await writeFile(resolve(shots, 'team-lobby.json'), JSON.stringify({ steps, failure }, null, 2))
  await Promise.all(browsers.map(browser => browser.close()))
  await closeSharedBrowsers()
}
if (failure) throw new Error(failure)
console.log(`Passed ${steps.length} team lobby checks in four browsers.`)
