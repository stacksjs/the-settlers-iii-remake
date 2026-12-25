import type { RulesProfile } from './rules'
import type { Building, Stack } from './state'

/** A reserved pile counts even while its carrier is still approaching the source. */
export function storageProblems(rules: RulesProfile, buildings: Iterable<Building>, stacks: Iterable<Stack>): string[] {
  if (!rules.storageOrders) return []
  const limits = new Map<string, NonNullable<RulesProfile['buildings'][number]['storage']>>()
  for (let i = 0; i < rules.buildings.length; i++) {
    const rule = rules.buildings[i]!
    if (rule.storage) limits.set(rule.id, rule.storage)
  }
  const areas = new Map<number, { owner: number, capacity: number, piles: number, used: number }>()
  for (const building of buildings) {
    const limit = limits.get(building.type)
    if (limit && building.phase === 'active') areas.set(building.id, { ...limit, owner: building.owner, used: 0 })
  }
  const problems: string[] = []
  for (const stack of stacks) {
    if (stack.role !== 'storage') continue
    const area = areas.get(stack.building)
    if (!area || area.owner !== stack.owner) {
      problems.push(`storage pile ${stack.id} has no matching active building`)
      continue
    }
    if (++area.used === area.piles + 1) problems.push(`storage building ${stack.building} exceeds its pile limit`)
    if (stack.capacity !== area.capacity || stack.amount + stack.reservedIn > area.capacity)
      problems.push(`storage pile ${stack.id} has invalid capacity`)
  }
  return problems
}
