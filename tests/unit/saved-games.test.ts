import { expect, test } from 'bun:test'
import { CampaignProgress, createCampaignSession } from '../../resources/game/campaigns'
import { duelSession } from '@stacksjs/ts-game-engine/command/duel'
import { MAX_SAVE_BYTES } from '@stacksjs/ts-game-engine/simulation/save'
import { createLocalGame } from '../../resources/game/local-game'
import { createSaveCopy, createSaveLibrary, openSaveCopy, readSaveFile } from '../../resources/game/saved-games'

async function allCopies(library: ReturnType<typeof createSaveLibrary>, entries = library.refresh()) {
  return Promise.all((await entries).map(item => library.read(item.digest)))
}

function copy(name: string) {
  const game = createLocalGame(createCampaignSession('base-roman-02').session)
  const progress = new CampaignProgress()
  progress.recordOutcome('base-roman-01', 'won')
  game.advance(90)
  const saved = createSaveCopy(name, 'Base Roman 2', game.save(), progress)
  game.session.dispose()
  return saved
}

test('portable saves restore controllers and combine campaign wins without losing local progress', async () => {
  const saved = copy('  North bank  ')
  const file = new File([JSON.stringify(saved)], 'settlement.json')
  const restored = await readSaveFile(file, new AbortController().signal)
  expect(restored.name).toBe('North bank')
  const here = new CampaignProgress()
  here.recordOutcome('tutorial', 'won')
  const { game, progress } = openSaveCopy(restored, here)
  expect(progress.isUnlocked('base-roman-02')).toBe(true)
  expect(progress.completed.has('tutorial')).toBe(true)
  expect(here.isUnlocked('base-roman-02')).toBe(false)
  expect(game.session.state.tick).toBe(90)
  expect(JSON.parse(game.save()).local).toEqual(JSON.parse(saved.text).local)
  game.session.dispose()
})

test('portable saves do not accept altered controllers, online seats, partial files or unsupported formats', async () => {
  const saved = copy('Checkpoint')
  expect(() => openSaveCopy({ ...saved, text: saved.text + ' ' }, new CampaignProgress())).toThrow(/verification/)
  const duel = createLocalGame(duelSession(2))
  const online = createSaveCopy('Duel', 'Duel', duel.save(), new CampaignProgress())
  expect(() => openSaveCopy(online, new CampaignProgress())).toThrow(/single-player/)
  duel.session.dispose()
  for (const text of ['{', 'null', '{}', JSON.stringify({ ...saved, version: 2 })])
    await expect(readSaveFile(new File([text], 'bad.json'), new AbortController().signal)).rejects.toThrow()
  expect(() => copy('   ')).toThrow(/name/)
})

test('oversized and cancelled imports cannot replace a running settlement', async () => {
  let reads = 0
  const file = { size: MAX_SAVE_BYTES + 1, async text() { reads++; return '{}' } }
  const job = new AbortController()
  await expect(readSaveFile(file, job.signal)).rejects.toThrow(/large/)
  expect(reads).toBe(0)
  const result = readSaveFile({ ...file, size: 10 }, job.signal)
  job.abort()
  await expect(result).rejects.toThrow()
  expect(reads).toBe(1)
})

test('large named copies fit beside older games and one damaged payload cannot block the rest of the list', async () => {
  const old = copy('River')
  const large = createSaveCopy('Harbor', 'Landing', old.text + ' '.repeat(6_000_000), new CampaignProgress())
  let record: unknown = { version: 1, saves: [old] }
  const store = {
    async get() { return structuredClone(record) },
    async setIfAbsent() { throw new Error('Unexpected insert') },
    async compareAndSet(key: string, expected: unknown, value: unknown) {
      if (JSON.stringify(value).length > 500_000) throw new Error('Storage quota exceeded')
      if (JSON.stringify(expected) !== JSON.stringify(record)) return false
      record = structuredClone(value)
      return true
    },
  }
  const first = createSaveLibrary(store)
  await first.refresh()
  await first.add(large)
  first.dispose()
  const archive = record as { version: number, saves: { gzip: string }[] }
  expect(archive.version).toBe(2)
  expect(archive.saves.every(item => item.gzip && !('text' in item))).toBe(true)
  const second = createSaveLibrary(store)
  expect((await second.refresh()).map(row => row.name)).toEqual(['Harbor', 'River'])
  const opened = await second.read(large.digest)
  expect(opened).toEqual(large)
  const { game } = openSaveCopy(opened, new CampaignProgress())
  expect(game.session.state.tick).toBe(90)
  game.session.dispose()
  archive.saves[0]!.gzip = archive.saves[1]!.gzip
  const rows = await second.refresh()
  expect(rows.every(row => !('text' in row) && !('gzip' in row))).toBe(true)
  await expect(second.read(large.digest)).rejects.toThrow(/verification/)
  expect(await second.read(old.digest)).toEqual(old)
  archive.saves[0]!.gzip = 'broken'
  await second.refresh()
  await expect(second.read(large.digest)).rejects.toThrow(/unreadable/)
  await second.remove(large.digest)
  await second.refresh()
  expect(await second.read(old.digest)).toEqual(old)
  second.dispose()
})

test('a stale save list cannot erase a copy made in another window, even after deleting a previous one', async () => {
  let record: unknown = null
  const store = {
    async get() { return structuredClone(record) },
    async setIfAbsent(key: string, value: unknown) {
      if (record !== null) return false
      record = structuredClone(value)
      return true
    },
    async compareAndSet(key: string, old: unknown, value: unknown) {
      if (JSON.stringify(record) !== JSON.stringify(old)) return false
      record = structuredClone(value)
      return true
    },
  }
  const first = createSaveLibrary(store), second = createSaveLibrary(store)
  await first.refresh()
  await second.refresh()
  const a = copy('South'), b = copy('East')
  await first.add(a)
  await expect(second.add(b)).rejects.toThrow(/changed/)
  expect(await allCopies(second)).toEqual([a])
  await second.add(b)
  await expect(first.remove(a.digest)).rejects.toThrow(/changed/)
  expect(await allCopies(first)).toEqual([b, a])
  await first.remove(a.digest)
  expect(await allCopies(second)).toEqual([b])
  await expect(second.add(b)).rejects.toThrow(/already/)
  second.dispose()
  await expect(second.remove(b.digest)).rejects.toThrow()
  expect(await allCopies(first)).toEqual([b])
  first.dispose()
})

test('a valid file wrapper cannot bypass the engine or switch to an unknown campaign', () => {
  const before = new CampaignProgress()
  before.recordOutcome('tutorial', 'won')
  const active = createLocalGame(createCampaignSession('base-roman-02').session)
  try {
    const original = active.save()
    const raw = JSON.parse(original)
    const name = 'Recovery'
    const corrupted = createSaveCopy(name, name, JSON.stringify({ ...raw, tick: raw.tick + 1 }), before)
    expect(() => openSaveCopy(corrupted, before)).toThrow(/tick/)
    const obsolete = createSaveCopy(name, name, JSON.stringify({ ...raw, content: { ...raw.content, id: 'campaign:unknown' } }), before)
    expect(() => openSaveCopy(obsolete, before)).toThrow(/campaign version/)
    expect(active.save()).toBe(original)
    expect(before.snapshot().completed).toEqual(['tutorial'])
  }
  finally { active.session.dispose() }
})

test('closing the list while packing or reading a copy cancels the operation', async () => {
  const a = copy('West')
  let record: unknown = null
  let writes = 0
  const store = {
    async get() { return structuredClone(record) },
    async setIfAbsent(key: string, value: unknown) { writes++; record = value; return true },
    async compareAndSet() { throw new Error('Unexpected update') },
  }
  const first = createSaveLibrary(store)
  await first.refresh()
  const saving = first.add(a)
  first.dispose()
  await expect(saving).rejects.toThrow()
  expect(writes).toBe(0)
  const second = createSaveLibrary(store)
  await second.refresh()
  await second.add(a)
  const opening = second.read(a.digest)
  second.dispose()
  await expect(opening).rejects.toThrow()
  expect(writes).toBe(1)
})

test('a missing payload stays removable after deleting the last compressed copy', async () => {
  const a = copy('West'), b = copy('East')
  const { text, ...metadata } = a
  expect(text.length).toBeGreaterThan(0)
  let record: unknown = { version: 2, saves: [metadata, { ...b, gzip: 'broken' }] }
  const library = createSaveLibrary({
    async get() { return structuredClone(record) },
    async setIfAbsent() { throw new Error('Unexpected insert') },
    async compareAndSet(key, expected, value) { record = value; return true },
  })
  await library.refresh()
  await library.remove(b.digest)
  expect(await library.refresh()).toEqual([metadata])
  await expect(library.read(a.digest)).rejects.toThrow(/unreadable/)
  await library.remove(a.digest)
  expect(await library.refresh()).toEqual([])
  library.dispose()
})

test('device errors leave the previous copies available and a failed write can be retried', async () => {
  const a = copy('West'), b = copy('East')
  let record: unknown = { version: 1, saves: [a] }
  let full = true
  const library = createSaveLibrary({
    async get() { return structuredClone(record) },
    async setIfAbsent() { throw new Error('Unexpected insert') },
    async compareAndSet(key, expected, value) {
      if (full) throw new Error('Storage quota exceeded')
      expect(expected).toEqual(record)
      record = value
      return true
    },
  })
  expect(await allCopies(library)).toEqual([a])
  await expect(library.add(b)).rejects.toThrow(/Download current game/)
  expect(record).toEqual({ version: 1, saves: [a] })
  full = false
  expect(await allCopies(library, library.add(b))).toEqual([b, a])
  expect(await allCopies(library)).toEqual([b, a])
  library.dispose()
})
