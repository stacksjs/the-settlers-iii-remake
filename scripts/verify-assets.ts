import { REFERENCE_TERRAIN } from '@stacksjs/ts-game-engine/rendering/reference-terrain'
import { materialKey } from '@stacksjs/ts-game-engine/simulation/landscapes'
import { validatePlayerSlotCatalog } from '@stacksjs/ts-game-engine/rendering/player-colors'
import { Buffer } from 'node:buffer'
import { resolve } from 'node:path'
import { png } from '@stacksjs/ts-png'
import type { AtlasFrame } from '@stacksjs/ts-game-engine/rendering/assets'
import { indexAtlasFrames } from '@stacksjs/ts-game-engine/rendering/assets'
import { geologistImages } from '@stacksjs/ts-game-engine/rendering/geologist-images'
import { interfaceImages } from '../resources/game/interface-assets'
import { surveySigns } from '@stacksjs/ts-game-engine/rendering/survey-signs'
import { contentPolicy } from '../docs/content/policy'
import { atlasIndex } from './lib/atlas-index'
import { inspectContentBundle } from './lib/content-provenance'

const directory = resolve(import.meta.dir, '../public/assets/settlers-original')
const manifest = await Bun.file(resolve(directory, 'manifest.json')).json() as { version: number, atlas: string, width: number, height: number, source: { sha256: string }, sprites: AtlasFrame[], playerSlots: unknown, missing?: unknown[] }
if (!/^sprites\.[a-f0-9]{64}\.png$/.test(manifest.atlas)) throw new Error('Invalid immutable atlas path')
if (await Bun.file(resolve(directory, 'atlas-index.json')).text() !== atlasIndex(manifest)) throw new Error('Runtime atlas index differs from the full manifest')
const atlasBytes = Buffer.from(await Bun.file(resolve(directory, manifest.atlas)).arrayBuffer())
if (manifest.atlas !== `sprites.${Bun.SHA256.hash(atlasBytes, 'hex')}.png`) throw new Error('Atlas bytes differ from their content address')
const atlas = png.sync.read(atlasBytes)
validatePlayerSlotCatalog(manifest.playerSlots)
const frames = indexAtlasFrames(manifest.sprites, manifest.width, manifest.height)
if (atlas.width > 4096 || atlas.height > 4096) throw new Error('Rebuild the original atlas with the current packer')
// Compare each animation in source order, independent of its packed position.
// The baseline was measured from the previous, unshared 1024 x 17160 sheet.
const animation = manifest.sprites.map(frame => {
  const hash = new Bun.CryptoHasher('sha256')
  for (let row = 0; row < frame.height; row++) {
    const start = ((frame.y + row) * atlas.width + frame.x) * 4
    hash.update(atlas.data.subarray(start, start + frame.width * 4))
  }
  return [frame.key, frame.frame, frame.width, frame.height, frame.offsetX, frame.offsetY, hash.digest('hex')]
})
if (Bun.SHA256.hash(JSON.stringify(animation), 'hex') !== '4446d5b2be32af578ec5ad6ebb6275f30041944c3fdb26ee1b0e25ff552ddf13')
  throw new Error('Converted frame pixels, anchors or animation order differ from the pinned demo')
for (const mask of manifest.sprites.filter(frame => frame.key.startsWith('torso:'))) for (let y = 0; y < mask.height; y++) for (let x = 0; x < mask.width; x++) { const at = ((mask.y + y) * atlas.width + mask.x + x) * 4; if (atlas.data[at] !== atlas.data[at + 1] || atlas.data[at] !== atlas.data[at + 2]) throw new Error('Original clothing is not grayscale') }
for (const mask of manifest.sprites.filter(frame => frame.key.startsWith('shadow:'))) {
  for (let y = 0; y < mask.height; y++) for (let x = 0; x < mask.width; x++) {
    const at = ((mask.y + y) * atlas.width + mask.x + x) * 4
    if (atlas.data[at] || atlas.data[at + 1] || atlas.data[at + 2] || ![0, 136].includes(atlas.data[at + 3]!)) throw new Error('Original shadow pixels have invalid color or opacity')
  }
}
if (manifest.version !== 3 || manifest.width !== atlas.width || manifest.height !== atlas.height || !manifest.source.sha256) throw new Error('Invalid atlas provenance or dimensions')
const buildings = ['castle', 'storage', 'small-residence', 'medium-residence', 'small-tower', 'barracks', 'woodcutter', 'forester', 'stonecutter', 'sawmill', 'fisher', 'grain-farm', 'waterworks', 'mill', 'bakery', 'pig-farm', 'slaughterhouse', 'coal-mine', 'iron-mine', 'gold-mine', 'iron-smelter', 'gold-smelter', 'toolsmith', 'weaponsmith']
const goods = ['log', 'plank', 'stone', 'grain', 'flour', 'water', 'bread', 'pig', 'meat', 'fish', 'coal', 'ironore', 'goldore', 'iron', 'gold', 'hammer', 'shovel', 'axe', 'saw', 'pickaxe', 'scythe', 'fishingrod', 'sword']
// The Amazons' buildings use the demo's own Amazon artwork; they are everything the Roman set has, less the Roman winery and charcoal maker, plus their own.
const amazonBuildings = [...buildings.filter(id => !['winery', 'charcoal-maker'].includes(id)), 'beekeeper', 'mead-brewery', 'alchemist', 'gem-mine', 'sulfur-mine']
const required = [
  ...buildings.map(id => `building:${id}`),
  ...amazonBuildings.map(id => `building:amazon/${id}`),
  ...goods.flatMap(id => [`stack:${id}`, `carry:${id}`]),
  'worker', 'amazon/worker', 'amazon/carry:honey', 'amazon/carry:mead',
  'amazon/soldier:swordsman-1', 'amazon/soldier:pikeman-1', 'amazon/soldier:bowman-1', 'amazon/priest',
  'sapling', 'crop', 'stone-deposit', ...REFERENCE_TERRAIN.positions.map((_, image) => materialKey(image)),
]
for (const expected of surveySigns) {
  const images = frames.get(expected.key) ?? []
  if (images.length !== expected.frames || images.some((frame, index) => frame.frame !== index || frame.width !== 14 || frame.height !== 24 || frame.offsetX !== -8 || frame.offsetY !== -21)) throw new Error(`Invalid original survey frames ${expected.key}`)
}
for (const expected of geologistImages) {
  const images = frames.get(expected.key) ?? []
  if (images.length !== expected.frames || images.some((frame, index) => frame.frame !== index)) throw new Error(`Invalid original geologist frames ${expected.key}`)
}
for (const key of required) if (!frames.get(key)?.some(frame => frame.width && frame.height)) throw new Error(`Missing asset ${key}`)
// A stone block has one original frame for each amount it can hold, and never grows as it is cut.
const blocks = frames.get('stone-deposit') ?? []
if (blocks.length !== 12 || blocks.some((frame, index) => frame.frame !== index || !frame.width || (index > 0 && frame.height > blocks[index - 1]!.height))) throw new Error('Invalid original stone block frames')
// Original map scenery has one frame per object id: five wrecks and a grave, and 33 plants.
for (const [key, count] of [['scenery-wreck', 6], ['scenery-plant', 33]] as const) {
  const scenery = frames.get(key) ?? []
  if (scenery.length !== count || scenery.some((frame, index) => frame.frame !== index || !frame.width || !frame.height)) throw new Error(`Invalid original scenery frames ${key}`)
}
for (const key of ['worker', ...goods.map(id => `carry:${id}`)]) if (frames.get(key)?.length !== 72) throw new Error(`Carrier ${key} needs twelve frames in each of six directions`)
for (const id of buildings) if (!(await Bun.file(resolve(directory, `${id}.png`)).exists())) throw new Error(`Missing building composite ${id}`)
for (const id of amazonBuildings) if (!(await Bun.file(resolve(directory, `amazon/${id}.png`)).exists())) throw new Error(`Missing Amazon building composite ${id}`)
if (!atlas.data.some((value, index) => index % 4 === 3 && value === 0) || !atlas.data.some((value, index) => index % 4 === 3 && value === 255)) throw new Error('Atlas must preserve transparent and opaque pixels')
const sounds = await Bun.file(resolve(directory, 'sounds.json')).json() as Record<string, string>
for (const [key, file] of Object.entries(sounds)) {
  const bytes = Buffer.from(await Bun.file(resolve(directory, file)).arrayBuffer())
  if (bytes.toString('ascii', 0, 4) !== 'RIFF' || bytes.toString('ascii', 8, 12) !== 'WAVE' || bytes.readUInt32LE(4) !== bytes.length - 8 || bytes.readUInt32LE(40) !== bytes.length - 44 || bytes.readUInt16LE(20) !== 1 || bytes.readUInt16LE(22) !== 1 || bytes.readUInt16LE(34) !== 16) throw new Error(`Invalid PCM WAV ${key}`)
}
console.log(`Verified ${manifest.sprites.length} original sprite frames, RGBA transparency, source provenance and ${Object.keys(sounds).length} PCM WAV sounds.`)
if (!(await Bun.file(resolve(directory, 'ui-manifest.json')).exists())) throw new Error('Original interface images are missing. Run assets:import.')
const ui = await Bun.file(resolve(directory, 'ui-manifest.json')).json() as { version: number, images: typeof interfaceImages }
if (ui.version !== 1 || !Array.isArray(ui.images) || ui.images.length !== interfaceImages.length) throw new Error('Invalid original interface image catalog')
for (const expected of interfaceImages) {
  const images = ui.images.filter(image => image.key === expected.key)
  if (images.length !== 1 || Object.entries(expected).some(([key, value]) => images[0]![key as keyof typeof expected] !== value)) throw new Error(`Invalid original interface selector ${expected.key}`)
  const image = png.sync.read(Buffer.from(await Bun.file(resolve(directory, expected.path)).arrayBuffer()))
  if (image.width !== expected.width || image.height !== expected.height) throw new Error(`Invalid original interface dimensions ${expected.key}`)
}
console.log(`Verified ${interfaceImages.length} original interface images and their source selectors.`)
const provenance = await inspectContentBundle(directory, contentPolicy)
console.log(`Verified complete byte and input provenance for ${provenance.files.length} converted files. Redistribution evidence is checked separately by publication:check.`)
