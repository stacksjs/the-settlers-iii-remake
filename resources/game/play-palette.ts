import type { DoctrineId } from '@stacksjs/ts-game-engine/command/doctrines'
import { ECONOMY_DOCTRINES } from '@stacksjs/ts-game-engine/command/doctrines'

export interface PaletteItem {
  key: string
  category: string
  title: string
  subtitle: string
  run: () => void
}

export interface PaletteCatalogEntry {
  id: string
  name: string
  cost: string
}

export interface PaletteActions {
  label: (key: string, english?: string) => string
  chooseBuilding: (id: string) => void
  draftSpecialists: (role: 'pioneer' | 'geologist' | 'thief', count: number) => void
  toggleStatusOverlay: () => void
  jumpAlert: () => void
  setRallyPoint: () => void
  startPatrolTool: () => void
  toggleAutoHealWounded: () => void
  toggleAutoPromote?: () => void
  toggleAutoToolsmith?: () => void
  recallFleet?: () => void
  jumpIdleUnit?: () => void
  demolishDepletedMines: () => void
  openCodex: () => void
  applyDoctrine: (id: DoctrineId) => void
}

/** Builds and filters the Settlers III Quick-Build & Tactical Command Palette (Ctrl+K). */
export function buildCommandPaletteItems(
  catalog: readonly PaletteCatalogEntry[],
  query: string,
  actions: PaletteActions,
  limit = 12,
): PaletteItem[] {
  const q = query.trim().toLowerCase()
  const items: PaletteItem[] = []
  for (const b of catalog) {
    const name = actions.label(`building.${b.id}`, b.name)
    items.push({
      key: `b:${b.id}`,
      category: 'Build',
      title: name,
      subtitle: b.cost,
      run: () => actions.chooseBuilding(b.id),
    })
  }
  items.push(
    { key: 'sp:pioneer1', category: 'Specialist', title: 'Draft 1 Pioneer', subtitle: 'Expand territory borders', run: () => actions.draftSpecialists('pioneer', 1) },
    { key: 'sp:pioneer5', category: 'Specialist', title: 'Draft 5 Pioneers', subtitle: 'Fast border push party', run: () => actions.draftSpecialists('pioneer', 5) },
    { key: 'sp:geo1', category: 'Specialist', title: 'Draft 1 Geologist', subtitle: 'Survey mountain ore veins', run: () => actions.draftSpecialists('geologist', 1) },
    { key: 'sp:thief1', category: 'Specialist', title: 'Draft 1 Thief', subtitle: 'Scout or steal enemy goods', run: () => actions.draftSpecialists('thief', 1) },
    { key: 'act:overlay', category: 'View', title: 'Toggle Workshop Status Overlay (V)', subtitle: 'Highlight active, waiting, and stalled buildings', run: () => actions.toggleStatusOverlay() },
    { key: 'act:alert', category: 'Jump', title: 'Jump to Latest Alert (E)', subtitle: 'Center camera on the most recent map event', run: () => actions.jumpAlert() },
    { key: 'act:rally', category: 'Military', title: 'Place Barracks Rally Flag (R)', subtitle: 'New recruits assemble automatically at this flag', run: () => actions.setRallyPoint() },
    { key: 'act:patrol', category: 'Military', title: 'Start Squad Patrol Route', subtitle: 'Selected soldiers shuttle A↔B automatically', run: () => actions.startPatrolTool() },
    { key: 'act:autoheal', category: 'Military', title: 'Toggle Auto-Retreat Wounded', subtitle: 'Send injured field soldiers (<45% HP) to Healer\'s Huts', run: () => actions.toggleAutoHealWounded() },
    ...(actions.toggleAutoPromote ? [{ key: 'act:autopromote', category: 'Military', title: 'Toggle Auto-Promote Soldier Ranks', subtitle: 'Automatically spend manna on the next soldier rank promotion', run: () => actions.toggleAutoPromote!() }] : []),
    ...(actions.toggleAutoToolsmith ? [{ key: 'act:autotool', category: 'Economy', title: 'Toggle Auto-Toolsmith Guard', subtitle: 'Auto-queue missing craftable tools for stalled workplaces', run: () => actions.toggleAutoToolsmith!() }] : []),
    ...(actions.recallFleet ? [{ key: 'act:recallfleet', category: 'Military', title: 'Recall All Ships to Harbor', subtitle: 'Order all vessels at sea to return to your nearest harbor', run: () => actions.recallFleet!() }] : []),
    ...(actions.jumpIdleUnit ? [{ key: 'act:idleunit', category: 'Jump', title: 'Cycle Next Idle Unit (W)', subtitle: 'Jump to idle geologists, pioneers, thieves, priests, ships or donkeys', run: () => actions.jumpIdleUnit!() }] : []),
    { key: 'act:mines', category: 'Economy', title: 'Reclaim Depleted Mines', subtitle: 'Demolish exhausted mines to free workers & land', run: () => actions.demolishDepletedMines() },
    { key: 'act:codex', category: 'Guide', title: 'Open Settlers Codex (B)', subtitle: 'Production chains, 32 divine spells, and combat guide', run: () => actions.openCodex() },
  )
  for (const d of ECONOMY_DOCTRINES) {
    items.push({
      key: `doc:${d.id}`,
      category: 'Doctrine',
      title: `${d.name} Economy`,
      subtitle: d.tagline,
      run: () => actions.applyDoctrine(d.id),
    })
  }
  if (!q) return items.slice(0, limit)
  return items
    .filter(it => it.title.toLowerCase().includes(q) || it.subtitle.toLowerCase().includes(q) || it.category.toLowerCase().includes(q))
    .slice(0, limit)
}
