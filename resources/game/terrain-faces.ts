import type { LandscapeRule } from './engine/rules'
import { REFERENCE_TERRAIN } from './reference-terrain'

const FAMILIES = REFERENCE_TERRAIN.families
const POSITIONS = REFERENCE_TERRAIN.positions
const ORIENTATIONS = REFERENCE_TERRAIN.orientations

// Precompute flat position tables and integer landscape name IDs so mixed-terrain
// triangles resolve in O(1) after the first encounter of each (left, apex, right) triple.
const POS_COUNT = POSITIONS.length
const POS_U0 = new Int16Array(POS_COUNT)
const POS_V0 = new Int16Array(POS_COUNT)
const POS_PERIOD = new Int16Array(POS_COUNT)
for (let i = 0; i < POS_COUNT; i++) {
  const pos = POSITIONS[i]!
  POS_U0[i] = pos[0] * 32
  POS_V0[i] = pos[1] * 32
  POS_PERIOD[i] = (pos[2] - 1) * 32
}

const NAME_ID = new Map<string, number>()
let NAME_ID_COUNT = 1
{
  for (let i = 0; i < FAMILIES.length; i++) {
    const f = FAMILIES[i]!
    if (!NAME_ID.has(f.type1)) NAME_ID.set(f.type1, NAME_ID_COUNT++)
    if (f.type1alt && !NAME_ID.has(f.type1alt)) NAME_ID.set(f.type1alt, NAME_ID_COUNT++)
    if (!NAME_ID.has(f.type2)) NAME_ID.set(f.type2, NAME_ID_COUNT++)
  }
}
const FLAT_BITS = 5
const FLAT_LIMIT = 1 << FLAT_BITS
const TRANSITION_LUT = NAME_ID_COUNT < FLAT_LIMIT ? new Int16Array(FLAT_LIMIT * FLAT_LIMIT * FLAT_LIMIT).fill(-2) : null
const TRANSITION_CACHE = new Map<number, number>()
const RULE_NAME_ID = new WeakMap<LandscapeRule, number>()

function nameIdOfRule(rule: LandscapeRule): number {
  let id = RULE_NAME_ID.get(rule)
  if (id === undefined) {
    id = NAME_ID.get(rule.name) ?? 0
    RULE_NAME_ID.set(rule, id)
  }
  return id
}

function lookupTransitionBase(left: LandscapeRule, apex: LandscapeRule, right: LandscapeRule): number {
  const li = nameIdOfRule(left)
  const ai = nameIdOfRule(apex)
  const ri = nameIdOfRule(right)
  if (li === 0 || ai === 0 || ri === 0) return -1
  if (TRANSITION_LUT) {
    const flatKey = (li << (FLAT_BITS * 2)) | (ai << FLAT_BITS) | ri
    const hit = TRANSITION_LUT[flatKey]!
    if (hit !== -2) return hit
    const ln = left.name, an = apex.name, rn = right.name
    let resolved = -1
    for (let i = 0; i < FAMILIES.length; i++) {
      const family = FAMILIES[i]!
      let first = 0, alternate = 0, second = 0
      const t1 = family.type1, t1a = family.type1alt, t2 = family.type2
      if (ln === t1) first++; else if (ln === t1a) alternate++; if (ln === t2) second++
      if (an === t1) first++; else if (an === t1a) alternate++; if (an === t2) second++
      if (rn === t1) first++; else if (rn === t1a) alternate++; if (rn === t2) second++
      if (first + alternate + second !== 3 || alternate === 2 || second === 0) continue
      resolved = family.base + (second === 2 ? 2 : 0)
      break
    }
    TRANSITION_LUT[flatKey] = resolved
    return resolved
  }
  const key = (li << 14) | (ai << 7) | ri
  const cached = TRANSITION_CACHE.get(key)
  if (cached !== undefined) return cached
  const ln = left.name, an = apex.name, rn = right.name
  let resolved = -1
  for (let i = 0; i < FAMILIES.length; i++) {
    const family = FAMILIES[i]!
    let first = 0, alternate = 0, second = 0
    const t1 = family.type1, t1a = family.type1alt, t2 = family.type2
    if (ln === t1) first++; else if (ln === t1a) alternate++; if (ln === t2) second++
    if (an === t1) first++; else if (an === t1a) alternate++; if (an === t2) second++
    if (rn === t1) first++; else if (rn === t1a) alternate++; if (rn === t2) second++
    if (first + alternate + second !== 3 || alternate === 2 || second === 0) continue
    resolved = family.base + (second === 2 ? 2 : 0)
    break
  }
  TRANSITION_CACHE.set(key, resolved)
  return resolved
}

function resolveFace(left: LandscapeRule, apex: LandscapeRule, right: LandscapeRule, x: number, y: number, up: boolean) {
  let image = left.image
  let orientation: keyof typeof ORIENTATIONS = 'CONTINUOS'
  if (left !== apex || left !== right) {
    const ln = left.name, an = apex.name, rn = right.name
    if (ln !== an || ln !== rn) {
      const base = lookupTransitionBase(left, apex, right)
      if (base >= 0) image = base + ((up ? x * 37 + y * 17 : x) & 1)
      orientation = ln === rn ? 'ORIENTATION' : ln === an ? 'LEFT' : 'RIGHT'
    }
  }
  if (image < 0 || image >= POS_COUNT) throw new RangeError('Unknown source terrain image')
  const period = POS_PERIOD[image]!
  let u = POS_U0[image]!, v = POS_V0[image]!
  if (period) {
    const rawU = (x * 16 - y * 8) % period
    const rawV = (y * 16) % period
    u += rawU < 0 ? rawU + period : rawU
    v += rawV < 0 ? rawV + period : rawV
  }
  const coordinates = ORIENTATIONS[orientation][up ? 0 : 1]
  return { image, u, v, coordinates }
}

/** Background's ordered identity selector. Texture aliases are not identities. */
export function sourceTerrainFace(left: LandscapeRule, apex: LandscapeRule, right: LandscapeRule, x: number, y: number, up: boolean) {
  const { image, u, v, coordinates } = resolveFace(left, apex, right, x, y, up)
  // The renderer's winding is source point 0,2,1 for both face directions.
  return {
    image,
    uv: [
      { u: coordinates[0]! + u, v: coordinates[1]! + v },
      { u: coordinates[4]! + u, v: coordinates[5]! + v },
      { u: coordinates[2]! + u, v: coordinates[3]! + v },
    ],
  }
}

/** Writes resolved UVs directly onto existing triangle vertices without per-face allocations. */
export function applySourceTerrainFace(
  left: LandscapeRule, apex: LandscapeRule, right: LandscapeRule,
  x: number, y: number, up: boolean,
  a: { u: number, v: number }, b: { u: number, v: number }, c: { u: number, v: number },
): number {
  let image = left.image
  let orientation: keyof typeof ORIENTATIONS = 'CONTINUOS'
  if (left !== apex || left !== right) {
    const ln = left.name, an = apex.name, rn = right.name
    if (ln !== an || ln !== rn) {
      const base = lookupTransitionBase(left, apex, right)
      if (base >= 0) image = base + ((up ? x * 37 + y * 17 : x) & 1)
      orientation = ln === rn ? 'ORIENTATION' : ln === an ? 'LEFT' : 'RIGHT'
    }
  }
  if (image < 0 || image >= POS_COUNT) throw new RangeError('Unknown source terrain image')
  const period = POS_PERIOD[image]!
  let u = POS_U0[image]!, v = POS_V0[image]!
  if (period) {
    const rawU = (x * 16 - y * 8) % period
    const rawV = (y * 16) % period
    u += rawU < 0 ? rawU + period : rawU
    v += rawV < 0 ? rawV + period : rawV
  }
  const coordinates = ORIENTATIONS[orientation][up ? 0 : 1]
  a.u = coordinates[0]! + u; a.v = coordinates[1]! + v
  b.u = coordinates[4]! + u; b.v = coordinates[5]! + v
  c.u = coordinates[2]! + u; c.v = coordinates[3]! + v
  return image
}
