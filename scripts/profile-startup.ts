import { heapStats } from 'bun:jsc'

// Run in a fresh process. Include validation and checksum comparison in the
// load measurement. Keep the original, restored and replay sessions alive.
function heapBytes() {
  Bun.gc(true)
  return heapStats().heapSize
}

const start = performance.now()
const engine = await import('../resources/game/engine')
const { PUBLISHED_RULES, GOLD_ENGINEERING, createSession, describeMap, record, save, restore, createReplayPlayer } = engine
const importMs = Math.round(performance.now() - start)
const initialHeapBytes = heapBytes()
const session = createSession({
  rules: GOLD_ENGINEERING,
  map: describeMap(GOLD_ENGINEERING, { width: 80, height: 80, base: 'grass', features: [] }),
  seed: 43, players: [{ civilization: 'roman', name: 'Rome', start: { x: 38, y: 39 } }],
})
const recorder = record(session)
recorder.advance(4)
const file = save(session)
const tape = recorder.replay()
const loading = performance.now()
const copy = restore(file, PUBLISHED_RULES)
if (copy.checksum() !== session.checksum()) throw new Error('Restored simulation does not match')
const loadMs = Math.round(performance.now() - loading)
const opening = performance.now()
const player = createReplayPlayer(tape, PUBLISHED_RULES)
const replayMs = Math.round(performance.now() - opening)
const playingHeapBytes = heapBytes()
console.log(JSON.stringify({ profiles: PUBLISHED_RULES.length, importMs, initialHeapBytes, loadMs, replayMs, playingHeapBytes }))
player.dispose()
copy.dispose()
session.dispose()
