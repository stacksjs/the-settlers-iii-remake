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
  if (!view.siege?.length) return { siege: [], siegeTargets: [] }
  const engines: NonNullable<PlayerView['siege']> = []
  for (let i = 0; i < view.siege.length; i++) {
    const e = view.siege[i]!
    if (e.owner === view.player) engines.push(e)
  }
  if (!engines.length) return { siege: [], siegeTargets: [] }
  const targets = siegeTargets(view, rules)
  const targetById = new Map(targets.map(t => [t.id, t]))
  const ammoStock = new Map<string, number>()
  const stockFor = (good: string): number => {
    let total = ammoStock.get(good)
    if (total === undefined) {
      total = 0
      for (let i = 0; i < view.stacks.length; i++) {
        const s = view.stacks[i]!
        if (s.owner === view.player && s.good === good && s.role !== 'input' && s.role !== 'construction') total += s.available ?? 0
      }
      ammoStock.set(good, total)
    }
    return total
  }
  const siege = engines.map(e => {
    const rule = rules.buildings.find(b => b.siege?.kind === e.kind)!.siege!
    const stock = stockFor(rule.ammoGood)
    const target = e.attack ? targetById.get(e.attack) : undefined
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
