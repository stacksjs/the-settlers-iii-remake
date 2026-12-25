import type { LandscapeRule } from './engine/rules'
import { REFERENCE_TERRAIN } from './reference-terrain'

const FAMILIES = REFERENCE_TERRAIN.families
const POSITIONS = REFERENCE_TERRAIN.positions
const ORIENTATIONS = REFERENCE_TERRAIN.orientations

function resolveFace(left: LandscapeRule, apex: LandscapeRule, right: LandscapeRule, x: number, y: number, up: boolean) {
  let image = left.image
  let orientation: keyof typeof ORIENTATIONS = 'CONTINUOS'
  const ln = left.name, an = apex.name, rn = right.name
  if (ln !== an || ln !== rn) {
    for (let i = 0; i < FAMILIES.length; i++) {
      const family = FAMILIES[i]!
      let first = 0, alternate = 0, second = 0
      const t1 = family.type1, t1a = family.type1alt, t2 = family.type2
      if (ln === t1) first++; else if (ln === t1a) alternate++; if (ln === t2) second++
      if (an === t1) first++; else if (an === t1a) alternate++; if (an === t2) second++
      if (rn === t1) first++; else if (rn === t1a) alternate++; if (rn === t2) second++
      if (first + alternate + second !== 3 || alternate === 2 || second === 0) continue
      image = family.base + (second === 2 ? 2 : 0) + ((up ? x * 37 + y * 17 : x) & 1)
      break
    }
    orientation = ln === rn ? 'ORIENTATION' : ln === an ? 'LEFT' : 'RIGHT'
  }
  const position = POSITIONS[image]
  if (!position) throw new RangeError('Unknown source terrain image')
  const period = (position[2] - 1) * 32
  let u = position[0] * 32, v = position[1] * 32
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
  const ln = left.name, an = apex.name, rn = right.name
  if (ln !== an || ln !== rn) {
    for (let i = 0; i < FAMILIES.length; i++) {
      const family = FAMILIES[i]!
      let first = 0, alternate = 0, second = 0
      const t1 = family.type1, t1a = family.type1alt, t2 = family.type2
      if (ln === t1) first++; else if (ln === t1a) alternate++; if (ln === t2) second++
      if (an === t1) first++; else if (an === t1a) alternate++; if (an === t2) second++
      if (rn === t1) first++; else if (rn === t1a) alternate++; if (rn === t2) second++
      if (first + alternate + second !== 3 || alternate === 2 || second === 0) continue
      image = family.base + (second === 2 ? 2 : 0) + ((up ? x * 37 + y * 17 : x) & 1)
      break
    }
    orientation = ln === rn ? 'ORIENTATION' : ln === an ? 'LEFT' : 'RIGHT'
  }
  const position = POSITIONS[image]
  if (!position) throw new RangeError('Unknown source terrain image')
  const period = (position[2] - 1) * 32
  let u = position[0] * 32, v = position[1] * 32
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
