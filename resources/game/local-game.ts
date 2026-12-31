import type { Command, Session } from '@stacksjs/ts-game-engine/simulation'
import type { AIDifficulty, AIPersonality } from '@stacksjs/ts-game-engine/simulation/ai-advanced'
import { HIGH_MEADOW_START } from './high-meadow-start'
import { CAMPAIGN_BY_SLOT, sessionCampaignSlot } from './campaigns'
import { economicAI, PUBLISHED_RULES, record, restore, save, SaveError, stepAI } from '@stacksjs/ts-game-engine/simulation'
import { createFullAI, DIFFICULTY_PROFILES } from '@stacksjs/ts-game-engine/simulation/ai-advanced'
import { MAX_SAVE_BYTES } from '@stacksjs/ts-game-engine/simulation/save'
import { createMapPlaces } from '@stacksjs/ts-game-engine/command/map-places'
import { captureRestartPoint, isOpening, openingText, packRestartPoint, readRestartPoint, type RestartPoint } from '@stacksjs/ts-game-engine/persistence/restart-point'
import { isArmyPreset, isResourcePreset, type SkirmishOpening } from '@stacksjs/ts-game-engine/generation/skirmish-generator'
import { createTroops, GROUP_COUNT } from '@stacksjs/ts-game-engine/command/troops'

/** The two-player Roman rival has its own scouting and military policy. */
export const RIVAL_MILITARY = { attackAt: 8, scoutEvery: 1600, scoutParty: 3 }

type Policy = 'human' | 'observer' | 'rival' | AIDifficulty
interface Seat { policy: Policy, personality?: AIPersonality, next: number }

export interface MapBriefing { mapName: string, questText: string | null, questTip: string | null, startingTeams?: string, opening?: SkirmishOpening }
export const MAX_BRIEFING_TEXT = 32768

function restoredBriefing(session: Session, local: unknown): MapBriefing | null {
  if (!local || typeof local !== 'object' || !('briefing' in local)) return null
  const b = local.briefing
  const text = (value: unknown): value is string | null => value === null || (typeof value === 'string' && value.length <= MAX_BRIEFING_TEXT)
  if (!session.identity.content.id.startsWith('user-map:') || !b || typeof b !== 'object'
    || !('mapName' in b) || typeof b.mapName !== 'string' || !b.mapName.length || b.mapName.length > 255
    || !('questText' in b) || !text(b.questText) || !('questTip' in b) || !text(b.questTip))
    throw new SaveError('not-a-save', 'Invalid map briefing.')
  const teams = 'startingTeams' in b ? b.startingTeams : undefined
  if (teams !== undefined && (typeof teams !== 'string' || teams.length > 256)) throw new SaveError('not-a-save', 'Invalid starting teams.')
  const briefing: MapBriefing = { mapName: b.mapName, questText: b.questText, questTip: b.questTip, ...(teams ? { startingTeams: teams } : {}) }
  if ('opening' in b) {
    const o = b.opening
    if (!o || typeof o !== 'object' || !('resources' in o) || !isResourcePreset(o.resources) || !('army' in o) || !isArmyPreset(o.army))
      throw new SaveError('not-a-save', 'Invalid map opening.')
    briefing.opening = { resources: o.resources, army: o.army }
  }
  return briefing
}

function runLocalGame(session: Session, seats: Seat[], groups?: number[][], briefing: MapBriefing | null = null, restart: RestartPoint | null = null) {
  const places = createMapPlaces(session.state.map)
  const troops = createTroops(() => session, 1, groups)
  // Both AI and human orders must pass through the same recorder. The
  // session and the saved controller cursors are independent of recording.
  let recorder: ReturnType<typeof record> | null = null
  let simulation = session
  const computers = seats.flatMap((seat, i) => {
    if (seat.policy === 'human' || seat.policy === 'observer') return []
    const ai = seat.policy === 'rival'
      ? economicAI(i + 1, { military: RIVAL_MILITARY })
      : createFullAI(i + 1, { difficulty: seat.policy, personality: seat.personality })
    return [{ ai, sequence: seat }]
  })

  function advance(ticks: number): void {
    if (!Number.isInteger(ticks) || ticks < 0 || ticks > 1_000_000) throw new RangeError('Advance by a whole number of ticks.')
    if (!computers.length) return simulation.advance(ticks)
    for (let i = 0; i < ticks; i++) {
      for (const computer of computers) stepAI(simulation, computer.ai, computer.sequence)
      simulation.advance(1)
    }
  }

  function serialize(includeRestart = true): string {
    const local = { version: 1, seats, groups: troops.savedGroups(), ...(places.list().length ? { places: places.list() } : {}), ...(briefing ? { briefing } : {}) }
    const world = save(session)
    // A tick-zero save is already its own starting position.
    if (includeRestart && restart && session.state.tick > 0) {
      const text = JSON.stringify({ ...world, local: { ...local, restart } })
      if (text.length <= MAX_SAVE_BYTES) return text
    }
    return JSON.stringify({ ...world, local })
  }

  return {
    session, advance, troops, briefing, places,
    canRestart: () => !!restart,
    async rememberOpening(): Promise<void> {
      if (restart || !isOpening(session, [HIGH_MEADOW_START]) || sessionCampaignSlot(session)) return
      restart = captureRestartPoint(serialize(false))
      await packRestartPoint(restart)
    },
    async opening(signal: AbortSignal) {
      const text = await openingText(restart, signal)
      return { text, point: restart }
    },
    lineup: session.state.players.map((player, i) => ({
      player: player.id, name: player.name, civilization: player.civilization, policy: seats[i]!.policy,
    })),
    startRecording() {
      if (recorder) throw new Error('Recording has already started.')
      recorder = record(session)
      simulation = { ...session, enqueue: recorder.enqueue, advance: recorder.advance }
    },
    isRecording: () => recorder !== null,
    recording: () => recorder?.replay() ?? null,
    stopRecording() {
      const result = recorder?.replay() ?? null
      recorder = null
      simulation = session
      return result
    },
    send(type: string, fields: Record<string, unknown>): string | null {
      const command = { ...fields, tick: session.state.tick, player: 1, seq: seats[0]!.next++, type } as Command
      const rejected = simulation.enqueue(command)
      if (rejected) return rejected.reason ?? 'That order was refused.'
      // Orders take effect on the next simulation tick, even while paused.
      advance(1)
      const results = session.state.results
      let result: typeof results[number] | undefined
      for (let i = results.length - 1; i >= 0; i--) {
        const r = results[i]!
        if (r.seq === command.seq && r.player === command.player) { result = r; break }
      }
      return result?.ok ? null : result?.reason ?? 'That order was refused.'
    },
    sendAs(player: number, type: string, fields: Record<string, unknown>): string | null {
      const seat = seats[player - 1]
      if (!seat || seat.policy === 'human' || seat.policy === 'observer') return 'No computer ally at that seat.'
      const command = { ...fields, tick: session.state.tick, player, seq: seat.next++, type } as Command
      const rejected = simulation.enqueue(command)
      if (rejected) return rejected.reason ?? 'Ally could not execute that order.'
      advance(1)
      const results = session.state.results
      let result: typeof results[number] | undefined
      for (let i = results.length - 1; i >= 0; i--) {
        const r = results[i]!
        if (r.seq === command.seq && r.player === command.player) { result = r; break }
      }
      return result?.ok ? null : result?.reason ?? 'Ally could not execute that order.'
    },
    // Local controllers produce commands outside the simulation. Keep the engine
    // envelope readable by replay tools. The atomic checkpoint hashes both parts.
    save: serialize,
  }
}

export type LocalGame = ReturnType<typeof runLocalGame>

/** Seat order is the session player order, including all human players. */
function initialSeats(session: Session, players?: readonly { difficulty?: AIDifficulty, personality?: AIPersonality }[]): Seat[] {
  const rival = session.identity.content.id.startsWith('rival-')
  // Earlier checkpoints did not record skirmish difficulty. A recognized
  // campaign still identifies its original opponents. Other maps use normal.
  const campaign = CAMPAIGN_BY_SLOT.get(sessionCampaignSlot(session) ?? '')
  const seats = session.state.players.map((player, i): Seat => {
    if (player.controller !== 'computer') return { policy: player.controller, next: 0 }
    if (rival) return { policy: 'rival', next: 0 }
    const policy = players?.[i]?.difficulty ?? campaign?.opponents[i - 1]?.difficulty ?? 'normal'
    if (!isDifficulty(policy)) throw new RangeError(`Invalid difficulty for player ${i + 1}.`)
    const personality = players?.[i]?.personality
    return { policy, ...(personality && personality !== 'balanced' ? { personality } : {}), next: 1 }
  })
  for (const order of [...session.state.pending, ...session.state.results]) {
    const seat = seats[order.player - 1]
    if (seat) seat.next = Math.max(seat.next, order.seq + 1)
  }
  return seats
}

export function createLocalGame(session: Session, players?: readonly { difficulty?: AIDifficulty, personality?: AIPersonality }[], briefing?: MapBriefing): LocalGame {
  try { return runLocalGame(session, initialSeats(session, players), undefined, briefing) }
  catch (error) { session.dispose(); throw error }
}

export function isDifficulty(value: unknown): value is AIDifficulty {
  return typeof value === 'string' && Object.hasOwn(DIFFICULTY_PROFILES, value)
}

function restoredSeats(session: Session, local: unknown): Seat[] {
  const seats = initialSeats(session)
  if (local === undefined) return seats
  if (!local || typeof local !== 'object' || !('version' in local) || local.version !== 1)
    throw new SaveError('damaged', 'Unsupported local game settings version.')
  if (!('seats' in local) || !Array.isArray(local.seats) || local.seats.length !== seats.length)
    throw new SaveError('damaged', 'Saved controllers do not match the players.')
  // Results roll off after 128 commands. A saved cursor may be ahead of the
  // visible history, but must never reuse an outstanding sequence number.
  const saved: unknown[] = local.seats
  return seats.map((seat, i) => {
    const entry = saved[i]
    if (!entry || typeof entry !== 'object' || !('policy' in entry) || !('next' in entry)
      || (isDifficulty(seat.policy) ? !isDifficulty(entry.policy) : entry.policy !== seat.policy)
      || typeof entry.next !== 'number' || !Number.isSafeInteger(entry.next) || entry.next < seat.next || entry.next >= Number.MAX_SAFE_INTEGER)
      throw new SaveError('damaged', `Invalid controller settings for player ${i + 1}.`)
    const savedPersonality = 'personality' in entry && typeof entry.personality === 'string' ? entry.personality as AIPersonality : seat.personality
    return { policy: isDifficulty(entry.policy) ? entry.policy : seat.policy, next: entry.next, ...(savedPersonality ? { personality: savedPersonality } : {}) }
  })
}

/** The optional roster belongs to the local human, never the engine or replay. */
function restoredGroups(session: Session, local: unknown): number[][] | undefined {
  if (!local || typeof local !== 'object' || !('groups' in local)) return
  const groups = local.groups
  const settlers = session.state.settlers
  if (!Array.isArray(groups) || groups.length !== GROUP_COUNT || !groups.every(ids =>
    Array.isArray(ids) && ids.length <= settlers.size && new Set(ids).size === ids.length && ids.every(id => {
      const soldier = settlers.get(id)
      return soldier?.owner === 1 && !!soldier.soldier
    }))) throw new SaveError('damaged', 'Invalid saved troop groups.')
  return groups
}

/** Verify the candidate before the controller releases the live settlement. */
export async function restartLocalGame(current: LocalGame, signal: AbortSignal): Promise<LocalGame> {
  const { text, point } = await current.opening(signal)
  signal.throwIfAborted()
  const game = decodeLocalGame(text, point)
  try {
    if (!isOpening(game.session, [HIGH_MEADOW_START]) || sessionCampaignSlot(game.session)
      || game.session.identity.rules.digest !== current.session.identity.rules.digest
      || game.session.identity.content.id !== current.session.identity.content.id
      || game.session.identity.content.digest !== current.session.identity.content.digest
      || JSON.stringify(game.lineup) !== JSON.stringify(current.lineup)
      || JSON.stringify(game.briefing) !== JSON.stringify(current.briefing)
      || JSON.stringify(game.session.state.mission?.definition) !== JSON.stringify(current.session.state.mission?.definition))
      throw new Error('The starting position belongs to a different settlement.')
    signal.throwIfAborted()
    game.places.restore(current.places.list())
    return game
  }
  catch (error) { game.session.dispose(); throw error }
}

export function restoreLocalGame(text: string): LocalGame {
  return decodeLocalGame(text, null)
}

function decodeLocalGame(text: string, opening: RestartPoint | null): LocalGame {
  if (text.length > MAX_SAVE_BYTES) throw new SaveError('too-large', 'Saved game is too large.')
  let raw: { local?: unknown }
  try { raw = JSON.parse(text) }
  catch { throw new SaveError('not-a-save', 'Saved game is not readable.') }
  const savedPoint = readRestartPoint(raw.local)
  if (opening && savedPoint) throw new SaveError('damaged', 'A starting position cannot include another starting position.')
  const session = restore(raw, PUBLISHED_RULES)
  try {
    const game = runLocalGame(session, restoredSeats(session, raw.local), restoredGroups(session, raw.local), restoredBriefing(session, raw.local), opening ?? savedPoint)
    if (raw.local && typeof raw.local === 'object' && 'places' in raw.local) game.places.restore(raw.local.places)
    return game
  }
  catch (error) { session.dispose(); throw error }
}
