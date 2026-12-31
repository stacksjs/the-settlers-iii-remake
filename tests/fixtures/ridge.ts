import { createSession } from '@stacksjs/ts-game-engine/simulation'
import { anchors, landscape, order, rules, until } from './engine'

/** An equipped surveyor outside the border, a spare hammer and an explored coal ridge. */
export function ridgeSurvey() {
  const s = createSession({ rules, seed: 43, map: landscape(), players: [{
    name: 'Rome', civilization: 'roman', start: anchors.castle,
    scenario: {
      buildings: [{ type: 'castle', ...anchors.castle }],
      settlers: [{ profession: 'geologist', x: 50, y: 40 },
        ...Array.from({ length: 8 }, (_, i) => ({ profession: 'carrier', x: 37 + i, y: 52 }))],
    },
  }], piles: [{ good: 'hammer', x: 37, y: 30, amount: 1 }] })
  const geo = [...s.state.settlers.values()].find(p => p.profession === 'geologist')!
  order(s, 'specialists', { profession: 'geologist', x: 78, y: 40, count: 1 })
  until(s, () => !geo.program, 600)
  return { s, geo }
}
