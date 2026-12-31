import { expect, test } from 'bun:test'
import { snapshot } from '../../resources/game/controller'
import { audit, PUBLISHED_RULES, restore, save } from '@stacksjs/ts-game-engine/simulation'
import { anchors, conserved, order, place, session, until } from '../fixtures/engine'

test('the inspector separates tool collection, commuting, site crews, deliveries and actual construction', () => {
  const s = session({ goods: { stone: 10, plank: 8, hammer: 2, axe: 1 }, settlers: { carrier: 12 } })
  try {
    const id = place(s, 'woodcutter', anchors.west), b = s.state.buildings.get(id)!
    const inspect = () => snapshot(s, id, '', 0).selected!
    const before = s.checksum()
    const initial = inspect()
    expect(initial.status).toBe('Materials in transit')
    expect(initial.crew).toEqual([])
    expect(initial.supplies).toHaveLength(2)
    for (const row of initial.supplies)
      expect(row).toMatchObject({ required: 2, used: 0, here: 0, collecting: 1, carrying: 1, missing: 0 })
    expect(s.checksum()).toBe(before)
    order(s, 'suspend', { building: id, suspended: true })
    expect(inspect().status).toBe('Work paused')
    for (const row of inspect().supplies)
      expect(row).toMatchObject({ collecting: 0, carrying: 1, missing: 1 })
    expect(snapshot(s, id, '', 0).needs).toHaveLength(0)
    order(s, 'suspend', { building: id, suspended: false })
    until(s, () => b.workers.length > 0, 600)
    const staffed = inspect()
    expect(staffed.crew.some(person => person.profession === 'builder')).toBe(true)
    until(s, () => b.workRemaining === 3, 600)
    expect(inspect().progress).toBe(0.25)
    expect(inspect().supplies.reduce((sum, row) => sum + row.used, 0)).toBe(1)
    const copy = restore(JSON.parse(JSON.stringify(save(s))), PUBLISHED_RULES)
    try { expect(snapshot(copy, id, '', 0).selected).toEqual(inspect()) }
    finally { copy.dispose() }
    until(s, () => b.phase === 'active' && !!b.worker, 600)
    expect(inspect().crew).toEqual([])
    expect(inspect().worker).toContain('woodcutter #')
    expect(inspect().status).toBe('Collecting an axe')
    expect(snapshot(s, id, '', 0, null, false, true, 0, 1, 'fr').selected?.status).toBe('Récupère un outil · hache')
    until(s, () => s.state.settlers.get(b.worker)?.program?.kind === 'commute', 100)
    expect(inspect().status).toBe('Worker on the way')
    expect(snapshot(s, id, '', 0, null, false, true, 0, 1, 'de').selected?.status).toBe('Arbeitskraft unterwegs')
    expect(conserved(s)).toBe(true)
    expect(audit(s.context)).toEqual([])
  }
  finally { s.dispose() }
})

test('missing stock and a zero worker limit are actionable even when the simulation has not reported a shortage', () => {
  const s = session({ goods: { stone: 5, hammer: 1 }, settlers: { carrier: 8 } })
  try {
    order(s, 'settings', { settings: { builderLimit: 0 } })
    const id = place(s, 'woodcutter', anchors.west)
    const empty = snapshot(s, id, '', 0)
    expect(empty.selected?.supplies.find(r => r.good === 'plank')).toMatchObject({ required: 2, missing: 2, free: 0 })
    expect(empty.needs.some(n => n.id === id)).toBe(true)
    until(s, () => [...s.state.stacks.values()].some(st => st.building === id && st.amount > 0), 500)
    expect(snapshot(s, id, '', 0).selected?.status).toBe('Builder limit is zero')
    order(s, 'settings', { settings: { builderLimit: 1 } })
    until(s, () => s.state.buildings.get(id)!.workRemaining === 2, 700)
    expect(snapshot(s, id, '', 0).selected?.status).toBe('Waiting for materials')
    expect(snapshot(s, id, '', 0).selected?.supplies.find(row => row.good === 'stone')?.used).toBe(2)
    expect(conserved(s)).toBe(true)
  }
  finally { s.dispose() }
})

test('restoring a disabled share routes an available log to the sawmill and clears the alert', () => {
  const s = session({ goods: { stone: 10, plank: 8, hammer: 2, saw: 1, log: 2 }, settlers: { carrier: 12 } })
  try {
    const share = (sawmill: number) => order(s, 'settings', { settings: { distribution: { log: { sawmill } } } })
    share(0)
    const id = place(s, 'sawmill', anchors.west), b = s.state.buildings.get(id)!
    const inspect = () => snapshot(s, id, '', 0)
    until(s, () => b.phase === 'active' && b.shortage === 'inputs', 1200)
    expect(inspect().selected?.supplies).toMatchObject([{ good: 'log', free: 2, missing: 1, share: 0 }])
    expect(snapshot(s, null, '', 0).needs).toMatchObject([{ id, status: 'Deliveries off for log', goods: ['log'] }])
    const before = s.checksum()
    expect(snapshot(s, id, '', 0, null, false, true, 0, 1, 'de').needs).toMatchObject([{ id, status: 'Lieferung gesperrt · Stamm', goods: ['log'] }])
    expect(snapshot(s, id, '', 0, null, false, true, 0, 1, 'fr').selected?.status).toBe('Livraisons désactivées · tronc')
    expect(s.checksum()).toBe(before)
    share(1)
    until(s, () => b.cycle > 0, 500)
    expect(inspect().needs).toHaveLength(0)
    expect(inspect().selected?.progress).toBeGreaterThan(0)
    until(s, () => [...s.state.stacks.values()].some(p => p.building === id && p.good === 'plank' && p.amount > 0), 200)
    expect(conserved(s)).toBe(true)
    expect(audit(s.context)).toEqual([])
  }
  finally { s.dispose() }
})

test('a temple reports disabled offerings and the actual cooldown while barracks track recruits still collecting weapons', () => {
  const s = session({ goods: { stone: 30, plank: 30, hammer: 3, wine: 2, sword: 1 }, settlers: { carrier: 26 } })
  try {
    const share = (value: number) => order(s, 'settings', { settings: { distribution: { wine: { 'small-temple': value } } } })
    share(0)
    const shrine = place(s, 'small-temple', anchors.west)
    const barracks = place(s, 'barracks', anchors.south)
    const panel = (id: number) => snapshot(s, id, '', 0).selected!
    until(s, () => s.state.buildings.get(shrine)!.phase === 'active' && [...s.state.stacks.values()].some(p => p.building === barracks && p.good === 'sword' && p.amount > 0), 2000)
    expect(panel(shrine).status).toBe('Deliveries off for wine')
    expect(snapshot(s, null, '', 0).needs.map(n => n.id)).toContain(shrine)
    share(1)
    until(s, () => s.state.players[0]!.religion?.manna === 1, 600)
    expect(panel(shrine).temple).toMatchObject({ kind: 'small', seconds: 30 })
    expect(snapshot(s, shrine, '', 0).needs.map(n => n.id)).not.toContain(shrine)
    order(s, 'recruit', { profession: 'swordsman', count: 1 })
    until(s, () => [...s.state.jobs.values()].some(job => job.kind === 'equip' && job.building === barracks), 150)
    expect(panel(barracks).enlisting).toEqual(['swordsman'])
    until(s, () => s.view(1).professions.swordsman === 1, 500)
    expect(panel(barracks).enlisting).toEqual([])
    expect(audit(s.context)).toEqual([])
  }
  finally { s.dispose() }
})
