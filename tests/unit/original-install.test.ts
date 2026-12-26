import { existsSync } from 'node:fs'
import { readdir, readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { expect, test } from 'bun:test'
import { ORIGINAL_BUILDINGS, ORIGINAL_FACTION_MOVABLES } from '../../resources/game/original-catalog'
import { importOriginalFolder, type InstallFileLike } from '../../resources/game/original-install'

const demoDir = resolve(import.meta.dir, '../../storage/reference/demo')

test('original catalog covers all 4 civilizations buildings, units, ships, and siege', () => {
  expect(Object.keys(ORIGINAL_BUILDINGS.roman).length).toBe(36)
  expect(Object.keys(ORIGINAL_BUILDINGS.egyptian).length).toBe(36)
  expect(Object.keys(ORIGINAL_BUILDINGS.asian).length).toBe(37)
  expect(Object.keys(ORIGINAL_BUILDINGS.amazon).length).toBe(39)

  for (const civ of ['roman', 'egyptian', 'asian', 'amazon'] as const) {
    expect(ORIGINAL_FACTION_MOVABLES[civ].some(m => m.key.includes('ferry'))).toBe(true)
    expect(ORIGINAL_FACTION_MOVABLES[civ].some(m => m.key.includes('cargo'))).toBe(true)
  }
  expect(ORIGINAL_FACTION_MOVABLES.roman.some(m => m.key === 'siege:catapult')).toBe(true)
  expect(ORIGINAL_FACTION_MOVABLES.egyptian.some(m => m.key === 'egyptian/soldier:swordsman-1')).toBe(true)
  expect(ORIGINAL_FACTION_MOVABLES.asian.some(m => m.key === 'asian/soldier:bowman-3')).toBe(true)
})

test('importOriginalFolder decodes real Gfx DATs, Snd bank, and original Maps client-side', async () => {
  if (!existsSync(resolve(demoDir, 'Gfx'))) return
  const files: InstallFileLike[] = []
  const addFile = async (rel: string) => {
    const abs = resolve(demoDir, rel)
    if (!existsSync(abs)) return
    const buf = await readFile(abs)
    files.push({
      name: rel.split('/').pop()!,
      webkitRelativePath: `SettlersIII/${rel}`,
      size: buf.byteLength,
      arrayBuffer: async () => buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength),
    })
  }
  for (const name of await readdir(resolve(demoDir, 'Gfx'))) await addFile(`Gfx/${name}`)
  await addFile('Snd/Siedler3_00.dat')
  await addFile('Map/TUTORIAL/T1.MAP')

  const bundle = await importOriginalFolder(files)
  expect(bundle.summary.amazonBuildings).toBe(39)
  expect(bundle.summary.romanBuildings).toBe(36)
  expect(bundle.summary.shipsAndSiege).toBeGreaterThanOrEqual(3)
  expect(bundle.summary.factionUnits).toBeGreaterThanOrEqual(10)
  expect(bundle.summary.soundCount).toBe(10)
  expect(bundle.summary.mapCount).toBe(1)
  expect(bundle.maps[0]!.category).toBe('tutorial')
  expect(bundle.atlasWidth).toBeGreaterThan(0)
  expect(bundle.atlasHeight).toBeGreaterThan(0)
  expect(bundle.frames.some(f => f.key === 'ship:amazon/ferry')).toBe(true)
  expect(bundle.frames.some(f => f.key === 'ship:amazon/cargo')).toBe(true)
  expect(bundle.frames.some(f => f.key === 'siege:catapult')).toBe(true)
  expect(bundle.frames.some(f => f.key === 'amazon/strike:swordsman-1')).toBe(true)
})

test('importOriginalFolder rejects unrelated folders cleanly', async () => {
  await expect(importOriginalFolder([{
    name: 'notes.txt',
    webkitRelativePath: 'Empty/notes.txt',
    size: 12,
    arrayBuffer: async () => new TextEncoder().encode('hello world!').buffer,
  }])).rejects.toThrow('No Settlers III')
})
