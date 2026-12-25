import type { RulesProfile } from './rules'
import { rulesIdentity } from './rules'

export interface ProfileSource {
  id: string
  version: string
  load: () => RulesProfile
}

type Profiles = readonly RulesProfile[]
const indexes = new WeakMap<Profiles, { byKey: Map<string, number>, digests: Map<string, string> }>()

/** Keep the published array order for tools that enumerate every revision.
 * Game sessions can look up one revision without unpacking its predecessors. */
export function indexProfiles(sources: ProfileSource[]): Profiles {
  const profiles: RulesProfile[] = []
  const byKey = new Map<string, number>()
  for (const { id, version, load } of sources) {
    const key = `${id}@${version}`
    if (byKey.has(key)) throw new Error(`Duplicate rules profile ${key}`)
    byKey.set(key, profiles.length)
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
  indexes.set(profiles, { byKey, digests: new Map() })
  return Object.freeze(profiles)
}

export function publishedVersion(profiles: Profiles, id: string, version: string): RulesProfile | undefined {
  const index = indexes.get(profiles)?.byKey.get(`${id}@${version}`)
  return index === undefined ? undefined : profiles[index]
}

export function selectProfile(available: RulesProfile | Profiles, identity: ReturnType<typeof rulesIdentity>): RulesProfile | null {
  if (!identity || typeof identity !== 'object' || Array.isArray(identity) || typeof identity.id !== 'string' || typeof identity.version !== 'string' || typeof identity.digest !== 'string') return null
  const matches = (p: RulesProfile) => p.id === identity.id && p.version === identity.version && rulesIdentity(p).digest === identity.digest
  if ('id' in available) return matches(available) ? available : null
  const meta = indexes.get(available)
  if (!meta) return available.find(matches) ?? null
  const key = `${identity.id}@${identity.version}`
  const index = meta.byKey.get(key)
  if (index === undefined) return null
  const profile = available[index]!
  let digest = meta.digests.get(key)
  if (digest === undefined) {
    digest = rulesIdentity(profile).digest
    meta.digests.set(key, digest)
  }
  return digest === identity.digest ? profile : null
}
