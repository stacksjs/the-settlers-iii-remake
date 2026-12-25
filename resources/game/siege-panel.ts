import type { PlayerView, Point, RulesProfile } from './engine'
import { hostile } from './engine/diplomacy'
import { distance } from './engine/geometry'
import { structuralHealth } from './engine/siege'

/** Targeting and health are derived from the live player view. Remembered structures are never actionable. */
export function siegeTargets(view: PlayerView, rules: RulesProfile) {
  return view.buildings.flatMap(b => {
    if (!hostile(view, view.player, b.owner)) return []
    const rule = rules.buildings.find(r => r.id === b.type)!
    const max = structuralHealth(rule)
    return [{ id: b.id, x: b.x, y: b.y, type: b.type, name: rule.name, health: b.health ?? max, max, military: !!rule.military }]
  })
}

export function siegeTargetAt(view: PlayerView, rules: RulesProfile, cursor: Point) {
  return siegeTargets(view, rules).find(b => {
    const rule = rules.buildings.find(r => r.id === b.type)!
    return (cursor.x === b.x && cursor.y === b.y) || rule.footprint.some(([dx, dy]) => cursor.x === b.x + dx && cursor.y === b.y + dy)
  })
}

export function siegePanel(view: PlayerView, rules: RulesProfile) {
  const engines = (view.siege ?? []).filter(e => e.owner === view.player)
  const targets = engines.length ? siegeTargets(view, rules) : []
  const siege = engines.map(e => {
    const rule = rules.buildings.find(b => b.siege?.kind === e.kind)!.siege!
    const stock = view.stacks.reduce((sum, s) => sum + (s.owner === view.player && s.good === rule.ammoGood && s.role !== 'input' && s.role !== 'construction' ? s.available ?? 0 : 0), 0)
    const target = targets.find(t => t.id === e.attack)
    const [min, max] = rule.range
    const range = target ? distance(e, target) : 0
    const moving = e.next >= 0 || (e.order ?? -1) >= 0
    const status = e.resupply ? 'resupply' : moving ? 'moving' : !e.ammo ? 'empty'
      : !e.attack ? 'ready' : !target ? 'unseen' : range < min || range > max ? 'approach' : 'firing'
    return {
      id: e.id, kind: e.kind, x: e.x, y: e.y, status, ammo: e.ammo, stock, ammoGood: rule.ammoGood,
      maxAmmo: rule.maxAmmo, health: e.health, maxHealth: rule.health, min, max, target,
      seconds: Math.ceil((e.cooldown ?? 0) / rules.tickRate),
      busy: !!e.attack || !!e.resupply || (e.order ?? -1) >= 0,
    }
  })
  return { siege, siegeTargets: targets }
}

export function siegeFocus(view: PlayerView, rules: RulesProfile, id: number, attack: boolean): Point | null {
  const engine = view.siege?.find(e => e.owner === view.player && e.id === id)
  if (!engine) return null
  if (!attack) return { x: engine.x, y: engine.y }
  const targets = siegeTargets(view, rules)
  targets.sort((a, b) => Number(b.military) - Number(a.military) || distance(a, engine) - distance(b, engine) || a.id - b.id)
  const target = targets.find(b => b.id === engine.attack) ?? targets[0]
  return target ? { x: target.x, y: target.y } : null
}
