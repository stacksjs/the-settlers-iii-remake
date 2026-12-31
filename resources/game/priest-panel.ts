import type { PlayerView, RulesProfile } from '@stacksjs/ts-game-engine/simulation'
import type { Effect } from '@stacksjs/ts-game-engine/simulation/state'
import { DEITY_BY_CIV } from '@stacksjs/ts-game-engine/simulation/religion'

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

export type SpellElement = 'solar' | 'storm' | 'harvest' | 'shield' | 'frost' | 'curse' | 'gold' | 'vision'

const SPELL_MEDALLION_MAP: Record<string, string> = {
  // Roman spells (DAT 14)
  'magic-eye': '/images/hud-hd/spells/roman-eye.webp',
  'grassland-galore': '/images/hud-hd/spells/irrigate.webp',
  'gorgeous-growth': '/images/hud-hd/spells/green-thumb.webp',
  'festering-fear': '/images/hud-hd/spells/defeatism.webp',
  'heavenly-presents': '/images/hud-hd/spells/gifts.webp',
  'midas-touch': '/images/hud-hd/spells/gilding.webp',
  'gilding': '/images/hud-hd/spells/gilding.webp',
  'vanishing-resources': '/images/hud-hd/spells/curse-mountain.webp',
  'curse-mountain': '/images/hud-hd/spells/curse-mountain.webp',
  'conversion': '/images/hud-hd/spells/defect.webp',
  'convert-barbarians': '/images/hud-hd/spells/defect.webp',
  // Egyptian spells (DAT 24)
  'horus-heat': '/images/hud-hd/spells/horus-heat.webp',
  'siphon-swamp': '/images/hud-hd/spells/siphon-swamp.webp',
  'fish-to-meat': '/images/hud-hd/spells/fish-to-meat.webp',
  'forest-fire': '/images/hud-hd/spells/forest-fire.webp',
  'strengthen-soldiers': '/images/hud-hd/spells/strengthen-soldiers.webp',
  'banning-foes': '/images/hud-hd/spells/banning-foes.webp',
  'bowmen-to-bordermen': '/images/hud-hd/spells/bowmen-to-bordermen.webp',
  // Asian spells (DAT 34)
  'melting-snow': '/images/hud-hd/spells/melting-snow.webp',
  'stone-curse': '/images/hud-hd/spells/stone-curse.webp',
  'flood-of-fish': '/images/hud-hd/spells/flood-of-fish.webp',
  'stone-to-iron': '/images/hud-hd/spells/stone-to-iron.webp',
  'chih-yus-shield': '/images/hud-hd/spells/chih-yus-shield.webp',
  'motivate-swordsmen': '/images/hud-hd/spells/motivate-swordsmen.webp',
  'rushed-reinforcements': '/images/hud-hd/spells/rushed-reinforcements.webp',
  // Amazon spells (DAT 44)
  'disperse-fog': '/images/hud-hd/spells/amazon-eye.webp',
  'forest-favor': '/images/hud-hd/spells/summon-forest.webp',
  'freeze-foes': '/images/hud-hd/spells/freeze-foes.webp',
  'send-goods': '/images/hud-hd/spells/send-goods.webp',
  'transport-goods': '/images/hud-hd/spells/send-goods.webp',
  'gold-to-stone': '/images/hud-hd/spells/remove-gold.webp',
  'call-goods': '/images/hud-hd/spells/call-goods.webp',
  'bring-goods': '/images/hud-hd/spells/call-goods.webp',
  'destroy-arrows': '/images/hud-hd/spells/destroy-arrows.webp',
}

export function spellMedallionUrl(spellId: string, civilization = 'roman'): string {
  if (spellId === 'heavenly-presents') {
    if (civilization === 'egyptian') return '/images/hud-hd/spells/egyptian-gifts.webp'
    if (civilization === 'asian') return '/images/hud-hd/spells/asian-gifts.webp'
    if (civilization === 'amazon') return '/images/hud-hd/spells/amazon-gifts.webp'
    return '/images/hud-hd/spells/gifts.webp'
  }
  const direct = SPELL_MEDALLION_MAP[spellId]
  if (direct) return direct
  const lower = spellId.toLowerCase()
  if (/fog|eye|vision/.test(lower)) return civilization === 'amazon' ? '/images/hud-hd/spells/amazon-eye.webp' : '/images/hud-hd/spells/roman-eye.webp'
  if (/freeze|frost|snow/.test(lower)) return '/images/hud-hd/spells/freeze-foes.webp'
  if (/forest|tree|growth|green/.test(lower)) return civilization === 'amazon' ? '/images/hud-hd/spells/summon-forest.webp' : '/images/hud-hd/spells/green-thumb.webp'
  if (/gold|gild|iron|stone|gift|present/.test(lower)) return '/images/hud-hd/spells/gifts.webp'
  if (/arrow|shield|defend/.test(lower)) return '/images/hud-hd/spells/destroy-arrows.webp'
  if (/fear|curse|ban/.test(lower)) return '/images/hud-hd/spells/defeatism.webp'
  return '/images/hud-hd/spells/gifts.webp'
}

export function spellVisualFor(idOrName: string): { element: SpellElement, icon: string } {
  const lower = idOrName.toLowerCase()
  if (/fog|eye|vision|reveal|scout/.test(lower)) return { element: 'vision', icon: '👁' }
  if (/freeze|frost|ice|snow|storm|tempest/.test(lower)) return { element: 'frost', icon: '❄' }
  if (/gold|iron|stone|metal|fish|send|convert|transmut|alchemy|gift/.test(lower)) return { element: 'gold', icon: '✦' }
  if (/forest|tree|growth|grain|harvest|honey|bread|food|fertile/.test(lower)) return { element: 'harvest', icon: '🌿' }
  if (/shield|defend|armor|fort|arrow|ward/.test(lower)) return { element: 'shield', icon: '🛡' }
  if (/fear|ban|curse|pest|plague|rot|spoil|weaken|melt|meltdown/.test(lower)) return { element: 'curse', icon: '⚡' }
  if (/heal|aid|bless|strength|morale|motivate|sun|horus|light/.test(lower)) return { element: 'solar', icon: '☀' }
  return { element: 'storm', icon: '✧' }
}

/** The player sees their own priest orders and ongoing effects on visible subjects only. */
export function priestPanel(view?: PlayerView, rules?: RulesProfile, civilization = 'roman') {
  const religion = rules?.religion
  const ruleById = interventionRulesOf(rules)
  const spells = (view?.religion?.interventions ?? []).map(entry => {
    const rule = ruleById!.get(entry.id)!
    const visual = spellVisualFor(`${entry.id} ${entry.name}`)
    return { ...entry, radius: rule.radius, presence: rule.presence, limit: rule.limit ?? 0, seconds: rule.seconds ?? 0, element: visual.element, icon: visual.icon, iconUrl: spellMedallionUrl(entry.id, civilization) }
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
