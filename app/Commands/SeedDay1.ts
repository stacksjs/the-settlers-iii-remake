import { defineCommand } from '@stacksjs/cli'
import { db } from '@stacksjs/database'
import { createScenarioEditor } from '../../resources/game/editor'
import { GOLD_ENGINEERING } from '../../resources/game/engine'
import { rollDailySpotlight } from '../Engagement/Store'
import { ensureWorkshopCollectionTables } from '../Workshop/Collections'
import { publishWorkshopMap } from '../Workshop/Store'

const STARTER_MAPS: ReadonlyArray<{
  title: string
  description: string
  tags: string
  width: number
  height: number
  preset: 'archipelago' | 'mountain-pass' | 'desert-oasis' | 'king-of-the-hill'
}> = [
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

export default defineCommand({
  name: 'seed:day1',
  description: 'Idempotently seed curated Day-1 starter Workshop maps and Daily Spotlight so the public launch feels alive immediately',
  async handle() {
    ensureWorkshopCollectionTables()
    const curator = { id: 1, name: 'Royal Cartographer' }
    let created = 0
    let skipped = 0

    for (const spec of STARTER_MAPS) {
      const existing = await db.unsafe(
        'SELECT "id" FROM "workshop_maps" WHERE "title" = ? LIMIT 1',
        [spec.title],
      ).execute() as unknown as { id: number }[]
      if (existing?.[0]) {
        skipped++
        continue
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

    const spotlightSet = rollDailySpotlight()
    console.log(`Day-1 Seeder complete: ${created} starter Workshop maps created, ${skipped} already present, Daily Spotlight active=${spotlightSet}.`)
  },
})
