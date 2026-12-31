// Local proof using only player orders and the normal computer opponent.
// The reference archive is verified and read locally. No map or save is exported.
import assert from 'node:assert/strict'
import { prepareDemolition } from '../resources/game/demolition'
import { marchDestination, visibleFortAt } from '@stacksjs/ts-game-engine/command/troops'
import { audit } from '@stacksjs/ts-game-engine/simulation'
import { distance } from '@stacksjs/ts-game-engine/simulation/geometry'
import { createLocalGame, restoreLocalGame } from '../resources/game/local-game'
import { loadUserS3Map } from '../resources/game/original-map-loader'
import { siegePanel } from '../resources/game/siege-panel'
import { loadDemoMaps } from './maps'

// The other outcome uses confirmed demolition, independent of enemy tactics.
function verifyDefeat(approach: string) {
  const game = restoreLocalGame(approach)
  const s = game.session
  const forts = s.view(1).buildings.filter(b => b.owner === 1 && b.type === 'small-tower')
  assert.equal(forts.length, 4)
  for (const [index, fort] of forts.entries()) {
    const order = prepareDemolition(() => s, 1, fort.id, building => game.send('demolish', { building }))
    assert.ok(order)
    assert.equal(order.lastFort, index === forts.length - 1)
    assert.equal(order.confirm(), null)
  }
  game.advance(30)
  assert.equal(s.view(1).mission?.outcome, 'lost')
  assert.deepEqual(s.state.mission?.fired, ['defeat'])
  assert.deepEqual(audit(s.context), [])
  const lost = restoreLocalGame(game.save())
  assert.equal(lost.session.checksum(), s.checksum())
  assert.equal(lost.session.view(1).mission?.outcome, 'lost')
  lost.session.dispose()
  s.dispose()
}

/** Returns a local checkpoint so the mobile test can issue the final attack itself. */
export async function playDemo(savePractice?: (stage: 'opening' | 'crossing', text: string) => Promise<void>) {
  const map = (await loadDemoMaps()).maps.find(entry => entry.path === 'Map/SINGLE/demo.map')!
  const loaded = loadUserS3Map(map.bytes, 'demo.map', 1)
  const game = createLocalGame(loaded.session, loaded.seats, loaded.briefing)
  const { session } = game
  const { state } = session
  if (savePractice) await savePractice('opening', game.save())
  let orders = 0
  function send(type: string, fields: Record<string, unknown>) {
    const error = game.send(type, fields)
    assert.equal(error, null, `Tick ${state.tick} ${type} ${error}`)
    orders++
  }
  function building(type: string) {
    const b = [...state.buildings.values()].find(b => b.owner === 1 && b.type === type)
    assert.ok(b, type)
    return b.id
  }
  const build = (type: string, x: number, y: number) => send('build', { building: type, x, y })
  const redirect = (type: string, x: number, y: number) => send('work-area', { building: building(type), x, y })

  // Expand from the eastern tower to both ore fields. The nearest legal gem
  // mine needs a separate working area to reach the deposit across the slope.
  redirect('woodcutter', 59, 373)
  redirect('stonecutter', 104, 410)
  build('small-tower', 132, 360)
  build('iron-smelter', 88, 369)
  build('gold-smelter', 97, 369)
  game.advance(3300)
  build('gem-mine', 137, 339)
  build('gold-mine', 148, 349)
  build('gong-hall', 77, 376)
  redirect('gem-mine', 140, 336)
  game.advance(3500)
  send('build-siege', { building: building('gong-hall') })
  redirect('woodcutter', 54, 362)
  redirect('stonecutter', 101, 404)
  game.advance(2600)
  const gong = state.siege?.find(e => e.owner === 1 && e.kind === 'war-gong')
  assert.ok(gong)

  // Carriers bring gems down from the mountain to a store the wheels can reach.
  // Recover building materials once the engine has rolled out.
  build('storage', 73, 371)
  send('settings', { settings: { stored: ['gems'] } })
  for (const type of ['iron-smelter', 'gold-smelter', 'gold-mine', 'gong-hall']) send('demolish', { building: building(type) })
  build('large-temple', 92, 363)
  game.advance(3300)
  build('large-temple', 71, 381)
  send('resupply-siege', { siege: gong.id })
  game.advance(6200)
  const priest = [...state.settlers.values()].find(p => p.owner === 1 && p.profession === 'priest')
  assert.ok(priest)
  assert.ok(gong.ammo >= 2)
  const target = { x: 186, y: 146 }
  const visibleTower = () => siegePanel(session.view(1), session.rules).siegeTargets.find(b => b.x === target.x && b.y === target.y)
  assert.equal(visibleTower(), undefined)
  send('cast', { priest: priest.id, spell: 'disperse-fog', ...target })
  game.advance(20)
  const tower = visibleTower()
  assert.ok(tower)
  assert.equal(tower.type, 'small-tower')
  const charges = gong.ammo
  send('attack-siege', { siege: [gong.id], building: tower.id })
  const steps = gong.path.length
  assert.ok(steps > 0)

  // Keep the first wave in flight across a local save, including the AI seat.
  for (let i = 0; i < 6200 && gong.ammo === charges; i++) game.advance(1)
  assert.equal(gong.ammo, charges - 1)
  assert.equal(distance(gong, tower), 17)
  assert.ok(state.projectiles?.some(p => p.target === tower.id))
  const firstShot = state.tick
  const checkpoint = game.save()
  game.advance(120)
  assert.equal(state.buildings.has(tower.id), false)
  assert.equal(gong.ammo, charges - 2)
  assert.equal(session.view(1).mission?.outcome, 'playing')
  assert.deepEqual(audit(session.context), [])
  const lakeChecksum = session.checksum()
  const resumed = restoreLocalGame(checkpoint)
  resumed.advance(120)
  assert.equal(resumed.session.checksum(), lakeChecksum)
  assert.deepEqual(audit(resumed.session.context), [])
  console.log(JSON.stringify({ sha256: map.sha256, rules: resumed.session.identity.rules, orders, steps, charges, firstShot, tick: resumed.session.state.tick, checksum: lakeChecksum }))
  resumed.session.dispose()
  if (savePractice) await savePractice('crossing', game.save())

  const march = (x: number, y: number, ticks: number) => {
    const at = { x, y }
    assert.ok(!visibleFortAt(session, 1, at))
    send('move-soldiers', { soldiers: army(), ...marchDestination(session, 1, at) })
    game.advance(ticks)
  }
  function army() {
    return [...state.settlers.values()].filter(p => p.owner === 1 && p.soldier && p.aboard === undefined).map(p => p.id)
  }
  function scout(x: number, y: number) {
    const fort = visibleFortAt(session, 1, { x, y })
    assert.ok(fort, `No visible fort at ${x}, ${y} on tick ${state.tick}`)
    return fort.id
  }
  function dismantle(id: number) {
    const order = prepareDemolition(() => session, 1, id, building => {
      send('demolish', { building })
      return null
    })
    assert.ok(order && !order.lastFort)
    assert.equal(order.confirm(), null)
  }
  function capture(id: number) {
    send('attack', { soldiers: army(), building: id })
    for (let step = 0; step < 23 && state.buildings.get(id)?.owner === 2; step++) game.advance(30)
    assert.equal(state.buildings.get(id)?.owner, 1)
  }

  // Secure the southeastern crossing. Keep the troops in sight of the
  // Roman stronghold until the war gong has its next target.
  march(211, 194, 2750)
  const crossing = scout(210, 190)
  send('attack', { soldiers: army(), building: crossing })
  game.advance(180)
  assert.equal(state.buildings.get(crossing)?.owner, 1)
  march(225, 171, 480)
  const stronghold = scout(226, 167)
  send('attack-siege', { siege: [gong.id], building: stronghold })
  game.advance(1450)
  assert.equal(state.buildings.has(stronghold), false)
  assert.equal(gong.ammo, charges - 4)
  dismantle(crossing)

  // Reclaim the guards before the next march. Scout each tower before
  // issuing an attack. Nothing in this sequence edits either player's state.
  for (const [x, y, ticks, fortX, fortY] of [
    [167, 183, 240, 165, 184],
    [129, 171, 480, 127, 168],
    [81, 156, 750, 79, 153],
    [90, 115, 540, 88, 111],
    [155, 135, 730, 152, 131],
    [172, 109, 510, 170, 105],
    [191, 77, 550, 189, 73],
  ] as const) {
    march(x, y, ticks)
    const id = scout(fortX, fortY)
    capture(id)
    dismantle(id)
  }
  march(140, 39, 620)
  const last = scout(138, 35)
  assert.equal(session.view(1).mission?.outcome, 'playing')
  const approach = game.save()
  const soldiers = army()
  capture(last)
  const victory = session.view(1).mission
  assert.equal(victory?.outcome, 'won')
  assert.equal(victory?.objectives.find(o => o.id === 'defeat-p2')?.status, 'complete')
  assert.deepEqual(state.mission?.fired, ['obj-defeat-p2', 'victory'])
  assert.deepEqual(audit(session.context), [])
  const checksum = session.checksum()
  const saved = game.save()
  session.dispose()
  const replayed = restoreLocalGame(approach)
  assert.equal(replayed.send('attack', { soldiers, building: last }), null)
  replayed.advance(state.tick - replayed.session.state.tick)
  assert.equal(replayed.session.checksum(), checksum)
  replayed.session.dispose()
  const won = restoreLocalGame(saved)
  assert.equal(won.session.checksum(), checksum)
  assert.equal(won.session.view(1).mission?.outcome, 'won')
  assert.deepEqual(audit(won.session.context), [])
  won.session.dispose()
  verifyDefeat(approach)
  console.log(JSON.stringify({ orders, tick: state.tick, checksum, outcome: victory.outcome }))
  return approach
}

if (import.meta.main) await playDemo()
