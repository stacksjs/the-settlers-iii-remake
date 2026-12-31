import { defineCommand } from '@stacksjs/cli'
import { ensureStarterWorkshopMaps } from '../Workshop/StarterMaps'

export default defineCommand({
  name: 'seed:day1',
  description: 'Idempotently seed curated Day-1 starter Workshop maps and Daily Spotlight so the public launch feels alive immediately',
  async handle() {
    const { created, skipped, spotlightActive } = await ensureStarterWorkshopMaps({ force: true })
    console.log(`Day-1 Seeder complete: ${created} starter Workshop maps created, ${skipped} already present, Daily Spotlight active=${spotlightActive}.`)
  },
})
