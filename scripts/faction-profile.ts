// Generates resources/game/engine/profiles/{egyptian,asian,amazon}-engineering-<version>.json.
//
// A civilization's engineering profile is the Roman one with that civilization's
// buildings: the manual's construction costs (class M) and the reference
// remake's geometry for that civilization (class E) replace the Roman ones, the
// buildings only Romans have go, and the buildings only the civilization has come
// in. Every timing, radius and capacity is still the Roman engineering
// placeholder (class U), because nothing has been observed for either side.
// Nothing here is a claim about the original game. See qualificationGaps().
import { resolve } from 'node:path'
import { archiveFile, currentProfilesFile, packCurrentProfiles, packProfiles } from './pack-profiles'
import { COMMON, SPECIFIC } from '../resources/game/engine/faction-names'
import { DIRECTIONS } from '../resources/game/engine/geometry'
import { MANUAL_CONSTRUCTION } from '../resources/game/engine/manual-construction'
import { REFERENCE_FACTIONS } from '../resources/game/engine/reference-factions'
import { REFERENCE_GEOMETRY } from '../resources/game/engine/reference-geometry'
import { defineFrom, ROMAN_ENGINEERING, validateRules } from '../resources/game/engine/rules'
import type { BuildingRule, Evidence, Goods, InterventionRule, ReferenceSource, RulesProfile } from '../resources/game/engine/rules'
import type { Cost, Race } from '../resources/game/engine/faction-names'

const REVISION = '6ad8c4230a4aa4cd21840f8cb59a38344e41c3e0'
const MANUAL = 'https://github.com/JakeSteam/settlers/blob/8426388935b436e65b0697ac401c4247ab097364/en/ec_build/building.htm'
const MANUAL_SHA = '10dcbad8d7c02a7873b263f1db81e7561368467f429c4b6b6113758122d65a9e'
const MILITARY_MANUAL = 'https://github.com/JakeSteam/settlers/blob/8426388935b436e65b0697ac401c4247ab097364/en/military/military.htm (sha256 1609d51c59a335194f10be6d2cf51c612f3b1fe28ae507c5e2a8aafa922911f7)'
const SPELL_REF = `https://github.com/paulwedeck/settlers-remake/blob/${REVISION}/jsettlers.common/src/main/java/jsettlers/common/movable/ESpellType.java and EEffectType.java`
const reference = REFERENCE_FACTIONS as unknown as Record<Race, Record<string, ReferenceSource & { sha256: string }>>
const manual = MANUAL_CONSTRUCTION as unknown as { common: Record<string, Record<Race, Cost>>, specific: Record<Race, Record<string, Cost>> }
const doorstep = (good: string): Goods => ({ [good]: 8 })

const EXTRA_FILES: Record<string, string> = { shipyard: 'dockyard', harbor: 'harbor', 'donkey-farm': 'donkey_farm', marketplace: 'market_place' }
const DONKEY_COSTS: Record<Race, Cost> = { roman: [6, 6], egyptian: [3, 9], asian: [9, 3], amazon: [7, 2] }

/** Wood (planks) and stone the manual prices the civilization's building at, from the reference file that names it. */
export function manualCost(race: Race, file: string): Goods {
  if (file === 'donkey_farm') {
    const cost = DONKEY_COSTS[race]
    return Object.fromEntries(Object.entries({ plank: cost[0], stone: cost[1] }).filter(([, n]) => n > 0))
  }
  const common = COMMON[file], name = common ?? SPECIFIC[race][file]
  const cost = name ? (common ? manual.common[name]?.[race] : manual.specific[race][name]) : undefined
  if (!cost) throw new RangeError(`The manual has no ${race} price for ${file}`)
  return Object.fromEntries(Object.entries({ plank: cost[0], stone: cost[1] }).filter(([, n]) => n > 0))
}

export interface Own { id: string, name: string, category: string, file?: string, manualName?: string, source?: ReferenceSource, worker: string | null, rest: Partial<BuildingRule> }

/**
 * A civilization's profile. `drop` names the Roman buildings it lacks, `own` the
 * buildings only it has, `goods` how reference goods are called in the engine.
 */
export function factionProfile(race: Exclude<Race, 'roman'>, options: {
  version: string, description: string, drop: string[], dropObjects: string[], dropProfessions: string[], dropGoods: string[]
  addGoods: string[], addObjects: RulesProfile['objects'], addProfessions: RulesProfile['professions'], own: Own[], goods: Record<string, string>, offering: string
  interventions?: InterventionRule[], castDistance?: number
  rename: Record<string, string>, evidence: Record<string, Evidence>, dropEvidence: RegExp
}): RulesProfile {
  const files = reference[race]
  const romanFile = (id: string): string | undefined => EXTRA_FILES[id] ?? (REFERENCE_GEOMETRY as Record<string, { file: string }>)[id]?.file
  const buildings: BuildingRule[] = []
  let doorOverride = false
  for (const roman of ROMAN_ENGINEERING.buildings) {
    if (options.drop.includes(roman.id)) continue
    const file = romanFile(roman.id)
    const source = file ? files[file] : undefined
    if (!file || !source) throw new RangeError(`${race} has no reference definition for ${roman.id}`)
    // The Roman rule minus everything the reference defines per civilization: the civilization's own geometry replaces it whole.
    const { footprint: _f, protected: _p, door: _d, piles: _i, builders: _b, groundBorder: _g, ground: _r, footprintGround: _o, cost: _c, ...spec } = roman
    const built = { ...defineFrom({ ...spec, name: options.rename[roman.id] ?? roman.name, cost: manualCost(race, file) } as never, source, options.goods),
      ...(roman.id === 'small-temple' ? { inputs: doorstep(options.offering) } : {}) } as BuildingRule
    // Snap non-adjacent reference doors (such as small-temple bowls or outer marketplace markers) to the nearest tile bordering the footprint.
    const cells = new Set(built.footprint.map(([x, y]) => `${x},${y}`))
    const doorTouches = !cells.has(`${built.door[0]},${built.door[1]}`) && built.footprint.some(([fx, fy]) => DIRECTIONS.some(([dx, dy]) => fx + dx === built.door[0] && fy + dy === built.door[1]))
    if (!doorTouches) {
      const anchor = built.piles.find(pile => pile.role === 'input')?.at ?? built.door
      const borders = (x: number, y: number): boolean => !cells.has(`${x},${y}`) && built.footprint.some(([fx, fy]) => DIRECTIONS.some(([dx, dy]) => fx + dx === x && fy + dy === y))
      const candidates: [number, number, number][] = []
      for (const [fx, fy] of built.footprint) for (const [dx, dy] of DIRECTIONS) {
        const x = fx + dx, y = fy + dy
        if (borders(x, y)) candidates.push([x, y, Math.abs(x - anchor[0]) + Math.abs(y - anchor[1])])
      }
      candidates.sort((a, b) => a[2] - b[2] || a[0] - b[0] || a[1] - b[1])
      built.door = [candidates[0]![0], candidates[0]![1]]
      if (roman.id === 'small-temple') doorOverride = true
    }
    buildings.push(built)
  }
  for (const own of options.own) {
    const source = own.source ?? (own.file ? files[own.file] : undefined)
    if (!source) throw new RangeError(`${race} has no reference definition for ${own.file ?? own.id}`)
    const buildingCost = own.manualName
      ? Object.fromEntries(Object.entries({ plank: manual.specific[race][own.manualName]![0], stone: manual.specific[race][own.manualName]![1] }).filter(([, n]) => n > 0))
      : manualCost(race, own.file!)
    buildings.push(defineFrom({ id: own.id, name: own.name, category: own.category, cost: buildingCost, worker: own.worker, ...own.rest } as never, source, options.goods))
  }
  const evidence: Record<string, Evidence> = {}
  for (const [path, item] of Object.entries(ROMAN_ENGINEERING.evidence)) if (!options.dropEvidence.test(path)) evidence[path] = item
  for (const building of buildings) {
    const own = options.own.find(o => o.id === building.id)
    const file = own?.file ?? romanFile(building.id)
    evidence[`buildings.${building.id}.cost`] = { class: 'M', source: `${MANUAL}#Table of Building Materials (sha256 ${MANUAL_SHA})`, note: `${race} wood (planks) and stone columns of the building material tables.`, owner: 'S3-032' }
    if (file && files[file]) {
      evidence[`buildings.${building.id}.geometry`] = { class: 'E', source: `https://github.com/paulwedeck/settlers-remake/tree/${REVISION}/jsettlers.common/src/main/resources/jsettlers/common/buildings/${race} (sha256 ${files[file]!.sha256})`, note: `Blocked and protected tiles, door, pile positions and builder spots from the reference remake's ${race} definition; not yet compared with the original game.` }
    }
    else {
      evidence[`buildings.${building.id}.geometry`] = { class: 'U', source: 'engineering placeholder; not an original value', note: `The reference remake omits ${race} ${building.id}; engineering workshop geometry is used until observed.`, owner: 'S3-060' }
    }
    evidence[`buildings.${building.id}.timing`] = { class: 'U', source: 'engineering placeholder; not an original value', note: 'Levelling, construction and work-cycle durations are unobserved.', owner: 'S3-032' }
  }
  const dropped = new Set(options.drop)
  for (const path of Object.keys(evidence)) { const id = /^buildings\.([a-z-]+)\./.exec(path)?.[1]; if (id && dropped.has(id)) delete evidence[path] }
  if (doorOverride) evidence['buildings.small-temple.door'] = { class: 'U', source: 'engineering placeholder; not an original value', note: `The reference places the ${race} small temple door inside its footprint, where it only marks the offering bowl; the engine uses the nearest tile that borders the footprint to the offering bowl as the entrance until the original is observed.`, owner: 'S3-057' }
  Object.assign(evidence, options.evidence)
  const base = ROMAN_ENGINEERING
  return validateRules({
    ...base,
    id: `${race}-engineering`,
    version: options.version,
    description: options.description,
    goods: [...base.goods.filter(g => !options.dropGoods.includes(g)), ...options.addGoods],
    objects: [...base.objects.filter(o => !options.dropObjects.includes(o.id)), ...options.addObjects],
    professions: [...base.professions.filter(p => !options.dropProfessions.includes(p.id)), ...options.addProfessions],
    buildings,
    religion: base.religion ? { ...base.religion, offering: options.offering, interventions: options.interventions, castDistance: options.interventions ? (options.castDistance ?? base.religion.castDistance) : undefined } : undefined,
    evidence,
  } as RulesProfile)
}

export const EGYPTIAN_VERSION = '0.23.0'
export const ASIAN_VERSION = '0.23.0'
export const AMAZON_VERSION = '0.24.0'

const at = (race: Race, file: string): string => `https://github.com/paulwedeck/settlers-remake/blob/${REVISION}/jsettlers.common/src/main/resources/jsettlers/common/buildings/${race}/${file}.xml`
const E = (source: string, note: string): Evidence => ({ class: 'E', source, note })
const M = (source: string, note: string, owner: string): Evidence => ({ class: 'M', source, note, owner })
const U = (note: string, owner: string): Evidence => ({ class: 'U', source: 'engineering placeholder; not an original value', note, owner })
const mine = (id: string, name: string, file: string, output: string, food: string[]): Own => ({ id, name, category: 'Metal', file, worker: 'miner', rest: {
  inputs: { bread: 8, meat: 8, fish: 8 }, outputs: doorstep(output),
  workflow: { kind: 'extract' as const, resource: output, output, work: 70, radius: 2, food: { preferred: food[0]!, accepted: ['bread', 'meat', 'fish'].filter(g => g !== food[0]), preferredCycles: 10, otherCycles: 2 } },
} })
const noWine = /^(buildings\.(winery|charcoal-maker|catapult-hall|small-temple\.door|barracks\.cost-discrepancy)|objects\.vine|religion\.interventions)/

const EGYPTIAN_INTERVENTIONS: InterventionRule[] = [
  { id: 'horus-heat', name: "Horus' Heat", manna: 10, presence: true, radius: 7, from: 'grass', to: 'desert' },
  { id: 'siphon-swamp', name: 'Siphon Swamp', manna: 10, presence: true, radius: 7, from: 'swamp', to: 'grass' },
  { id: 'fish-to-meat', name: 'Fish to Meat', manna: 15, presence: true, radius: 10, limit: 40, from: 'fish', to: 'meat' },
  { id: 'forest-fire', name: 'Forest Fire', manna: 15, presence: true, radius: 7, limit: 5 },
  { id: 'heavenly-presents', name: 'Gifts from Heaven', manna: 20, presence: true, radius: 3, limit: 5, amount: 8 },
  { id: 'strengthen-soldiers', name: 'Strengthen Soldiers', manna: 20, presence: true, radius: 10, limit: 20, seconds: 30, percent: 200 },
  { id: 'banning-foes', name: 'Banning Foes', manna: 25, presence: false, radius: 10, limit: 20 },
  { id: 'bowmen-to-bordermen', name: 'Bowmen to Bordermen', manna: 40, presence: true, radius: 10, limit: 20 },
]

const ASIAN_INTERVENTIONS: InterventionRule[] = [
  { id: 'melting-snow', name: 'Melting Snow', manna: 10, presence: true, radius: 7, from: 'snow', to: 'grass' },
  { id: 'stone-curse', name: 'Stone Curse', manna: 10, presence: true, radius: 10, limit: 10 },
  { id: 'flood-of-fish', name: 'Flood of Fish', manna: 15, presence: true, radius: 5, amount: 4 },
  { id: 'heavenly-presents', name: 'Heavenly Gifts', manna: 20, presence: true, radius: 3, limit: 5, amount: 8 },
  { id: 'stone-to-iron', name: 'Stone to Iron', manna: 15, presence: true, radius: 10, limit: 40, from: 'stone', to: 'iron' },
  { id: 'chih-yus-shield', name: "Ch'ih-Yu's Shield", manna: 20, presence: true, radius: 10, limit: 20, seconds: 30, percent: 66 },
  { id: 'motivate-swordsmen', name: 'Motivate Swordsmen', manna: 25, presence: true, radius: 10, limit: 20, seconds: 30, percent: 133 },
  { id: 'rushed-reinforcements', name: 'Rushed Reinforcements', manna: 40, presence: false, radius: 10, limit: 20 },
]

const AMAZON_INTERVENTIONS: InterventionRule[] = [
  { id: 'disperse-fog', name: 'Disperse Fog', manna: 10, presence: false, radius: 1024, seconds: 6 },
  { id: 'forest-favor', name: 'Forest Favor', manna: 10, presence: true, radius: 7, limit: 12 },
  { id: 'freeze-foes', name: 'Freeze Foes', manna: 15, presence: true, radius: 10, limit: 20, seconds: 10 },
  { id: 'send-goods', name: 'Transport Goods', manna: 15, presence: false, radius: 10, limit: 40 },
  { id: 'heavenly-presents', name: 'Heavenly Presents', manna: 20, presence: true, radius: 3, limit: 5, amount: 8 },
  { id: 'gold-to-stone', name: 'Gold to Stone', manna: 20, presence: true, radius: 10, limit: 40, from: 'gold', to: 'stone' },
  { id: 'call-goods', name: 'Bring Goods', manna: 25, presence: false, radius: 10, limit: 40 },
  { id: 'destroy-arrows', name: 'Repel Arrows', manna: 40, presence: true, radius: 10, limit: 20, seconds: 20 },
]

/** Compact 2x2 workshop footprint for buildings present in the original manual but absent from JSettlers XMLs. */
const workshopSource = (inputs: string[], output?: string): ReferenceSource => ({
  blocked: [[0, 0], [1, 0], [0, 1], [1, 1]],
  protected: [[-1, -1], [0, -1], [1, -1], [2, -1], [-1, 0], [2, 0], [-1, 1], [2, 1], [-1, 2], [0, 2], [1, 2], [2, 2]],
  door: [1, 2],
  construction: [{ good: 'plank', at: [-1, 2] }, { good: 'stone', at: [0, 2] }],
  piles: [
    ...inputs.map((good, i) => ({ good, at: [2, i] as const, role: 'request' })),
    ...(output ? [{ good: output, at: [2, 2] as const, role: 'offer' }] : []),
  ],
  builders: [[-1, 1], [0, 2], [2, 1]],
  ground: ['GRASS', 'EARTH', 'FLATTENED'],
  mine: false,
})

/** The Egyptian engineering profile: brewery, gem mine, Ballista Hall, and Horus's eight interventions. */
export function egyptianProfile(): RulesProfile {
  const brewery: Own = { id: 'brewery', name: 'Brewery', category: 'Egyptian', file: 'brewery', worker: 'brewer', rest: {
    inputs: { grain: 8, water: 8 }, outputs: doorstep('keg'), workflow: { kind: 'process' as const, inputs: { grain: 1, water: 1 }, outputs: { keg: 1 }, work: 60 },
  } }
  const ballistaHall: Own = { id: 'ballista-hall', name: 'Ballista hall', category: 'Military', manualName: 'Ballista Hall', source: workshopSource(['plank', 'iron']), worker: null, rest: {
    inputs: { plank: 8, iron: 8 }, siege: { kind: 'ballista', buildInputs: { plank: 4, iron: 2 }, buildWork: 160, ammoGood: 'iron', ammoPerGood: 2, maxAmmo: 10, health: 150, damage: 30, range: [4, 16], reloadTicks: 50, stepTicks: 14 },
  } }
  return factionProfile('egyptian', {
    version: EGYPTIAN_VERSION,
    description: 'Egyptian economy, Ballista siege and Horus interventions: manual-candidate costs, reference geometry and Roman engineering placeholders for unobserved values.',
    drop: ['winery', 'charcoal-maker', 'catapult-hall'], dropObjects: ['vine', 'ripe-vine'], dropProfessions: ['winegrower', 'charcoal-burner'], dropGoods: ['wine'],
    addGoods: ['keg', 'gems'], addObjects: [], addProfessions: [{ id: 'brewer', tool: null, specialist: false }],
    own: [brewery, mine('gem-mine', 'Gem mine', 'gemsmine', 'gems', ['meat']), ballistaHall],
    goods: { 'reference:KEG': 'keg', 'reference:GEMS': 'gems' }, offering: 'keg',
    interventions: EGYPTIAN_INTERVENTIONS,
    rename: { 'small-temple': 'Sphinx', 'large-temple': 'Pyramid' }, dropEvidence: noWine,
    evidence: Object.fromEntries([
      ['goods', { class: 'M', source: 'docs/roadmap/evidence.md (jops.htm)', note: 'Egyptian goods follow the Roman chains with kegs from the brewery for the Sphinx and gems from the gem mine; the complete catalog requires decoded content.', owner: 'S3-059' } as Evidence],
      ['religion.interventions', M(`${MILITARY_MANUAL}#Horus' Acts of Divine Intervention`, 'Horus has eight divine interventions: Horus\' Heat, Siphon Swamp, Fish to Meat, Forest Fire, Gifts from Heaven, Strengthen Soldiers, Banning Foes, and Bowmen to Bordermen.', 'S3-059')],
      ['religion.interventions.values', E(SPELL_REF, 'Egyptian intervention manna costs, presence flags, radii, limits and 30s double-damage morale follow the pinned reference remake.')],
      ['religion.offerings', E(at('egyptian', 'temple'), 'The Sphinx takes kegs as its offering, as the reference defines; the manual names the Egyptian small temple and its offering only in general terms.')],
      ['buildings.brewery.recipe', E(at('egyptian', 'brewery'), 'The brewery requests grain and water and offers kegs; quantities per cycle are unobserved.')],
      ['buildings.gem-mine.recipe', E(at('egyptian', 'gemsmine'), 'The gem mine requests fish, meat and bread and offers gems, as the reference defines; preferred meal and cycles are unobserved.')],
      ['buildings.ballista-hall.siege', M(MILITARY_MANUAL, 'Egyptian Ballista Hall builds ballistas (manual cost 3 planks, 9 stone); build inputs, iron bolts, damage and timing are engineering placeholders.', 'S3-062')],
    ]),
  })
}

/** The Asian engineering profile: rice (including swamp), liquor, sulfur, gunpowder maker, Cannon Hall, pagodas, and Ch'ih-Yu's eight interventions. */
export function asianProfile(): RulesProfile {
  const grain = ROMAN_ENGINEERING.buildings.find(b => b.id === 'grain-farm')!.workflow
  if (grain.kind !== 'cultivate') throw new RangeError('The Roman grain farm is expected to cultivate')
  const riceFarm: Own = { id: 'rice-farm', name: 'Rice farm', category: 'Asian', file: 'rice_farm', worker: 'rice-farmer', rest: {
    outputs: doorstep('rice'), workflow: { ...grain, plant: 'rice-field', ripe: 'ripe-rice', output: 'rice', ground: ['swamp', 'mud-border', 'grass', 'earth'], groundRadius: 1 },
  } }
  const distillery: Own = { id: 'distillery', name: 'Distillery', category: 'Asian', file: 'distillery', worker: 'distiller', rest: {
    inputs: { rice: 8, coal: 8 }, outputs: doorstep('liquor'), workflow: { kind: 'process' as const, inputs: { rice: 1, coal: 1 }, outputs: { liquor: 1 }, work: 60 },
  } }
  const gunpowderMaker: Own = { id: 'gunpowder-maker', name: "Gunpowder maker's hut", category: 'Asian', manualName: "Gunpowder Maker's Hut", source: workshopSource(['sulfur', 'coal'], 'gunpowder'), worker: 'gunpowder-maker', rest: {
    inputs: { sulfur: 8, coal: 8 }, outputs: doorstep('gunpowder'), workflow: { kind: 'process' as const, inputs: { sulfur: 1, coal: 1 }, outputs: { gunpowder: 1 }, work: 80 },
  } }
  const cannonHall: Own = { id: 'cannon-hall', name: 'Cannon hall', category: 'Military', manualName: 'Cannon Hall', source: workshopSource(['iron', 'coal']), worker: null, rest: {
    inputs: { iron: 8, coal: 8 }, siege: { kind: 'cannon', buildInputs: { iron: 4, coal: 2 }, buildWork: 180, ammoGood: 'gunpowder', ammoPerGood: 1, maxAmmo: 10, health: 170, damage: 45, range: [4, 15], reloadTicks: 65, stepTicks: 16 },
  } }
  return factionProfile('asian', {
    version: ASIAN_VERSION,
    description: 'Asian economy, gunpowder/cannon chain and Ch\'ih-Yu interventions: manual-candidate costs, reference geometry and engineering placeholders for unobserved values.',
    drop: ['winery', 'charcoal-maker', 'catapult-hall'], dropObjects: ['vine', 'ripe-vine'], dropProfessions: ['winegrower', 'charcoal-burner'], dropGoods: ['wine'],
    addGoods: ['rice', 'liquor', 'sulfur', 'gunpowder'],
    addObjects: [{ id: 'rice-field', blocks: false, amount: 1, grows: { into: 'ripe-rice', ticks: 1600 } }, { id: 'ripe-rice', blocks: false, amount: 1 }],
    addProfessions: [{ id: 'rice-farmer', tool: 'scythe', specialist: false }, { id: 'distiller', tool: null, specialist: false }, { id: 'gunpowder-maker', tool: null, specialist: false }],
    own: [riceFarm, distillery, gunpowderMaker, cannonHall, mine('sulfur-mine', 'Sulfur mine', 'sulfurmine', 'sulfur', ['bread'])],
    goods: { 'reference:RICE': 'rice', 'reference:LIQUOR': 'liquor', 'reference:SULFUR': 'sulfur' }, offering: 'liquor',
    interventions: ASIAN_INTERVENTIONS,
    rename: { 'small-temple': 'Small pagoda', 'large-temple': 'Large pagoda' }, dropEvidence: noWine,
    evidence: Object.fromEntries([
      ['goods', { class: 'M', source: 'docs/roadmap/evidence.md (jops.htm)', note: 'Asian goods follow the Roman chains with rice and liquor in place of wine, sulfur from the sulfur mine, and gunpowder from the gunpowder maker; the complete catalog requires decoded content.', owner: 'S3-060' } as Evidence],
      ['religion.interventions', M(`${MILITARY_MANUAL}#Ch'ih-Yu's Acts of Divine Intervention`, 'Ch\'ih-Yu has eight divine interventions: Melting Snow, Stone Curse, Flood of Fish, Heavenly Gifts, Stone to Iron, Ch\'ih-Yu\'s Shield, Motivate Swordsmen, and Rushed Reinforcements.', 'S3-060')],
      ['religion.interventions.values', E(SPELL_REF, 'Asian intervention manna costs, presence flags, radii, limits, 66% shield damage and 133% / 2x speed swordsman motivation follow the pinned reference remake.')],
      ['religion.offerings', E(at('asian', 'temple'), 'The small pagoda takes liquor as its offering, as the reference defines.')],
      ['objects.rice', U('Rice growth time is the Roman grain placeholder; passable swamp, mud-border, grass and earth are admitted for rice cultivation while impassable moor is excluded until observed.', 'S3-060')],
      ['buildings.rice-farm.recipe', E(at('asian', 'rice_farm'), 'The rice farm offers rice; cultivation admits passable swamp, mud-border, grass and earth ground with grain farm placeholders.')],
      ['buildings.distillery.recipe', E(at('asian', 'distillery'), 'The distillery requests rice and coal and offers liquor; quantities per cycle are unobserved.')],
      ['buildings.gunpowder-maker.recipe', M('docs/roadmap/evidence.md (building.htm)', 'The gunpowder maker turns sulfur and coal into gunpowder; cycle duration and exact ratios are unobserved.', 'S3-060')],
      ['buildings.cannon-hall.siege', M(MILITARY_MANUAL, 'Asian Cannon Hall builds cannons from iron and coal and fires gunpowder (manual cost 9 planks, 3 stone); quantities, damage and timing are engineering placeholders.', 'S3-062')],
      ['buildings.sulfur-mine.recipe', E(at('asian', 'sulfurmine'), 'The sulfur mine offers sulfur for the gunpowder maker; the reference also lists rice among its requests, which this profile does not require.')],
    ]),
  })
}

/** The Amazon engineering profile: honey, mead, alchemist's den, gem/sulfur mines, Gong Hall, and Q'nqüra's eight interventions. */
export function amazonProfile(): RulesProfile {
  const beekeeper: Own = { id: 'beekeeper', name: "Beekeeper's hut", category: 'Amazon', file: 'beekeeping', worker: 'beekeeper', rest: {
    outputs: doorstep('honey'), workflow: { kind: 'process' as const, inputs: {}, outputs: { honey: 1 }, work: 200 },
  } }
  const meadBrewery: Own = { id: 'mead-brewery', name: "Mead maker's works", category: 'Amazon', file: 'mead_brewery', worker: 'mead-brewer', rest: {
    inputs: { water: 8, honey: 8 }, outputs: doorstep('mead'), workflow: { kind: 'process' as const, inputs: { water: 1, honey: 1 }, outputs: { mead: 1 }, work: 60 },
  } }
  const alchemist: Own = { id: 'alchemist', name: "Alchemist's den", category: 'Amazon', file: 'laboratory', worker: 'alchemist', rest: {
    inputs: { sulfur: 8, gems: 8 }, outputs: { iron: 8, gold: 8 }, workflow: { kind: 'craft' as const, inputs: { sulfur: 1, gems: 1 }, choices: ['iron', 'gold'], work: 120 },
  } }
  const gongHall: Own = { id: 'gong-hall', name: 'Gong hall', category: 'Military', manualName: 'Gong Hall', source: workshopSource(['plank', 'iron', 'gold']), worker: null, rest: {
    inputs: { plank: 8, iron: 8, gold: 8 }, siege: { kind: 'war-gong', buildInputs: { plank: 3, iron: 2, gold: 1 }, buildWork: 180, ammoGood: 'gems', ammoPerGood: 1, maxAmmo: 6, health: 160, damage: 60, range: [3, 17], routeLimit: 32_768, reloadTicks: 70, stepTicks: 14 },
  } }
  return factionProfile('amazon', {
    version: AMAZON_VERSION,
    description: 'Amazon economy, War Gong siege and Q\'nqüra interventions: manual-candidate costs, reference geometry and Roman engineering placeholders for unobserved values.',
    drop: ['winery', 'charcoal-maker', 'catapult-hall'], dropObjects: ['vine', 'ripe-vine'], dropProfessions: ['winegrower', 'charcoal-burner'], dropGoods: ['wine'],
    addGoods: ['honey', 'mead', 'sulfur', 'gems'], addObjects: [],
    addProfessions: [{ id: 'beekeeper', tool: null, specialist: false }, { id: 'mead-brewer', tool: null, specialist: false }, { id: 'alchemist', tool: null, specialist: false }],
    own: [beekeeper, meadBrewery, alchemist, gongHall, mine('gem-mine', 'Gem mine', 'gemsmine', 'gems', ['meat']), mine('sulfur-mine', 'Sulfur mine', 'sulfurmine', 'sulfur', ['bread'])],
    goods: { 'reference:HONEY': 'honey', 'reference:MEAD': 'mead', 'reference:SULFUR': 'sulfur', 'reference:GEMS': 'gems' }, offering: 'mead',
    interventions: AMAZON_INTERVENTIONS,
    rename: {}, dropEvidence: noWine,
    evidence: Object.fromEntries([
      ['goods', { class: 'M', source: 'docs/roadmap/evidence.md (jops.htm)', note: 'Amazon goods follow the Roman chains with honey and mead in place of wine, gems and sulfur from their mines, and metal from the alchemist; the complete catalog requires decoded content.', owner: 'S3-061' } as Evidence],
      ['religion.interventions', M(MILITARY_MANUAL, 'Q\'nqüra has eight divine interventions: Disperse Fog, Forest Favor, Freeze Foes, Transport Goods, Heavenly Presents, Gold to Stone, Bring Goods, and Repel Arrows.', 'S3-061')],
      ['religion.interventions.values', E(SPELL_REF, 'Amazon intervention manna costs, presence flags, radii, limits, 10s freeze and 20s no-arrows follow the pinned reference remake.')],
      ['religion.offerings', E(at('amazon', 'temple'), 'The temple takes mead as its offering, as the reference defines.')],
      ['buildings.beekeeper.recipe', E(at('amazon', 'beekeeping'), 'The beekeeper offers honey with no input; the cycle time is a placeholder.')],
      ['buildings.mead-brewery.recipe', E(at('amazon', 'mead_brewery'), 'The mead maker requests water and honey and offers mead; quantities per cycle are unobserved.')],
      ['buildings.alchemist.recipe', E(at('amazon', 'laboratory'), 'The alchemist requests sulfur and gems and offers iron and gold, as the reference defines; the exchange rate is unobserved. The manual calls the building the Alchemist\'s Den.')],
      ['buildings.gong-hall.siege.range', U('On Map/SINGLE/demo.map the nearest mainland firing tile is 17 steps from the island tower. The range and search budget are engineering choices pending observation.', 'S3-062')],
      ['buildings.gong-hall.siege', M(MILITARY_MANUAL, 'Amazon Gong Hall builds war gongs (manual cost 8 planks, 10 stone); build inputs, gem charges, damage and timing are engineering placeholders.', 'S3-062')],
      ['buildings.gem-mine.recipe', E(at('amazon', 'gemsmine'), 'The gem mine requests fish, meat and bread and offers gems, as the reference defines; preferred meal and cycles are unobserved.')],
      ['buildings.sulfur-mine.recipe', E(at('amazon', 'sulfurmine'), 'The sulfur mine requests bread and offers sulfur; the reference also lists honey among its requests, which this profile does not require.')],
    ]),
  })
}

export const PROFILES = [egyptianProfile, asianProfile, amazonProfile]

if (import.meta.main) {
  for (const build of PROFILES) {
    const profile = build()
    await Bun.write(resolve(import.meta.dir, `../resources/game/engine/profiles/${profile.id}-${profile.version}.json`), `${JSON.stringify(profile)}\n`)
    console.log(`Wrote ${profile.id} ${profile.version}: ${profile.buildings.length} buildings.`)
  }
  await Bun.write(archiveFile, packProfiles())
  await Bun.write(currentProfilesFile, packCurrentProfiles())
}
