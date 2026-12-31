import type { RulesProfile } from './rules'
import current from './current-profiles.json'
import { buildGoldProfile } from './gold-profile'
import { deepFreezeRules, ROMAN_ENGINEERING, validateRules } from './rules'

// Slim latest-release profile loader so pages that never restore legacy saves
// (editor, workshop, native Craft screens) do not bundle historical snapshots.
type ObjectDelta = readonly [-1, number, readonly number[], readonly number[], readonly (number | string)[]]
type Node = string | number | boolean | null | readonly number[] | ObjectDelta | Record<string, number>
const nodes = current.nodes as unknown as Node[]
const resolvedEntries = new Map<number, readonly [string, number][]>()

function entriesOf(id: number): readonly [string, number][] {
  const cached = resolvedEntries.get(id)
  if (cached) return cached
  const node = nodes[id]
  let entries: [string, number][]
  if (Array.isArray(node) && node[0] === -1) {
    const [, baseId, dels, updates, inserts] = node as unknown as ObjectDelta
    const base = entriesOf(baseId)
    entries = []
    let di = 0
    for (let i = 0; i < base.length; i++) {
      if (di < dels.length && dels[di] === i) { di++; continue }
      entries.push(base[i]!)
    }
    for (let i = 0; i < updates.length; i += 2) {
      const idx = updates[i]!
      entries[idx] = [entries[idx]![0], updates[i + 1]!]
    }
    for (let i = 0; i < inserts.length; i += 3) {
      entries.splice(inserts[i] as number, 0, [inserts[i + 1] as string, inserts[i + 2] as number])
    }
  }
  else {
    entries = Object.entries(node as Record<string, number>)
  }
  resolvedEntries.set(id, entries)
  return entries
}

function unpack(id: number): unknown {
  const node = nodes[id]
  if (Array.isArray(node)) {
    if (node[0] === -1) {
      const entries = entriesOf(id)
      const out: Record<string, unknown> = {}
      for (let i = 0; i < entries.length; i++) out[entries[i]![0]] = unpack(entries[i]![1])
      return out
    }
    return (node as readonly number[]).map(unpack)
  }
  if (node && typeof node === 'object') {
    const entries = entriesOf(id)
    const out: Record<string, unknown> = {}
    for (let i = 0; i < entries.length; i++) out[entries[i]![0]] = unpack(entries[i]![1])
    return out
  }
  return node
}

function fieldOf(root: number, key: string): unknown {
  const entries = entriesOf(root)
  for (let i = 0; i < entries.length; i++) {
    if (entries[i]![0] === key) return nodes[entries[i]![1]!]
  }
  return undefined
}

function loadCurrent(id: string): RulesProfile {
  for (let i = 0; i < current.roots.length; i++) {
    const root = current.roots[i]!
    if (fieldOf(root, 'id') === id) return validateRules(unpack(root) as RulesProfile)
  }
  throw new Error(`Missing current rules profile ${id}`)
}

export const CURRENT_GOLD_VERSION = '0.19.0'
export const EGYPTIAN_ENGINEERING = deepFreezeRules(loadCurrent('egyptian-engineering'))
export const ASIAN_ENGINEERING = deepFreezeRules(loadCurrent('asian-engineering'))
export const AMAZON_ENGINEERING = deepFreezeRules(loadCurrent('amazon-engineering'))
export const GOLD_ENGINEERING = deepFreezeRules(buildGoldProfile({
  roman: ROMAN_ENGINEERING,
  egyptian: EGYPTIAN_ENGINEERING,
  asian: ASIAN_ENGINEERING,
  amazon: AMAZON_ENGINEERING,
}, CURRENT_GOLD_VERSION))
