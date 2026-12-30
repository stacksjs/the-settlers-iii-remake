import type { RulesProfile } from './rules'
import current from './current-profiles.json'
import { buildGoldProfile } from './gold-profile'
import { ROMAN_ENGINEERING, validateRules } from './rules'

// Slim latest-release profile loader so pages that never restore legacy saves
// (editor, workshop, native Craft screens) do not bundle the 960 KB historical
// profile-archive.json (108 snapshots).
type Node = string | number | boolean | null | number[] | Record<string, number>
const nodes = current.nodes as Node[]

function unpack(id: number): unknown {
  const node = nodes[id]
  if (Array.isArray(node)) return node.map(unpack)
  if (node && typeof node === 'object') return Object.fromEntries(Object.entries(node).map(([key, child]) => [key, unpack(child)]))
  return node
}

function loadCurrent(id: string): RulesProfile {
  for (let i = 0; i < current.roots.length; i++) {
    const root = current.roots[i]!
    const node = nodes[root] as Record<string, number>
    if (nodes[node.id!] === id) return validateRules(unpack(root) as RulesProfile)
  }
  throw new Error(`Missing current rules profile ${id}`)
}

export const CURRENT_GOLD_VERSION = '0.19.0'
export const EGYPTIAN_ENGINEERING = loadCurrent('egyptian-engineering')
export const ASIAN_ENGINEERING = loadCurrent('asian-engineering')
export const AMAZON_ENGINEERING = loadCurrent('amazon-engineering')
export const GOLD_ENGINEERING = buildGoldProfile({
  roman: ROMAN_ENGINEERING,
  egyptian: EGYPTIAN_ENGINEERING,
  asian: ASIAN_ENGINEERING,
  amazon: AMAZON_ENGINEERING,
}, CURRENT_GOLD_VERSION)
