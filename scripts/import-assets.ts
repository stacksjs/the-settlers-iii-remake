import { terrainReferencePaths, parseTerrainCatalog } from './reference-terrain'
import { TERRAIN_SOURCES, REFERENCE_TERRAIN } from '../resources/game/reference-terrain'
import { landscapeReferencePaths, parseLandscapes } from './reference-landscapes'
import { LANDSCAPE_SOURCES, REFERENCE_LANDSCAPES } from '../resources/game/engine/reference-landscapes'
import { materialKey } from '../resources/game/engine/landscapes'
import type { Sprite } from './lib/s3-dat'
import { Buffer } from 'node:buffer'
import { mkdir, readdir, readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { png } from '@stacksjs/ts-png'
import { originalPlayerSlots } from '../resources/game/engine/original'
import { isPlayerSprite, playerColorReferences } from '../resources/game/player-colors'
import { shadowReferencePaths, shadowSequence } from '../resources/game/shadow-images'
import { arrowImages, arrowReferencePaths } from '../resources/game/arrow-images'
import { geologistImages, geologistReferencePaths } from '../resources/game/geologist-images'
import { interfaceImages, interfaceReferencePaths } from '../resources/game/interface-assets'
import { surveyReferencePaths, surveySigns } from '../resources/game/survey-signs'
import { S3Dat } from './lib/s3-dat'
import { decodeOriginalMap } from './lib/s3-map'
import { verifiedDownload } from './lib/verified-download'
import { writeContentManifest } from './lib/content-provenance'
import { atlasIndex } from './lib/atlas-index'
import { packSprites } from './lib/atlas-layout'
import { importContentBundle } from './lib/content-import'
import { contentPolicy } from '../docs/content/policy'
import { borderPostImage, borderReferencePaths } from '../resources/game/border-posts'
import type { ContentCategory, ProvenanceInput, ProvenanceFile } from './lib/content-provenance'

const offline = Bun.argv.includes('--offline')
const root = resolve(import.meta.dir, '..')
const reference = resolve(root, 'storage/reference')
const outputDirectory = resolve(root, 'public/assets/settlers-original')
const revision = '6ad8c4230a4aa4cd21840f8cb59a38344e41c3e0'
const repository = 'https://github.com/paulwedeck/settlers-remake'
const download = 'https://archive.org/download/S3aDemoUs/s3a_demo_us.exe'
const sha1 = 'b6e9d8217e17fb0b9e028b0ad61542611a9eb07d'
const sha256 = 'ac87c418101aadeb2338f04ecc79a56bf816ce1c6c7adc40bb7dc435ca4e7f65'
await importContentBundle({ directory: outputDirectory, sourceDirectory: resolve(reference, 'demo'), temporaryRoot: reference, policy: contentPolicy }, async ({ output, source }) => {
  const provenanceInputs = new Map<string, ProvenanceInput>()
  const provenanceOutputs: Array<Omit<ProvenanceFile, 'sha256' | 'bytes'>> = []
  const addInput = (id: string, kind: ProvenanceInput['kind'], path: string, bytes: Uint8Array, extra: { revision?: string, url?: string } = {}): string => {
    provenanceInputs.set(id, { id, kind, path, bytes: bytes.length, sha256: new Bun.CryptoHasher('sha256').update(bytes).digest('hex'), ...extra })
    return id
  }
  const converterPaths = ['scripts/import-assets.ts', 'scripts/lib/s3-dat.ts', 'scripts/lib/s3-map.ts', 'scripts/lib/content-provenance.ts', 'scripts/lib/verified-download.ts', 'resources/game/interface-assets.ts', 'resources/game/survey-signs.ts', 'resources/game/geologist-images.ts', 'resources/game/player-colors.ts', 'resources/game/shadow-images.ts', 'resources/game/engine/original.ts', 'scripts/reference-terrain.ts', 'resources/game/reference-terrain.ts', 'scripts/reference-landscapes.ts', 'resources/game/engine/reference-landscapes.ts', 'resources/game/engine/landscapes.ts', 'package.json', 'bun.lock']
  converterPaths.push('resources/game/border-posts.ts')
  converterPaths.push('resources/game/arrow-images.ts')
  converterPaths.push('scripts/lib/content-import.ts', 'scripts/lib/atlas-index.ts', 'scripts/lib/atlas-layout.ts')
  converterPaths.push('docs/content/policy.ts')
  const converterBytes = await Promise.all(converterPaths.map(path => readFile(resolve(root, path))))
  const converterInputs = converterPaths.map((path, index) => addInput(`converter:${path}`, 'converter', path, converterBytes[index]!))
  const addOutput = (path: string, categories: ContentCategory[], inputs: string[], selection: string[]): void => {
    provenanceOutputs.push({ path, categories: [...new Set(categories)], inputs: [...new Set([...converterInputs, ...colorReferences.map(path => `reference:${path}`), ...inputs])], selection: [...new Set(selection)] })
  }
  // Conversion and extraction use this invocation's private owned workspace.
  const archivePath = resolve(reference, 's3a_demo_us.exe')
  console.log(offline ? 'Verifying the cached original demo...' : 'Verifying the original Amazons demo, downloading it if needed...')
  // A failed or recovered acquisition leaves its bounded receipt beside the other run diagnostics.
  await verifiedDownload(archivePath, download, sha256, { offline, receiptPath: resolve(root, 'storage/framework/runtime/original-acquisition-receipt.json') })
  const extractCommands: string[][] = [
    ...(Bun.which('unzip') ? [['unzip', '-q', '-o', archivePath, 'Gfx/*', 'Snd/*', 'Map/TUTORIAL/T1.MAP', 'Readme.txt', '-d', source]] : []),
    ...(Bun.which('7z') ? [['7z', 'x', '-y', `-o${source}`, archivePath, 'Gfx/*', 'Snd/*', 'Map/TUTORIAL/T1.MAP', 'Readme.txt']] : []),
    ...(Bun.which('tar') ? [['tar', '-xf', archivePath, '-C', source, 'Gfx', 'Snd', 'Map/TUTORIAL/T1.MAP', 'Readme.txt']] : []),
  ]
  let extracted = false
  for (const cmd of extractCommands) {
    const extraction = Bun.spawnSync(cmd, { stdout: 'inherit', stderr: 'inherit' })
    if (extraction.exitCode === 0) {
      extracted = true
      break
    }
  }
  if (!extracted) throw new Error('Could not extract the demo data (tried unzip, 7z, tar)')
  addInput('demo:Readme.txt', 'original-file', 'Readme.txt', await readFile(resolve(source, 'Readme.txt')))
  const getReference = async (path: string): Promise<string> => {
    const url = `https://raw.githubusercontent.com/paulwedeck/settlers-remake/${revision}/${path}`
    // Read pinned Git blobs when the local reference mirror exists so uncommitted checkout changes cannot affect the conversion.
    const local = Bun.spawnSync(['git', '-C', resolve(reference, 'settlers-remake'), '--no-lazy-fetch', 'cat-file', 'blob', `${revision}:${path}`])
    if (local.exitCode === 0) {
      addInput(`reference:${path}`, 'reference-source', path, local.stdout, { revision, url })
      return new TextDecoder().decode(local.stdout)
    }
    if (offline)
      throw new Error(`Offline reference unavailable at ${revision}: ${path}`)
    // GitHub answers a burst of these with an occasional 429/5xx or reset; retry with backoff before failing.
    let response: Response | null = null
    let lastError: unknown = null
    for (let attempt = 1; attempt <= 6; attempt++) {
      try {
        response = await fetch(url, { signal: AbortSignal.timeout(30_000) })
        if (response.ok || (response.status < 500 && response.status !== 429)) break
      }
      catch (err) {
        lastError = err
      }
      if (attempt < 6) await Bun.sleep(attempt * 1500)
    }
    if (!response) throw new Error(`Reference file unavailable: ${path} (${lastError instanceof Error ? lastError.message : String(lastError)})`)
    if (!response.ok) throw new Error(`Reference file unavailable: ${path} (HTTP ${response.status})`)
    const bytes = new Uint8Array(await response.arrayBuffer())
    addInput(`reference:${path}`, 'reference-source', path, bytes, { revision, url })
    return new TextDecoder().decode(bytes)
  }
  await getReference('README.md')
  await getReference('LICENSE.txt')
  const colorReferences = ['jsettlers.common/src/main/java/jsettlers/common/Color.java', 'jsettlers.graphics/src/main/java/jsettlers/graphics/image/reader/DatFileType.java']
  for (const path of colorReferences) await getReference(path)
  const landscapeSources = await Promise.all(landscapeReferencePaths.map(async path => {
    const text = await getReference(path), expected = LANDSCAPE_SOURCES.find(source => source.path === path)
    if (!expected || provenanceInputs.get(`reference:${path}`)?.sha256 !== expected.sha256) throw new Error(`Landscape source hash differs: ${path}`)
    return text
  }))
  if (JSON.stringify(parseLandscapes(landscapeSources[0]!, landscapeSources[1]!, landscapeSources[2]!)) !== JSON.stringify(REFERENCE_LANDSCAPES)) throw new Error('Generated landscape catalog differs from pinned sources')
  const terrainSources = await Promise.all(terrainReferencePaths.map(async path => {
    const text = landscapeReferencePaths.some(existing => existing === path) ? landscapeSources[landscapeReferencePaths.findIndex(existing => existing === path)]! : await getReference(path)
    if (provenanceInputs.get(`reference:${path}`)?.sha256 !== TERRAIN_SOURCES.find(source => source.path === path)?.sha256) throw new Error(`Terrain presentation source hash differs: ${path}`)
    return text
  }))
  if (JSON.stringify(parseTerrainCatalog(terrainSources[0]!, terrainSources[1]!, terrainSources[2]!)) !== JSON.stringify(REFERENCE_TERRAIN)) throw new Error('Generated terrain presentation differs from pinned sources')
  const tutorialBytes = await readFile(resolve(source, 'Map/TUTORIAL/T1.MAP'))
  const tutorialInput = addInput('demo:Map/TUTORIAL/T1.MAP', 'original-file', 'Map/TUTORIAL/T1.MAP', tutorialBytes)
  const tutorial = decodeOriginalMap(new Uint8Array(tutorialBytes))
  for (const path of playerColorReferences) await getReference(path)
  for (const path of shadowReferencePaths) if (!provenanceInputs.has(`reference:${path}`)) await getReference(path)
  for (const path of borderReferencePaths) if (!provenanceInputs.has(`reference:${path}`)) await getReference(path)
  const mappingPath = 'jsettlers.graphics/src/main/resources/jsettlers/graphics/image/reader/versions/amazon_demo.json'
  const mappings = JSON.parse(await getReference(mappingPath)).datFileMappings as ({ settlersMapping?: number[], guiMapping?: number[] } | null)[]
  const datFiles = new Map<number, S3Dat>()
  const datInputs = new Map<number, string>()
  const names = await readdir(resolve(source, 'Gfx'))
  async function dat(file: number): Promise<S3Dat> {
    if (!datFiles.has(file)) {
      const name = names.find(name => name.toLowerCase() === `siedler3_${String(file).padStart(2, '0')}.f8007e01f.dat`)
      if (!name) throw new Error(`Missing graphics file ${file}`)
      const bytes = await readFile(resolve(source, 'Gfx', name))
      datInputs.set(file, addInput(`demo:Gfx/${name}`, 'original-file', `Gfx/${name}`, bytes))
      datFiles.set(file, new S3Dat(bytes))
    }
    return datFiles.get(file)!
  }
  const entries: { key: string, frame: number, source: { file: number, sequence: number, actualSequence: number, section: number, frame: number, layerSequence?: number }, inputs: string[], selection: string[], sprite: Sprite, torso?: string | null, shadow?: string | null }[] = []
  // Sprites the demo data does not contain are listed in the manifest rather than substituted.
  const missing: { key: string, file: number, sequence: number, frame: number | null, reason: string }[] = []
  async function sequence(key: string, file: number, gold: number, frames: number[] | 'all', references: string[] = [], optional = false): Promise<void> {
    const reader = await dat(file), actual = mappings[file]?.settlersMapping?.[gold] ?? gold
    if (actual < 0) {
      if (!optional) throw new Error(`Demo does not include required sprite ${key}`)
      missing.push({ key, file, sequence: gold, frame: null, reason: 'sequence absent from the demo mapping' }); return
    }
    const starts = reader.frames(actual)
    const selected = frames === 'all' ? starts.map((_, index) => index) : frames
    if (optional && !selected.length) { missing.push({ key, file, sequence: gold, frame: null, reason: 'sequence has no frames in the demo' }); return }
    for (const index of selected) {
      if (starts[index] === undefined && optional) { missing.push({ key, file, sequence: gold, frame: index, reason: 'frame absent from the demo' }); continue }
      if (starts[index] === undefined) throw new Error(`Missing frame ${key}:${index}`)
      entries.push({ key, frame: entries.filter(entry => entry.key === key).length, source: { file, sequence: gold, actualSequence: actual, section: 0x106, frame: index },
        inputs: [datInputs.get(file)!, `reference:${mappingPath}`, ...references], selection: [`${datInputs.get(file)}:section=0x106,gold-sequence=${gold},demo-sequence=${actual},frame=${index}`],
        sprite: (() => { try { return reader.decode(starts[index]!) } catch (error) { throw new Error(`Failed ${key} file ${file} sequence ${gold}/${actual} frame ${index}`, { cause: error }) } })() })
    }
  }
  // Engine building ids mapped to the reference remake's Roman building definitions.
  const buildingFiles = {
    'castle': 'castle', 'storage': 'stock', 'small-residence': 'small_livinghouse', 'medium-residence': 'medium_livinghouse', 'small-tower': 'tower', 'barracks': 'barrack',
    'woodcutter': 'lumberjack', 'forester': 'forester', 'stonecutter': 'stonecutter', 'sawmill': 'sawmill', 'fisher': 'fisher', 'grain-farm': 'farm', 'waterworks': 'waterworks',
    'mill': 'mill', 'bakery': 'baker', 'pig-farm': 'pig_farm', 'slaughterhouse': 'slaughterhouse', 'coal-mine': 'coalmine', 'iron-mine': 'ironmine', 'gold-mine': 'goldmine',
    'iron-smelter': 'ironmelt', 'gold-smelter': 'goldmelt', 'toolsmith': 'toolsmith', 'weaponsmith': 'weaponsmith',
    'winery': 'winegrower', 'charcoal-maker': 'charcoal_burner', 'small-temple': 'temple', 'large-temple': 'big_temple', 'healers-hut': 'hospital',
    'large-tower': 'big_tower', 'lookout-tower': 'lookout_tower', 'large-residence': 'big_livinghouse',
    'donkey-farm': 'donkey_farm', 'shipyard': 'dockyard', 'harbor': 'harbor', 'marketplace': 'market_place',
  }
  // The Amazons' buildings: the demo carries their graphics too. Buildings both civilizations have use the same
  // reference definition file name; the Amazons' own buildings have their own. Their sprites are keyed
  // `building:amazon/<id>` so a settlement of either civilization draws its own, and Roman keys stay as they were.
  const amazonFiles: Record<string, string> = {
    ...Object.fromEntries(Object.entries(buildingFiles).filter(([key]) => !['winery', 'charcoal-maker'].includes(key))),
    'beekeeper': 'beekeeping', 'mead-brewery': 'mead_brewery', 'alchemist': 'laboratory', 'gem-mine': 'gemsmine', 'sulfur-mine': 'sulfurmine',
  }
  const imported: string[] = []
  for (const [race, files, prefix] of [['roman', buildingFiles, ''], ['amazon', amazonFiles, 'amazon/']] as const) {
    for (const [id, name] of Object.entries(files)) {
      const key = `${prefix}${id}`, path = `jsettlers.common/src/main/resources/jsettlers/common/buildings/${race}/${name}.xml`
      const xml = await getReference(path)
      const images = [...xml.matchAll(/<image\s+([^>]+)>/g)].map(match => Object.fromEntries([...match[1]!.matchAll(/(\w+)="([^"]*)"/g)].map(attr => [attr[1], attr[2]]))).filter(attrs => attrs.type === 'SETTLER')
      const final = images.filter(attrs => attrs.for === 'FINAL'), site = images.filter(attrs => attrs.for === 'BUILD')
      if (!final.length) throw new Error(`No original image mapping for ${race} ${name}`)
      const before = entries.length
      for (const image of final) await sequence(`building:${key}`, Number(image.file), Number(image.sequence), [Number(image.image)], [`reference:${path}`], true)
      for (const image of site) await sequence(`site:${key}`, Number(image.file), Number(image.sequence), [Number(image.image)], [`reference:${path}`], true)
      if (entries.slice(before).some(entry => entry.key === `building:${key}`)) imported.push(key)
    }
  }
  // Goods: original pile sequences hold one image per pile size, carriers hold one walking cycle per direction.
  // Sequence numbers come from the reference remake's EMaterialType and movables-ROMAN tables.
  const goodsSprites: Record<string, { stack: number, carry: number }> = {
    log: { stack: 41, carry: 4 }, plank: { stack: 33, carry: 1 }, stone: { stack: 43, carry: 2 }, grain: { stack: 50, carry: 11 }, flour: { stack: 48, carry: 12 }, water: { stack: 77, carry: 15 },
    bread: { stack: 49, carry: 5 }, pig: { stack: 73, carry: 3 }, meat: { stack: 52, carry: 10 }, fish: { stack: 47, carry: 9 }, coal: { stack: 34, carry: 6 }, ironore: { stack: 39, carry: 8 },
    goldore: { stack: 36, carry: 7 }, iron: { stack: 42, carry: 13 }, gold: { stack: 37, carry: 14 }, hammer: { stack: 51, carry: 16 }, shovel: { stack: 55, carry: 21 }, axe: { stack: 46, carry: 35 },
    saw: { stack: 54, carry: 20 }, pickaxe: { stack: 53, carry: 17 }, scythe: { stack: 56, carry: 19 }, fishingrod: { stack: 66, carry: 18 }, sword: { stack: 59, carry: 24 },
    spear: { stack: 60, carry: 23 }, bow: { stack: 63, carry: 22 }, wine: { stack: 69, carry: 54 },
    // Goods of the other civilizations: stack images from EMaterialType, carrying cycles from movables-ROMAN. The reference has none for honey and mead.
    keg: { stack: 70, carry: 55 }, gems: { stack: 79, carry: 57 }, rice: { stack: 78, carry: 58 }, sulfur: { stack: 80, carry: 59 }, liquor: { stack: 71, carry: 55 },
    mead: { stack: 90, carry: -1 }, honey: { stack: 89, carry: -1 },
  }
  const materialTables = [
    'jsettlers.common/src/main/java/jsettlers/common/material/EMaterialType.java',
    'jsettlers.graphics/src/main/resources/jsettlers/graphics/map/draw/settlerimages/movables-ROMAN.txt',
    'jsettlers.graphics/src/main/resources/jsettlers/graphics/map/draw/settlerimages/movables-AMAZON.txt',
    'jsettlers.graphics/src/main/resources/jsettlers/graphics/map/draw/settlerimages/movables.txt',
  ]
  for (const path of materialTables) await getReference(path)
  const materialRefs = materialTables.map(path => `reference:${path}`)
  for (const [good, { stack, carry }] of Object.entries(goodsSprites)) {
    await sequence(`stack:${good}`, 1, stack, [0, 1, 2, 3, 4, 5, 6, 7], materialRefs, true)
    if (carry >= 0) await sequence(`carry:${good}`, 10, carry, 'all', materialRefs, true)
  }
  await sequence('sapling', 1, 22, 'all', [], true)
  await sequence('crop', 1, 23, [0, 1, 2, 3, 4, 5, 6, 7, 8], [], true)
  // Vines: three growth steps then ripe grapes (reference MapObjectDrawer, objects file sequence 25).
  await sequence('vine', 1, 25, [0, 1, 2, 3], [], true)
  await sequence(borderPostImage.key, borderPostImage.file, borderPostImage.sequence, [borderPostImage.frame], borderReferencePaths.map(path => `reference:${path}`))
  for (const path of arrowReferencePaths) await getReference(path)
  for (const image of arrowImages) await sequence(image.key, image.file, image.sequence, [0, 1, 2], arrowReferencePaths.map(path => `reference:${path}`))
  for (const [i, seq] of [1, 2, 4, 7, 8, 16, 17].entries()) await sequence(`tree-${i}`, 1, seq, [0])
  // One frame for each amount a block can hold, largest first (reference MapObjectDrawer.drawStones, objects file sequence 31).
  await sequence('stone-deposit', 1, 31, Array.from({ length: 12 }, (_, frame) => frame))
  // Scenery of original maps: five wrecks and a grave, then the 33 plants from small plants to reed beds, in object id order.
  await sequence('scenery-wreck', 1, 28, 'all')
  await sequence('scenery-plant', 1, 27, 'all')
  for (const path of surveyReferencePaths) await getReference(path)
  const surveyReferences = surveyReferencePaths.map(path => `reference:${path}`)
  for (const image of surveySigns) await sequence(image.key, image.file, image.sequence, Array.from({ length: image.frames }, (_, frame) => frame), surveyReferences)
  await sequence('worker', 10, 0, 'all')
  for (const path of geologistReferencePaths) if (!provenanceInputs.has(`reference:${path}`)) await getReference(path)
  for (const image of geologistImages) await sequence(image.key, image.file, image.sequence, Array.from({ length: image.frames }, (_, frame) => frame), geologistReferencePaths.map(path => `reference:${path}`))
  // Roman soldiers by rank, from the reference remake's movables-ROMAN table (file 12, ranks 1 to 3).
  const soldierSprites: Record<string, [number, number, number]> = { swordsman: [9, 11, 10], pikeman: [15, 17, 16], bowman: [21, 23, 22] }
  for (const [profession, ranks] of Object.entries(soldierSprites)) for (const [rank, seq] of ranks.entries()) await sequence(`soldier:${profession}-${rank + 1}`, 12, seq, 'all', materialRefs, true)
  // Strikes and shots: the ACTION1 sequences of the same table, one per rank.
  const strikeSprites: Record<string, [number, number, number]> = { swordsman: [12, 13, 14], pikeman: [18, 19, 20], bowman: [24, 25, 26] }
  for (const [profession, ranks] of Object.entries(strikeSprites)) for (const [rank, seq] of ranks.entries()) await sequence(`strike:${profession}-${rank + 1}`, 12, seq, 'all', materialRefs, true)
  // Roman priests (the reference's MAGE): file 11, walking sequence 195.
  await sequence('priest', 11, 195, 'all', materialRefs, true)
  // Amazon workers, signature carriers (plank, log, stone, honey, mead), warriors and priests from the demo's Amazon DATs (files 40-42).
  await sequence('amazon/worker', 40, 0, 'all', materialRefs, true)
  const amazonCarries: Record<string, number> = {
    plank: 1, stone: 2, log: 4, mead: 54, honey: 60,
  }
  for (const [good, seq] of Object.entries(amazonCarries)) await sequence(`amazon/carry:${good}`, 40, seq, 'all', materialRefs, true)
  const amazonSoldiers: Record<string, number> = { swordsman: 7, pikeman: 13, bowman: 19 }
  for (const [profession, seq] of Object.entries(amazonSoldiers)) await sequence(`amazon/soldier:${profession}-1`, 42, seq, 'all', materialRefs, true)
  await sequence('amazon/priest', 41, 202, 'all', materialRefs, true)
  const torsoReferences = [
    'jsettlers.graphics/src/main/java/jsettlers/graphics/image/reader/AdvancedDatFileReader.java',
    'jsettlers.graphics/src/main/java/jsettlers/graphics/image/reader/translator/TorsoTranslator.java',
    'jsettlers.graphics/src/main/java/jsettlers/graphics/image/SettlerImage.java',
  ]
  for (const path of torsoReferences) await getReference(path)
  // Preserve bodies and grayscale clothing separately. The painter applies the
  // owning player's palette and gives opaque body pixels reference precedence.
  const clothing: typeof entries = []
  for (const entry of entries.filter(entry => isPlayerSprite(entry.key))) {
    entry.torso = null
    const reader = await dat(entry.source.file)
    if (!reader.has(entry.source.actualSequence, 0x3112)) continue
    const layerSequence = reader.layerSequence(entry.source.actualSequence, 0x3112)!
    const at = reader.frames(entry.source.actualSequence, 0x3112)[entry.source.frame]
    if (at === undefined) continue
    entry.torso = `torso:${entry.key}`
    entry.inputs.push(...torsoReferences.map(path => `reference:${path}`), ...playerColorReferences.map(path => `reference:${path}`))
    entry.selection.push('body=untinted,player-color=reference-runtime-slot')
    clothing.push({ key: entry.torso, frame: entry.frame, source: { ...entry.source, section: 0x3112, layerSequence },
      inputs: [...entry.inputs], selection: [`${datInputs.get(entry.source.file)}:section=0x3112,body-sequence=${entry.source.actualSequence},physical-torso-sequence=${layerSequence},frame=${entry.source.frame},grayscale=original`], sprite: reader.decode(at, 'torso') })
  }
  entries.push(...clothing)
  // Apply Gold shadow mappings before edition mapping and the independent DAT
  // table alignment. DAT 1 removes two missing shadows; movable files use identity.
  const shadows: typeof entries = []
  for (const entry of entries.filter(entry => isPlayerSprite(entry.key) || entry.key.startsWith('arrow:'))) {
    entry.shadow = null
    const gold = shadowSequence(entry.source.file, entry.source.sequence)
    if (gold === null) continue
    const actual = mappings[entry.source.file]?.settlersMapping?.[gold] ?? gold
    const reader = await dat(entry.source.file), layerSequence = reader.layerSequence(actual, 0x5982)
    if (layerSequence === null) continue
    const at = reader.frames(actual, 0x5982)[entry.source.frame]
    if (at === undefined) continue
    entry.shadow = `shadow:${entry.key}`
    const references = shadowReferencePaths.map(path => `reference:${path}`)
    shadows.push({ key: entry.shadow, frame: entry.frame, source: { ...entry.source, sequence: gold, actualSequence: actual, section: 0x5982, layerSequence }, inputs: [datInputs.get(entry.source.file)!, `reference:${mappingPath}`, ...references],
      selection: [`${datInputs.get(entry.source.file)}:section=0x5982,body-sequence=${entry.source.actualSequence},gold-shadow-sequence=${gold},demo-shadow-sequence=${actual},physical-shadow-sequence=${layerSequence},frame=${entry.source.frame},alpha=136`], sprite: reader.decode(at, 'shadow') })
  }
  entries.push(...shadows)
  for (let index = 0; index < REFERENCE_TERRAIN.positions.length; index++) {
    const landscape = await dat(0), at = landscape.frames(index, 0x2412)[0]!
    entries.push({ key: materialKey(index), frame: 0, source: { file: 0, sequence: index, actualSequence: index, section: 0x2412, frame: 0 },
      inputs: [datInputs.get(0)!, ...terrainReferencePaths.map(path => `reference:${path}`)], selection: [`${datInputs.get(0)}:section=0x2412,sequence=${index},frame=0,color=565`], sprite: landscape.decode(at, '565', 'landscape') })
  }
  const { width, height, positions, pixels } = packSprites(entries.map(entry => entry.sprite))
  const records = entries.map((entry, index) => {
    const { x, y } = positions[index]!
    const { width: w, height: h, offsetX, offsetY } = entry.sprite
    return { key: entry.key, frame: entry.frame, x, y, width: w, height: h, offsetX, offsetY, source: entry.source, inputs: entry.inputs, selection: entry.selection, ...(entry.torso !== undefined ? { torso: entry.torso } : {}), ...(entry.shadow !== undefined ? { shadow: entry.shadow } : {}) }
  })
  const atlasBytes = png.sync.write({ width, height, data: pixels })
  const atlasFile = `sprites.${Bun.SHA256.hash(atlasBytes, 'hex')}.png`
  await Bun.write(resolve(output, atlasFile), atlasBytes)
  const manifest = { version: 3, playerSlots: [{ id: 'demo:Map/TUTORIAL/T1.MAP', digest: provenanceInputs.get(tutorialInput)!.sha256, slots: originalPlayerSlots(tutorial.players) }], atlas: atlasFile, width, height, source: { repository, revision, download, sha1, sha256 }, sprites: records, missing }
  await Bun.write(resolve(output, 'manifest.json'), JSON.stringify(manifest, null, 2))
  await Bun.write(resolve(output, 'atlas-index.json'), atlasIndex(manifest))
  addOutput('atlas-index.json', ['generated-metadata'], [tutorialInput, ...entries.flatMap(entry => entry.inputs)], ['Runtime frame geometry, layer references and player slots from manifest.json'])
  addOutput(atlasFile, ['buildings', 'terrain', 'vegetation-and-deposits', 'settlers-and-soldiers', 'goods-and-wares'], entries.flatMap(entry => entry.inputs), entries.flatMap(entry => entry.selection))
  addOutput('manifest.json', ['generated-metadata'], [tutorialInput, ...entries.flatMap(entry => entry.inputs)], ['Original atlas selectors, dimensions, displacements and pinned source identities'])
  console.log(`Converted ${records.length} original sprites into a ${width}x${height} transparent PNG atlas. ${missing.length} requested sprites are absent from the demo and listed in the manifest.`)

  // Individual composites let STX's construction catalog use the same original artwork.
  for (const key of imported) {
    const layers = entries.filter(entry => entry.key === `building:${key}`).map(entry => entry.sprite)
    const left = Math.min(...layers.map(s => s.offsetX)), top = Math.min(...layers.map(s => s.offsetY))
    const width = Math.max(...layers.map(s => s.offsetX + s.width)) - left, height = Math.max(...layers.map(s => s.offsetY + s.height)) - top
    const data = Buffer.alloc(width * height * 4)
    for (const s of layers) for (let y = 0; y < s.height; y++) for (let x = 0; x < s.width; x++) {
      const from = (y * s.width + x) * 4
      if (s.data[from + 3]) s.data.copy(data, ((y + s.offsetY - top) * width + x + s.offsetX - left) * 4, from, from + 4)
    }
    await Bun.write(resolve(output, `${key}.png`), png.sync.write({ width, height, data }))
    const used = entries.filter(entry => entry.key === `building:${key}`)
    addOutput(`${key}.png`, ['buildings'], used.flatMap(entry => entry.inputs), used.flatMap(entry => entry.selection))
  }

  // Native images and browser images consume the same unmodified interface PNGs.
  // Keep them separate from the world atlas so UI chrome does not change sprite indices.
  for (const path of interfaceReferencePaths) await getReference(path)
  const interfaceReferences = interfaceReferencePaths.map(path => `reference:${path}`)
  const interfaceInputs: string[] = []
  const interfaceSelections: string[] = []
  await mkdir(resolve(output, 'ui'), { recursive: true })
  for (const image of interfaceImages) {
    const reader = await dat(image.file)
    const mapping = image.section === 0x11306 ? mappings[image.file]?.guiMapping : mappings[image.file]?.settlersMapping
    const actual = mapping?.[image.sequence] ?? image.sequence
    if (actual < 0) throw new Error(`Demo does not include required interface image ${image.key}`)
    const at = reader.frames(actual, image.section)[image.frame]
    if (at === undefined) throw new Error(`Demo does not include required interface frame ${image.key}`)
    const sprite = reader.decode(at, '565', image.section === 0x11306 ? 'gui' : 'displaced')
    if (sprite.width !== image.width || sprite.height !== image.height) throw new Error(`Original interface image ${image.key} has unexpected dimensions ${sprite.width}x${sprite.height}`)
    await Bun.write(resolve(output, image.path), png.sync.write({ width: sprite.width, height: sprite.height, data: sprite.data }))
    const input = datInputs.get(image.file)!
    const selection = `${input}:section=0x${image.section.toString(16)},gold-sequence=${image.sequence},demo-sequence=${actual},frame=${image.frame},header=${image.section === 0x11306 ? 'gui' : 'displaced'},color=565`
    addOutput(image.path, ['interface-and-icons'], [input, `reference:${mappingPath}`, ...interfaceReferences], [selection])
    interfaceInputs.push(input)
    interfaceSelections.push(selection)
  }
  await Bun.write(resolve(output, 'ui-manifest.json'), JSON.stringify({ version: 1, source: { repository, revision, download, sha256 }, images: interfaceImages }, null, 2))
  addOutput('ui-manifest.json', ['generated-metadata'], [...interfaceInputs, `reference:${mappingPath}`, ...interfaceReferences], interfaceSelections)
  console.log(`Converted ${interfaceImages.length} original interface images, including all three reference panel resolutions.`)

  // The original sound bank stores mono PCM with multiple authentic 1998 recordings
  // per group. Write complete, browser-readable WAV headers for every variant across
  // all 101 unique audible original 1998 sound groups (190 total recordings: workers,
  // workshops, weapons, siege, naval, divine spells, ambience, alerts, UI clicks, and
  // victory/defeat). Exact duplicate slots and 48B silence stubs are excluded.
  const sounds = await readFile(resolve(source, 'Snd/Siedler3_00.dat'))
  const soundInput = addInput('demo:Snd/Siedler3_00.dat', 'original-file', 'Snd/Siedler3_00.dat', sounds)
  const soundFiles: Record<string, string> = {}
  const soundGroups: Record<string, number> = {
    wood: 0,
    build: 1,
    dig: 2,
    stone: 3,
    forester: 4,
    sawmill: 5,
    smith: 6,
    smithWeapon: 7,
    farmerSow: 8,
    farmerHarvest: 9,
    bakery: 10,
    waterworks: 11,
    farmerAction: 12,
    winery: 13,
    butcher: 14,
    fishermanCast: 15,
    fisherman: 16,
    fishermanCatch: 17,
    miner: 18,
    mineCart: 19,
    shipLaunch: 20,
    healer: 21,
    workAreaMoved: 22,
    geologist: 24,
    pioneerBorder: 25,
    shipSail: 26,
    harbor: 27,
    towerHorn: 28,
    thiefSteal: 29,
    swordsmanStrike: 30,
    shieldBlock: 31,
    egyptianBowShot: 32,
    bowShot: 33,
    pikemanThrust: 34,
    combat: 35,
    fallingTree: 36,
    ironSmelter: 37,
    melter: 38,
    pigs: 39,
    donkey: 40,
    pasture: 41,
    mill: 42,
    fireBurn: 43,
    charcoalBurner: 45,
    uiAdjustUp: 47,
    uiAdjustDown: 48,
    uiTab: 49,
    uiPanel: 50,
    demolish: 51,
    uiPip: 52,
    uiToggle: 54,
    uiMenuOpen: 55,
    uiMenuClose: 56,
    objective: 57,
    diplomacy: 58,
    click: 62,
    uiConfirm: 63,
    uiScroll: 64,
    desert: 67,
    sea: 68,
    birds: 69,
    birds2: 70,
    river: 71,
    swamp: 72,
    mountain: 73,
    forest: 74,
    divine: 75,
    rain: 76,
    wildlife: 77,
    spellChime: 78,
    spellResonance: 79,
    raid: 80,
    spellBless: 81,
    spellFreeze: 82,
    spellCurse: 83,
    catapult: 84,
    arrow: 85,
    catapultLoad: 86,
    cannonShot: 87,
    cannonImpact: 88,
    promotion: 90,
    templeChant: 91,
    shipSink: 92,
    siege: 93,
    burningCollapse: 94,
    combatImpact: 95,
    uiScrollStop: 96,
    spellFanfare: 97,
    spellTransform: 98,
    earthRumble: 99,
    toolMissing: 106,
    alertAttack: 109,
    alertEvent: 110,
    victory: 111,
    defeat: 112,
    amazonDeath: 113,
    uiPlace: 114,
    buildingComplete: 115,
    uiReject: 116,
    bees: 117,
    magicEye: 118,
  }
  const ambienceSounds = new Set(['birds', 'birds2', 'river', 'desert', 'mountain', 'sea', 'swamp', 'rain', 'forest', 'wildlife'])
  for (const [name, id] of Object.entries(soundGroups)) {
    const group = sounds.readUInt32LE(0x24 + id * 4)
    const variantCount = group + 4 <= sounds.length ? sounds.readUInt32LE(group) : 0
    if (group + 4 + variantCount * 4 > sounds.length || variantCount < 1) throw new Error(`Missing original sound ${id}`)
    const category = ambienceSounds.has(name) ? 'ambience' : 'sound-effects'
    for (let variant = 0; variant < variantCount; variant++) {
      const at = sounds.readUInt32LE(group + 4 + variant * 4)
      const length = Math.floor(sounds.readUInt32LE(at) / 2) * 2 - 32
      const rate = sounds.readUInt32LE(at + 8)
      if (length <= 0 || at + 20 + length > sounds.length || rate < 8000 || rate > 96000) throw new Error('Invalid original PCM sound')
      const wav = Buffer.alloc(44 + length)
      wav.write('RIFF', 0); wav.writeUInt32LE(36 + length, 4); wav.write('WAVEfmt ', 8); wav.writeUInt32LE(16, 16)
      wav.writeUInt16LE(1, 20); wav.writeUInt16LE(1, 22); wav.writeUInt32LE(rate, 24); wav.writeUInt32LE(rate * 2, 28)
      wav.writeUInt16LE(2, 32); wav.writeUInt16LE(16, 34); wav.write('data', 36); wav.writeUInt32LE(length, 40)
      sounds.copy(wav, 44, at + 20, at + 20 + length)
      const key = variant === 0 ? name : `${name}__v${variant}`
      soundFiles[key] = `${key}.wav`
      await Bun.write(resolve(output, `${key}.wav`), wav)
      addOutput(`${key}.wav`, [category], [soundInput], [`${soundInput}:group=${id},sample=${variant},pcm-offset=${at + 20},pcm-bytes=${length},rate=${rate},channels=1,bits=16`])
    }
  }
  await Bun.write(resolve(output, 'sounds.json'), JSON.stringify(soundFiles, null, 2))
  addOutput('sounds.json', ['generated-metadata'], [soundInput], [`Names and source group selectors for ${Object.keys(soundFiles).length} converted PCM WAV files across ${Object.keys(soundGroups).length} original sound groups`])
  // The demo's Roman tutorial map, decoded once so the browser can build an engine world from it.
  // Original codes are kept; resources/game/engine/original.ts maps them with reference-remake evidence.

  const layer = (values: ArrayLike<number>): string => Buffer.from(Uint8Array.from(values)).toString('base64')
  await mkdir(resolve(output, 'maps'), { recursive: true })
  await Bun.write(resolve(output, 'maps/t1.json'), JSON.stringify({
    version: 1, source: { path: 'Map/TUTORIAL/T1.MAP', sha256: provenanceInputs.get(tutorialInput)!.sha256, version: tutorial.format.version }, size: tutorial.area.size,
    layers: { elevation: layer(tutorial.area.elevation), landscape: layer(tutorial.area.landscape), objects: layer(tutorial.area.objects), resourceType: layer(tutorial.area.resourceType), resourceAmount: layer(tutorial.area.resourceAmount), owner: layer(tutorial.area.owner) },
    players: tutorial.players, settlers: tutorial.settlers, buildings: tutorial.buildings, stacks: tutorial.stacks,
  }))
  addOutput('maps/t1.json', ['tutorials'], [tutorialInput], [`${tutorialInput}:decoded-parts=${tutorial.parts.filter(part => part.decoded).map(part => part.type).join('+')},diagnostics=${tutorial.diagnostics.length}`])
  console.log(`Converted the original tutorial map: ${tutorial.area.size}x${tutorial.area.size}, ${tutorial.players.length} players, ${tutorial.diagnostics.length} decoder diagnostics.`)
  await writeContentManifest(output, { schemaVersion: 1, originalSource: { id: 'amazons-demo', sha256 }, inputs: [...provenanceInputs.values()], files: provenanceOutputs })
  console.log(`Converted ${Object.keys(soundFiles).length} original sounds to PCM WAV.`)
  console.log(`Recorded exact file hashes, source-file identities and conversion selectors for ${provenanceOutputs.length} files. Redistribution rights remain unverified.`)
})
console.log('Installed the complete provenance-verified original asset bundle.')
