import type { MissionDefinition, Outcome } from '@stacksjs/ts-game-engine/simulation/mission'
import type { Session } from '@stacksjs/ts-game-engine/simulation/session'
import type { SkirmishConfig } from '@stacksjs/ts-game-engine/generation/skirmish-generator'
import type { CampaignMissionSpec } from './campaign-catalog'
import { CAMPAIGN_BY_SLOT, CAMPAIGN_GROUPS, CAMPAIGN_MEDIA_AVAILABLE, CAMPAIGN_MEDIA_REFERENCES, CAMPAIGN_MISSIONS } from './campaign-catalog'
import { canonical } from '@stacksjs/ts-game-engine/simulation/hash'
import { startMission, validateMission } from '@stacksjs/ts-game-engine/simulation/mission'
import { createSkirmishSession } from '@stacksjs/ts-game-engine/generation/skirmish-generator'

export type { CampaignArchetype, CampaignGroupMeta, CampaignId, CampaignMediaRefs, CampaignMissionSpec, CampaignOpponentSpec } from './campaign-catalog'
export { CAMPAIGN_BY_SLOT, CAMPAIGN_GROUPS, CAMPAIGN_MEDIA_AVAILABLE, CAMPAIGN_MEDIA_REFERENCES, CAMPAIGN_MISSIONS }

/** What the player holds when a mission begins. Goals are set beyond it, so none is met before anything is done. */
export interface CampaignStart { planks: number, tiles: number, tickRate?: number }
/** Planks the tutorial asks the player to add to what they start with. */
export const TUTORIAL_PLANKS = 12
/** A territory mission asks for this many times the land the player starts with, and at least the stated floor. */
export const TERRITORY_GROWTH = 1.5
/**
 * Minutes a defense mission must be held. Measured, not observed from the original: against a player who does
 * nothing, the computer opponent took the castle after 18 to 30 minutes in the six of these missions that were
 * played, so a shorter wait was won unopposed.
 */
export const DEFENSE_MINUTES = 35

/** What player 1 holds in a session, counted the way mission conditions count it. */
export function campaignStart(session: Session): CampaignStart {
  let planks = 0, tiles = 0
  for (const stack of session.state.stacks.values()) if (stack.owner === 1 && stack.good === 'plank') planks += stack.amount
  for (const settler of session.state.settlers.values()) if (settler.owner === 1 && settler.cargo === 'plank') planks++
  for (const owner of session.state.map.owner) if (owner === 1) tiles++
  return { planks, tiles, tickRate: session.rules.tickRate }
}

/** Compiles a CampaignMissionSpec into a declarative MissionDefinition validated by mission.ts. */
export function buildCampaignMissionDefinition(spec: CampaignMissionSpec, start: CampaignStart = { planks: 0, tiles: 0 }): MissionDefinition {
  const foes = spec.opponents.map((o, i) => ({ ...o, player: i + 2 })).filter(o => o.team !== 1)
  const defeatTrigger = {
    id: 'human-defeated',
    when: { kind: 'player-defeated' as const, player: 1 },
    then: [
      { kind: 'fail-objective' as const, objective: 'primary' },
      { kind: 'message' as const, player: 1, text: `${spec.title}: your settlement has fallen.` },
      { kind: 'defeat' as const, player: 1 },
    ],
  }

  if (spec.archetype === 'tutorial-economy') {
    const plankTarget = start.planks + TUTORIAL_PLANKS
    const timber = [
      { kind: 'buildings-at-least' as const, player: 1, building: 'woodcutter', count: 1 },
      { kind: 'buildings-at-least' as const, player: 1, building: 'sawmill', count: 1 },
    ]
    return {
      id: `campaign-${spec.slot}`,
      version: 1,
      objectives: [
        { id: 'build-wood', player: 1, text: 'Construct a woodcutter hut and sawmill to establish timber flow.' },
        { id: 'primary', player: 1, text: `Run your timber works until you hold ${plankTarget} planks.` },
      ],
      triggers: [
        {
          id: 'wood-ready',
          when: { kind: 'all', of: timber },
          then: [
            { kind: 'complete-objective', objective: 'build-wood' },
            { kind: 'message', player: 1, text: `Timber production is running. Hold ${plankTarget} planks to finish.` },
          ],
        },
        {
          id: 'tutorial-victory',
          // The starting planks alone never reach the goal, and building the works spends some of them.
          when: { kind: 'all', of: [...timber, { kind: 'goods-at-least', player: 1, good: 'plank', amount: plankTarget }] },
          then: [
            { kind: 'complete-objective', objective: 'primary' },
            { kind: 'victory', player: 1 },
          ],
        },
        defeatTrigger,
      ],
    }
  }

  if (spec.archetype === 'economy-gold') {
    const goldTarget = 8 + spec.index * 2
    return {
      id: `campaign-${spec.slot}`,
      version: 1,
      objectives: [
        { id: 'primary', player: 1, text: `Smelt and stockpile ${goldTarget} gold bars while defending the realm.` },
      ],
      triggers: [
        {
          id: 'gold-victory',
          when: { kind: 'goods-at-least', player: 1, good: 'gold', amount: goldTarget },
          then: [
            { kind: 'complete-objective', objective: 'primary' },
            { kind: 'victory', player: 1 },
            ...foes.map(f => ({ kind: 'defeat' as const, player: f.player })),
          ],
        },
        defeatTrigger,
      ],
    }
  }

  if (spec.archetype === 'territory-expansion') {
    const targetTiles = Math.max(spec.size === 'small' ? 500 : 900, Math.ceil(start.tiles * TERRITORY_GROWTH))
    return {
      id: `campaign-${spec.slot}`,
      version: 1,
      objectives: [
        { id: 'primary', player: 1, text: `Expand and hold at least ${targetTiles} tiles of territory.` },
      ],
      triggers: [
        {
          id: 'territory-victory',
          when: { kind: 'territory-at-least', player: 1, tiles: targetTiles },
          then: [
            { kind: 'complete-objective', objective: 'primary' },
            { kind: 'victory', player: 1 },
            ...foes.map(f => ({ kind: 'defeat' as const, player: f.player })),
          ],
        },
        defeatTrigger,
      ],
    }
  }

  if (spec.archetype === 'timed-defense') {
    const surviveTicks = DEFENSE_MINUTES * 60 * (start.tickRate ?? 20)
    return {
      id: `campaign-${spec.slot}`,
      version: 1,
      objectives: [
        { id: 'primary', player: 1, text: `Hold your settlement for ${DEFENSE_MINUTES} minutes or defeat every invader.` },
      ],
      triggers: [
        {
          id: 'defense-victory',
          when: {
            kind: 'any',
            of: [
              { kind: 'all', of: [{ kind: 'tick-at-least', tick: surviveTicks }, { kind: 'not', of: { kind: 'player-defeated', player: 1 } }] },
              { kind: 'all', of: foes.map(f => ({ kind: 'player-defeated' as const, player: f.player })) },
            ],
          },
          then: [
            { kind: 'complete-objective', objective: 'primary' },
            { kind: 'victory', player: 1 },
            ...foes.map(f => ({ kind: 'defeat' as const, player: f.player })),
          ],
        },
        defeatTrigger,
      ],
    }
  }

  // Elimination, island-conquest, allied-coalition, and three-gods-showdown.
  return {
    id: `campaign-${spec.slot}`,
    version: 1,
    objectives: [
      { id: 'primary', player: 1, text: `Defeat all hostile forces in ${spec.title}.` },
    ],
    triggers: [
      {
        id: 'conquest-victory',
        when: {
          kind: 'all',
          of: [
            { kind: 'not', of: { kind: 'player-defeated', player: 1 } },
            ...foes.map(f => ({ kind: 'player-defeated' as const, player: f.player })),
          ],
        },
        then: [
          { kind: 'complete-objective', objective: 'primary' },
          { kind: 'victory', player: 1 },
          ...foes.map(f => ({ kind: 'defeat' as const, player: f.player })),
        ],
      },
      defeatTrigger,
    ],
  }
}

/** Each side can crew its castle and supply the first ferry without a full iron industry. */
export const ISLAND_SUPPLIES = { iron: 2, sword: 5 } as const

// Low-stock land armies need a stonecutter and two miners at the same time.
export function campaignSupplies(spec: CampaignMissionSpec) {
  if (spec.template === 'archipelago') return ISLAND_SUPPLIES
  if (spec.resources === 'low') return { pickaxe: 3 }
  return undefined
}

/** Instantiates a playable, deterministic Session for any canonical campaign slot (optional Heroic mode upgrades rival AI to hard). */
export function createCampaignSession(slot: string, opts?: { heroic?: boolean }): { spec: CampaignMissionSpec, session: Session } {
  const spec = CAMPAIGN_BY_SLOT.get(slot)
  if (!spec) throw new Error(`Unknown campaign mission slot: ${slot}`)
  const heroic = Boolean(opts?.heroic)
  const skirmishConfig: SkirmishConfig = {
    seed: spec.seed,
    template: spec.template,
    size: spec.size,
    resources: heroic && spec.resources === 'high' ? 'medium' : spec.resources,
    // Gold starts need room for both mines and separate deliveries of fish and bread.
    // The campaign replaces the skirmish victory triggers below.
    victory: spec.archetype === 'economy-gold' ? 'economic-gold' : 'elimination',
    players: [
      { name: 'Player', civilization: spec.civilization, controller: 'human', team: 1 },
      ...spec.opponents.map(o => ({
        name: o.name,
        civilization: o.civilization,
        controller: 'computer' as const,
        team: o.team,
        difficulty: heroic && o.team !== 1 ? 'hard' : o.difficulty,
      })),
    ],
  }
  const session = createSkirmishSession(skirmishConfig, campaignSupplies(spec))
  // Attach the campaign's tailored declarative mission definition (replacing the generic skirmish one).
  const missionDef = buildCampaignMissionDefinition(spec, campaignStart(session))
  const validated = validateMission(missionDef, {
    players: session.state.players.length,
    width: session.state.map.width,
    height: session.state.map.height,
    goods: session.rules.goods,
    buildings: session.rules.buildings.map(b => b.id),
  })
  session.state.mission = startMission(validated, session.state.players.length)
  session.identity.content = { id: `campaign:${spec.slot}`, digest: `seed:${spec.seed}` }
  return { spec, session }
}

// Old campaign saves share the editor's generated content ID. Check their immutable
// setup once per session. The live land and stock totals no longer give the starting goals.
const legacyCampaigns = new WeakMap<Session, string | null>()

export function sessionCampaignSlot(session: Session | null): string | null {
  const definition = session?.state.mission?.definition
  if (!session || !definition?.id.startsWith('campaign-')) return null
  const spec = CAMPAIGN_BY_SLOT.get(definition.id.slice('campaign-'.length))
  if (!spec) return null
  const { id, digest } = session.identity.content
  if (id === `campaign:${spec.slot}` && (digest === `seed:${spec.seed}` || digest.startsWith('original-1998:'))) return spec.slot
  if (id !== 'generated' || digest !== 'unverified') return null
  const cached = legacyCampaigns.get(session)
  if (cached !== undefined) return cached

  const { session: initial } = createCampaignSession(spec.slot)
  const { players, map } = session.state
  const matches = map.width === initial.state.map.width && map.height === initial.state.map.height
    && session.identity.rules.id === initial.identity.rules.id
    && players.length === initial.state.players.length
    && initial.state.players.every((p, i) => p.name === players[i]!.name && p.civilization === players[i]!.civilization && p.controller === players[i]!.controller)
    && canonical(definition) === canonical(initial.state.mission!.definition)
  initial.dispose()
  const slot = matches ? spec.slot : null
  legacyCampaigns.set(session, slot)
  return slot
}

export interface CampaignProgressSnapshot {
  version: 1
  completed: string[]
  attempted: string[]
  lastOutcomes: Record<string, Outcome>
  heroicCompleted?: string[]
}

export class CampaignProgress {
  readonly completed = new Set<string>()
  readonly attempted = new Set<string>()
  readonly heroicCompleted = new Set<string>()
  readonly lastOutcomes: Record<string, Outcome> = {}

  isUnlocked(slot: string): boolean {
    const spec = CAMPAIGN_BY_SLOT.get(slot)
    if (!spec) return false
    return spec.unlocksAfter.every(req => this.completed.has(req) && this.isUnlocked(req))
  }

  /** A valid checkpoint can always be retried, even if local progress was cleared. */
  launch(slot: string, current: Session | null = null, opts?: { heroic?: boolean }): ReturnType<typeof createCampaignSession> {
    const spec = CAMPAIGN_BY_SLOT.get(slot)
    if (!spec) throw new Error('Unknown campaign mission.')
    if (!this.isUnlocked(slot) && sessionCampaignSlot(current) !== slot) {
      const required = spec.unlocksAfter.map(req => CAMPAIGN_BY_SLOT.get(req)!.title)
      throw new Error(`Complete ${required.join(' and ')} to unlock ${spec.title}.`)
    }
    return createCampaignSession(slot, opts)
  }

  nextSlot(slot: string): string | null {
    const current = CAMPAIGN_BY_SLOT.get(slot)
    if (!current || this.lastOutcomes[slot] !== 'won') return null
    const next = CAMPAIGN_MISSIONS.find(m => m.campaign === current.campaign && m.index === current.index + 1)
    return next && this.isUnlocked(next.slot) ? next.slot : null
  }

  recordOutcome(slot: string, outcome: Outcome, opts?: { heroic?: boolean }): void {
    if (!CAMPAIGN_BY_SLOT.has(slot)) throw new Error(`Unknown campaign slot: ${slot}`)
    this.attempted.add(slot)
    this.lastOutcomes[slot] = outcome
    if (outcome === 'won') {
      this.completed.add(slot)
      if (opts?.heroic) this.heroicCompleted.add(slot)
    }
  }

  unlockedSlots(): string[] {
    return CAMPAIGN_MISSIONS.filter(m => this.isUnlocked(m.slot)).map(m => m.slot)
  }

  snapshot(): CampaignProgressSnapshot {
    const base: CampaignProgressSnapshot = {
      version: 1,
      completed: [...this.completed].sort(),
      attempted: [...this.attempted].sort(),
      lastOutcomes: { ...this.lastOutcomes },
    }
    if (this.heroicCompleted.size > 0) base.heroicCompleted = [...this.heroicCompleted].sort()
    return base
  }

  static restore(raw: unknown): CampaignProgress {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new Error('Invalid campaign progress snapshot')
    const data = raw as Record<string, unknown>
    if (data.version !== 1 || !Array.isArray(data.completed) || !Array.isArray(data.attempted) || !data.lastOutcomes || typeof data.lastOutcomes !== 'object') {
      throw new Error('Malformed campaign progress fields')
    }
    const progress = new CampaignProgress()
    for (const slot of data.completed) {
      if (typeof slot !== 'string' || !CAMPAIGN_BY_SLOT.has(slot)) throw new Error(`Unknown completed slot: ${String(slot)}`)
      progress.completed.add(slot)
    }
    for (const slot of data.attempted) {
      if (typeof slot !== 'string' || !CAMPAIGN_BY_SLOT.has(slot)) throw new Error(`Unknown attempted slot: ${String(slot)}`)
      progress.attempted.add(slot)
    }
    if (Array.isArray(data.heroicCompleted)) {
      for (const slot of data.heroicCompleted) {
        if (typeof slot === 'string' && CAMPAIGN_BY_SLOT.has(slot)) progress.heroicCompleted.add(slot)
      }
    }
    for (const [slot, outcome] of Object.entries(data.lastOutcomes as Record<string, unknown>)) {
      if (!CAMPAIGN_BY_SLOT.has(slot)) throw new Error(`Unknown outcome slot: ${slot}`)
      if (outcome !== 'playing' && outcome !== 'won' && outcome !== 'lost') throw new Error(`Invalid outcome for ${slot}`)
      progress.lastOutcomes[slot] = outcome
    }
    return progress
  }
}

export interface InventoryValidationResult {
  /** Slots, unlocks and media all hold. */
  valid: boolean
  /** Slots and unlocks hold, whatever the state of the media. */
  structureValid: boolean
  errors: string[]
  /** Media the missions name that the manifest does not hold. */
  missingMedia: string[]
  missionCount: number
}

/** Validates a campaign catalog against expected canonical slots, acyclic unlocks, and the media that exist. */
export function validateCampaignInventory(
  missions: readonly CampaignMissionSpec[] = CAMPAIGN_MISSIONS,
  mediaManifest: ReadonlySet<string> = CAMPAIGN_MEDIA_AVAILABLE,
): InventoryValidationResult {
  const errors: string[] = [], missingMedia: string[] = []
  const bySlot = new Map<string, CampaignMissionSpec>()
  for (const m of missions) {
    if (bySlot.has(m.slot)) errors.push(`Duplicate mission slot: ${m.slot}`)
    bySlot.set(m.slot, m)
  }
  const structural = (): number => errors.length
  const absent = (slot: string, what: string, key: string): void => { missingMedia.push(key); errors.push(`Unresolved ${what} for ${slot}: ${key}`) }
  // Check expected canonical slots from CAMPAIGN_GROUPS.
  for (const group of CAMPAIGN_GROUPS) {
    if (group.id === 'tutorial') {
      if (!bySlot.has('tutorial')) errors.push('Missing canonical slot: tutorial')
      continue
    }
    for (let i = 1; i <= group.count; i++) {
      const expected = `${group.id}-${String(i).padStart(2, '0')}`
      if (!bySlot.has(expected)) errors.push(`Missing canonical slot: ${expected}`)
    }
  }
  // Verify unlock DAG is acyclic and references existing slots.
  const state = new Map<string, 'visiting' | 'done'>()
  const visit = (slot: string): void => {
    if (state.get(slot) === 'done') return
    if (state.get(slot) === 'visiting') { errors.push(`Cyclic unlock dependency at ${slot}`); return }
    state.set(slot, 'visiting')
    const spec = bySlot.get(slot)
    if (spec) {
      for (const req of spec.unlocksAfter) {
        if (!bySlot.has(req)) errors.push(`Mission ${slot} references unknown prerequisite ${req}`)
        else visit(req)
      }
    }
    state.set(slot, 'done')
  }
  for (const slot of bySlot.keys()) visit(slot)
  const structureValid = structural() === 0
  for (const m of missions) {
    if (!mediaManifest.has(m.media.briefing)) absent(m.slot, 'briefing media', m.media.briefing)
    if (m.media.introCinematic && !mediaManifest.has(m.media.introCinematic)) absent(m.slot, 'intro cinematic', m.media.introCinematic)
    if (m.media.victoryCinematic && !mediaManifest.has(m.media.victoryCinematic)) absent(m.slot, 'victory cinematic', m.media.victoryCinematic)
  }
  return { valid: errors.length === 0, structureValid, errors, missingMedia, missionCount: missions.length }
}
