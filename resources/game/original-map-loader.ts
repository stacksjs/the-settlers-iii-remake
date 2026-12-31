import type { Session } from '@stacksjs/ts-game-engine/simulation'
import type { AIDifficulty } from '@stacksjs/ts-game-engine/simulation/ai-advanced'
import { RACES } from '@stacksjs/ts-game-engine/simulation/faction-names'
import type { Action, Condition, MissionDefinition, Objective } from '@stacksjs/ts-game-engine/simulation/mission'
import { diplomacyKey } from '@stacksjs/ts-game-engine/simulation/diplomacy'
import { TRAINING_MAP, trainingMission } from './demo-training'
import { MISSION_LIMITS, startMission, validateMission } from '@stacksjs/ts-game-engine/simulation/mission'
import { updateVisibility } from '@stacksjs/ts-game-engine/simulation/territory'
import { createSession, worldFromOriginal } from '@stacksjs/ts-game-engine/simulation/runtime'
import { GOLD_ENGINEERING } from '@stacksjs/ts-game-engine/simulation/current-profiles'
import { goodName } from './good-icons'
import { sha256 } from '@stacksjs/ts-game-engine/simulation/hash'
import { DEFAULT_PLAYER_SLOTS, playerRGB } from '@stacksjs/ts-game-engine/rendering/player-colors'
import { FREE_CHOICE, originalBuilding, originalGood } from '@stacksjs/ts-game-engine/simulation/original'
import { isDifficulty, MAX_BRIEFING_TEXT, type MapBriefing } from './local-game'
import { isArmyPreset, isResourcePreset, startingSettlement, type SkirmishOpening } from '@stacksjs/ts-game-engine/generation/skirmish-generator'
import { decodeOriginalMap, REFERENCE_NAMES, type OriginalMap } from '../../scripts/lib/s3-map'

export class StartingSpaceError extends Error {
  constructor() { super('There is not enough room for every player to receive this start. Choose fewer resources or workers only, or try a larger map.') }
}

interface MapSeat {
  player: number
  name: string
  open: boolean
  civilization: string
  difficulty?: AIDifficulty
}

export interface OriginalMapReview extends MapBriefing {
  training: boolean
  mapDigest: string
  previewUrl?: string | null
  version: string
  playerCount: number
  civilization: string
  size: number
  vessels: number
  mode: 'objectives' | 'elimination' | 'sandbox'
  seats: (MapSeat & { ally: boolean })[]
  teamOptions: { index: number, name: string }[]
  goals: string[]
  warnings: string[]
  diagnostics: Record<string, number>
}

const PREVIEW_TERRAIN_RGB: Record<string, readonly [number, number, number]> = {
  grass: [86, 134, 62],
  water: [42, 86, 146],
  river: [56, 108, 168],
  mountain: [122, 114, 104],
  desert: [198, 172, 114],
  sand: [212, 192, 142],
  moor: [94, 82, 58],
  swamp: [62, 84, 60],
  snow: [226, 232, 240],
}

/** Render a crisp downsampled terrain + elevation + player-start preview PNG data URL for any decoded S3 map. */
export function renderOriginalMapPreview(
  map: { width: number, height: number, terrain: Uint8Array, elevation: Uint8Array },
  starts: readonly { x: number, y: number }[],
): string | null {
  if (typeof document === 'undefined' || !map.width || !map.height) return null
  const outW = 192
  const outH = 128
  const canvas = document.createElement('canvas')
  canvas.width = outW
  canvas.height = outH
  const ctx = canvas.getContext('2d')
  if (!ctx) return null
  const img = ctx.createImageData(outW, outH)
  const data = img.data
  const terrains = GOLD_ENGINEERING.terrain
  const { width, height, terrain, elevation } = map
  const halfH = Math.ceil(height / 2)
  const shearedW = width + halfH

  // Fill background with deep Settlers slate-obsidian
  for (let i = 0; i < data.length; i += 4) {
    data[i] = 15; data[i + 1] = 12; data[i + 2] = 9; data[i + 3] = 255
  }
  for (let py = 0; py < outH; py++) {
    const ty = Math.min(height - 1, Math.floor((py / outH) * height))
    const row = ty * width
    const prevRow = Math.max(0, ty - 1) * width
    const shift = Math.floor(ty / 2)
    for (let px = 0; px < outW; px++) {
      const sx = Math.floor((px / outW) * shearedW)
      const tx = sx + shift - halfH
      if (tx < 0 || tx >= width) continue
      const idx = row + tx
      const tRule = terrains[terrain[idx]!]
      const id = tRule?.id ?? 'grass'
      let rgb = PREVIEW_TERRAIN_RGB[id]
      if (!rgb && tRule?.landscape) {
        const hex = tRule.landscape.color
        rgb = [Number.parseInt(hex.slice(1, 3), 16), Number.parseInt(hex.slice(3, 5), 16), Number.parseInt(hex.slice(5, 7), 16)]
      }
      rgb ??= tRule?.water ? PREVIEW_TERRAIN_RGB.water! : PREVIEW_TERRAIN_RGB.grass!
      const shade = tRule?.water ? 1 : Math.max(0.68, Math.min(1.24, 1 + (elevation[prevRow + tx]! - elevation[idx]!) * 0.045))
      const p = (py * outW + px) * 4
      data[p] = Math.min(255, Math.round(rgb[0] * shade))
      data[p + 1] = Math.min(255, Math.round(rgb[1] * shade))
      data[p + 2] = Math.min(255, Math.round(rgb[2] * shade))
      data[p + 3] = 255
    }
  }
  ctx.putImageData(img, 0, 0)
  // Draw player starting castle markers
  for (let i = 0; i < starts.length; i++) {
    const s = starts[i]!
    const sx = s.x - Math.floor(s.y / 2) + halfH
    const cx = (sx / shearedW) * outW
    const cy = (s.y / height) * outH
    const [r, g, b] = playerRGB(DEFAULT_PLAYER_SLOTS, i + 1)
    ctx.fillStyle = '#120d09'
    ctx.beginPath(); ctx.arc(cx, cy, 4.6, 0, Math.PI * 2); ctx.fill()
    ctx.fillStyle = `rgb(${r}, ${g}, ${b})`
    ctx.beginPath(); ctx.arc(cx, cy, 3.1, 0, Math.PI * 2); ctx.fill()
    ctx.strokeStyle = '#fff5d6'
    ctx.lineWidth = 1
    ctx.stroke()
  }
  const url = canvas.toDataURL('image/png')
  canvas.width = 0; canvas.height = 0
  return url
}

export interface LoadedOriginalMap extends OriginalMapReview {
  session: Session
  briefing: MapBriefing
}

/** The supplied four-seat map has one pair per player. The first byte
 * groups starts exactly as all four layout names describe. Keep the second
 * byte opaque and never use it to assign control of a seat. */
export function originalTeamLayouts(decoded: OriginalMap) {
  const count = decoded.players.length
  return decoded.teams.flatMap(({ name, tail }, i) => {
    if (tail.length !== count * 2) return []
    const teams = decoded.players.map((_, seat) => tail[seat * 2]!)
    if (teams.some(team => team >= count)) return []
    const sides = [...new Set(teams)].map(team => teams.flatMap((t, seat) => t === team ? [`P${seat + 1}`] : []).join(' + '))
    const title = name.trim() || `Layout ${i + 1}`
    return [{ name: title, teams, summary: `${title} · ${sides.join(' vs ')}` }]
  })
}

/** Imported maps allow up to twenty seats. Keep the mission bounded even
 * when nineteen players share one side. Resolve losses before any wins. */
function teamConquest(id: string, teams: number[]) {
  const sides = [...new Set(teams)].map(team => ({
    team, seats: teams.flatMap((t, i) => t === team ? [i + 1] : []),
  }))
  const objectives: Objective[] = sides.slice(1).map(({ team, seats }) => ({
    id: `defeat-team-${team}`, player: 1,
    text: seats.length === 1 ? `Defeat rival player ${seats[0]}` : `Defeat team ${seats.map(p => 'P' + p).join(' + ')}`,
  }))
  const triggers: MissionDefinition['triggers'] = []
  function add(trigger: string, when: Condition, actions: Action[]) {
    const limit = MISSION_LIMITS.actions
    triggers.push({ id: trigger, when, then: actions.slice(0, limit) })
    if (actions.length > limit) triggers.push({ id: trigger + '-rest', when: { kind: 'trigger-fired', trigger }, then: actions.slice(limit) })
  }
  const fallen = (team: number): Condition => ({ kind: 'trigger-fired', trigger: `fallen-${team}` })
  for (const { team, seats } of sides) {
    const when: Condition = { kind: 'all', of: seats.map(player => ({ kind: 'player-defeated', player })) }
    const actions: Action[] = seats.map(player => ({ kind: 'defeat', player }))
    if (team === teams[0]) {
      for (const o of objectives) actions.push({ kind: 'fail-objective', objective: o.id })
    }
    else actions.push({ kind: 'complete-objective', objective: `defeat-team-${team}` })
    add(`fallen-${team}`, when, actions)
  }
  for (const { team, seats } of sides) {
    const rivals = sides.filter(s => s.team !== team)
    const when: Condition = { kind: 'all', of: [{ kind: 'not', of: fallen(team) }, ...rivals.map(s => fallen(s.team))] }
    add(`winner-${team}`, when, seats.map(player => ({ kind: 'victory', player })))
  }
  const mission: MissionDefinition = { id, version: 1, objectives, triggers }
  return { mission, mode: 'elimination' as const, warnings: ['A team falls when its last active tower or castle is lost. Changing alliances does not change the starting teams.'] }
}

function buildVictoryMission(id: string, decoded: OriginalMap, teams: number[]) {
  const playerCount = teams.length
  const friends = teams.flatMap((team, i) => team === teams[0] ? [i + 1] : [])
  const v = decoded.victory
  const custom = !!v && Object.values(v).some(block => block.enabled)
  const sides = new Set(teams).size
  if (!custom && sides > 1) return teamConquest(id, teams)
  const objectives: Objective[] = []
  const triggers: MissionDefinition['triggers'] = []
  const warnings: string[] = []
  const unsupported: string[] = []
  const add = (id: string, text: string, when: Condition): void => {
    objectives.push({ id, player: 1, text })
    triggers.push({ id: `obj-${id}`, when, then: [{ kind: 'complete-objective', objective: id }] })
  }
  function block(enabled: boolean, name: string, read: () => void): void {
    if (!enabled) return
    const before = objectives.length + unsupported.length
    read()
    if (objectives.length + unsupported.length === before) unsupported.push(`No usable ${name} targets.`)
  }
  if (playerCount > 1) triggers.push({ id: 'defeat', when: { kind: 'player-defeated', player: 1 }, then: [{ kind: 'defeat', player: 1 }] })
  if (v && custom) {
    block(v.killPlayers.enabled, 'defeat', () => {
      v.killPlayers.players.forEach((target, i) => {
        if (!target) return
        const player = i + 1
        if (player === 1 || player > playerCount) unsupported.push(`Invalid opponent ${player}.`)
        else if (friends.includes(player)) unsupported.push(`Player ${player} is a starting ally and a defeat target. This layout only supports sandbox play.`)
        else add(`defeat-p${player}`, `Defeat player ${player}`, { kind: 'player-defeated', player })
      })
    })
    block(v.destroyBuildings.enabled, 'building', () => {
      v.destroyBuildings.targets.forEach((target, i) => {
        if (target.player === 255 || target.building === 0) return
        const player = target.player + 1
        const type = originalBuilding(REFERENCE_NAMES.buildings[target.building] ?? '', true)
        const rule = GOLD_ENGINEERING.buildings.find(b => b.id === type)
        if (!rule || player > playerCount) unsupported.push(`Unknown building target ${target.building} for player ${player}.`)
        else if (player !== 1 && friends.includes(player)) unsupported.push(`Player ${player} is a starting ally and a building target. This layout only supports sandbox play.`)
        else add(`destroy-${i + 1}`, `Leave player ${player} with no active ${rule.name.toLowerCase()} buildings`,
          { kind: 'not', of: { kind: 'buildings-at-least', player, building: rule.id, count: 1 } })
      })
    })
    block(v.conquerPositions.enabled, 'territory', () => {
      v.conquerPositions.positions.forEach(({ enabled, x, y }, i) => {
        if (!enabled) return
        if (x >= decoded.area.size || y >= decoded.area.size) unsupported.push(`Tile (${x}, ${y}) falls outside the map.`)
        else add(`claim-${i + 1}`, `Claim territory at (${x}, ${y})`, { kind: 'tile-owned', player: 1, x, y })
      })
    })
    block(v.produceGoods.enabled, 'goods', () => {
      warnings.push('Production goals count goods made here, even after use. Starting supplies and imports do not count.')
      v.produceGoods.goals.forEach((goal, i) => {
        if (!goal.amount) return
        const good = originalGood(REFERENCE_NAMES.stacks[goal.good] ?? '', true)
        if (!good || !GOLD_ENGINEERING.goods.includes(good)) unsupported.push(`Unknown goods target ${goal.good}.`)
        else add(`produce-${i + 1}`, `Produce ${goodName(good)} × ${goal.amount}`, { kind: 'goods-produced', player: 1, good, amount: goal.amount })
      })
    })
    block(v.survive.enabled, 'survival', () => {
      warnings.push('Survival times are interpreted as minutes of game time.')
      v.survive.durations.forEach((minutes, i) => {
        if (!minutes) return
        const player = i + 1
        if (player > playerCount) { unsupported.push(`Missing protected player ${player}.`); return }
        const objective = `survive-${player}`
        const deadline: Condition = { kind: 'tick-at-least', tick: minutes * 60 * GOLD_ENGINEERING.tickRate }
        triggers.push({
          id: `fallen-${player}`,
          when: { kind: 'all', of: [{ kind: 'not', of: deadline }, { kind: 'player-defeated', player }] },
          then: [{ kind: 'fail-objective', objective }, { kind: 'defeat', player: 1 }],
        })
        add(objective, `${i ? 'Protect player ' + player : 'Survive'} for ${minutes} minute${minutes === 1 ? '' : 's'}`, deadline)
      })
    })
  }

  if (unsupported.length || !objectives.length) {
    return { mode: 'sandbox' as const, mission: undefined, warnings: [...unsupported, 'Sandbox play has no automatic victory or defeat.'] }
  }
  // Goals are milestones. Use the same completed checklist for the HUD and the outcome.
  const checks = objectives.map(o => ({ kind: 'objective-complete' as const, objective: o.id }))
  const of: Condition[] = []
  for (let i = 0; i < checks.length; i += 32) of.push({ kind: 'all', of: checks.slice(i, i + 32) })
  triggers.push({ id: 'victory', when: { kind: 'all', of }, then: [{ kind: 'victory', player: 1 }] })
  if (objectives.length > 1) warnings.push('Complete each goal once. Completed goals stay checked.')
  if (playerCount > 1) warnings.push('Losing your last active tower or castle ends the mission.')
  const mission: MissionDefinition = { id, version: 1, objectives, triggers }
  return { mission, mode: 'objectives' as const, warnings }
}

/**
 * Decodes a user-supplied original Settlers III / Quest of the Amazons `.map` or `.s3m` file
 * directly in the browser under the unified 4-civilization Gold rules profile.
 */
export function prepareUserS3Map(bytes: Uint8Array, filename: string, seed = 1) {
  const decoded = decodeOriginalMap(bytes, { requireValidChecksum: true })
  const world = worldFromOriginal(GOLD_ENGINEERING, decoded)
  if (!world.players.length) throw new Error('This map contains no playable player seats.')

  if (world.players.length !== decoded.players.length) throw new Error('This map has unsupported player seats. The original player order must be preserved.')
  const players = world.players.map((p, idx) => ({
    ...p,
    controller: idx === 0 ? ('human' as const) : ('computer' as const),
  }))

  const baseName = filename.replace(/^.*[\\/]/, '').replace(/\.(map|s3m)$/i, '') || 'original-map'
  const safeId = baseName.toLowerCase().replace(/[^a-z0-9-]+/g, '-').replace(/^-|-$/g, '').slice(0, 48) || 'original-map'
  const layouts = originalTeamLayouts(decoded)
  const warnings: string[] = []
  if (layouts.length < decoded.teams.length) warnings.push(`Skipped ${decoded.teams.length - layouts.length} invalid team layouts.`)
  if (decoded.teams.length && !layouts.length) warnings.push('No readable teams. All players start independently.')
  const seats: MapSeat[] = players.map((p, i) => ({
    player: i + 1, name: p.name, open: decoded.players[i]!.civilization === FREE_CHOICE,
    civilization: p.civilization, ...(i ? { difficulty: 'normal' as const } : {}),
  }))
  // Preserve authored starts even when a record cannot be represented by the rules.
  // The original startResources encoding has not been verified.
  const opening: SkirmishOpening | undefined = decoded.buildings.length || decoded.settlers.length || decoded.stacks.length
    ? undefined : { resources: 'medium', army: 'none' }
  if (!opening && players.some(p => !p.scenario)) warnings.push('Players without buildings receive a castle and supplies. Placed settlers count toward the starting workforce.')
  const brief = (text: string | null): string | null => text === null ? null : text.slice(0, MAX_BRIEFING_TEXT)
  const briefing = { mapName: baseName.slice(0, 255), questText: brief(decoded.questText), questTip: brief(decoded.questTip) }
  if (briefing.questText !== decoded.questText || briefing.questTip !== decoded.questTip) warnings.push('Long briefing text was shortened.')
  const digest = sha256(bytes)
  const previewUrl = renderOriginalMapPreview(world.map, players.map(p => p.start))

  const setup = {
    rules: GOLD_ENGINEERING,
    map: world.map,
    seed,
    players,
    piles: world.piles,
    content: { id: `user-map:${safeId}`, digest },
  }
  let session = createSession(setup)

  if (session.state.ledger[0]) warnings.push('Unclaimed goods stay on the map. Claim the land to use the pile or send a thief to bring back one good.')
  const diagnostics = { ...world.diagnostics }
  // Empty starts may change. Check their capacity on confirmation instead.
  if (!opening) for (const [key, count] of Object.entries(session.skipped)) diagnostics[key] = (diagnostics[key] ?? 0) + count
  for (const d of decoded.diagnostics) {
    if (d.code === 'interpretation') continue
    const key = d.code === 'unsupported-part' ? `unsupported map section ${d.partType}` : d.code
    diagnostics[key] = (diagnostics[key] ?? 0) + 1
  }
  // Previewing a layout must not reveal a temporary ally's land. Commit
  // diplomacy and remember the chosen team's sight only when Play starts.
  let closed = false
  let training = false
  function selection(index: number) {
    if (closed) throw new Error('This map review has closed.')
    if (!Number.isInteger(index) || index < 0 || index >= Math.max(1, layouts.length)) throw new Error('Choose a team layout from this map.')
    const layout = layouts[index]
    const teams = layout?.teams ?? players.map((_, i) => i)
    const { mission, mode, warnings: notes } = training
      ? { mission: trainingMission(), mode: 'objectives' as const, warnings: [] }
      : buildVictoryMission(`s3-${safeId}`, decoded, teams)
    const intro = { ...briefing, ...(layout ? { startingTeams: layout.summary } : {}), ...(opening ? { opening: { ...opening } } : {}) }
    const review: OriginalMapReview = {
      ...intro, training, mapDigest: digest, previewUrl, mode, warnings: [...warnings, ...notes], diagnostics: { ...diagnostics },
      version: decoded.format.versionReferenceName, playerCount: players.length, size: world.map.width,
      seats: seats.map((seat, i) => ({ ...seat, ally: i > 0 && teams[i] === teams[0] })),
      civilization: seats[0]!.civilization, vessels: session.state.ships?.filter(s => s.owner === 1).length ?? 0,
      teamOptions: layouts.map(({ name }, index) => ({ name, index })), goals: mission?.objectives.map(o => o.text) ?? [],
    }
    return { teams, mission, intro, review }
  }
  return {
    training(value: boolean) {
      if (closed || digest !== TRAINING_MAP) throw new Error('Choose the verified T1 map for guided training.')
      training = value
    },
    review(index = 0) { return selection(index).review },
    configureOpening(field: keyof SkirmishOpening, choice: string) {
      if (closed) throw new Error('This map review has closed.')
      if (!opening) throw new Error('The starting settlement is set by the map.')
      if (field === 'resources') {
        if (!isResourcePreset(choice)) throw new RangeError('Choose a starting resource preset.')
        opening.resources = choice
      }
      else {
        if (field !== 'army' || !isArmyPreset(choice)) throw new RangeError('Choose a starting army preset.')
        opening.army = choice
      }
    },
    configure(player: number, field: 'civilization' | 'difficulty', choice: string) {
      if (closed) throw new Error('This map review has closed.')
      const seat = seats[player - 1]
      if (!Number.isInteger(player) || !seat) throw new RangeError('Choose a player on this map.')
      if (field === 'civilization') {
        if (!seat.open) throw new Error('This civilization is fixed by the map.')
        if (!RACES.some(race => race === choice)) throw new RangeError('Choose a supported civilization.')
        seat.civilization = choice
      }
      else {
        if (player === 1) throw new Error('Difficulty does not apply to the human player.')
        if (field !== 'difficulty' || !isDifficulty(choice)) throw new RangeError('Choose a supported difficulty.')
        seat.difficulty = choice
      }
    },
    start(index = 0): LoadedOriginalMap {
      const { teams, mission, intro, review } = selection(index)
      // A scenario can have completed temples whose opening effects depend
      // on the civilization. Rebuild once on confirmation, never per edit.
      const changed = opening && (opening.resources !== 'medium' || opening.army !== 'none')
      if (changed || seats.some((seat, i) => seat.civilization !== players[i]!.civilization)) {
        const configured = players.map((player, i) => ({
          ...player, civilization: seats[i]!.civilization, ...(opening ? startingSettlement(opening) : {}),
        }))
        const next = createSession({ ...setup, players: configured, mission })
        if (opening && Object.keys(next.skipped).length) {
          next.dispose()
          throw new StartingSpaceError()
        }
        session.dispose()
        session = next
      }
      else if (opening && Object.keys(session.skipped).length) throw new StartingSpaceError()
      else if (mission) session.state.mission = startMission(validateMission(mission, {
        players: players.length, width: world.map.width, height: world.map.height,
        goods: session.rules.goods, buildings: session.rules.buildings.map(b => b.id),
      }), players.length)
      if (new Set(teams).size < teams.length) {
        const relations: NonNullable<typeof session.state.diplomacy> = {}
        for (let i = 0; i < teams.length; i++) {
          for (let j = i + 1; j < teams.length; j++)
            relations[diplomacyKey(i + 1, j + 1)] = teams[i] === teams[j] ? 'ally' : 'war'
        }
        session.state.diplomacy = relations
        updateVisibility(session.context)
      }
      closed = true
      return { session, briefing: intro, ...review }
    },
    dispose() {
      if (!closed) session.dispose()
      closed = true
    },
  }
}

export function loadUserS3Map(bytes: Uint8Array, filename: string, seed = 1): LoadedOriginalMap {
  const pending = prepareUserS3Map(bytes, filename, seed)
  try { return pending.start() }
  finally { pending.dispose() }
}
