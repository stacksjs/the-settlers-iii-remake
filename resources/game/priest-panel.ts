import type { PlayerView, RulesProfile } from './engine'
import type { Effect } from './engine/state'
import { DEITY_BY_CIV } from './engine/religion'

const timed: Record<Effect['kind'], string> = {
  growth: 'gorgeous-growth', fear: 'festering-fear', morale: 'strengthen-soldiers',
  shield: 'chih-yus-shield', motivate: 'motivate-swordsmen', frozen: 'freeze-foes', 'no-arrows': 'destroy-arrows',
}

type InterventionRule = NonNullable<NonNullable<RulesProfile['religion']>['interventions']>[number]
const interventionRuleCache = new WeakMap<RulesProfile, Map<string, InterventionRule>>()

function interventionRulesOf(rules?: RulesProfile): Map<string, InterventionRule> | null {
  if (!rules?.religion?.interventions?.length) return null
  let map = interventionRuleCache.get(rules)
  if (!map) {
    map = new Map<string, InterventionRule>()
    const list = rules.religion.interventions
    for (let i = 0; i < list.length; i++) {
      const rule = list[i]!
      map.set(rule.id, rule)
    }
    interventionRuleCache.set(rules, map)
  }
  return map
}

/** The player sees their own priest orders and ongoing effects on visible subjects only. */
export function priestPanel(view?: PlayerView, rules?: RulesProfile, civilization = 'roman') {
  const religion = rules?.religion
  const ruleById = interventionRulesOf(rules)
  const spells = (view?.religion?.interventions ?? []).map(entry => {
    const rule = ruleById!.get(entry.id)!
    return { ...entry, radius: rule.radius, presence: rule.presence, limit: rule.limit ?? 0, seconds: rule.seconds ?? 0 }
  })
  const priests: { id: number, x: number, y: number, ready: boolean, order: { spell: string, x: number, y: number, name: string } | null }[] = []
  const effects: { id: string, name: string, count: number, seconds: number, x: number, y: number }[] = []
  let active: Map<string, typeof effects[number]> | undefined
  const width = view?.width ?? 1
  const tick = view?.tick ?? 0
  const tickRate = rules?.tickRate ?? 1
  const track = (id: string, until: number, x: number, y: number) => {
    const seconds = Math.ceil((until - tick) / tickRate)
    const key = `${id}/${until}`
    active ??= new Map()
    const group = active.get(key)
    if (group) group.count++
    else {
      const entry = { id, name: ruleById?.get(id)?.name ?? id, count: 1, seconds, x, y }
      active.set(key, entry)
      effects.push(entry)
    }
  }
  if (view) {
    if (view.eyes?.length) {
      const eyeId = civilization === 'amazon' ? 'disperse-fog' : 'magic-eye'
      for (let i = 0; i < view.eyes.length; i++) {
        const eye = view.eyes[i]!
        track(eyeId, eye.until, eye.tile % width, Math.floor(eye.tile / width))
      }
    }
    const priestProf = religion?.priest
    for (let i = 0; i < view.settlers.length; i++) {
      const p = view.settlers[i]!
      if (priestProf && p.owner === view.player && p.profession === priestProf) {
        const cast = p.cast
        priests.push({
          id: p.id, x: p.x, y: p.y, ready: !p.aboard && !p.inside && !cast,
          order: cast ? { spell: cast.spell, x: cast.tile % width, y: Math.floor(cast.tile / width), name: ruleById?.get(cast.spell)?.name ?? cast.spell } : null,
        })
      }
      if (p.effects?.length) {
        for (let j = 0; j < p.effects.length; j++) {
          const effect = p.effects[j]!
          track(timed[effect.kind], effect.until, p.x, p.y)
        }
      }
    }
  }
  const result = view?.events.findLast(e => e.type === 'intervention' || e.type === 'spell-failed')
  return {
    priests, spells, effects, deity: DEITY_BY_CIV[civilization] ?? '',
    offering: religion?.offerings?.[civilization] ?? religion?.offering ?? '',
    distance: religion?.castDistance ?? 0, result: result?.text ?? '',
  }
}
