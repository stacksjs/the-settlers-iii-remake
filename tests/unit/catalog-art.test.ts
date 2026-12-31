import { expect, test } from 'bun:test'
import { AMAZON_ENGINEERING, ROMAN_ENGINEERING } from '@stacksjs/ts-game-engine/simulation'
import { catalogFor } from '../../resources/game/controller'

// A catalog entry shows a building's original artwork only where the imported atlas has it.
// The siege halls have no artwork definition in the reference, so they are listed without a picture
// instead of pointing at a file that does not exist.
test('a building without imported artwork is listed without a picture', () => {
  const atlas = new Set(['building:woodcutter', 'building:amazon/woodcutter', 'building:amazon/beekeeper'])
  const roman = catalogFor(ROMAN_ENGINEERING, 'roman', key => atlas.has(key))
  expect(roman.find(item => item.id === 'woodcutter')!.image).toBe('/assets/settlers-original/woodcutter.png')
  expect(roman.find(item => item.id === 'catapult-hall')).toMatchObject({ name: expect.any(String), image: null })
  const amazon = catalogFor(AMAZON_ENGINEERING, 'amazon', key => atlas.has(key))
  expect(amazon.find(item => item.id === 'beekeeper')!.image).toBe('/assets/settlers-original/amazon/beekeeper.png')
  expect(amazon.find(item => item.id === 'gong-hall')!.image).toBeNull()
  // Every building stays in the catalog either way.
  expect(amazon.map(item => item.id).sort()).toEqual(AMAZON_ENGINEERING.buildings.filter(b => b.id !== 'castle').map(b => b.id).sort())
})

test('until the atlas is known every entry names its artwork file, as before', () => {
  expect(catalogFor(ROMAN_ENGINEERING).every(item => item.image === `/assets/settlers-original/${item.id}.png`)).toBe(true)
})
