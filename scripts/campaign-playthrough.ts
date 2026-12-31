import type { CampaignMissionSpec } from '../resources/game/campaigns'
import type { LocalGame } from '../resources/game/local-game'
import assert from 'node:assert/strict'
import { mkdir } from 'node:fs/promises'
import { CAMPAIGN_GROUPS, CAMPAIGN_MISSIONS, CampaignProgress, createCampaignSession, sessionCampaignSlot } from '../resources/game/campaigns'
import { snapshot } from '../resources/game/controller'
import { audit } from '@stacksjs/ts-game-engine/simulation'
import { createLocalGame, restoreLocalGame } from '../resources/game/local-game'
import { playEconomy } from '../tests/fixtures/campaign-economy'

const folder = 'storage/framework/runtime/campaign-playthrough'
await mkdir(folder, { recursive: true })
type Order = { tick: number, type: string, fields: Record<string, unknown> }

// Keep the last in-progress checkpoint and replay its remaining orders with
// fresh local controllers. The original world continues uninterrupted.
async function exercise(spec: CampaignMissionSpec) {
  const { session } = createCampaignSession(spec.slot)
  const game = createLocalGame(session)
  const orders: Order[] = []
  let checkpoint = '', checkpointTick = 0, checkpointChecksum = ''
  const player: LocalGame = {
    ...game,
    send(type, fields) {
      orders.push({ tick: session.state.tick, type, fields: structuredClone(fields) })
      return game.send(type, fields)
    },
    advance(ticks) {
      if (orders.length && session.state.mission?.outcome[1] === 'playing' && (!checkpoint || session.state.tick - checkpointTick >= 2400)) {
        checkpoint = game.save()
        checkpointTick = session.state.tick
        checkpointChecksum = session.checksum()
      }
      game.advance(ticks)
    },
  }
  try {
    const initial = session.checksum()
    if (spec.template === 'archipelago')
      (await import('../tests/fixtures/island-expedition')).playIsland(player, spec)
    else if (spec.archetype === 'timed-defense')
      (await import('../tests/fixtures/holdout')).playDefense(player, spec)
    else if (['elimination', 'allied-coalition', 'three-gods-showdown'].includes(spec.archetype))
      (await import('../tests/fixtures/land-expedition')).playLand(player, spec)
    else playEconomy(player, spec)
    const view = snapshot(session, null, '', 1)
    assert.equal(view.outcome, 'won', spec.slot)
    assert.equal(view.campaignSlot, spec.slot)
    assert.ok(view.objectives.length && view.objectives.every(o => o.status === 'complete'))
    assert.deepEqual(audit(session.context), [])
    assert.ok(checkpointTick > 0)
    const resumed = restoreLocalGame(checkpoint)
    try {
      assert.equal(resumed.session.checksum(), checkpointChecksum)
      assert.equal(sessionCampaignSlot(resumed.session), spec.slot)
      assert.equal(resumed.session.view(1).mission?.outcome, 'playing')
      for (const order of orders.filter(o => o.tick >= checkpointTick)) {
        resumed.advance(order.tick - resumed.session.state.tick)
        const error = resumed.send(order.type, order.fields)
        assert.equal(error, null, `${spec.slot} ${order.type} at ${order.tick}`)
      }
      resumed.advance(session.state.tick - resumed.session.state.tick)
      assert.equal(resumed.session.checksum(), session.checksum())
      assert.equal(resumed.session.view(1).mission?.outcome, 'won')
      assert.deepEqual(audit(resumed.session.context), [])
    }
    finally { resumed.session.dispose() }
    const record = {
      slot: spec.slot, seed: spec.seed, objective: view.objectives.find(o => o.id === 'primary')!.text,
      initial, checkpointTick, checkpointChecksum, tick: session.state.tick, checksum: session.checksum(),
      commands: orders.length, triggers: session.state.mission!.fired,
    }
    await Bun.write(`${folder}/${spec.slot}.json`, JSON.stringify({ record, orders, won: game.save() }))
    console.log(spec.slot, 'won', record.tick, record.checksum)
  }
  finally { session.dispose() }
}

// Exercise a loss through the same command handler as the game. The
// simulation accepts removing a castle, though the inspector protects it.
// Checkpoint before the next objective evaluation to test both sides of it.
function checkDefeat(game: LocalGame, slot: string) {
  const { session } = game
  const fort = session.view(1).buildings.find(b => b.owner === 1 && b.type === 'castle')!
  assert.ok(fort, slot)
  game.advance(1)
  assert.equal(game.send('demolish', { building: fort.id }), null, slot)
  assert.equal(session.view(1).mission?.outcome, 'playing')
  const checkpointTick = session.state.tick, checkpointChecksum = session.checksum()
  const copy = restoreLocalGame(game.save())
  try {
    assert.equal(copy.session.checksum(), checkpointChecksum)
    assert.equal(sessionCampaignSlot(copy.session), slot)
    for (let i = 0; i < 40 && session.state.mission!.outcome[1] === 'playing'; i++) {
      game.advance(1)
      copy.advance(1)
    }
    const view = snapshot(session, null, '', 1)
    assert.equal(view.outcome, 'lost', slot)
    assert.equal(view.objectives.find(o => o.id === 'primary')?.status, 'failed', slot)
    assert.equal(view.resultLabel, 'hud.fallen')
    assert.deepEqual(session.state.mission!.fired, ['human-defeated'])
    assert.equal(copy.session.checksum(), session.checksum())
    assert.deepEqual(audit(session.context), [])
    assert.deepEqual(audit(copy.session.context), [])
    return {
      command: { type: 'demolish', building: fort.id, tick: checkpointTick - 1 },
      checkpointTick, checkpointChecksum, tick: session.state.tick, checksum: session.checksum(),
      outcome: view.outcome, triggers: [...session.state.mission!.fired],
    }
  }
  finally { copy.session.dispose() }
}

// Require the actual winning envelopes, launch each map through the unlock
// gate and rehydrate the progress record exactly as the browser does.
async function verifySeries() {
  let progress = new CampaignProgress()
  const records = []
  for (const group of CAMPAIGN_GROUPS) {
    const series = CAMPAIGN_MISSIONS.filter(m => m.campaign === group.id)
    assert.equal(series.length, group.count)
    for (const [i, spec] of series.entries()) {
      const { record, orders, won } = await Bun.file(`${folder}/${spec.slot}.json`).json()
      const next = series[i + 1]?.slot ?? null
      if (next) assert.equal(progress.isUnlocked(next), false)
      const { session } = progress.launch(spec.slot)
      const opening = session.identity
      let defeat: ReturnType<typeof checkDefeat>
      try {
        assert.equal(session.checksum(), record.initial, spec.slot)
        assert.equal(session.view(1).mission?.outcome, 'playing')
        defeat = checkDefeat(createLocalGame(session), spec.slot)
        const unlocked = progress.unlockedSlots()
        progress.recordOutcome(spec.slot, defeat.outcome)
        progress = CampaignProgress.restore(JSON.parse(JSON.stringify(progress.snapshot())))
        assert.deepEqual(progress.unlockedSlots(), unlocked)
        assert.equal(progress.nextSlot(spec.slot), null)
        assert.equal(progress.completed.has(spec.slot), false)
        assert.equal(progress.lastOutcomes[spec.slot], 'lost')
        const retry = progress.launch(spec.slot, session).session
        try {
          assert.equal(retry.checksum(), record.initial, spec.slot)
          assert.equal(retry.view(1).mission?.outcome, 'playing')
        }
        finally { retry.dispose() }
      }
      finally { session.dispose() }
      const final = restoreLocalGame(won).session
      try {
        // Matching state alone cannot prove which scheduling rules ran.
        // A historical winning save must not qualify a new rules profile.
        assert.deepEqual(final.identity, opening, spec.slot)
        assert.equal(record.slot, spec.slot)
        assert.equal(record.seed, spec.seed)
        assert.equal(record.commands, orders.length)
        assert.equal(record.tick, final.state.tick)
        assert.ok(record.checkpointTick > 0 && record.checkpointTick < record.tick)
        assert.equal(final.checksum(), record.checksum)
        assert.equal(sessionCampaignSlot(final), spec.slot)
        const { outcome, objectives, campaignSlot } = snapshot(final, null, '', 0)
        assert.equal(campaignSlot, spec.slot)
        assert.equal(objectives.find(o => o.id === 'primary')?.text, record.objective)
        assert.ok(objectives.length && objectives.every(o => o.status === 'complete'))
        assert.deepEqual(final.state.mission?.fired, record.triggers)
        assert.deepEqual(audit(final.context), [])
        assert.equal(outcome, 'won')
        progress.recordOutcome(spec.slot, outcome)
        progress = CampaignProgress.restore(JSON.parse(JSON.stringify(progress.snapshot())))
        assert.equal(progress.nextSlot(spec.slot), next)
        records.push({ ...record, rules: opening.rules, outcome, next, defeat })
      }
      finally { final.dispose() }
      Bun.gc(true)
    }
  }
  assert.equal(progress.completed.size, CAMPAIGN_MISSIONS.length)
  const report = { schemaVersion: 3, scope: 'Generated missions in the shared simulation. Victory uses player orders. Defeat removes the starting castle through a simulation command. Original content and physical input are unverified.', records }
  await Bun.write(`${folder}/report.json`, `${JSON.stringify(report, null, 2)}\n`)
  console.log(`Verified defeat, retry and victory in ${records.length} missions across ${CAMPAIGN_GROUPS.length} series.`)
}

const slots = Bun.argv.slice(2)
if (slots.length === 1 && slots[0] === '--verify-series') {
  await verifySeries()
}
else {
  for (const slot of slots) assert.ok(CAMPAIGN_MISSIONS.some(m => m.slot === slot), `Unknown slot ${slot}`)
  for (const spec of CAMPAIGN_MISSIONS) {
    if (slots.length && !slots.includes(spec.slot)) continue
    await exercise(spec)
    Bun.gc(true)
  }
  if (!slots.length) await verifySeries()
}
