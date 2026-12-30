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

function buildInterner() {
  const nodes: unknown[] = []
  const ids = new Map<string, number>()
  function intern(value: unknown): number {
    const node = Array.isArray(value) ? value.map(intern)
      : value && typeof value === 'object' ? Object.fromEntries(Object.entries(value).map(([key, child]) => [key, intern(child)]))
        : value
    const key = JSON.stringify(node)
    const known = ids.get(key)
    if (known !== undefined) return known
    const id = nodes.length
    nodes.push(node)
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
 * Delta-intern historical snapshots on top of current-profiles.json's node table.
 * Shared building/terrain/profession nodes are stored once across both files so
 * Play has zero duplication while Editor/Workshop/Native drop ~745 KB of history.
 */
export function packProfiles(): string {
  const { current, historical } = readAllProfiles()
  const { nodes, intern } = buildInterner()
  for (const p of current) intern(p)
  const baseCount = nodes.length
  const roots = historical.map(intern)
  return JSON.stringify({ baseCount, roots, nodes: nodes.slice(baseCount) }) + '\n'
}

if (import.meta.main) {
  await Bun.write(archiveFile, packProfiles())
  await Bun.write(currentProfilesFile, packCurrentProfiles())
}
