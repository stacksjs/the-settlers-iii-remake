import { readdirSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import type { RulesProfile } from '../resources/game/engine/rules'

const directory = resolve(import.meta.dir, '../resources/game/engine/profiles')
export const archiveFile = resolve(directory, '../profile-archive.json')

/** Intern identical JSON values across snapshots. Children precede parents.
 * Preserve insertion order, including in records traversed by the simulation. */
export function packProfiles() {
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
  const roots: number[] = []
  const files = readdirSync(directory).filter(f => f.endsWith('.json'))
  // Preserve the published ordering, independent of filesystem traversal.
  for (const race of ['roman', 'egyptian', 'asian', 'amazon']) {
    const profiles = files.filter(file => file.startsWith(race + '-engineering-'))
      .map(file => JSON.parse(readFileSync(resolve(directory, file), 'utf8')) as RulesProfile)
      .sort((a, b) => a.version.localeCompare(b.version, 'en', { numeric: true }))
    for (const profile of profiles) roots.push(intern(profile))
  }
  if (roots.length !== files.length) throw new Error('Unexpected profile file in ' + directory)
  return JSON.stringify({ roots, nodes }) + '\n'
}

if (import.meta.main) await Bun.write(archiveFile, packProfiles())
