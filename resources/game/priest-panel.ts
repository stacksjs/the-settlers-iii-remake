import type { PlayerView, RulesProfile } from './engine'
import type { Effect } from './engine/state'
import { DEITY_BY_CIV } from './engine/religion'

const timed: Record<Effect['kind'], string> = {
  growth: 'gorgeous-growth', fear: 'festering-fear', morale: 'strengthen-soldiers',
  shield: 'chih-yus-shield', motivate: 'motivate-swordsmen', frozen: 'freeze-foes', 'no-arrows': 'destroy-arrows',
}

/** The player sees their own priest orders and ongoing effects on visible subjects only. */
export function priestPanel(view?: PlayerView, rules?: RulesProfile, civilization = 'roman') {
  const religion = rules?.religion
  const spells = (view?.religion?.interventions ?? []).map(entry => {
    const rule = religion!.interventions!.find(i => i.id === entry.id)!
    return { ...entry, radius: rule.radius, presence: rule.presence, limit: rule.limit ?? 0, seconds: rule.seconds ?? 0 }
  })
  const point = (t: number) => ({ x: t % view!.width, y: Math.floor(t / view!.width) })
  const priests = (view?.settlers ?? []).filter(p => p.owner === view!.player && p.profession === religion?.priest)
    .map(p => ({
      id: p.id, x: p.x, y: p.y, ready: !p.aboard && !p.inside && !p.cast,
      order: p.cast ? { spell: p.cast.spell, ...point(p.cast.tile), name: spells.find(i => i.id === p.cast!.spell)?.name ?? p.cast.spell } : null,
    }))
  const active = new Map<string, { id: string, name: string, count: number, seconds: number, x: number, y: number }>()
  function track(id: string, until: number, x: number, y: number) {
    const seconds = Math.ceil((until - view!.tick) / rules!.tickRate)
    const key = `${id}/${until}`
    const group = active.get(key)
    if (group) group.count++
    else active.set(key, { id, name: religion?.interventions?.find(i => i.id === id)?.name ?? id, count: 1, seconds, x, y })
  }
  for (const eye of view?.eyes ?? []) {
    const { x, y } = point(eye.tile)
    track(civilization === 'amazon' ? 'disperse-fog' : 'magic-eye', eye.until, x, y)
  }
  for (const p of view?.settlers ?? []) for (const effect of p.effects ?? []) track(timed[effect.kind], effect.until, p.x, p.y)
  const result = view?.events.findLast(e => e.type === 'intervention' || e.type === 'spell-failed')
  return {
    priests, spells, effects: [...active.values()], deity: DEITY_BY_CIV[civilization] ?? '',
    offering: religion?.offerings?.[civilization] ?? religion?.offering ?? '',
    distance: religion?.castDistance ?? 0, result: result?.text ?? '',
  }
}
