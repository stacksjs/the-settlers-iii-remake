import { existsSync } from 'node:fs'
import { readdir, readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { expect, test } from 'bun:test'
import { ORIGINAL_BUILDINGS, ORIGINAL_FACTION_MOVABLES } from '../../resources/game/original-catalog'
import { classifyMusicTrack, importOriginalFolder, matchOriginalCampaignMap, type InstallFileLike } from '../../resources/game/original-install'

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
  files.push({
    name: 'Track02.mp3',
    webkitRelativePath: 'SettlersIII/Theme/Track02.mp3',
    size: 4096,
    arrayBuffer: async () => new Uint8Array(4096).buffer,
  })

  const bundle = await importOriginalFolder(files)
  expect(bundle.summary.amazonBuildings).toBe(39)
  expect(bundle.summary.romanBuildings).toBe(36)
  expect(bundle.summary.shipsAndSiege).toBeGreaterThanOrEqual(3)
  expect(bundle.summary.factionUnits).toBeGreaterThanOrEqual(10)
  expect(bundle.summary.soundCount).toBeGreaterThanOrEqual(24)
  expect(bundle.summary.musicCount).toBe(1)
  expect(bundle.music?.[0]?.race).toBe('roman')
  expect(bundle.summary.mapCount).toBe(1)
  expect(bundle.maps[0]!.category).toBe('tutorial')
  expect(bundle.atlasWidth).toBeGreaterThan(0)
  expect(bundle.atlasHeight).toBeGreaterThan(0)
  expect(bundle.frames.some(f => f.key === 'ship:amazon/ferry')).toBe(true)
  expect(bundle.frames.some(f => f.key === 'ship:amazon/cargo')).toBe(true)
  expect(bundle.frames.some(f => f.key === 'siege:catapult')).toBe(true)
  expect(bundle.frames.some(f => f.key === 'amazon/strike:swordsman-1')).toBe(true)
})

test('classifies History Edition and Gold Edition music tracks by civilization', () => {
  expect(classifyMusicTrack('S3/Theme/Track02.mp3')).toEqual({ race: 'roman', mime: 'audio/mpeg' })
  expect(classifyMusicTrack('S3/Theme/Track06.mp3')).toEqual({ race: 'egyptian', mime: 'audio/mpeg' })
  expect(classifyMusicTrack('S3/Theme/Track09.mp3')).toEqual({ race: 'asian', mime: 'audio/mpeg' })
  expect(classifyMusicTrack('S3/Theme/Track14.mp3')).toEqual({ race: 'amazon', mime: 'audio/mpeg' })
  expect(classifyMusicTrack('S3/Music/Track04.ogg')).toEqual({ race: 'asian', mime: 'audio/ogg' })
  expect(classifyMusicTrack('S3/Music/Track06.ogg')).toEqual({ race: 'egyptian', mime: 'audio/ogg' })
  expect(classifyMusicTrack('S3/Music/Track08.ogg')).toEqual({ race: 'amazon', mime: 'audio/ogg' })
  expect(classifyMusicTrack('S3/Music/readme.txt')).toBeNull()
})

test('matches original campaign map files to Story Mode chapters', () => {
  const maps = [
    { id: 'm1', name: 'T1', path: 'Map/TUTORIAL/T1.MAP', category: 'tutorial' as const },
    { id: 'm2', name: 'rom3', path: 'Map/Mission/rom3.map', category: 'mission' as const },
    { id: 'm3', name: 'egypt05', path: 'Map/Mission/egypt05.map', category: 'mission' as const },
    { id: 'm4', name: 'ama12', path: 'Map/Mission/ama12.map', category: 'mission' as const },
    { id: 'm5', name: 'mcd_rom3', path: 'Map/Mission/mcd_rom3.map', category: 'mission' as const },
  ]
  expect(matchOriginalCampaignMap(maps, 'tutorial', 1)?.id).toBe('m1')
  expect(matchOriginalCampaignMap(maps, 'base-roman', 3)?.id).toBe('m2')
  expect(matchOriginalCampaignMap(maps, 'mission-roman', 3)?.id).toBe('m5')
  expect(matchOriginalCampaignMap(maps, 'base-egyptian', 5)?.id).toBe('m3')
  expect(matchOriginalCampaignMap(maps, 'amazons', 12)?.id).toBe('m4')
  expect(matchOriginalCampaignMap(maps, 'base-asian', 1)).toBeNull()
})

test('importOriginalFolder rejects unrelated folders cleanly', async () => {
  await expect(importOriginalFolder([{
    name: 'notes.txt',
    webkitRelativePath: 'Empty/notes.txt',
    size: 12,
    arrayBuffer: async () => new TextEncoder().encode('hello world!').buffer,
  }])).rejects.toThrow('No Settlers III')
})
