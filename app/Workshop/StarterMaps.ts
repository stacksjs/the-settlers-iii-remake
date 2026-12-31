import { db } from '@stacksjs/database'
import { createScenarioEditor } from '@stacksjs/ts-game-engine/editor/editor'
import { GOLD_ENGINEERING } from '@stacksjs/ts-game-engine/simulation'
import { rollDailySpotlight } from '../Engagement/Store'
import { ensureWorkshopCollectionTables } from './Collections'
import { publishWorkshopMap } from './Store'

export interface StarterWorkshopMapSpec {
  title: string
  description: string
  tags: string
  width: number
  height: number
  preset: 'archipelago' | 'mountain-pass' | 'desert-oasis' | 'king-of-the-hill'
}

export const STARTER_WORKSHOP_MAPS: readonly StarterWorkshopMapSpec[] = [
  {
    title: 'Twin Fjords — 1v1 Ranked Mirror',
    description: 'Symmetrical dual-fjord arena tuned for competitive 1v1 duels with balanced coal, iron, and gold ridges.',
    tags: '1v1, mirror, ranked, fjords',
    width: 48,
    height: 48,
    preset: 'king-of-the-hill',
  },
  {
    title: 'Sands of Horus — Desert Oasis Mirror',
    description: 'Golden oasis skirmish where central water and desert quarries spark early border clashes.',
    tags: '1v1, mirror, oasis, egyptian',
    width: 48,
    height: 48,
    preset: 'desert-oasis',
  },
  {
    title: 'Allied Valleys — 2v2 Co-op Frontier',
    description: 'River valley crafted for 2v2 co-op alliances, shared trade roads, and joint siege pushes.',
    tags: '2v2, co-op, riverlands, team',
    width: 64,
    height: 64,
    preset: 'king-of-the-hill',
  },
  {
    title: 'Highland Bastion — 2v2 Siege Arena',
    description: 'Elevated mountain passes with rich iron veins and choke points ideal for catapult and ballista sieges.',
    tags: '2v2, co-op, highlands, siege',
    width: 64,
    height: 64,
    preset: 'mountain-pass',
  },
  {
    title: 'Archipelago Armada — Naval Islands',
    description: 'Island chain demanding coastal shipyards, ferries, pioneers, and inter-island cargo logistics.',
    tags: 'naval, island, archipelago, 2v2',
    width: 64,
    height: 64,
    preset: 'archipelago',
  },
  {
    title: 'Emerald Grove — Amazon Story Scenario',
    description: 'Lush forest frontier rich in timber, honey, and sacred gems — built for solo and campaign-style mastery.',
    tags: 'campaign, story, amazon, solo',
    width: 48,
    height: 48,
    preset: 'desert-oasis',
  },
]

let autoSeedPromise: Promise<{ created: number, skipped: number, spotlightActive: boolean }> | null = null
let autoSeedVerified = false

export function resetStarterWorkshopMapsCache(): void {
  autoSeedPromise = null
  autoSeedVerified = false
}

async function seedStarterMapsInternal(forceAll: boolean): Promise<{ created: number, skipped: number, spotlightActive: boolean }> {
  ensureWorkshopCollectionTables()
  if (!forceAll) {
    try {
      const countRows = await db.unsafe('SELECT COUNT(*) AS cnt FROM "workshop_maps"').execute() as unknown as { cnt: number }[]
      if (Number(countRows?.[0]?.cnt ?? 0) > 0) {
        const spotlightActive = rollDailySpotlight()
        autoSeedVerified = true
        return { created: 0, skipped: STARTER_WORKSHOP_MAPS.length, spotlightActive }
      }
    }
    catch {
      // Table may not exist yet; publishWorkshopMap initializes it below.
    }
  }

  const curator = { id: 1, name: 'Royal Cartographer' }
  let created = 0
  let skipped = 0

  for (const spec of STARTER_WORKSHOP_MAPS) {
    try {
      const existing = await db.unsafe(
        'SELECT "id" FROM "workshop_maps" WHERE "title" = ? LIMIT 1',
        [spec.title],
      ).execute() as unknown as { id: number }[]
      if (existing?.[0]) {
        skipped++
        continue
      }
    }
    catch {
      // First run before table creation.
    }

    const editor = createScenarioEditor(GOLD_ENGINEERING, {
      name: spec.title,
      author: curator.name,
      width: spec.width,
      height: spec.height,
    })
    editor.sculptPreset(spec.preset)
    const scenarioJson = editor.exportScenario()
    await publishWorkshopMap(curator, {
      title: spec.title,
      description: spec.description,
      tags: spec.tags,
      scenarioJson,
    })
    created++
  }

  const spotlightActive = rollDailySpotlight()
  autoSeedVerified = true
  return { created, skipped, spotlightActive }
}

/**
 * Idempotently seeds the 6 curated official starter Workshop maps and ensures
 * today's Daily Spotlight is active. When `force` is false (default), seeding
 * runs only if `workshop_maps` is empty so existing catalogs are untouched.
 */
export async function ensureStarterWorkshopMaps(opts: { force?: boolean } = {}): Promise<{ created: number, skipped: number, spotlightActive: boolean }> {
  const force = opts.force === true
  if (!force && autoSeedVerified) {
    return { created: 0, skipped: STARTER_WORKSHOP_MAPS.length, spotlightActive: rollDailySpotlight() }
  }
  if (!force && autoSeedPromise) return autoSeedPromise
  const run = seedStarterMapsInternal(force).finally(() => {
    if (autoSeedPromise === run) autoSeedPromise = null
  })
  if (!force) autoSeedPromise = run
  return run
}
