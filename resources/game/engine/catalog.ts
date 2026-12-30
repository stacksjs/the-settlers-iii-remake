import type { RulesProfile } from './rules'
import archive from './profile-archive.json'
import currentArchive from './current-profiles.json'
import { AMAZON_ENGINEERING, ASIAN_ENGINEERING, EGYPTIAN_ENGINEERING, GOLD_ENGINEERING } from './current-profiles'
import { buildGoldProfile } from './gold-profile'
import { indexProfiles, publishedVersion, selectProfile, type ProfileSource } from './profile-selection'
import { ROMAN_ENGINEERING, validateRules } from './rules'

// scripts/pack-profiles.ts delta-interns historical snapshots on top of
// current-profiles.json's node table so shared values are never duplicated.
type Node = string | number | boolean | null | number[] | Record<string, number>
const baseNodes = currentArchive.nodes as Node[]
const deltaNodes = archive.nodes as Node[]
const baseCount = baseNodes.length
const nodeAt = (id: number): Node => (id < baseCount ? baseNodes[id]! : deltaNodes[id - baseCount]!)

// The archive shares storage only. Materialize a fresh copy at every use so
// profiles, buildings and inventories never share mutable object references.
function unpack(id: number): unknown {
  const node = nodeAt(id)
  if (Array.isArray(node)) return node.map(unpack)
  if (node && typeof node === 'object') return Object.fromEntries(Object.entries(node).map(([key, child]) => [key, unpack(child)]))
  return node
}

const snapshots: ProfileSource[] = archive.roots.map(root => {
  const node = nodeAt(root) as Record<string, number>
  const id = nodeAt(node.id!), version = nodeAt(node.version!)
  if (typeof id !== 'string' || typeof version !== 'string') throw new Error('Invalid rules archive header')
  return { id, version, load: () => validateRules(unpack(root) as RulesProfile) }
})
const base = [
  ...snapshots.filter(p => p.id === ROMAN_ENGINEERING.id),
  { id: ROMAN_ENGINEERING.id, version: ROMAN_ENGINEERING.version, load: () => ROMAN_ENGINEERING },
  ...snapshots.filter(p => p.id === EGYPTIAN_ENGINEERING.id),
  { id: EGYPTIAN_ENGINEERING.id, version: EGYPTIAN_ENGINEERING.version, load: () => EGYPTIAN_ENGINEERING },
  ...snapshots.filter(p => p.id === ASIAN_ENGINEERING.id),
  { id: ASIAN_ENGINEERING.id, version: ASIAN_ENGINEERING.version, load: () => ASIAN_ENGINEERING },
  ...snapshots.filter(p => p.id === AMAZON_ENGINEERING.id),
  { id: AMAZON_ENGINEERING.id, version: AMAZON_ENGINEERING.version, load: () => AMAZON_ENGINEERING },
]

// Gold version, Roman version, shared faction version, optional Amazon override.
// Each release must use exactly the snapshots it shipped with.
const releases = [
  ['0.1.0', '0.23.0', '0.6.0'],
  ['0.2.0', '0.24.0', '0.7.0'],
  ['0.3.0', '0.25.0', '0.8.0'],
  ['0.4.0', '0.26.0', '0.9.0'],
  ['0.5.0', '0.27.0', '0.10.0'],
  ['0.6.0', '0.28.0', '0.11.0'],
  ['0.7.0', '0.29.0', '0.12.0'],
  ['0.8.0', '0.30.0', '0.13.0'],
  ['0.9.0', '0.31.0', '0.14.0'],
  ['0.10.0', '0.32.0', '0.15.0'],
  ['0.11.0', '0.33.0', '0.16.0'],
  ['0.12.0', '0.34.0', '0.17.0'],
  ['0.13.0', '0.35.0', '0.18.0'],
  ['0.14.0', '0.36.0', '0.19.0'],
  ['0.15.0', '0.37.0', '0.20.0'],
  ['0.16.0', '0.38.0', '0.21.0'],
  ['0.17.0', '0.39.0', '0.22.0'],
  ['0.18.0', '0.39.0', '0.22.0', '0.23.0'],
  ['0.19.0', '0.40.0', '0.23.0', '0.24.0'],
] as const

export function publishedProfile(id: string, version: string): RulesProfile {
  const profile = publishedVersion(PUBLISHED_RULES, id, version)
  if (!profile) throw new Error(`Missing rules profile ${id} ${version}`)
  return profile
}

export const PUBLISHED_RULES = indexProfiles([
  ...base,
  ...releases.map(([version, roman, faction, amazon = faction]) => ({
    id: 'gold-engineering', version,
    load: () => buildGoldProfile({
      roman: publishedProfile('roman-engineering', roman),
      egyptian: publishedProfile('egyptian-engineering', faction),
      asian: publishedProfile('asian-engineering', faction),
      amazon: publishedProfile('amazon-engineering', amazon),
    }, version),
  })),
])

export { AMAZON_ENGINEERING, ASIAN_ENGINEERING, EGYPTIAN_ENGINEERING, GOLD_ENGINEERING }

export function rulesFor(identity: { id: string, version: string, digest: string }): RulesProfile | null {
  return selectProfile(PUBLISHED_RULES, identity)
}
