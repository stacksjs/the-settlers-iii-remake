import assert from 'node:assert/strict'
import { audit } from '@stacksjs/ts-game-engine/simulation'
import { createLocalGame, restoreLocalGame } from '../resources/game/local-game'
import { prepareUserS3Map } from '../resources/game/original-map-loader'
import { loadDemoMaps } from './maps'

// An idle human leaves all work to the three ordinary local controllers.
// No injected supplies, revealed terrain, scripted commands or accelerated production.
const map = (await loadDemoMaps()).maps.find(m => m.path === 'Map/MULTI/Demo.map')
assert(map)
function start(bytes: Uint8Array) {
  const pending = prepareUserS3Map(bytes, 'Harbor.map', 1)
  pending.configure(1, 'civilization', 'egyptian')
  pending.configure(3, 'civilization', 'asian')
  pending.configure(4, 'civilization', 'amazon')
  pending.configure(2, 'difficulty', 'hard')
  pending.configure(4, 'difficulty', 'easy')
  const loaded = pending.start(3)
  return createLocalGame(loaded.session, loaded.seats, loaded.briefing)
}

const checks = new Map<number, string>()
const resume = Bun.argv.includes('--resume')
let checkpoint = ''

function play(game: ReturnType<typeof createLocalGame>, restored: boolean) {
  try {
    assert.equal(game.briefing?.startingTeams, 'Crosswise · P1 + P4 vs P2 + P3')
    assert.deepEqual(game.lineup.map(p => p.policy), ['human', 'hard', 'normal', 'easy'])
    const { session } = game
    for (const tick of [4800, 12000, 18000, 24000, 30000, 36000, 42000, 48000, 54000, 60000]) {
      if (tick < session.state.tick) continue
      while (session.state.tick < tick) {
        game.advance(Math.min(1200, tick - session.state.tick))
        Bun.gc(true)
      }
      assert.deepEqual(audit(session.context), [])
      const checksum = session.checksum()
      if (restored) {
        assert.equal(checksum, checks.get(tick), `Recovery diverged at tick ${tick}`)
        continue
      }
      checks.set(tick, checksum)
      if (resume && tick === 24000) checkpoint = game.save()
      const players = [2, 3, 4].map(player => {
        const { produced, consumed } = session.state.ledger[player]!
        const soldiers = [...session.state.settlers.values()].filter(s => s.owner === player && s.soldier).length
        return { player, produced, meals: { fish: consumed.fish ?? 0, bread: consumed.bread ?? 0 }, soldiers }
      })
      console.log(JSON.stringify({ tick, checksum, players }))
    }
    for (const player of [2, 3, 4]) {
      const { produced } = session.state.ledger[player]!
      for (const good of ['log', 'plank', 'stone', 'coal', 'ironore'])
        assert((produced[good] ?? 0) > 0, `P${player} never produced ${good}`)
      assert((produced.fish ?? 0) + (produced.bread ?? 0) > 0, `P${player} never replenished food`)
    }
  }
  finally { game.session.dispose() }
}

console.log(JSON.stringify({ map: map.sha256, seed: 1, teams: 'Crosswise' }))
play(start(map.bytes), false)
if (resume) {
  Bun.gc(true)
  play(restoreLocalGame(checkpoint), true)
  console.log(JSON.stringify({ restoredAt: 24000, verifiedThrough: 60000 }))
}
