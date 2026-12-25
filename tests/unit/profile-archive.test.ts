import { expect, test } from 'bun:test'
import { readdirSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { PUBLISHED_RULES } from '../../resources/game/engine'
import { archiveFile, packProfiles } from '../../scripts/pack-profiles'

const engine = resolve(import.meta.dir, '../../resources/game/engine')
const profiles = resolve(engine, 'profiles')

test('the archive is current with the frozen profiles', () => {
  expect(readFileSync(archiveFile, 'utf8') === packProfiles(), 'Run bun scripts/pack-profiles.ts after changing snapshots').toBe(true)
})

test('every shipped historical profile reproduces its complete source, in key order', () => {
  const files = readdirSync(profiles).filter(f => f.endsWith('.json'))
  const published = PUBLISHED_RULES.filter(p => p.id !== 'gold-engineering')
  for (const file of files) {
    const source = JSON.parse(readFileSync(resolve(profiles, file), 'utf8'))
    const loaded = published.find(p => p.id === source.id && p.version === source.version)
    expect(JSON.stringify(loaded) === JSON.stringify(source), file).toBe(true)
  }
  // The current Roman profile is defined directly in rules.ts.
  expect(published.length).toBe(files.length + 1)
})

test('the Play bundle can load the rules catalog without compiling each snapshot', async () => {
  const build = await Bun.build({ entrypoints: [resolve(engine, 'catalog.ts')], target: 'browser', minify: false })
  expect(build.success).toBe(true)
  const bytes = build.outputs.reduce((total, output) => total + output.size, 0)
  expect(bytes).toBeLessThan(1_500_000)
})
