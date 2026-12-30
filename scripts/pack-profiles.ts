import { readdirSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import type { RulesProfile } from '../resources/game/engine/rules'

const directory = resolve(import.meta.dir, '../resources/game/engine/profiles')
export const archiveFile = resolve(directory, '../profile-archive.json')
export const currentProfilesFile = resolve(directory, '../current-profiles.json')

function readAllProfiles(): { current: RulesProfile[], historical: RulesProfile[] } {
  const current: RulesProfile[] = []
  const historical: RulesProfile[] = []
  const files = readdirSync(directory).filter(f => f.endsWith('.json'))
  let totalSeen = 0
  // Preserve the published ordering, independent of filesystem traversal.
  for (const race of ['roman', 'egyptian', 'asian', 'amazon']) {
    const profiles = files.filter(file => file.startsWith(race + '-engineering-'))
      .map(file => JSON.parse(readFileSync(resolve(directory, file), 'utf8')) as RulesProfile)
      .sort((a, b) => a.version.localeCompare(b.version, 'en', { numeric: true }))
    totalSeen += profiles.length
    if (race === 'roman') {
      for (const p of profiles) historical.push(p)
    }
    else {
      for (let i = 0; i < profiles.length - 1; i++) historical.push(profiles[i]!)
      const last = profiles[profiles.length - 1]
      if (last) current.push(last)
    }
  }
  if (totalSeen !== files.length) throw new Error('Unexpected profile file in ' + directory)
  return { current, historical }
}

/**
 * Node table encoding:
 * - primitives: string | number | boolean | null
 * - arrays: number[] (every element >= 0)
 * - objects: Record<string, number> OR positional object-delta tuple:
 *     [-1, baseId, delIndices, updatePairs, insertTriples]
 *   which reconstructs the exact ordered [key, childId][] list from baseId.
 */
function buildInterner() {
  const nodes: unknown[] = []
  const ids = new Map<string, number>()
  const objMeta: { id: number, entries: [string, number][] }[] = []

  function intern(value: unknown): number {
    if (Array.isArray(value)) {
      const arr = value.map(intern)
      const key = 'A:' + JSON.stringify(arr)
      const known = ids.get(key)
      if (known !== undefined) return known
      const id = nodes.length
      nodes.push(arr)
      ids.set(key, id)
      return id
    }
    if (value && typeof value === 'object') {
      const entries = Object.entries(value).map(([k, v]): [string, number] => [k, intern(v)])
      const obj = Object.fromEntries(entries)
      const key = 'O:' + JSON.stringify(obj)
      const known = ids.get(key)
      if (known !== undefined) return known

      let stored: unknown = obj
      if (entries.length >= 6) {
        const origLen = JSON.stringify(obj).length
        const targetIndex = new Map<string, number>()
        for (let i = 0; i < entries.length; i++) targetIndex.set(entries[i]![0], i)
        let bestLen = origLen
        let bestDelta: unknown = null
        for (let b = objMeta.length - 1; b >= Math.max(0, objMeta.length - 260); b--) {
          const base = objMeta[b]!
          if (Math.abs(base.entries.length - entries.length) > 30) continue
          const dels: number[] = []
          const kept: [string, number, number][] = []
          let lastIdx = -1
          let ok = true
          for (let bi = 0; bi < base.entries.length; bi++) {
            const [bk, bv] = base.entries[bi]!
            const ti = targetIndex.get(bk)
            if (ti === undefined) { dels.push(bi); continue }
            if (ti < lastIdx) { ok = false; break }
            lastIdx = ti
            kept.push([bk, bv, ti])
          }
          if (!ok || kept.length * 2 < entries.length) continue
          const updates: number[] = []
          const keptSet = new Set<string>()
          for (let ki = 0; ki < kept.length; ki++) {
            const [bk, bv, ti] = kept[ki]!
            keptSet.add(bk)
            if (entries[ti]![1] !== bv) updates.push(ki, entries[ti]![1])
          }
          const inserts: (number | string)[] = []
          for (let ti = 0; ti < entries.length; ti++) {
            const [tk, tv] = entries[ti]!
            if (!keptSet.has(tk)) inserts.push(ti, tk, tv)
          }
          const delta = [-1, base.id, dels, updates, inserts]
          const dLen = JSON.stringify(delta).length
          if (dLen + 16 < bestLen) {
            bestLen = dLen
            bestDelta = delta
            if (dels.length + updates.length + inserts.length <= 6) break
          }
        }
        if (bestDelta) stored = bestDelta
      }

      const id = nodes.length
      nodes.push(stored)
      ids.set(key, id)
      if (entries.length >= 6) objMeta.push({ id, entries })
      return id
    }
    const key = 'P:' + JSON.stringify(value)
    const known = ids.get(key)
    if (known !== undefined) return known
    const id = nodes.length
    nodes.push(value)
    ids.set(key, id)
    return id
  }

  return { nodes, intern }
}

/** Intern only the latest non-Roman faction snapshots (Roman lives in rules.ts) for slim editor/native/workshop bundles. */
export function packCurrentProfiles(): string {
  const { current } = readAllProfiles()
  const { nodes, intern } = buildInterner()
  const roots = current.map(intern)
  return JSON.stringify({ roots, nodes }) + '\n'
}

/**
 * Delta-intern historical snapshots on top of current-profiles.json's node table
 * using positional object-delta compression so shared evidence/building tables
 * shrink by ~89% while reproducing every historical profile byte-for-byte.
 */
export function packProfiles(): string {
  const { current, historical } = readAllProfiles()
  const { nodes, intern } = buildInterner()
  for (const p of current) intern(p)
  const baseCount = nodes.length
  const roots = historical.map(intern)
  const headers = historical.map((p, i) => [p.id, p.version, roots[i]!] as const)
  return JSON.stringify({ baseCount, headers, roots, nodes: nodes.slice(baseCount) }) + '\n'
}

if (import.meta.main) {
  await Bun.write(archiveFile, packProfiles())
  await Bun.write(currentProfilesFile, packCurrentProfiles())
}
