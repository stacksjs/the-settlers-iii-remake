import type { RulesProfile } from './rules'
import { rulesIdentity } from './rules'

export interface ProfileSource {
  id: string
  version: string
  load: () => RulesProfile
}

type Profiles = readonly RulesProfile[]
const indexes = new WeakMap<Profiles, Map<string, number>>()

/** Keep the published array order for tools that enumerate every revision.
 * Game sessions can look up one revision without unpacking its predecessors. */
export function indexProfiles(sources: ProfileSource[]): Profiles {
  const profiles: RulesProfile[] = []
  const index = new Map<string, number>()
  for (const { id, version, load } of sources) {
    const key = `${id}@${version}`
    if (index.has(key)) throw new Error(`Duplicate rules profile ${key}`)
    index.set(key, profiles.length)
    let cached: RulesProfile | undefined
    Object.defineProperty(profiles, profiles.length, {
      enumerable: true,
      get() {
        if (!cached) {
          const profile = load()
          if (profile.id !== id || profile.version !== version) throw new Error(`Rules profile does not match ${key}`)
          cached = profile
        }
        return cached
      },
    })
  }
  indexes.set(profiles, index)
  return Object.freeze(profiles)
}

export function publishedVersion(profiles: Profiles, id: string, version: string): RulesProfile | undefined {
  const index = indexes.get(profiles)?.get(`${id}@${version}`)
  return index === undefined ? undefined : profiles[index]
}

export function selectProfile(available: RulesProfile | Profiles, identity: ReturnType<typeof rulesIdentity>): RulesProfile | null {
  if (!identity || typeof identity !== 'object' || Array.isArray(identity) || typeof identity.id !== 'string' || typeof identity.version !== 'string' || typeof identity.digest !== 'string') return null
  const matches = (p: RulesProfile) => p.id === identity.id && p.version === identity.version && rulesIdentity(p).digest === identity.digest
  if ('id' in available) return matches(available) ? available : null
  if (!indexes.has(available)) return available.find(matches) ?? null
  const profile = publishedVersion(available, identity.id, identity.version)
  return profile && matches(profile) ? profile : null
}
