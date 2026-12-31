import { isTraining, trainingProgress, trainingSite } from './demo-training'
import { crafted, hasWorkingArea, type RulesProfile } from '@stacksjs/ts-game-engine/simulation/rules'
import type { PlayerSlotCatalog } from '@stacksjs/ts-game-engine/rendering/player-colors'
import { DEFAULT_PLAYER_SLOTS, isColorblindMode, playerSlotsForContent, setColorblindMode } from '@stacksjs/ts-game-engine/rendering/player-colors'
import type { BrowserPlatform } from 'craft-native/browser'
import { SeatReader, type SeatPacket } from '@stacksjs/ts-game-engine/netcode/seat-frame'
import type { PlayerView, Point, Session } from '@stacksjs/ts-game-engine/simulation'
import { resolveCycleAtmosphere, type AtmosphereMode, type Renderer } from '@stacksjs/ts-game-engine/rendering/renderer'
import type { Race } from '@stacksjs/ts-game-engine/simulation/faction-names'
import { formatList } from '@stacksjs/i18n/client'
import { useAnimationFrame } from '@stacksjs/stx/composables'
import { createBrowserPlatform } from 'craft-native/browser'
import { loadOriginalAssets, type Atlas, type AtlasOverlay } from '@stacksjs/ts-game-engine/rendering/assets'
import type { Replay } from '@stacksjs/ts-game-engine/simulation'
import type { PlaybackStatus, ReplayViewer } from './replay-viewer'
import type { Checkpoints } from '@stacksjs/ts-game-engine/persistence/checkpoint'
import { browserCheckpointStore, createCheckpoints, SAVE_PROTECTED } from '@stacksjs/ts-game-engine/persistence/checkpoint'
import type { SaveCopy } from './saved-games'
import { openSaveCopy } from './saved-games'
import { describeRestartLandscape, formatCheckpointLoadError, formatCheckpointSaveResult, packageLocalSaveCopy } from './controller-saves'
import type { CaughtUp, Presence } from './match-presence'
import { createPresence } from './match-presence'
import type { LocalGame } from './local-game'
import { createSession, DEFAULT_START, findBuildingSite, findStart, generateMap, observe, ROMAN_ENGINEERING, SaveError, surveyedMineForecast, worldFromOriginal } from '@stacksjs/ts-game-engine/simulation/runtime'
import { AMAZON_ENGINEERING, ASIAN_ENGINEERING, EGYPTIAN_ENGINEERING } from '@stacksjs/ts-game-engine/simulation/current-profiles'
import { castlePosition } from './match-setup'
import { healing } from '@stacksjs/ts-game-engine/command/healing'
import { HIGH_MEADOW, PATROL_TICK, prepareHighMeadow, WOUNDED_PIKEMAN } from './high-meadow'
import { garrisons, type GuardOrder } from '@stacksjs/ts-game-engine/command/garrisons'
import { diplomaticActions, diplomacyKey, hostile, type DiplomaticAction, type Negotiation } from '@stacksjs/ts-game-engine/simulation/diplomacy'
import { goodName } from './good-icons'
import { maxBuildingHealth } from '@stacksjs/ts-game-engine/simulation/siege'
import { soldierMaxHealthFor } from '@stacksjs/ts-game-engine/simulation/hardcore'
import { createMatchHistory, type HistoryPoint, sampleMatchHistory } from '@stacksjs/ts-game-engine/simulation/history'
import { runSandboxCommand, type SandboxCommandId } from '@stacksjs/ts-game-engine/command/sandbox-commands'
import { landRaceTower, surveyedMineSite } from '@stacksjs/ts-game-engine/simulation/ai'
import { landBattle, militaryMine, openingSettings } from './campaign-army'
import { assignments, goldTarget, suggestedSurvey, surveyTeam } from './prospecting'
import type { StockCursor, StockPlace } from '@stacksjs/ts-game-engine/analysis/inventory'
import { economy, nextStockLocation, storageAreas, storageFor, storageWarning } from '@stacksjs/ts-game-engine/analysis/inventory'
import { inspectBuildingAt, SHORE_LANDING_AMOUNT, shoreLandingOrder, tradeRouteOrder, unclaimedAt } from './controller-helpers'
export { inspectBuildingAt, SHORE_LANDING_AMOUNT, shoreLandingOrder, tradeRouteOrder, unclaimedAt } from './controller-helpers'
import { suggestedPlot } from '@stacksjs/ts-game-engine/command/site-plan'
import { thiefPanel } from './thief-panel'
import { priestPanel } from './priest-panel'
import { siegeFocus, siegePanel, siegeTargetAt } from './siege-panel'
import { area, inside } from '@stacksjs/ts-game-engine/simulation/geometry'
import { createMapPlaces } from '@stacksjs/ts-game-engine/command/map-places'
import { ashore, embarkCandidates, ferryRallyOrder, pioneerMuster, pioneersAshore, seats } from '@stacksjs/ts-game-engine/command/ferry'
import { advanceFrameTicks } from '@stacksjs/ts-game-engine/timing/frame-ticks'
import { effectiveSimSpeed, frameTickBudget, parseSimScale } from '@stacksjs/ts-game-engine/timing/sim-scale'
import type { PlacementHint, SelectedUnitCard } from './controller-inspect'
import { traceBuildingBottleneck } from '@stacksjs/ts-game-engine/analysis/bottleneck-tracer'
import { planBattleFormation } from '@stacksjs/ts-game-engine/command/formations'
import { planBlueprintSites, SUPPLY_BLUEPRINTS } from '@stacksjs/ts-game-engine/command/supply-blueprints'
import { buildPlacementHint, buildSelectedUnitCard } from './controller-inspect'
export type { PlacementHint, SelectedUnitCard } from './controller-inspect'
import { findIdleUnitLocations, nextAutoPromoteProfession, nextUrgentMissingTool, planFleetRecallOrders } from './controller-tactics'
import { drawMinimapOverviewOverlays } from './controller-minimap'
import { buildIdleAlerts, clockTime, goalProgress, missionTip, resultLabel, type IdleAlertChip } from './controller-diagnostics'
export type { IdleAlertChip } from './controller-diagnostics'
import { loadOriginalMap } from './maps'
import { loadingStock, markedRecipient, shipmentOrder, tradeNetwork, type Shipment } from './trade-planner'
import { forgePanel, workforcePanel, workplaces } from './workplace'
import { bindMapGestures, type MapRelease } from '@stacksjs/ts-game-engine/input/map-gestures'
import { createRenderer } from '@stacksjs/ts-game-engine/rendering/renderer'
import { campaignObjective, campaignTitle } from './campaign-briefing'
import type { AccessibilityPreferences, SupportedLocale } from './i18n'
import type { ScenarioDocument } from '@stacksjs/ts-game-engine/editor/editor'
import type { SkirmishConfig } from '@stacksjs/ts-game-engine/generation/skirmish-generator'
import { AudioScheduler, type JukeboxTrack, sampleViewportAmbience, sampleWorkshopAmbience, type UiSoundKind } from '@stacksjs/ts-game-engine/audio/audio-scheduler'
import { advancePatrols, computeFormationTargets, elevationAdvantage, findDepletedMines, findWoundedFieldSoldiers, formatClock, nextGeologistSite, nextPioneerFrontier, nextScoutWaypoint, planBuildLine, truceRemainingSeconds, type CameraBookmark, type DepletedMineInfo, type FormationKind, type PatrolGroup } from '@stacksjs/ts-game-engine/command/tactics'
import { buildDoctrineSettings, ECONOMY_DOCTRINES, type DoctrineId } from '@stacksjs/ts-game-engine/command/doctrines'
import { DEFAULT_PRODUCTION_CAPS, ECONOMY_CLUSTERS, evaluateProductionCaps, planClusterSites, planFrontierGarrisons, type ClusterBlueprintId } from '@stacksjs/ts-game-engine/command/clusters'
import { dailyChallengeConfig, type DailyChallenge } from './daily-challenge'
import { dailyPuzzleConfig, type DailyPuzzle } from './daily-puzzle'
import { createWebAudioBackend } from '@stacksjs/ts-game-engine/audio/audio-web'
import { CAMPAIGN_BY_SLOT, CampaignProgress, sessionCampaignSlot } from './campaigns'
import type { LoadedOriginalMap } from './original-map-loader'
import { loadUserS3Map } from './original-map-loader'
import { createCampaignSessionFromOriginal, fetchOfficialMapBytes, officialCampaignMapUrl, officialClassicMapBySlug } from './official-maps'
import { createLocalGame, restartLocalGame, restoreLocalGame } from './local-game'
import { DEFAULT_ACCESSIBILITY, hasGameLocale, loadGameLocale, normalizeAccessibility, readAccessibility, saveAccessibility, t } from './i18n'
import { prepareFreeSettlement } from '@stacksjs/ts-game-engine/simulation/map'
import { DEITY_BY_CIV } from '@stacksjs/ts-game-engine/simulation/religion'
import { createSkirmishSession, profileForCivilization } from '@stacksjs/ts-game-engine/generation/skirmish-generator'
import { buildingArt, ownUnitViews, type SeatMotion } from '@stacksjs/ts-game-engine/rendering/scene'
import type { MinimapOptions } from '@stacksjs/ts-game-engine/rendering/minimap'
import { adjustTarget, revealTarget, targetPanel } from '@stacksjs/ts-game-engine/input/map-target'
import { perceivedHeight } from '@stacksjs/ts-game-engine/simulation/perception'
import { fromMinimap, minimapPixelsForSession, minimapSize, settlementHistory, visibleInvaders } from '@stacksjs/ts-game-engine/rendering/minimap'
import { BUILDING_MENU } from './menus'
import { createTroops, marchBlocked, marchDestination, marchingParty, troopRoster, visibleEnemyForts, visibleFortAt } from '@stacksjs/ts-game-engine/command/troops'
import { RIVAL_MISSION } from '@stacksjs/ts-game-engine/generation/skirmish'
import { validateMapSeed } from './setup'
import { prepareDemolition } from './demolition'
import { computeSettlementScore, type HighscoreSubmission, type ScoreBreakdown, type ScoreMode } from './highscore'
import { computeEconomyRates, computeFightingPower, computeWorkforceLedger, diagnoseSupplyChains, EconomyTimeline, type EconomyRateRow, type FightingPower, type SupplyChainDiagnosis, type TimelineSample, type WorkforceLedger } from '@stacksjs/ts-game-engine/analysis/analytics'
import type { SitrepSnapshot } from './chat-commands'

const rules = ROMAN_ENGINEERING
export const PLAYER = 1
// The automatic checkpoint retains its previous generation and can read both older layouts.
const SAVE_PREFIX = 'gold-checkpoint'
const LEGACY_SAVE_KEY = 'gold-session'
const PROTOTYPE_KEY = 'campaign'
const MAP_SIZE = 96

const SHARED_FACTION_BUILDING_ICONS = [
  'bakery', 'barracks', 'castle', 'coal-mine', 'donkey-farm', 'fisher', 'forester', 'gold-mine',
  'gold-smelter', 'grain-farm', 'harbor', 'healers-hut', 'iron-mine', 'iron-smelter', 'large-residence',
  'large-temple', 'large-tower', 'lookout-tower', 'marketplace', 'medium-residence', 'mill', 'pig-farm',
  'sawmill', 'shipyard', 'slaughterhouse', 'small-residence', 'small-temple', 'small-tower', 'stonecutter',
  'storage', 'toolsmith', 'waterworks', 'weaponsmith', 'woodcutter',
] as const
const FACTION_WEBP_BUILDING_ICONS: Record<'egyptian' | 'asian', ReadonlySet<string>> = {
  egyptian: new Set([...SHARED_FACTION_BUILDING_ICONS, 'brewery', 'gem-mine']),
  asian: new Set([...SHARED_FACTION_BUILDING_ICONS, 'distillery', 'rice-farm', 'sulfur-mine']),
}

/** Building catalog for the control center, grouped as the manual groups the build menu. */
export function catalogFor(profile: RulesProfile, civilization = 'roman', hasArt?: (sprite: string) => boolean, locale: SupportedLocale = 'en') {
  // Mixed sessions share simulation costs and geometry, but use local temple names.
  const labels = profile.religion?.offerings ? profileForCivilization(civilization as Faction) : profile
  return profile.buildings.filter(b => b.id !== 'castle' && (!b.civilizations || b.civilizations.includes(civilization))).map(b => ({
    id: b.id, name: b.temple ? labels.buildings.find(r => r.id === b.id)?.name ?? b.name : b.name, category: b.category, menu: BUILDING_MENU[b.id] ?? 'misc',
    cost: Object.entries(b.cost).map(([good, n]) => locale === 'en' ? `${n} ${good}` : `${t('good.' + good, locale)} × ${n}`).join(' + '),
    rawCost: { ...b.cost } as Record<string, number>,
    description: describe(b.id, profile, civilization, locale),
    // The construction catalog shows the same original artwork as the map; a civilization's own is filed under its name.
    // Once the atlas is loaded, a building it has no artwork for is listed without a picture instead of a broken one.
    image: (civilization === 'egyptian' || civilization === 'asian')
      ? (FACTION_WEBP_BUILDING_ICONS[civilization].has(b.id) ? `/images/buildings/${civilization}/${b.id}.webp` : null)
      : (hasArt && !hasArt(buildingArt('building', civilization, b.id)) ? null : `/assets/settlers-original/${civilization === 'roman' ? '' : `${civilization}/`}${b.id}.png` as string | null),
  }))
}
export const catalog = catalogFor(rules)
export const categories = [...new Set(catalog.map(item => item.category))]
export const goods = rules.goods

function describe(id: string, profile: RulesProfile, civilization: string, locale: SupportedLocale = 'en'): string {
  const b = profile.buildings.find(r => r.id === id)!, w = b.workflow
  const info = (key: string, values?: Record<string, string | number>) => t('buildingInfo.' + key, locale, values)
  const good = (key: string) => locale === 'en' ? key : t('good.' + key, locale)
  if (b.storage) return info('storage', { piles: b.storage.piles, capacity: b.storage.capacity })
  if (b.residents) return info('house', { n: b.residents.count })
  if (b.garrison) return info('fort', { n: b.territory ?? 0, soldiers: b.garrison.infantry, archers: b.garrison.bowmen })
  if (!b.military && !b.territory && b.vision > 24) return info('scout', { n: b.vision })
  if (['barracks', 'healers-hut', 'catapult-hall', 'ballista-hall', 'cannon-hall', 'gong-hall', 'shipyard', 'harbor', 'donkey-farm', 'marketplace', 'gunpowder-maker'].includes(id))
    return info(id)
  const offering = profile.religion?.offerings?.[civilization] ?? profile.religion?.offering ?? 'wine'
  if (b.temple === 'small') return info('small', { good: good(offering) })
  if (b.temple === 'large') return info('large', { god: DEITY_BY_CIV[civilization] ?? 'Jupiter' })
  if (w.kind === 'cultivate' && w.slope) return info('vines', { n: w.radius, good: good(w.output) })
  if (b.territory) return info('claim', { n: b.territory })
  if (w.kind === 'harvest') {
    if (w.object === 'tree' && w.output === 'log') return info('trees', { n: w.radius })
    if (w.object === 'stone' && w.output === 'stone') return info('stone', { n: w.radius })
    return info('harvest', { n: w.radius, good: good(w.output) })
  }
  if (w.kind === 'plant') return info('plant', { n: w.radius })
  if (w.kind === 'cultivate') return info('cultivate', { good: good(w.output) })
  if (w.kind === 'extract') return w.food ? info('mine', { good: good(w.output), food: good(w.food.preferred) }) : info(w.resource === 'water' ? 'water' : 'fish')
  if (w.kind === 'process') {
    const list = (values: object) => formatList(Object.keys(values).map(good), 'conjunction', 'long', locale)
    return info('process', { inputs: list(w.inputs), outputs: list(w.outputs) })
  }
  if (w.kind === 'craft') return info('craft', { outputs: b.id === 'weaponsmith' ? info('weapons') : w.choices.length > 1 ? info('tools') : good(w.choices[0]!) })
  return locale === 'en' ? b.name : t('building.' + b.id, locale)
}

export { status } from './workplace'

const catalogs = new Map<string, { list: ReturnType<typeof catalogFor>, byId: Map<string, ReturnType<typeof catalogFor>[number]> }>()
/** The building catalog for the rules a session plays, built once per profile and civilization. */
function catalogEntryOf(session: Session, me = PLAYER, locale: SupportedLocale = 'en') {
  const civilization = session.state.players[me - 1]?.civilization ?? 'roman', key = `${session.rules.id}@${session.rules.version}/${civilization}/${locale}`
  let cached = catalogs.get(key)
  if (!cached) {
    const items = catalogFor(session.rules, civilization, importedArt ? sprite => importedArt!.has(sprite) : undefined, locale)
    const byId = new Map<string, ReturnType<typeof catalogFor>[number]>()
    for (const item of items) {
      const bKey = buildingArt('building', civilization, item.id)
      const fromOverlay = overlayIconFn?.(bKey) ?? null
      if (fromOverlay) item.image = fromOverlay
      else item.image ??= hallIcons[item.id] ?? settlementIcon?.(bKey) ?? null
      byId.set(item.id, item)
    }
    cached = { list: items, byId }
    // Until a language arrives its catalog reads in English, which must not outlast the wait.
    if (hasGameLocale(locale)) catalogs.set(key, cached)
  }
  return cached
}
function catalogOf(session: Session, me = PLAYER, locale: SupportedLocale = 'en') {
  return catalogEntryOf(session, me, locale).list
}
function catalogItem(session: Session, id: string, me = PLAYER, locale: SupportedLocale = 'en') {
  return catalogEntryOf(session, me, locale).byId.get(id)
}
/** Sprite keys of the loaded atlas; null until it has loaded. */
let importedArt: ReadonlySet<string> | null = null
let hallIcons: Record<string, string> = {}
let settlementIcon: ((key: string) => string | null) | undefined
let overlayIconFn: ((key: string) => string | null) | undefined
function artLoaded(keys: Iterable<string>, icons: Record<string, string>, icon: NonNullable<typeof settlementIcon>, ovIcon?: (key: string) => string | null): void {
  settlementIcon = icon
  overlayIconFn = ovIcon
  importedArt = new Set(keys)
  hallIcons = icons
  catalogs.clear()
}

export const DEFAULT_MINIMAP: MinimapOptions = { territory: 'players', settlers: 'all', buildings: true }

interface CachedSnapshotAnalytics {
  session: Session
  me: number
  tick: number
  nextId: number
  navigation: number
  won: boolean
  score: ScoreBreakdown
  fightingPower: FightingPower
  supplyChains: SupplyChainDiagnosis[]
  workforceLedger: WorkforceLedger
  economyRates: EconomyRateRow[]
  depletedMines: DepletedMineInfo[]
}
let snapshotAnalyticsCache: CachedSnapshotAnalytics | null = null

function cachedAnalyticsFor(session: Session, me: number, won: boolean): CachedSnapshotAnalytics {
  const { tick, nextId, navigation } = session.state
  if (
    snapshotAnalyticsCache
    && snapshotAnalyticsCache.session === session
    && snapshotAnalyticsCache.me === me
    && snapshotAnalyticsCache.tick === tick
    && snapshotAnalyticsCache.nextId === nextId
    && snapshotAnalyticsCache.navigation === navigation
    && snapshotAnalyticsCache.won === won
  ) {
    return snapshotAnalyticsCache
  }
  snapshotAnalyticsCache = {
    session, me, tick, nextId, navigation, won,
    score: computeSettlementScore(session, me, won),
    fightingPower: computeFightingPower(session, me),
    supplyChains: diagnoseSupplyChains(session, me),
    workforceLedger: computeWorkforceLedger(session, me),
    economyRates: computeEconomyRates(session, me),
    depletedMines: findDepletedMines(session, me),
  }
  return snapshotAnalyticsCache
}

export interface DiplomaticPartner extends Negotiation {
  player: number
  name: string
  civilization: string
  human: boolean
  actions: DiplomaticAction[]
  mutual: boolean
}

export function snapshot(session: Session | null, selected: number | null, message: string, speed: number, tool: string | null = null, sound = false, ready = false, selection: number | number[] = 0, me = PLAYER, locale: AccessibilityPreferences['locale'] = 'en') {
  const marked = Array.isArray(selection) ? selection.length : selection
  const clinic = healing(session, me)
  const geologists = surveyTeam(session, me)
  const forts = session ? garrisons(session, me) : []
  const aim = null as ReturnType<typeof targetPanel> | null
  const placementHint = null as PlacementHint | null
  const selectedUnit = null as SelectedUnitCard | null
  if (!session) return { canRestart: false, mapDigest: '', aim, placementHint, selectedUnit, statusOverlay: false, logisticsHeatmap: false, atmosphere: 'daylight' as AtmosphereMode, colorblind: false, edgeScroll: false, jukeboxTrack: 'auto' as JukeboxTrack, hoverTip: '', idleSpecialists: 0, idleAlerts: [] as IdleAlertChip[], workforceLedger: null as WorkforceLedger | null, economyRates: [] as EconomyRateRow[], rallyPoint: null as Point | null, autoHealWounded: false, autoPromote: false, autoToolsmith: false, peacetimeMinutes: 0, peacetimeRemaining: '', depletedMines: [] as DepletedMineInfo[], bookmarks: [] as CameraBookmark[], patrolCount: 0, productionCaps: {} as Record<string, number>, allyComputers: [] as { id: number, name: string, civilization: string }[], score: null as ScoreBreakdown | null, fightingPower: null as FightingPower | null, supplyChains: [] as SupplyChainDiagnosis[], timeline: [] as TimelineSample[], buildingCounts: {} as Record<string, { active: number, sites: number }>, clinic, geologists, rescue: null as number | null, forts, groups: [] as number[], thiefMarked: false, trade: null as ReturnType<typeof tradeNetwork> | null, match: null as MatchStatus | null, civilization: 'roman', catalog, rulesVersion: rules.version, canReassignCrew: rules.constructionReassignment === 'surplus-idle', canLandOnShore: rules.seaLanding === 'own-shore', ...economy(null, me), distribution: [] as ReturnType<typeof workplaces>['distribution'], workforce: workforcePanel(null, me), forge: forgePanel(null, me), crafts: [] as { key: string, urgent: number, weight: number, weapon: boolean }[], transport: [] as { key: string, rank: number, stored: boolean }[], limits: { builders: 0, diggers: 0 }, minimap: DEFAULT_MINIMAP, marked, army: army(null, me), thiefId: 0, thieves: thiefPanel(), faith: priestPanel(), needs: [] as ReturnType<typeof workplaces>['needs'], sites: [] as ReturnType<typeof workplaces>['sites'], objectives: [] as { id: string, text: string, status: string }[], outcome: 'playing' as const, campaignSlot: null as string | null, armySetup: null as ReturnType<typeof openingSettings>, training: null as ReturnType<typeof trainingProgress>, goalProgress: null, resultLabel: '', tutorialTip: '', suggestedBuilding: '', surveySuggested: false, map: 'Generated landscape', seed: null as number | null, ready: false, bootError: false, message, speed, tool, sound, time: '0:00', population: 0, buildings: 0, carrierRatio: 0, selected: null as null | ReturnType<typeof inspect>, events: [] as ReturnType<typeof settlementHistory>, invaders: 0, enemyForts: 0, prototypeKept: false, siege: [] as ReturnType<typeof siegePanel>['siege'], siegeTargets: [] as ReturnType<typeof siegePanel>['siegeTargets'], pioneerSites: false, plotSuggestion: null as Point | null, ferryCrews: false, pioneers: pioneersAshore(null, me), ships: [] as { id: number, kind: string, x: number, y: number, health: number, passengers: number, cargoCount: number, boarding: number, sailing: boolean, incoming: number, room: number, carriers: number, pioneers: number, readyPioneers: number }[], donkeys: [] as { id: number, x: number, y: number, cargo: string | null, leg: string }[], diplomacy: [] as DiplomaticPartner[], fleet: { siege: 0, ferries: 0, cargoShips: 0, donkeys: 0 }, lineup: [] as LocalGame['lineup'], briefing: null as LocalGame['briefing'], accessibility: DEFAULT_ACCESSIBILITY,
    soundPending: false, audioFailed: false }
  const view = session.view(me), player = session.state.players[me - 1]!
  const { needs, sites, detail, forge, distribution } = workplaces(session, me, selected, locale)
  const campaignSlot = sessionCampaignSlot(session)
  const campaign = campaignSlot ? CAMPAIGN_BY_SLOT.get(campaignSlot) : undefined
  const map = mapName(session)
  const seconds = Math.floor(session.state.tick / session.rules.tickRate)
  const { siege: ownSiege, siegeTargets } = siegePanel(view, session.rules)
  const ownShips: { id: number, kind: string, x: number, y: number, health: number, passengers: number, cargoCount: number, boarding: number, sailing: boolean, incoming: number, room: number, carriers: number, pioneers: number, readyPioneers: number }[] = []
  let ferryCount = 0, cargoShipCount = 0
  if (session.state.ships?.length) {
    const capacity = craftedMeta(session.rules).ferryCapacity
    const selectedIds = Array.isArray(selection) ? selection : []
    for (let i = 0; i < session.state.ships.length; i++) {
      const s = session.state.ships[i]!
      if (s.owner !== me) continue
      const isFerry = s.kind === 'ferry'
      if (isFerry) ferryCount++
      else cargoShipCount++
      const room = isFerry ? seats(session, s) : 0
      let carriers = 0, pioneers = 0
      for (let j = 0; j < s.passengers.length; j++) {
        const prof = session.state.settlers.get(s.passengers[j]!)?.profession
        if (prof === 'carrier') carriers++
        else if (prof === 'pioneer') pioneers++
      }
      ownShips.push({
        sailing: s.next >= 0 || s.path.length > 0, room,
        incoming: isFerry ? Math.max(0, capacity - room - s.passengers.length) : 0,
        carriers, pioneers,
        readyPioneers: room && session.rules.ferryCrews ? embarkCandidates(session, me, s, [], true).length : 0,
        id: s.id, kind: s.kind, x: s.x, y: s.y, health: s.health, passengers: s.passengers.length, cargoCount: s.cargo.length,
        boarding: isFerry ? embarkCandidates(session, me, s, selectedIds).length : 0,
      })
    }
  }
  const ownDonkeys: { id: number, x: number, y: number, cargo: string | null, leg: string }[] = []
  if (session.state.donkeys?.length) {
    for (let i = 0; i < session.state.donkeys.length; i++) {
      const d = session.state.donkeys[i]!
      if (d.owner === me) ownDonkeys.push({ id: d.id, x: d.x, y: d.y, cargo: d.cargo, leg: d.leg })
    }
  }
  const diplomacy: DiplomaticPartner[] = []
  const mutual = !!session.rules.diplomacyConsent
  const replies = !!session.rules.diplomacyReplies
  for (let i = 0; i < session.state.players.length; i++) {
    const p = session.state.players[i]!
    if (p.id === me || p.controller === 'observer') continue
    const terms: Negotiation = {
      status: view.diplomacy?.[diplomacyKey(me, p.id)] ?? 'war',
      offered: view.diplomacyOffers?.made[p.id] ?? null,
      offer: view.diplomacyOffers?.received[p.id] ?? null,
    }
    diplomacy.push({
      player: p.id, name: p.name, civilization: p.civilization, human: p.controller === 'human',
      ...terms, actions: replies ? diplomaticActions(terms) : [], mutual,
    })
  }
  let ownBuildingCount = 0
  const buildingCounts: Record<string, { active: number, sites: number }> = {}
  for (let i = 0; i < view.buildings.length; i++) {
    const b = view.buildings[i]!
    if (b.owner !== me) continue
    ownBuildingCount++
    const rec = buildingCounts[b.type] ?? (buildingCounts[b.type] = { active: 0, sites: 0 })
    if (b.phase === 'active') rec.active++
    else rec.sites++
  }
  const { score, fightingPower, supplyChains, workforceLedger, economyRates, depletedMines } = cachedAnalyticsFor(session, me, view.mission?.outcome === 'won')
  const priestProf = session.rules.religion?.priest
  let idleSpecialists = 0
  for (const s of session.state.settlers.values()) {
    if (s.owner !== me || s.inside || s.aboard !== undefined || s.action !== 'idle') continue
    if (s.profession === 'pioneer' || s.profession === 'geologist' || s.profession === 'thief' || (priestProf && s.profession === priestProf && !s.cast)) idleSpecialists++
  }
  const tradeInfo = tradeNetwork(session, me, view, locale)
  const idleAlerts = buildIdleAlerts(session, me, view)
  return {
    aim, placementHint, selectedUnit, statusOverlay: false, logisticsHeatmap: false, atmosphere: 'daylight' as AtmosphereMode, colorblind: false, edgeScroll: false, jukeboxTrack: 'auto' as JukeboxTrack, hoverTip: '', idleSpecialists, idleAlerts, workforceLedger, economyRates, rallyPoint: null as Point | null, autoHealWounded: false, autoPromote: false, autoToolsmith: false, peacetimeMinutes: 0, peacetimeRemaining: '', depletedMines, bookmarks: [] as CameraBookmark[], patrolCount: 0, productionCaps: {} as Record<string, number>, allyComputers: session.state.players.filter(p => p.id !== me && p.controller === 'computer' && (view.diplomacy?.[diplomacyKey(me, p.id)] ?? 'war') === 'ally').map(p => ({ id: p.id, name: p.name, civilization: p.civilization })), score, fightingPower, supplyChains, timeline: [] as TimelineSample[], buildingCounts, ready, bootError: false, message, speed, tool, sound, marked, groups: [] as number[], thiefMarked: false, minimap: DEFAULT_MINIMAP, civilization: player.civilization, catalog: catalogOf(session, me, locale),
    rulesVersion: session.rules.version, canReassignCrew: session.rules.constructionReassignment === 'surplus-idle', canLandOnShore: session.rules.seaLanding === 'own-shore',
    time: clockTime(seconds),
    population: view.population,
    buildings: ownBuildingCount,
    carrierRatio: player.settings.carrierRatio,
    trade: tradeInfo,
    rescue: session.identity.content.id === HIGH_MEADOW && !speed && clinic.canOrder && clinic.huts.some(h => h.status === 'ready')
      ? clinic.wounded.find(p => p.id === WOUNDED_PIKEMAN && p.field && !p.treatment)?.id ?? null : null,
    needs, sites, forts, clinic, selected: selected && detail ? inspect(session, selected, me, locale, detail, forts.find(f => f.id === selected), clinic.huts.find(h => h.id === selected)) : null,
    events: settlementHistory(view, session.rules.tickRate),
    invaders: visibleInvaders(view).length,
    enemyForts: visibleEnemyForts(session, me, view).length,
    prototypeKept: false,
    match: null as MatchStatus | null,
    campaignSlot,
    armySetup: openingSettings(session, view),
    suggestedBuilding: '', surveySuggested: false,
    training: trainingProgress(session, view, locale),
    goalProgress: campaignSlot || map === 'Skirmish match' || map === 'Imported map' || session.identity.content?.id === 'custom-scenario' ? goalProgress(session, view) : null,
    resultLabel: resultLabel(session, view),
    tutorialTip: isTraining(session) ? '' : missionTip(session, view, campaignSlot, speed, locale),
    map: campaign ? campaignTitle(campaign, locale) : map,
    seed: generatedSeed(session),
    objectives: (view.mission?.objectives ?? []).map(goal => campaign && session.state.mission
      ? { ...goal, text: campaignObjective(campaign, session.state.mission.definition, goal, locale, session.rules.tickRate) }
      : isTraining(session) ? { ...goal, text: t('training.' + goal.id, locale) } : goal),
    outcome: view.mission?.outcome ?? 'playing',
    siege: ownSiege, siegeTargets,
    pioneerSites: !!session.rules.pioneerSites, plotSuggestion: null as Point | null,
    geologists, ferryCrews: !!session.rules.ferryCrews, pioneers: pioneersAshore(session, me),
    ships: ownShips,
    donkeys: ownDonkeys,
    diplomacy,
    fleet: { siege: ownSiege.length, ferries: ferryCount, cargoShips: cargoShipCount, donkeys: ownDonkeys.length },
    canRestart: false, mapDigest: session.identity.content.digest,
    lineup: [] as LocalGame['lineup'], briefing: null as LocalGame['briefing'], accessibility: DEFAULT_ACCESSIBILITY,
    soundPending: false, audioFailed: false,
    ...economy(session, me),
    army: army(session, me, view.religion),
    thiefId: 0, thieves: thiefPanel(view, session.rules),
    faith: priestPanel(view, session.rules, player.civilization),
    workforce: workforcePanel(session, me), forge, distribution, ...controls(session, me),
  }
}

const craftedCache = new WeakMap<RulesProfile, { list: string[], tools: Set<string>, soldiers: { name: string, weapon: string }[], ferryCapacity: number }>()
function craftedMeta(profile: RulesProfile) {
  let cached = craftedCache.get(profile)
  if (!cached) {
    const soldiers: { name: string, weapon: string }[] = []
    for (let i = 0; i < profile.professions.length; i++) {
      const p = profile.professions[i]!
      if (p.soldier) soldiers.push({ name: p.id, weapon: p.soldier.weapon })
    }
    let ferryCapacity = 15
    for (let i = 0; i < profile.buildings.length; i++) {
      const sy = profile.buildings[i]!.shipyard
      if (sy) { ferryCapacity = sy.ferryCapacity ?? 15; break }
    }
    cached = { list: crafted(profile), tools: new Set(profile.tools), soldiers, ferryCapacity }
    craftedCache.set(profile, cached)
  }
  return cached
}

/** The Goods and Settlers menus' settings: urgent orders and priorities for smiths, transport order, and occupation limits. */
function controls(session: Session, me: number) {
  const settings = session.state.players[me - 1]!.settings, { list: made, tools } = craftedMeta(session.rules)
  let urgentCounts: Map<string, number> | null = null
  if (settings.urgentTools.length) {
    urgentCounts = new Map()
    for (let i = 0; i < settings.urgentTools.length; i++) {
      const key = settings.urgentTools[i]!
      urgentCounts.set(key, (urgentCounts.get(key) ?? 0) + 1)
    }
  }
  const stored = settings.stored.length ? new Set(settings.stored) : null
  return {
    crafts: made.map(key => ({ key, urgent: urgentCounts ? urgentCounts.get(key) ?? 0 : 0, weight: settings.toolWeights[key] ?? 1, weapon: !tools.has(key) })),
    transport: settings.transportPriority.map((key, rank) => ({ key, rank: rank + 1, stored: stored !== null && stored.has(key) })),
    limits: { builders: settings.builderLimit, diggers: settings.diggerLimit },
  }
}

/** Soldiers by class and rank, and the barracks orders that make more. */
function army(session: Session | null, me: number, religion?: PlayerView['religion']) {
  const classes = craftedMeta(session?.rules ?? rules).soldiers
  if (!session) return { soldiers: classes.map(item => ({ ...item, weapons: 0, count: 0, queued: 0, rank: 1 })), outside: 0, ranks: rules.military?.ranks ?? 1, automatic: false, waitForRank3: false, garrisonPolicy: 'balanced' as 'balanced' | 'border-first' | 'manual', autoRetreatPercent: 0, ratios: null as Record<string, number> | null, manna: 0, next: null as number | null }
  const player = session.state.players[me - 1]!
  const counts = new Map<string, number>()
  let outside = 0
  for (const s of session.state.settlers.values()) {
    if (s.owner !== me || !s.soldier) continue
    counts.set(s.profession, (counts.get(s.profession) ?? 0) + 1)
    if (!s.inside && s.aboard === undefined) outside++
  }
  // The manual's recruitment figures count weapons delivered to barracks,
  // not warehouse stock, goods still being carried, or equipped soldiers.
  const weapons = new Map<string, number>()
  for (const stack of session.state.stacks.values()) {
    if (stack.owner !== me || stack.role !== 'input') continue
    const building = session.state.buildings.get(stack.building)
    if (building?.owner === me && building.type === 'barracks')
      weapons.set(stack.good, (weapons.get(stack.good) ?? 0) + stack.amount)
  }
  // Profiles with religion buy ranks with manna; older saved games keep the rank setting they were made with.
  return {
    soldiers: classes.map(({ name, weapon }) => ({ name, weapon, weapons: weapons.get(weapon) ?? 0, count: counts.get(name) ?? 0, queued: player.settings.recruit?.queue[name] ?? 0, rank: religion?.ranks[name] ?? player.settings.rank ?? 1 })),
    outside,
    ranks: session.rules.military?.ranks ?? 1,
    automatic: player.settings.recruit?.automatic ?? false,
    waitForRank3: player.settings.recruit?.waitForRank3 ?? false,
    garrisonPolicy: (player.settings.garrisonPolicy ?? 'balanced') as 'balanced' | 'border-first' | 'manual',
    autoRetreatPercent: player.settings.autoRetreatPercent ?? 0,
    ratios: player.settings.recruit?.ratios ?? null,
    manna: religion?.manna ?? 0, next: religion ? religion.next : null,
  }
}

/**
 * The reference indexes the whole protected building area for selection,
 * separately from blocked movement tiles. Storage centers remain passable.
 * Order & inspection helpers live in `./controller-helpers.ts` and are re-exported above.
 */

function inspect(session: Session, id: number, me: number, locale: SupportedLocale, detail: NonNullable<ReturnType<typeof workplaces>['detail']>, fort?: ReturnType<typeof garrisons>[number], hut?: ReturnType<typeof healing>['huts'][number]) {
  const b = session.state.buildings.get(id)
  if (!b || b.owner !== me) return null
  const rule = session.context.building.get(b.type)!
  const entry = catalogItem(session, b.type, me, locale)
  const route = b.tradeRoute ? { target: b.tradeRoute.target, orders: b.tradeRoute.orders.map(o => ({ ...o })), donkeys: (session.state.donkeys ?? []).filter(d => d.marketplace === b.id).length } : null
  const dockedShips = b.type === 'shipyard' || b.type === 'harbor'
    ? (session.state.ships ?? []).filter(s => s.owner === me && Math.abs(s.x - b.x) <= 6 && Math.abs(s.y - b.y) <= 6).length
    : null
  const dockOrders = b.type === 'harbor'
    ? (() => {
        const wanted = new Map<string, { remaining: number, unlimited: boolean }>()
        for (const sh of session.state.ships ?? []) {
          if (sh.owner !== me || sh.route?.fromHarbor !== b.id) continue
          for (const ord of sh.route.orders) {
            if (ord.remaining === 0) continue
            const cur = wanted.get(ord.good) ?? { remaining: 0, unlimited: false }
            if (ord.remaining < 0) cur.unlimited = true
            else cur.remaining += ord.remaining
            wanted.set(ord.good, cur)
          }
        }
        if (wanted.size === 0) return []
        const staged = new Map<string, number>()
        for (const st of session.state.stacks.values()) {
          if (st.owner === me && st.building === b.id) staged.set(st.good, (staged.get(st.good) ?? 0) + st.amount)
        }
        return [...wanted.entries()].map(([good, info]) => ({
          good,
          remaining: info.unlimited ? -1 : info.remaining,
          staged: staged.get(good) ?? 0,
        }))
      })()
    : null
  const [refNum, refDen] = session.rules.demolition.refundFraction
  const refundBasis = b.phase === 'active' ? rule.cost : b.used
  const refundParts: string[] = []
  for (const [good, n] of Object.entries(refundBasis)) {
    const amt = Math.floor(n * refNum / refDen)
    if (amt > 0) refundParts.push(`${amt} ${locale === 'en' ? good : t('good.' + good, locale)}`)
  }
  const demolishRefund = b.type !== 'castle' && refundParts.length ? `Returns ${refundParts.join(' + ')}` : null
  const workflowTicks = (() => {
    if (b.phase !== 'active' || b.cycle <= 0) return 0
    const wf = rule.workflow
    if ('work' in wf && typeof wf.work === 'number' && wf.work > 0) return wf.work
    if (rule.siege?.buildWork) return rule.siege.buildWork
    if (rule.shipyard?.buildWork) return rule.shipyard.buildWork
    if (rule.donkeyBreed?.work) return rule.donkeyBreed.work
    if (rule.heal?.ticks) return rule.heal.ticks
    if (rule.temple === 'small') return session.rules.religion?.offerTicks ?? 0
    if (rule.temple === 'large') return session.rules.religion?.priestTicks ?? 0
    return 0
  })()
  const cycleProgress = workflowTicks > 0 ? Math.max(0.04, Math.min(1, 1 - (b.cycle / workflowTicks))) : null
  return {
    id: b.id, type: b.type, name: entry?.name ?? rule.name, phase: b.phase, suspended: b.suspended, castle: b.type === 'castle',
    ...detail,
    cycleProgress,
    fort, hut,
    garrison: rule.garrison ? `${fort?.inside ?? 0} of ${rule.garrison.infantry + rule.garrison.bowmen} soldiers inside` : null,
    workArea: hasWorkingArea(session.rules, rule.workflow) ? { ...b.workArea, radius: rule.workflow.radius } : null,
    specializedGood: b.specializedGood ?? null,
    tradeRoute: route, shipQueue: b.shipQueue?.slice() ?? [],
    dockedShips,
    dockOrders,
    demolishRefund,
    bottleneck: traceBuildingBottleneck(session, me, id),
    siege: rule.siege && b.phase === 'active' ? {
      kind: rule.siege.kind, ammoGood: rule.siege.ammoGood,
      queued: b.siegeQueue ?? 0, waiting: Math.max(0, (b.siegeQueue ?? 0) - Number(b.cycle > 0)),
      seconds: Math.ceil(b.cycle / session.rules.tickRate),
      materials: Object.entries(rule.siege.buildInputs).map(([good, count]) => ({ good, count })),
    } : null,
    health: b.health ?? null,
    damaged: b.phase === 'active' && b.health !== undefined,
    description: entry?.description ?? describe(b.type, session.rules, session.state.players[me - 1]!.civilization, locale),
  }
}
export type Snapshot = ReturnType<typeof snapshot>
export type Game = ReturnType<typeof mountGame>

export { suggestedSurvey }

export type Landscape = 'generated' | 'tutorial' | 'rival' | 'amazons' | 'egyptians' | 'asians'
/** Look for enough known trees to fill a pile of logs in the tutorial and online. A single reachable tree leaves the player short. */
export function suggestedSite(session: Session, player: number, type: string, origin: Point): Point | null {
  const site = trainingSite(session, player, type)
  if (site) return site
  // On the larger campaign islands, extend the border toward the central
  // channel so the shipyard can reach the water. The player starts in the west.
  if (type === 'small-tower' && CAMPAIGN_BY_SLOT.get(sessionCampaignSlot(session) ?? '')?.archetype === 'island-conquest')
    return findBuildingSite(session, player, type, { x: Math.floor(session.state.map.width / 2) - 7, y: origin.y })
  const battle = landBattle(session)
  if (battle && (type === 'coal-mine' || type === 'iron-mine')) return militaryMine(session, player, type, battle)
  if (battle && battle.resources === 'low' && player === 1) {
    if (type === 'woodcutter') return findBuildingSite(session, player, type, { x: origin.x + 12, y: origin.y + 6 })
    if (type === 'stonecutter') return findBuildingSite(session, player, type, { x: origin.x - 9, y: origin.y + 9 })
  }
  const mission = session.state.mission?.definition.id
  if (type === 'small-tower' && mission?.startsWith('skirmish-territory-')) {
    const tower = session.context.building.get(type)
    const site = tower && landRaceTower(observe(session, player), tower)
    if (site) return site
  }
  if (type === 'gold-mine' || type === 'coal-mine') {
    const target = goldTarget(session, player)
    if (target && (sessionCampaignSlot(session) || mission?.startsWith('skirmish-gold-'))) return surveyedMineSite(observe(session, player), type, target)
  }
  if (type !== 'woodcutter' || (sessionCampaignSlot(session) !== 'tutorial' && mission !== 'duel-elimination-v1' && !mission?.endsWith('-online'))) return findBuildingSite(session, player, type, origin)
  const rule = session.context.building.get(type)!, work = rule.workflow
  if (work.kind !== 'harvest') return findBuildingSite(session, player, type, origin)
  const known = observe(session, player)
  return findBuildingSite(session, player, type, origin, site =>
    area(known, site, work.radius).filter(tile => known.object(tile) === work.object).length >= rule.outputs[work.output]!)
}

export function mapName(session: Session | null): string {
  const id = session?.identity.content.id
  if (id === HIGH_MEADOW) return 'High Meadow'
  if (id?.startsWith('daily:')) return `Daily Challenge · ${id.slice('daily:'.length)}`
  if (id?.startsWith('puzzle:')) return `Daily Puzzle · ${id.slice('puzzle:'.length)}`
  if (id?.startsWith('demo:')) return 'Original tutorial map'
  if (id?.startsWith('user-map:')) return 'Imported map'
  if (id === 'custom-scenario') return 'Custom scenario'
  if (id?.startsWith('rival')) return 'Computer rival'
  if (id?.startsWith('duel')) return 'Online duel'
  const slot = sessionCampaignSlot(session)
  if (slot) return CAMPAIGN_BY_SLOT.get(slot)!.title
  if (session?.state.mission?.definition.id.startsWith('skirmish-')) return 'Skirmish match'
  if (session?.state.mission) return 'Custom scenario'
  return 'Generated landscape'
}

function generatedSeed(session: Session): number | null {
  const { id, digest } = session.identity.content
  // Generated skirmishes keep the original seed in the mission, even as the RNG advances.
  if (id === 'generated' || id === HIGH_MEADOW) {
    const skirmish = /^skirmish-(?:elimination|gold|territory|manna|timed-score)-(\d+)$/.exec(session.state.mission?.definition.id ?? '')
    return skirmish ? Number(skirmish[1]) : null
  }
  const seed = /^(generated|rival|duel|daily)[:\-]/.test(id) ? /^seed:(\d+)$/.exec(digest) : null
  return seed ? Number(seed[1]) : null
}
const RIVAL_SIZE = 128
const RIVAL_GUARD: Record<string, number> = { swordsman: 4, bowman: 2 }
export { BOARDING_REACH, embarkCandidates } from '@stacksjs/ts-game-engine/command/ferry'

export { RIVAL_MILITARY } from './local-game'

/** Two Roman settlements on a wider generated landscape; the second is the economic computer player. */
export function rivalSession(seed: number): Session {
  const map = generateMap(rules, RIVAL_SIZE, RIVAL_SIZE, seed)
  const west = findStart(rules, map, { x: 34, y: 64 }, 10), east = findStart(rules, map, { x: 94, y: 64 }, 10)
  if (!west || !east || Math.abs(west.x - east.x) < 40) throw new Error('This landscape has no room for two settlements. Start another one.')
  // Both sides start with a small guard so the rival can scout and fight from the outset (unverified start, S3-074).
  const settlers = { ...DEFAULT_START.settlers, ...RIVAL_GUARD }
  return createSession({ rules, map, seed, mission: RIVAL_MISSION, players: [{ name: 'Rome', civilization: 'roman', start: west, settlers }, { name: 'Computer', civilization: 'roman', controller: 'computer', start: east, settlers }], content: { id: `rival-${RIVAL_SIZE}-elimination-v1`, digest: `seed:${seed}` } })
}

/** A Roman start on the Amazons demo's original T1 tutorial map. */
export async function tutorialSession(seed: number): Promise<Session> {
  const asset = await loadOriginalMap('t1')
  const world = worldFromOriginal(rules, asset.input)
  if (!world.players.length) throw new Error('The original tutorial map has no Roman player.')
  return createSession({ rules, map: world.map, seed, players: world.players.slice(0, 1), piles: world.piles, content: { id: `demo:${asset.source.path}`, digest: asset.source.sha256 } })
}

/** The civilizations a generated settlement can be played as, and the engineering profile each plays under. */
export const FACTIONS = {
  roman: { name: 'Rome', profile: ROMAN_ENGINEERING },
  egyptian: { name: 'Egypt', profile: EGYPTIAN_ENGINEERING },
  asian: { name: 'Asia', profile: ASIAN_ENGINEERING },
  amazon: { name: 'The Amazons', profile: AMAZON_ENGINEERING },
} as const
export type Faction = keyof typeof FACTIONS

/** A fresh development settlement on a generated landscape. Not an original map or campaign. */
export function newSession(seed: number, faction: Faction = 'roman'): Session {
  const { name, profile } = FACTIONS[faction]
  const map = generateMap(profile, MAP_SIZE, MAP_SIZE, seed)
  const start = findStart(profile, map, { x: MAP_SIZE / 2, y: MAP_SIZE / 2 }, 10)
  if (!start) throw new Error('This landscape has no room for a settlement. Start another one.')
  prepareFreeSettlement(profile, map, start)
  return createSession({ rules: profile, map, seed, players: [{ name, civilization: faction, start }], content: { id: `generated-${MAP_SIZE}`, digest: `seed:${seed}` } })
}

/** The server advances each turn. The client verifies and presents only its seat's observation. */
export type MatchTurn = SeatPacket
export interface MatchLink {
  /** The seat this browser plays. */
  player: number
  /** Opens the live stream and resolves with the initial seat snapshot. */
  open: (onTurn: (turn: MatchTurn) => void, onStatus: (connected: boolean) => void, onNotice: (text: string) => void) => Promise<{ envelope: unknown, turn: number }>
  /** A fresh seat snapshot after a gap or disagreement. */
  resync: () => Promise<{ envelope: unknown, turn: number }>
  /** Sends one order. The server stamps whose it is and when it runs. */
  order: (type: string, fields: Record<string, unknown>) => Promise<void>
  /** Tells the server this player has left the page. */
  away?: () => Promise<void>
  /** Tells the server this player is back; resolves with the missed updates or a new observation. */
  back?: (lastSeenTurn: number) => Promise<CaughtUp<MatchTurn>>
  close: () => void
}

/** How an online match stands from this copy's side: used by the page's sync badge and by the acceptance checks. */
export interface MatchStatus { turn: number, verified: number, resyncs: number, buildings: number, connected: boolean, rttMs?: number | null }

export interface MountOptions {
  /** A guest game runs the same simulation but never reads or writes the signed-in player's checkpoints. */
  guest?: boolean
  /** An online match: the server's turns drive the simulation instead of the local clock. */
  match?: MatchLink
}

export function mountGame(canvas: HTMLCanvasElement, update: (value: Snapshot) => void, reduceMotion: () => boolean, overview?: HTMLCanvasElement, options: MountOptions = {}) {
  const link = options.match, me = link?.player ?? PLAYER
  let session: Session | null = null, selected: number | null = null, tool: string | null = null, cursor: Point | null = null
  // Pointer movement changes the cursor on the way to the button. Keep the chosen site stable.
  let suggestion: Point | null = null
  let audioFailed = false
  let speed = 1, message = '', disposed = false, sound = false, soundPending = false
  let platform: BrowserPlatform | null = null, assetsReady = false, ready = false, bootError = false, elapsed = 0, sinceUpdate = 0, sinceSave = 0, accumulator = 0
  let playerCatalog: PlayerSlotCatalog = [], playerSlots: readonly number[] = DEFAULT_PLAYER_SLOTS
  let preciseTool: string | null = null
  let followTarget = false
  let jumpedTile: Point | null = null
  let places: ReturnType<typeof createMapPlaces> | null = null
  let tradePick: ((point: Point | null) => void) | null = null
  let prototypeKept = false
  // Computer players act through the same command queue as the person playing.
  let localGame: LocalGame | null = null
  let awaitingOutcome = false
  let lastRecording: Replay | null = null, atlasForReplay: Atlas | null = null
  let pendingOverlay: AtlasOverlay | null = null
  let viewer: ReplayViewer | null = null
  let viewerFailure: ((error: unknown) => void) | null = null
  function closeReplay(): void {
    viewer?.dispose()
    viewer = null
    viewerFailure = null
  }
  let pendingMarch: number[] | null = null
  let lastEnemyFort: number | null = null
  let lastInvader: number | null = null
  let lastStock: StockCursor | null = null
  let statusOverlay = false
  let logisticsHeatmap = false
  let atmosphere: AtmosphereMode = 'daylight'
  let colorblind = isColorblindMode()
  let edgeScroll = false
  let edgePointer: { x: number, y: number } | null = null
  let rallyPoint: Point | null = null
  let autoHealWounded = false
  const matchHistory = createMatchHistory()
  let autoPromote = false
  let autoToolsmith = false
  let idleUnitCycleIndex = 0
  let peacetimeMinutes = 0
  let truceAnnouncedLifted = false
  const knownSoldiers = new Set<number>()
  const patrols: PatrolGroup[] = []
  const bookmarks = new Map<1 | 2 | 3 | 4, CameraBookmark>()
  const minimapPulses: { x: number, y: number, color: string, started: number }[] = []
  const pushMinimapPulse = (point: Point, color: string): void => {
    const now = typeof performance !== 'undefined' ? performance.now() : Date.now()
    minimapPulses.push({ x: point.x, y: point.y, color, started: now })
    if (minimapPulses.length > 8) minimapPulses.shift()
  }
  let lastTacticsTick = -1
  let lastWorkshopSfxAt = 0
  let lastAlertIndex = -1
  let lastSpecialistId: number | null = null
  const productionCaps: Record<string, number> = {}
  let lastSoldierClick: { id: number, at: number } | null = null
  let lastBuildingClick: { id: number, at: number } | null = null
  const timeline = new EconomyTimeline(15, 60)
  const renderer: Renderer = createRenderer(canvas), lifetime = new AbortController()
  // Marked soldiers and numbered groups are interface state; only the orders they produce enter the simulation.
  let troops = createTroops(() => session, me)
  let corner: Point | null = null
  const boxing = () => tool === 'orders:box' || tool === 'orders:add'
  const ordersText = (key: string, vars: Record<string, number> = {}) => t('orders.' + key, accessibility.locale, vars)
  let thief: number | null = null
  let minimap: MinimapOptions = { ...DEFAULT_MINIMAP }, sinceMinimap = 0
  let accessibility = readAccessibility()
  // Until a language is here everything reads in English; this snapshot then switches the page.
  const applyLocale = () => {
    const { locale } = accessibility
    void loadGameLocale(locale).then((loaded) => {
      if (loaded && !disposed && accessibility.locale === locale) emit()
    })
  }
  applyLocale()
  renderer.setQuality(accessibility.graphicsQuality)
  const audio = createWebAudioBackend({ translate: t })
  const audioScheduler = new AudioScheduler(audio, { locale: accessibility.locale, muted: true })
  const applySoundSettings = () => {
    const { volumes, locale, spokenAlerts } = accessibility
    audioScheduler.setLocale(locale)
    for (const channel of ['music', 'ambience', 'sfx', 'voice'] as const)
      audioScheduler.setVolume(channel, volumes[channel] / 100)
    audio.setSpokenAlerts(spokenAlerts)
  }
  let canvasLeft = 0, canvasTop = 0, canvasW = 0, canvasH = 0, overviewW = 0, overviewH = 0
  let canvasRectDirty = true
  const canvasBox = { left: 0, top: 0, width: 0, height: 0, right: 0, bottom: 0, x: 0, y: 0, toJSON() { return this } }
  const markCanvasRectDirty = () => { canvasRectDirty = true }
  const measureCanvas = (): DOMRect => {
    if (canvasRectDirty || canvasW <= 0 || canvasH <= 0) {
      const rect = canvas.getBoundingClientRect()
      canvasLeft = rect.left; canvasTop = rect.top
      canvasW = rect.width; canvasH = rect.height
      canvasRectDirty = false
    }
    canvasBox.left = canvasLeft; canvasBox.top = canvasTop
    canvasBox.x = canvasLeft; canvasBox.y = canvasTop
    canvasBox.width = canvasW; canvasBox.height = canvasH
    canvasBox.right = canvasLeft + canvasW; canvasBox.bottom = canvasTop + canvasH
    return canvasBox as DOMRect
  }
  window.addEventListener('scroll', markCanvasRectDirty, { passive: true, signal: lifetime.signal })
  window.addEventListener('resize', markCanvasRectDirty, { passive: true, signal: lifetime.signal })
  let sinceAmbience = 0
  const spatialAudio = () => {
    if (!session) return undefined
    const rect = measureCanvas()
    const center = renderer.pick(session, rect.width / 2, rect.height / 2, rect)
    return { center, mapWidth: session.state.map.width }
  }
  const weatherOf = (mode: AtmosphereMode) => mode === 'cycle' ? resolveCycleAtmosphere((session?.state.tick ?? 0) * 0.1) : mode
  const refreshAmbience = () => {
    sinceAmbience = 0
    if (!sound || !session || audioScheduler.isSuspended || !accessibility.volumes.ambience) return
    const rect = measureCanvas()
    const at = renderer.pick(session, rect.width / 2, rect.height / 2, rect)
    audioScheduler.updateBiomeMix(sampleViewportAmbience(session, me, at), session.state.tick)
    audioScheduler.setWeather(weatherOf(atmosphere), session.state.tick)
    const now = typeof performance !== 'undefined' ? performance.now() : Date.now()
    if (now - lastWorkshopSfxAt >= 3600) {
      const ws = sampleWorkshopAmbience(session, me, at)
      if (ws) {
        lastWorkshopSfxAt = now
        const zoomPenalty = Math.max(0, Math.min(0.65, (1 - renderer.camera.zoom) * 0.9))
        audioScheduler.triggerWorkshopAmbience(ws.kind, session.state.tick, ws.pan, Math.min(1, ws.distance + zoomPenalty))
      }
    }
  }
  const playerCivMap = (current: Session): ReadonlyMap<number, Faction> => {
    const map = new Map<number, Faction>()
    for (let i = 0; i < current.state.players.length; i++) {
      const p = current.state.players[i]!
      if (p.civilization === 'roman' || p.civilization === 'egyptian' || p.civilization === 'asian' || p.civilization === 'amazon') {
        map.set(p.id, p.civilization)
      }
    }
    return map
  }
  let camGlide: { fromX: number, fromY: number, toX: number, toY: number, started: number, duration: number } | null = null
  const cancelCameraGlide = (): void => { camGlide = null }
  const moveCameraToTile = (tile: Point, elevation: number, smooth: boolean): void => {
    const prevX = renderer.camera.x, prevY = renderer.camera.y
    renderer.home(tile, elevation)
    const targetX = renderer.camera.x, targetY = renderer.camera.y
    const reduced = accessibility.reduceMotion || reduceMotion()
    const dist = Math.hypot(targetX - prevX, targetY - prevY)
    if (!smooth || reduced || dist < 16 || dist > 6000) {
      camGlide = null
      return
    }
    renderer.camera.x = prevX
    renderer.camera.y = prevY
    camGlide = {
      fromX: prevX,
      fromY: prevY,
      toX: targetX,
      toY: targetY,
      started: typeof performance !== 'undefined' ? performance.now() : Date.now(),
      duration: Math.min(220, Math.max(110, Math.round(90 + dist * 0.08))),
    }
    drawDirty = true
  }
  const startLoops = () => {
    if (!session || !sound || audioScheduler.isSuspended) return
    audioScheduler.startMusic(session.state.players[me - 1]!.civilization as Faction, session.state.tick)
    audioScheduler.setWeather(weatherOf(atmosphere), session.state.tick)
    refreshAmbience()
  }
  const audioVisibility = (hidden: boolean) => {
    if (disposed) return
    if (hidden) audioScheduler.suspend()
    else if (audioScheduler.isSuspended) {
      if (session && sound) audioScheduler.updateSession(session.state.events, me, spatialAudio(), playerCivMap(session))
      audioScheduler.resume()
      startLoops()
    }
  }
  document.addEventListener('visibilitychange', () => audioVisibility(document.hidden), { signal: lifetime.signal })
  window.addEventListener('pagehide', () => audioVisibility(true), { signal: lifetime.signal })
  window.addEventListener('pageshow', () => audioVisibility(document.hidden), { signal: lifetime.signal })
  window.addEventListener('focus', () => {
    if (!disposed && sound && !document.hidden) audio.resume?.()
  }, { signal: lifetime.signal })
  // Auto-arm audio on the player's first gesture unless they explicitly muted it.
  let autoArmed = false
  const armAudioOnGesture = () => {
    if (autoArmed || disposed || sound || soundPending || !ready) return
    autoArmed = true
    try {
      if (typeof localStorage !== 'undefined' && localStorage.getItem('settlers:soundMuted') === '1') return
    }
    catch { /* Ignore storage restrictions */ }
    soundPending = true
    void audio.prepare().then(() => {
      if (disposed) return
      audioScheduler.resetSession(session?.state.events ?? [])
      applySoundSettings()
      audioScheduler.setMuted(false)
      sound = true
      startLoops()
    }).catch(() => {
      sound = false
    }).finally(() => {
      soundPending = false
      if (!disposed) emit()
    })
  }
  canvas.addEventListener('pointerdown', armAudioOnGesture, { once: true, passive: true, signal: lifetime.signal })
  canvas.addEventListener('pointerdown', cancelCameraGlide, { passive: true, signal: lifetime.signal })
  canvas.addEventListener('wheel', cancelCameraGlide, { passive: true, signal: lifetime.signal })
  canvas.addEventListener('pointermove', (event: PointerEvent) => {
    if (!edgeScroll || event.pointerType !== 'mouse') { edgePointer = null; return }
    const rect = measureCanvas()
    edgePointer = { x: event.clientX - rect.left, y: event.clientY - rect.top }
  }, { passive: true, signal: lifetime.signal })
  canvas.addEventListener('pointerleave', () => { edgePointer = null }, { passive: true, signal: lifetime.signal })
  const mapInstruction = (): string => {
    if (tool?.startsWith('siege-')) return t(tool.startsWith('siege-attack:') ? 'siege.aim' : 'siege.drive', accessibility.locale)
    if (tool?.startsWith('orders:')) return orderHint()
    if (tool?.startsWith('ship-move:')) return t('map.sail', accessibility.locale)
    if (tool?.startsWith('ship-disembark:')) return t('map.land', accessibility.locale)
    if (tool?.startsWith('trade-target:')) return t('map.deliver', accessibility.locale)
    if (tool === 'trade-point') return t('map.trade', accessibility.locale)
    if (tool?.startsWith('work-area:')) return t('map.work', accessibility.locale)
    if (tool?.startsWith('plot:')) return t('plot.aim', accessibility.locale)
    if (tool?.startsWith('survey:')) return t('geo.aim', accessibility.locale, { id: tool.slice(7) })
    if (tool?.startsWith('claim:')) return t('crew.aim', accessibility.locale)
    if (tool === 'pioneer' || tool === 'geologist') return t('map.' + tool, accessibility.locale)
    if (tool === 'march' || tool === 'mobilize') return t('map.march', accessibility.locale)
    if (tool?.startsWith('sea-landing:')) return t('map.shore', accessibility.locale)
    if (tool?.startsWith('spell:')) return t('faith.target', accessibility.locale)
    if (tool && session?.context.building.has(tool)) return t('play.enter', accessibility.locale, { name: accessibility.locale === 'en' ? catalogItem(session, tool, me)?.name ?? tool : t('building.' + tool, accessibility.locale) })
    return t('map.inspect', accessibility.locale)
  }
  let healerRefusal = ''
  let guardRefusal: { id: number, text: string } | null = null
  let lastAriaLabel = ''
  let placementCacheSession: Session | null = null
  let placementCacheKey = ''
  let placementCacheValue: string | null = null
  const emit = (): void => {
    drawDirty = true
    if (cursor) {
      const pile = session && unclaimedAt(session, me, cursor, accessibility.locale)
      const instruction = pile ? pile + ' ' + mapInstruction() : mapInstruction()
      const label = t('map.tile', accessibility.locale, { x: cursor.x, y: cursor.y, instruction })
      if (lastAriaLabel !== label) { lastAriaLabel = label; canvas.setAttribute('aria-label', label) }
    }
    const dispatch = audioFailed ? t('audio.failed', accessibility.locale) : message || t(ready && assetsReady ? 'play.begin' : 'play.preparing', accessibility.locale)
    const value = snapshot(session, selected, dispatch, speed, tool, sound, ready && assetsReady, troops.selected(), me, accessibility.locale)
    if (session && ready) {
      timeline.record(session, me)
      matchHistory.record(session)
      value.timeline = timeline.list()
    }
    value.canRestart = !options.guest && !link && !value.campaignSlot && !!localGame?.canRestart()
    if (healerRefusal === message) value.clinic.refusal = message
    else healerRefusal = ''
    if (guardRefusal && value.selected?.fort?.id === guardRefusal.id && message === guardRefusal.text)
      value.selected.fort.refusal = guardRefusal.text
    else guardRefusal = null
    value.groups = troops.groupSizes()
    if (thief !== null && !value.thieves.people.some(p => p.id === thief)) {
      thief = null
      if (tool === 'orders:sneak' || tool === 'orders:steal') { tool = null; value.tool = null }
    }
    value.thiefId = thief ?? 0
    value.thiefMarked = thief !== null
    if (tool?.startsWith('plot:')) value.plotSuggestion = suggestion
    const surveyor = tool?.startsWith('survey:') ? Number(tool.slice(7)) : null
    if (surveyor !== null && !value.geologists.some(p => p.id === surveyor && !p.job)) {
      tool = null; value.tool = null; suggestion = null
    }
    value.surveySuggested = !!suggestion && (tool === 'geologist' || !!tool?.startsWith('survey:'))
    if (preciseTool !== tool) preciseTool = null
    if (preciseTool && cursor && session) value.aim = targetPanel(session, me, preciseTool, cursor)
    if (!link && suggestion && tool && session?.context.building.has(tool)) value.suggestedBuilding = accessibility.locale === 'en' ? session?.context.building.get(tool)?.name ?? '' : t('building.' + tool, accessibility.locale)
    if (tool && session?.context.building.has(tool)) {
      const goodsMap: Record<string, number> = {}
      for (const g of value.goods) goodsMap[g.key] = g.amount
      value.placementHint = buildPlacementHint(session, me, tool, cursor, accessibility.locale, goodsMap)
    }
    value.briefing = localGame?.briefing ?? null
    if (value.briefing && localGame) value.lineup = localGame.lineup
    value.audioFailed = audioFailed
    value.soundPending = soundPending
    value.statusOverlay = statusOverlay
    value.logisticsHeatmap = logisticsHeatmap
    value.atmosphere = atmosphere
    value.colorblind = colorblind
    value.edgeScroll = edgeScroll
    value.jukeboxTrack = audioScheduler.getMusicTrack()
    value.rallyPoint = rallyPoint
    value.autoHealWounded = autoHealWounded
    value.autoPromote = autoPromote
    value.autoToolsmith = autoToolsmith
    value.peacetimeMinutes = peacetimeMinutes
    const engineTruceTicks = session?.state.peacetimeUntil ? Math.max(0, session.state.peacetimeUntil - session.state.tick) : 0
    const truceSec = session ? (engineTruceTicks > 0 ? Math.ceil(engineTruceTicks / Math.max(1, session.rules.tickRate)) : truceRemainingSeconds(peacetimeMinutes, session.state.tick)) : 0
    value.peacetimeRemaining = truceSec > 0 ? formatClock(truceSec) : ''
    value.bookmarks = [...bookmarks.values()].sort((a, b) => a.slot - b.slot)
    value.patrolCount = patrols.length
    value.productionCaps = { ...productionCaps }
    if (session && !selected) {
      value.selectedUnit = buildSelectedUnitCard(session, me, troops.selected(), thief, value.clinic.huts.length > 0)
    }
    if (session && session.state.tick !== lastTacticsTick) {
      lastTacticsTick = session.state.tick
      if (peacetimeMinutes > 0 && truceSec === 0 && !truceAnnouncedLifted && session.state.tick > 10) {
        truceAnnouncedLifted = true
        if (sound) audioScheduler.playUi('milestone', session.state.tick)
        message = 'Peacetime truce has ended! Borders are now open for conquest.'
      }
      // Auto-rally newly recruited soldiers to the player's Barracks Rally Flag
      if (rallyPoint) {
        const fresh: number[] = []
        for (const s of session.state.settlers.values()) {
          if (s.owner !== me || !s.soldier) continue
          if (!knownSoldiers.has(s.id)) {
            knownSoldiers.add(s.id)
            if (!s.inside && s.aboard === undefined && knownSoldiers.size > 6) fresh.push(s.id)
          }
        }
        if (fresh.length) {
          send('move-soldiers', { soldiers: fresh, ...marchDestination(session, me, rallyPoint) })
        }
      }
      else {
        for (const s of session.state.settlers.values()) {
          if (s.owner === me && s.soldier) knownSoldiers.add(s.id)
        }
      }
      // Step active A↔B soldier patrols
      if (patrols.length && session.state.tick % 8 === 0) {
        for (const dispatch of advancePatrols(session, me, patrols)) {
          send('move-soldiers', { soldiers: dispatch.ids, ...marchDestination(session, me, dispatch.to) })
        }
      }
      // Auto-retreat critically injured field soldiers to staffed Healer's Huts (singular { soldier } per free hut)
      if (autoHealWounded && session.state.tick % 12 === 0) {
        const freeHuts = value.clinic.huts.filter(h => h.status === 'ready').length
        if (freeHuts > 0) {
          const wounded = findWoundedFieldSoldiers(session, me, 0.45).slice(0, freeHuts)
          for (const id of wounded) send('seek-healing', { soldier: id })
        }
      }
      // Auto-promote lowest-rank soldier class when divine manna reaches the next rank threshold
      if (autoPromote && session.state.tick % 20 === 0) {
        const nextProf = nextAutoPromoteProfession(session, me)
        if (nextProf && !send('promote', { profession: nextProf })) {
          if (sound) audioScheduler.playUi('milestone', session.state.tick)
        }
      }
      // Auto-Toolsmith Emergency Guard: queue one urgent missing tool when an active workplace stalls
      if (autoToolsmith && session.state.tick % 30 === 0) {
        const missingTool = nextUrgentMissingTool(session, me)
        if (missingTool && !send('urgent-tool', { tool: missingTool })) {
          if (sound) audioScheduler.playUi('click', session.state.tick)
        }
      }
      // Enforce player-configured stockpile production caps via legal suspend/resume commands
      if (session.state.tick % 20 === 0 && Object.values(productionCaps).some(c => c > 0)) {
        for (const d of evaluateProductionCaps(session, me, productionCaps)) {
          send('suspend', { building: d.buildingId, suspended: d.suspended })
        }
      }
    }
    if (session && ready && cursor && !tool) {
      const tileIdx = cursor.y * session.state.map.width + cursor.x
      const hoveredId = inspectBuildingAt(session, me, cursor)
      if (hoveredId !== null) {
        const hb = session.state.buildings.get(hoveredId)
        if (hb) {
          const rule = session.context.building.get(hb.type)
          const bName = `${hb.owner !== me ? 'Enemy ' : ''}${rule?.name ?? hb.type}`
          let phase: string
          if (hb.phase === 'active') {
            phase = hb.suspended ? 'Paused' : hb.shortage ? `Needs ${hb.shortage}` : (hb.cycle ?? 0) > 0 ? 'Working' : 'Idle'
          }
          else if (hb.phase === 'leveling') {
            phase = 'Leveling'
          }
          else {
            let totalCost = 0
            if (rule?.cost) {
              for (const k in rule.cost) totalCost += rule.cost[k]!
            }
            const pct = totalCost > 0 ? Math.max(0, Math.min(99, Math.round(((totalCost - hb.workRemaining) / totalCost) * 100))) : 0
            phase = `Under construction ${pct}%`
          }
          const extras: string[] = []
          const maxHp = hb.phase === 'active' && hb.health !== undefined ? maxBuildingHealth(session.context, hb) : 0
          if (maxHp > 0 && hb.health !== undefined && hb.health < maxHp) {
            extras.push(`${Math.max(1, Math.round((hb.health / maxHp) * 100))}% HP`)
          }
          if (hb.phase === 'active' && rule?.garrison && (hb.owner === me || session.state.players[me - 1]?.visible[tileIdx] === 1)) {
            const cap = rule.garrison.infantry + rule.garrison.bowmen
            let garrisonCount = 0
            for (const s of session.state.settlers.values()) {
              if (s.inside === hb.id && s.soldier) garrisonCount++
            }
            extras.push(`${garrisonCount}/${cap} garrison`)
          }
          value.hoverTip = extras.length ? `${bName} · ${phase} · ${extras.join(' · ')}` : `${bName} · ${phase}`
        }
      }
      else {
        const viewerP = session.state.players[me - 1]
        if (viewerP?.explored[tileIdx] === 1) {
          const sign = viewerP.signs.find(sg => sg.tile === tileIdx && sg.until > session!.state.tick && sg.good)
          if (sign?.good) {
            value.hoverTip = `Surveyed ${goodName(sign.good)} (${sign.amount} remaining)`
          }
          else {
            const restingId = session.context.index.settlerAt[tileIdx] ?? 0
            let hoveredSettler = restingId ? session.state.settlers.get(restingId) : undefined
            if (hoveredSettler && (hoveredSettler.inside || hoveredSettler.aboard !== undefined || (hoveredSettler.owner !== me && viewerP.visible[tileIdx] !== 1))) {
              hoveredSettler = undefined
            }
            if (!hoveredSettler && viewerP.visible[tileIdx] === 1) {
              for (const s of session.state.settlers.values()) {
                if (s.inside || s.aboard !== undefined) continue
                if (s.x === cursor.x && s.y === cursor.y && (s.owner === me || viewerP.visible[tileIdx] === 1)) {
                  hoveredSettler = s
                  break
                }
              }
            }
            if (hoveredSettler) {
              if (hoveredSettler.soldier) {
                const baseHp = session.context.profession.get(hoveredSettler.profession)?.soldier?.health[(hoveredSettler.soldier.rank ?? 1) - 1] ?? 100
                const maxHp = soldierMaxHealthFor(session.context, hoveredSettler.owner, baseHp)
                const homePt = castle()
                const elevInfo = homePt ? elevationAdvantage(session, cursor, homePt) : null
                const ridgeTag = elevInfo && elevInfo.delta >= 2 ? ` · ${elevInfo.label}` : ''
                value.hoverTip = `${hoveredSettler.owner === me ? '' : 'Enemy '}${hoveredSettler.profession} Rank ${hoveredSettler.soldier.rank} · ${Math.round((hoveredSettler.soldier.health / maxHp) * 100)}% HP${ridgeTag}`
              }
              else {
                value.hoverTip = `${hoveredSettler.profession}${hoveredSettler.cargo ? ' carrying ' + goodName(hoveredSettler.cargo) : ''}`
              }
            }
            else if (viewerP.visible[tileIdx] === 1) {
              const hoveredShip = session.state.ships?.find(sh => sh.x === cursor!.x && sh.y === cursor!.y)
              const hoveredSiege = !hoveredShip ? session.state.siege?.find(eg => eg.x === cursor!.x && eg.y === cursor!.y) : undefined
              const hoveredDonkey = !hoveredShip && !hoveredSiege ? session.state.donkeys?.find(d => d.x === cursor!.x && d.y === cursor!.y) : undefined
              if (hoveredShip) {
                const shipCap = session.rules.buildings.find(r => r.shipyard)?.shipyard?.health ?? 200
                const hpPct = Math.max(1, Math.round((hoveredShip.health / Math.max(1, shipCap)) * 100))
                const label = hoveredShip.kind === 'ferry' ? 'Ferry' : 'Cargo Ship'
                const load = hoveredShip.kind === 'ferry' ? `${hoveredShip.passengers.length} aboard` : `${hoveredShip.cargo.length} cargo`
                value.hoverTip = `${hoveredShip.owner !== me ? 'Enemy ' : ''}${label} · ${hpPct}% HP · ${load}`
              }
              else if (hoveredSiege) {
                const hpPct = Math.max(1, Math.round((hoveredSiege.health / 100) * 100))
                const sLabel = hoveredSiege.kind === 'war-gong' ? 'War Gong' : hoveredSiege.kind[0]!.toUpperCase() + hoveredSiege.kind.slice(1)
                value.hoverTip = `${hoveredSiege.owner !== me ? 'Enemy ' : ''}${sLabel} · ${hpPct}% HP · ${hoveredSiege.ammo} ammo`
              }
              else if (hoveredDonkey) {
                value.hoverTip = `${hoveredDonkey.owner !== me ? 'Enemy ' : ''}Pack Donkey${hoveredDonkey.cargo ? ' carrying ' + goodName(hoveredDonkey.cargo) : ''}`
              }
              else {
                const stackId = session.context.index.groundStackAt[tileIdx] ?? 0
                const st = stackId ? session.state.stacks.get(stackId) : undefined
                if (st && st.amount > 0) {
                  value.hoverTip = `${st.owner === 0 ? 'Unclaimed ' : st.owner !== me ? 'Enemy ' : ''}${st.amount} ${goodName(st.good)}`
                }
                else {
                  const objCode = session.state.map.object[tileIdx] ?? 0
                  if (objCode > 0) {
                    const objRule = session.context.objects[objCode - 1]
                    const amt = session.state.map.objectAmount[tileIdx] ?? 0
                    if (objRule?.id === 'stone' && amt > 0) value.hoverTip = `Stone deposit (${amt} remaining)`
                    else if (objRule?.id === 'tree') value.hoverTip = 'Forest tree'
                    else if (objRule?.id === 'ripe-grain' || objRule?.id === 'field') value.hoverTip = objRule.id === 'ripe-grain' ? 'Ripe grain field' : 'Growing grain field'
                    else if (objRule?.id === 'ripe-vine' || objRule?.id === 'vine') value.hoverTip = objRule.id === 'ripe-vine' ? 'Ripe vineyard' : 'Growing vineyard'
                    else if (objRule?.id === 'ripe-rice' || objRule?.id === 'rice-field') value.hoverTip = objRule.id === 'ripe-rice' ? 'Ripe rice paddy' : 'Growing rice paddy'
                  }
                }
              }
            }
          }
        }
      }
    }
    value.bootError = bootError; value.prototypeKept = prototypeKept; value.minimap = minimap; value.accessibility = accessibility
    if (session && sound) {
      const spatial = spatialAudio()
      audioScheduler.updateSession(session.state.events, me, spatial, playerCivMap(session))
      audioScheduler.updateBattle(session.state.settlers.values(), me, value.invaders, session.state.tick, spatial)
      if (speed > 0) audioScheduler.updateWorkerSounds(session, me, spatial)
    }
    if (link && session) value.match = { turn: lastTurn, verified, resyncs, buildings: session.state.buildings.size, connected: online, rttMs: lastRttMs }
    // A command can finish several ticks before the next objective check.
    // Save the first settled result, including when the clock is then paused.
    if (awaitingOutcome && value.ready && value.outcome !== 'playing' && !loading) {
      awaitingOutcome = false
      sinceSave = 0
      void persist()
    }
    update(value)
  }
  // Keep the observed terrain separate from the camera outline. Panning and
  // zooming still move the outline when the simulation is paused.
  const scratch = overview ? document.createElement('canvas') : null
  const overviewCtx = overview?.getContext('2d') ?? null
  const scratchCtx = scratch?.getContext('2d') ?? null
  let minimapImage: ImageData | null = null
  let lastX = NaN, lastY = NaN, lastZoom = NaN, overviewTick = -1
  let lastOverviewKey = ''
  let lastOverviewSession: Session | null = null
  const drawOverview = (refresh = true): void => {
    if (!scratch || !overview || !overviewCtx || !scratchCtx || !session || !assetsReady) return
    const { map } = session.state, size = minimapSize(map.width, map.height)
    const overviewBucket = Math.floor(session.state.tick / 4)
    const overviewKey = `${overviewBucket}:${session.state.navigation}:${me}:${minimap.territory}:${minimap.buildings ? 1 : 0}:${minimap.settlers}:${size.width}x${size.height}`
    if (refresh && (lastOverviewSession !== session || !minimapImage || overviewKey !== lastOverviewKey)) {
      if (!minimapImage || minimapImage.width !== size.width || minimapImage.height !== size.height)
        minimapImage = new ImageData(size.width, size.height)
      minimapPixelsForSession(session, me, minimap, playerSlots, minimapImage.data as Uint8ClampedArray<ArrayBuffer>)
      if (scratch.width !== size.width || scratch.height !== size.height) {
        scratch.width = size.width; scratch.height = size.height
      }
      scratchCtx.putImageData(minimapImage, 0, 0)
      overviewTick = session.state.tick
      lastOverviewKey = overviewKey
      lastOverviewSession = session
    }
    const camera = renderer.camera
    lastX = camera.x; lastY = camera.y; lastZoom = camera.zoom
    if (overviewW <= 0 || overviewH <= 0) {
      const dpr = Math.min(3, Math.max(2, typeof window !== 'undefined' ? (window.devicePixelRatio || 2) : 2))
      overviewW = Math.round(overview.clientWidth * dpr)
      overviewH = Math.round(overview.clientHeight * dpr)
    }
    const nextW = overviewW || size.width * 3, nextH = overviewH || size.height * 3
    if (overview.width !== nextW || overview.height !== nextH) {
      overview.width = nextW; overview.height = nextH
    }
    overviewCtx.imageSmoothingEnabled = true
    overviewCtx.imageSmoothingQuality = 'high'
    overviewCtx.drawImage(scratch, 0, 0, overview.width, overview.height)
    // The white frame is the playing area currently on screen.
    const rect = measureCanvas(), sx = overview.width / size.width, sy = overview.height / size.height
    drawMinimapOverviewOverlays({
      ctx: overviewCtx,
      session,
      player: me,
      sx,
      sy,
      savedPlaces: places?.list(),
      rallyPoint,
      pulses: minimapPulses,
      reduceMotion: accessibility.reduceMotion,
      selectedBuildingId: selected,
      camera,
      rect,
      pick: (x, y) => renderer.pick(session!, x, y, rect),
    })
  }
  function panOverviewTo(tile: Point): void {
    if (!session || !ready || !assetsReady || viewer) return
    const { map, players } = session.state
    const { x, y } = tile
    if (!Number.isInteger(x) || !Number.isInteger(y) || x < 0 || y < 0 || x >= map.width || y >= map.height) return
    const player = players[me - 1]!, at = y * map.width + x
    cancelCameraGlide()
    renderer.home(tile, player.explored[at] ? perceivedHeight(map, player, at) : 0)
    cursor = tile
    drawOverview(false)
  }
  function visit(tile: Point): void {
    if (!session || !ready || !assetsReady || viewer) return
    const { map, players } = session.state
    const { x, y } = tile
    if (!Number.isInteger(x) || !Number.isInteger(y) || x < 0 || y < 0 || x >= map.width || y >= map.height) return
    const player = players[me - 1]!, at = y * map.width + x
    moveCameraToTile(tile, player.explored[at] ? perceivedHeight(map, player, at) : 0, true)
    renderer.ping(tile)
    cursor = tile
    drawOverview()
    emit()
  }
  const overviewTile = (event: MouseEvent): Point | null => {
    if (!session || !overview) return null
    const rect = overview.getBoundingClientRect(), { map } = session.state, size = minimapSize(map.width, map.height)
    const tile = fromMinimap({ x: Math.floor((event.clientX - rect.left) / rect.width * size.width), y: Math.floor((event.clientY - rect.top) / rect.height * size.height) }, map.height)
    return tile.x < 0 || tile.y < 0 || tile.x >= map.width || tile.y >= map.height ? null : tile
  }
  let overviewDragging = false
  let overviewDragged = false
  overview?.addEventListener('pointerdown', event => {
    if (event.button !== 0) return
    overviewDragging = true
    overviewDragged = false
    if (event.isTrusted) {
      try { overview.setPointerCapture(event.pointerId) }
      catch { /* Ignore synthetic or already-released pointers. */ }
    }
    if (!event.altKey) {
      const tile = overviewTile(event)
      if (tile) {
        overviewDragged = true
        panOverviewTo(tile)
      }
    }
  }, { signal: lifetime.signal })
  overview?.addEventListener('pointermove', event => {
    if (!overviewDragging) return
    const tile = overviewTile(event)
    if (!tile) return
    overviewDragged = true
    panOverviewTo(tile)
  }, { signal: lifetime.signal })
  for (const type of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) {
    overview?.addEventListener(type, () => {
      if (overviewDragging && overviewDragged) emit()
      overviewDragging = false
    }, { signal: lifetime.signal })
  }
  overview?.addEventListener('click', event => {
    if (overviewDragged) { overviewDragged = false; return }
    const tile = overviewTile(event)
    if (!tile) return
    if (event.altKey && session) {
      renderer.effect(session, tile, 'flare')
      if (sound) audioScheduler.playUi('flare', session.state.tick)
      report(`Map flare dropped at (${tile.x}, ${tile.y}).`)
      return
    }
    visit(tile)
  }, { signal: lifetime.signal })
  overview?.addEventListener('contextmenu', event => {
    event.preventDefault()
    if (!session || !ready || !assetsReady) return
    const tile = overviewTile(event)
    if (!tile) return
    if (troops.selected().length > 0) {
      command(tile, modifiers(event))
      pushMinimapPulse(tile, '#f5c542')
      drawOverview(false)
      return
    }
    if (thief !== null && session.state.settlers.has(thief)) {
      report(send('thief', { thief, x: tile.x, y: tile.y, steal: event.altKey }) ?? 'Your thief is on his way.')
      pushMinimapPulse(tile, '#38bdf8')
      drawOverview(false)
      return
    }
    visit(tile)
  }, { signal: lifetime.signal })
  overview?.addEventListener('keydown', event => {
    if (!session || !ready || !assetsReady || event.altKey || event.metaKey || event.ctrlKey) return
    const { width, height } = session.state.map
    const origin = cursor ?? castle() ?? { x: width >> 1, y: height >> 1 }
    const step = event.shiftKey ? 8 : 1
    let { x, y } = origin
    if (event.key === 'ArrowUp') y -= step
    else if (event.key === 'ArrowDown') y += step
    else if (event.key === 'ArrowLeft') x -= step
    else if (event.key === 'ArrowRight') x += step
    else if (event.key === 'Home') { event.preventDefault(); visit(castle() ?? origin); return }
    else if (event.key === 'Enter') { event.preventDefault(); canvas.focus(); return }
    else return
    event.preventDefault()
    visit({ x: Math.max(0, Math.min(x, width - 1)), y: Math.max(0, Math.min(y, height - 1)) })
  }, { signal: lifetime.signal })
  const report = (text: string): void => { audioFailed = false; message = text; emit() }
  function refusal(type: string, building: unknown, text: string) {
    if (type === 'seek-healing') healerRefusal = text
    if (type === 'garrison' && typeof building === 'number') guardRefusal = { id: building, text }
    report(text)
  }
  let checkpoints: Checkpoints | null = null, loading = false
  const requireLocalLaunch = (): void => {
    if (viewer) throw new Error('Close the replay before changing settlements.')
    if (loading) throw new Error('Wait for the saved settlement to load.')
    if (!ready || disposed) throw new Error('The settlement is not ready.')
    if (link) throw new Error('Leave the online match before starting another game.')
  }
  const failBoot = (text: string): void => { bootError = true; report(text) }
  // The castle on generated starts, otherwise the first building or settler an original map gives the player.
  const castle = (): Point | null => {
    if (!session) return null
    let fallback: Point | null = null
    for (const b of session.state.buildings.values()) {
      if (b.owner !== me) continue
      if (b.type === 'castle') return { x: b.x, y: b.y }
      fallback ??= { x: b.x, y: b.y }
    }
    if (fallback) return fallback
    for (const s of session.state.settlers.values()) {
      if (s.owner === me) return { x: s.x, y: s.y }
    }
    return null
  }
  const center = (smooth = false): void => { const c = castle(); if (c && session) moveCameraToTile(c, session.state.map.elevation[c.y * session.state.map.width + c.x]!, smooth) }
  const syncPlayerColors = (next: Session): void => {
    drawDirty = true
    playerSlots = playerSlotsForContent(next.identity.content, next.state.players.length, playerCatalog)
    renderer.setPlayerSlots(playerSlots)
  }
  const adopt = (game: Session | LocalGame): void => {
    pendingMarch = null
    lastEnemyFort = null
    lastInvader = null
    lastStock = null
    timeline.reset()
    const next = 'session' in game ? game.session : game
    const nextLocal = link ? null : 'session' in game ? game : createLocalGame(next)
    if (assetsReady) { try { syncPlayerColors(next) } catch (error) { next.dispose(); throw error } }
    if (localGame?.isRecording()) lastRecording = localGame.stopRecording()
    gestures.cancel()
    corner = null
    preciseTool = null; followTarget = false
    session?.dispose(); session = next; tradePick = null; selected = null; tool = null; suggestion = null; thief = null; accumulator = 0
    // Local groups travel with their settlement. A live match resync
    // replaces the world behind the same private selection controller.
    if (nextLocal) troops = nextLocal.troops
    jumpedTile = null
    places = nextLocal?.places ?? places ?? createMapPlaces(next.state.map)
    localGame = nextLocal
    if (nextLocal && !options.guest) void nextLocal.rememberOpening().catch(() => {})
    awaitingOutcome = !!nextLocal && next.state.mission?.outcome[me] === 'playing'
    audioScheduler.resetSession(next.state.events)
    renderer.invalidate()
    const rescue = next.identity.content.id === HIGH_MEADOW && next.state.tick === PATROL_TICK && !link
    const patrol = rescue ? next.state.settlers.get(WOUNDED_PIKEMAN) : null
    if (patrol && patrol.owner === me) {
      speed = 0
      cursor = { x: patrol.x, y: patrol.y }
      renderer.home(cursor, next.state.map.elevation[patrol.y * next.state.map.width + patrol.x])
    }
    else { center(); cursor = castle() }
    drawOverview()
    startLoops()
  }
  const startLocal = (game: Session | LocalGame, initialSpeed = 1): void => {
    adopt(game)
    checkpoints?.allowReplacement()
    speed = initialSpeed
  }
  const assetsLoaded = loadOriginalAssets(lifetime.signal).then(atlas => {
    if (disposed) return false
    if (pendingOverlay) atlas.overlay = pendingOverlay
    renderer.setAssets(atlas)
    atlasForReplay = atlas
    artLoaded(atlas.frames.keys(), renderer.siegeIcons(), renderer.settlementIcon, renderer.overlayIcon)
    playerCatalog = atlas.playerSlots
    assetsReady = true
    audio.prewarm?.()
    drawOverview()
    emit()
    return true
  }).catch(error => {
    if (!disposed) {
      assetsReady = false
      console.warn('Game graphics failed to load.', error)
      failBoot(t('boot.graphics', accessibility.locale))
    }
    return false
  })

  const send = (type: string, fields: Record<string, unknown>): string | null => {
    if (viewer) return 'Close the replay before giving orders.'
    if (!session) return 'The settlement is not ready.'
    if (link) {
      // Online, the server orders and validates every command. The order runs on the next turn, on every copy at once,
      // so nothing advances here; a refusal comes back with the turn and replaces this optimistic answer.
      const t0 = typeof performance !== 'undefined' ? performance.now() : Date.now()
      link.order(type, fields)
        .then(() => {
          const now = typeof performance !== 'undefined' ? performance.now() : Date.now()
          lastRttMs = Math.max(1, Math.round(now - t0))
        })
        .catch(error => { if (!disposed) refusal(type, fields.building, error instanceof Error ? error.message : 'The order was not sent.') })
      return null
    }
    if (!localGame) return 'The settlement is not ready.'
    const error = localGame.send(type, fields)
    pendingMarch = !error && type === 'move-soldiers' && !fields.append && Array.isArray(fields.soldiers) ? fields.soldiers : null
    return error
  }
  const persist = async (): Promise<void> => {
    if (!checkpoints || !ready || !localGame || loading || disposed) return
    const saving = localGame
    const result = await checkpoints.save(saving.save())
    if (disposed || saving !== localGame) return
    // Success follows the host's acknowledgement of the atomic checkpoint commit.
    report(formatCheckpointSaveResult(result, accessibility.locale))
  }
  const load = async (): Promise<void> => {
    if (!ready || !checkpoints) { report('Device storage is not ready.'); return }
    if (loading || disposed) return
    loading = true
    try {
      const saved = await checkpoints.load(text => { if (!disposed) adopt(restoreLocalGame(text)) })
      if (!disposed) report(t(saved === null ? 'play.empty' : 'play.load', accessibility.locale))
    }
    catch (error) { if (!disposed) report(formatCheckpointLoadError(error)) }
    finally { loading = false }
  }
  const reader = new SeatReader(me)
  const turns: MatchTurn[] = [], early: MatchTurn[] = [], held: MatchTurn[] = []
  let expected = 0, resyncing = false
  let verified = 0, resyncs = 0, lastTurn = 0, online = true, lastRttMs: number | null = null
  const stage = (turn: MatchTurn): void => {
    if (disposed) return
    if (!expected) { early.push(turn); return }
    if (resyncing) {
      if (held.length >= 12) held.shift()
      held.push(turn)
      return
    }
    if (turn.n < expected) return
    if (turn.n > expected) { void resync('A turn was missed.'); return }
    // If requestAnimationFrame is throttled (e.g. background window), drain
    // sequential queued turns in memory instead of forcing a full snapshot resync.
    if (turns.length >= 12 && session) runMatch(true)
    if (turns.length >= 64) { void resync('A turn was missed.'); return }
    expected = turn.n + 1; turns.push(turn)
  }
  // The camera, current tool, unit groups, inspectors and audio scheduler
  // belong to this browser. Replace only the underlying observation.
  let transition: { previous: Session['state'], start: number, duration: number } | undefined
  const motion = (): SeatMotion | undefined => {
    if (!transition || accessibility.reduceMotion || reduceMotion()) return
    const fraction = (elapsed - transition.start) / transition.duration
    if (fraction >= 1) { transition = undefined; return }
    return { previous: transition.previous, fraction }
  }
  const replaceSeat = (frame: unknown, live = false): void => {
    const next = reader.open(frame)
    transition = live && session && !turns.length && next.state.tick > session.state.tick
      ? { previous: session.state, start: elapsed, duration: (next.state.tick - session.state.tick) / next.rules.tickRate }
      : undefined
    session?.dispose()
    session = next
    if (selected !== null && next.state.buildings.get(selected)?.owner !== me) selected = null
    if (live && sound) audioScheduler.updateWorkerSounds(next, me, spatialAudio())
  }
  const adoptWorld = (fresh: { envelope: unknown, turn: number }): void => {
    if (fresh.turn < lastTurn) return
    replaceSeat(fresh.envelope)
    if (session) audioScheduler.resetSession(session.state.events)
    lastTurn = fresh.turn
    const newer = turns.filter(turn => turn.n > fresh.turn)
    turns.length = 0
    expected = fresh.turn + 1
    for (const turn of newer) stage(turn)
    emit()
  }
  let presence: Presence<MatchTurn> | null = null
  const resync = async (why: string): Promise<void> => {
    if (!link || resyncing || disposed) return
    resyncing = true; resyncs++; report(`${why} Catching up with the match...`)
    let recovered = false
    try {
      const t0 = typeof performance !== 'undefined' ? performance.now() : Date.now()
      const fresh = await link.resync()
      lastRttMs = Math.max(1, Math.round((typeof performance !== 'undefined' ? performance.now() : Date.now()) - t0))
      if (disposed) return
      adoptWorld(fresh)
      recovered = true
      report('Back in step with the match.')
    }
    catch (error) { if (!disposed) report(error instanceof Error ? error.message : 'Could not rejoin the match.') }
    finally {
      resyncing = false
      const queued = held.splice(0)
      if (recovered && !disposed) {
        queued.sort((a, b) => a.n - b.n)
        for (const turn of queued) stage(turn)
      }
    }
  }
  const joinMatch = async (): Promise<void> => {
    if (!link || !await assetsLoaded || disposed) return
    try {
      const t0 = typeof performance !== 'undefined' ? performance.now() : Date.now()
      const first = await link.open(turn => presence ? presence.receive(turn) : stage(turn), (connected) => {
        online = connected
        if (disposed) return
        report(connected ? 'Connected to the match.' : 'Connection lost. Reconnecting...')
        // The turns sent while the stream was down are asked for, instead of waiting for the next one to show the gap.
        if (connected) void presence?.reconnected()
      }, text => { if (!disposed) report(text) })
      lastRttMs = Math.max(1, Math.round((typeof performance !== 'undefined' ? performance.now() : Date.now()) - t0))
      if (disposed) return
      const initial = reader.open(first.envelope)
      lastTurn = first.turn
      adopt(initial)
      expected = first.turn + 1
      for (const turn of early.splice(0).sort((a, b) => a.n - b.n)) stage(turn)
      ready = true
      // The server holds the match for a player who leaves the page, and hands back what they missed.
      const here = presence = createPresence(link, { seen: () => expected - 1, stage, adopt: (world) => { if (!disposed) adoptWorld(world) }, report: (text) => { if (!disposed) report(text) } })
      document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') here.hidden(); else void here.shown() }, { signal: lifetime.signal })
      window.addEventListener('beforeunload', () => here.hidden(), { signal: lifetime.signal })
      window.addEventListener('pagehide', () => here.hidden(), { signal: lifetime.signal })
      // A page that was reloaded or closed told the server it left. This one says it is here, so the match is not
      // held for a player who is already back.
      void here.reconnected()
      const position = castlePosition(initial.identity.content.id.startsWith('duel-'), me)
      message = `The match has started. You hold the ${position.toLowerCase()} castle.`
      emit()
    }
    catch (error) {
      if (disposed) return
      // A snapshot made under other rules or content cannot be played here; say so rather than show the raw save error.
      link.close()
      failBoot(error instanceof SaveError ? 'This match runs on game rules this version of the page does not have. Reload the page to get the latest version, then rejoin.' : error instanceof Error ? error.message : 'Could not join the match.')
    }
  }
  const runMatch = (drainAll = false): void => {
    if (resyncing || !turns.length || !session) return
    const burst = drainAll ? turns.length : turns.length > 8 ? turns.length - 2 : turns.length > 4 ? 3 : 1
    let applied = false
    for (let i = 0; i < burst && turns.length; i++) {
      const next = turns.shift()!
      const previousTick = session.state.tick
      try { replaceSeat(next, !drainAll) }
      catch { turns.length = 0; void resync('A player update could not be verified.'); return }
      applied = true
      verified++
      lastTurn = next.n
      for (const result of session.state.results) {
        if (!result.ok && result.tick >= previousTick)
          refusal(result.type, 'building' in result ? result.building : undefined, result.reason ?? 'That order was refused.')
      }
    }
    if (applied && drainAll) emit()
  }
  void createBrowserPlatform({ namespace: 'the-settlers-iii-remake' }).then(async host => {
    if (disposed) { host.dispose(); return }
    platform = host
    if (link) { await joinMatch(); return }
    if (options.guest) {
      if (!await assetsLoaded || disposed) return
      if (!session) { try { adopt(newSession(1 + Math.floor(Math.random() * 1_000_000))) } catch (error) { failBoot(error instanceof Error ? error.message : 'Could not start a settlement.'); return } }
      ready = true; emit()
      return
    }
    checkpoints = createCheckpoints(browserCheckpointStore(host), SAVE_PREFIX, LEGACY_SAVE_KEY)
    // Resolve presentation before adopting saved content. An unavailable original
    // mapping leaves its checkpoint intact instead of starting a replacement.
    if (!await assetsLoaded || disposed) return
    // The optional Riverlands notice must never block loading the actual settlement.
    void host.call('Storage', 'get', [PROTOTYPE_KEY], lifetime.signal).then(value => {
      if (!disposed && value) { prototypeKept = true; if (ready) emit() }
    }).catch(() => {})
    let resumed: LocalGame | null = null
    try {
      await checkpoints.load(text => { if (!disposed) resumed = restoreLocalGame(text) })
    }
    catch (error) { if (!disposed) message = `${error instanceof SaveError ? error.message : 'Could not read the saved settlement.'} You can keep playing. ${SAVE_PROTECTED}` }
    if (disposed) return
    if (resumed) {
      try { adopt(resumed); message = t('play.restored', accessibility.locale) }
      catch (error) { failBoot(error instanceof Error ? error.message : 'Could not restore player colors.'); return }
    }
    if (!session) { try { adopt(newSession(1 + Math.floor(Math.random() * 1_000_000))) } catch (error) { failBoot(error instanceof Error ? error.message : 'Could not start a settlement.'); return } }
    ready = true
    host.emit((type, payload) => { if (type === 'APP_STATE' && (payload as { state: string }).state === 'background') void persist() })
    emit()
  }).catch(async () => {
    if (link) { await joinMatch(); return }
    if (!await assetsLoaded || disposed) return
    if (!session) { try { adopt(newSession(1 + Math.floor(Math.random() * 1_000_000))) } catch (error) { failBoot(error instanceof Error ? error.message : 'Could not start a settlement.'); return } }
    ready = true; report(t('play.noStorage', accessibility.locale))
  })
  const act = (releaseTool = false): void => {
    if (!cursor || !session) return
    if (tool?.startsWith('orders:')) {
      targetOrder(cursor)
      return
    }
    if (tool === 'trade-point' && tradePick) {
      const pick = tradePick
      tool = null; tradePick = null
      report(`Route point marked at (${cursor.x}, ${cursor.y}).`)
      pick({ x: cursor.x, y: cursor.y })
      return
    }
    if (tool?.startsWith('work-area:')) {
      const error = send('work-area', { building: Number(tool.slice(10)), x: cursor.x, y: cursor.y })
      if (!error) {
        tool = null
        if (sound) audioScheduler.playUi('work-area', session.state.tick)
      }
      report(error ?? t('map.moved', accessibility.locale))
      return
    }
    if (tool?.startsWith('siege-move:') || tool?.startsWith('siege-attack:')) {
      const id = Number(tool.split(':')[1])
      const view = session.view(me)
      const engine = view.siege?.find(e => e.owner === me && e.id === id)
      if (!engine) { tool = null; report(t('siege.lost', accessibility.locale)); return }
      const target = siegeTargetAt(view, session.rules, cursor)
      if (!target && tool.startsWith('siege-attack:')) { report(t('siege.noTarget', accessibility.locale)); return }
      if (target && !engine.ammo) { tool = null; report(t('siege.empty', accessibility.locale)); return }
      const error = target
        ? send('attack-siege', { siege: [id], building: target.id })
        : send('move-siege', { siege: [id], x: cursor.x, y: cursor.y })
      if (!error) tool = null
      report(error ?? t(target ? 'siege.engage' : 'siege.roll', accessibility.locale, { id, x: cursor.x, y: cursor.y }))
      return
    }
    if (tool?.startsWith('plot:')) {
      const [, id, building] = tool.split(':')
      const error = send('claim-site', { building, settler: Number(id), x: cursor.x, y: cursor.y })
      if (!error) { tool = null; suggestion = null }
      report(error ?? t('plot.sent', accessibility.locale))
      return
    }
    if (tool?.startsWith('survey:')) {
      const settler = Number(tool.slice(7))
      const error = send('geologist', { action: 'survey', settler, x: cursor.x, y: cursor.y })
      if (!error) { tool = null; suggestion = null }
      report(error ?? t('geo.sent', accessibility.locale, { id: settler, x: cursor.x, y: cursor.y }))
      return
    }
    if (tool?.startsWith('claim:')) {
      const error = send('specialists', { profession: 'pioneer', count: 1, settler: Number(tool.slice(6)), x: cursor.x, y: cursor.y })
      if (!error) tool = null
      report(error ?? t('crew.sent', accessibility.locale))
      return
    }
    if (tool?.startsWith('ship-move:')) {
      const shipId = Number(tool.slice(10))
      if (session.state.ships?.some(sh => sh.owner === me && sh.id === shipId && sh.route)) {
        tool = null
        report('This ship is on a trade route. Stop its orders under Goods > Transport before sailing.')
        return
      }
      const error = send('move-ship', { ship: shipId, x: cursor.x, y: cursor.y })
      if (!error) tool = null
      report(error ?? `Vessel #${shipId} sailing to (${cursor.x}, ${cursor.y}).`)
      return
    }
    if (tool?.startsWith('ship-disembark:')) {
      const shipId = Number(tool.slice(15))
      const error = send('disembark-ship', { ship: shipId, x: cursor.x, y: cursor.y })
      if (!error) tool = null
      report(error ?? `Ferry #${shipId} disembarking near (${cursor.x}, ${cursor.y}).`)
      return
    }
    if (tool?.startsWith('sea-landing:')) {
      const [, rawId, goods] = tool.split(':')
      const landing = shoreLandingOrder(session, me, Number(rawId), goods ?? 'plank', cursor)
      const error = 'error' in landing ? landing.error : send('sea-route', landing.fields)
      if (!error) tool = null
      report(error ?? `Cargo ship #${'ship' in landing ? landing.ship : 0} will land ${(goods ?? 'plank').split('+').map(good => `${SHORE_LANDING_AMOUNT} ${good}`).join(' and ')} near (${cursor.x}, ${cursor.y}).`)
      return
    }
    if (tool?.startsWith('trade-target:')) {
      const [, rawId, good] = tool.split(':')
      const buildingId = Number(rawId)
      const error = send('trade-route', tradeRouteOrder(buildingId, cursor, [{ good: good ?? 'plank', amount: -1 }]))
      if (!error) tool = null
      report(error ?? `Overland ${good ?? 'plank'} trade route set to (${cursor.x}, ${cursor.y}).`)
      return
    }
    if (tool?.startsWith('barracks-rally:')) {
      const buildingId = Number(tool.slice(15))
      const error = send('set-rally', { building: buildingId, x: cursor.x, y: cursor.y })
      if (!error) {
        tool = null
        renderer.ping(cursor, 'gold')
        renderer.popup(session, cursor, 'Rally Flag', '#fde68a')
        if (sound) audioScheduler.playUi('rally', session.state.tick)
      }
      report(error ?? `Barracks rally banner planted at (${cursor.x}, ${cursor.y}).`)
      return
    }
    if (tool === 'rally') {
      rallyPoint = { x: cursor.x, y: cursor.y }
      tool = null
      renderer.ping(rallyPoint, 'gold')
      if (sound) audioScheduler.playUi('rally', session.state.tick)
      report(`Barracks rally point set at (${rallyPoint.x}, ${rallyPoint.y}). New recruits will assemble here.`)
      return
    }
    if (tool === 'patrol') {
      let ids = ashore(session, troops.selected())
      if (!ids.length) { troops.field(''); ids = ashore(session, troops.selected()) }
      ids = marchingParty(session, me, ids)
      tool = null
      if (!ids.length) { report('Select soldiers first to start a patrol route.'); return }
      let sx = 0, sy = 0, n = 0
      for (const id of ids) { const u = session.state.settlers.get(id); if (u) { sx += u.x; sy += u.y; n++ } }
      const from = n ? { x: Math.round(sx / n), y: Math.round(sy / n) } : (castle() ?? cursor)
      const to = { x: cursor.x, y: cursor.y }
      patrols.push({ soldierIds: ids.slice(), a: from, b: to, headingToB: true })
      send('move-soldiers', { soldiers: ids, ...marchDestination(session, me, to) })
      renderer.ping(to, 'move')
      if (sound) audioScheduler.playUi('order', session.state.tick)
      report(`${ids.length} soldiers patrolling between (${from.x}, ${from.y}) and (${to.x}, ${to.y}).`)
      return
    }
    if (tool?.startsWith('spell:')) {
      const [, spell, id] = tool.split(':')
      const view = session.view(me)
      const priest = view.settlers.find(p => p.id === Number(id) && p.owner === me && p.profession === session!.rules.religion?.priest)
      const chosen = view.religion?.interventions.find(i => i.id === spell)
      const at = cursor
      tool = null
      if (!priest || priest.inside || priest.aboard || priest.cast || !chosen) { report(t('faith.unavailable', accessibility.locale)); return }
      const missing = chosen.cost - view.religion!.manna
      if (missing > 0) { report(t('faith.short', accessibility.locale, { n: missing })); return }
      const error = send('cast', { priest: priest.id, spell, x: at.x, y: at.y })
      const outcome = session.state.events.at(-1)
      if (!error) {
        const lower = (spell ?? '').toLowerCase()
        const pingKind = /burn|fire/.test(lower) ? 'tree-burn'
          : /lightning|thunder|jupiter|bolt/.test(lower) ? 'spell-lightning'
          : /freeze|frost|ice|snow/.test(lower) ? 'spell-freeze'
          : /curse|ban|pest|plague|rot|spoil|weaken|fear/.test(lower) ? 'spell-curse'
          : /forest|bee|growth|fish|nature|wood/.test(lower) ? 'spell-nature' : 'spell'
        renderer.ping(at, pingKind)
        const fx = /freeze|frost|ice|snow/.test(lower) ? 'spell-freeze'
          : /curse|ban|pest|plague|rot|spoil|weaken|fear/.test(lower) ? 'spell-curse' : 'spell-bless'
        renderer.effect(session, at, fx)
        renderer.popup(session, at, `✦ ${chosen.name}`, '#fde68a')
        if (sound) audioScheduler.playSpell(spell ?? '', session.state.tick)
      }
      if (error) report(error)
      else if (link) report(t('faith.sent', accessibility.locale))
      else if (session.state.settlers.get(priest.id)?.cast) report(t('faith.walking', accessibility.locale, { id: priest.id, x: at.x, y: at.y }))
      else report(outcome?.player === me && (outcome.type === 'intervention' || outcome.type === 'spell-failed') ? outcome.text : t('faith.sent', accessibility.locale))
      return
    }
    if (tool === 'march' || tool === 'mobilize') {
      // Soldiers standing outside obey first; otherwise garrisons send all but their last soldier.
      const all = [...session.state.settlers.values()].filter(s => s.owner === me && s.soldier)
      const own = all.filter(s => s.aboard === undefined)
      const outside = own.filter(s => !s.inside), marked = troops.selected()
      const soldiers = tool === 'mobilize' ? own.map(s => s.id)
        : marked.length ? ashore(session, marked) : (outside.length ? outside : own).map(s => s.id)
      if (!soldiers.length && all.length) {
        report('Land your soldiers before sending them inland.')
        return
      }
      if (!soldiers.length) { report('You have no soldiers yet. Build a barracks and recruit some.'); return }
      const enemy = visibleFortAt(session, me, cursor)
      const error = enemy ? send('attack', { soldiers, building: enemy.id }) : send('move-soldiers', { soldiers, ...marchDestination(session, me, cursor) })
      if (!error) {
        renderer.ping(cursor, enemy ? 'attack' : 'move')
        if (sound) audioScheduler.playUi('order', session.state.tick)
        if (releaseTool) tool = null
      }
      report(error ?? (enemy ? 'Your soldiers march to attack.' : 'Your soldiers march there and hold the position.'))
      return
    }
    if (tool === 'pioneer' || tool === 'geologist') {
      const error = send('specialists', { profession: tool, x: cursor.x, y: cursor.y, count: 1 })
      const profession = tool
      if (!error) {
        suggestion = null
        if (releaseTool) tool = null
      }
      report(error ?? t(profession === 'geologist' ? 'map.sentGeo' : 'map.sentPioneer', accessibility.locale))
      return
    }
    if (tool) {
      const { x, y } = cursor, building = tool
      const error = send('build', { building, x, y })
      const name = catalogItem(session, building, me)?.name ?? building
      if (!error) {
        suggestion = null
        if (releaseTool) tool = null
        if (sound) audioScheduler.playUi('place', session.state.tick)
        // A paused game may have no further update after the dispatch.
        if (!link) selected = [...session.state.buildings.values()].find(b => b.owner === me && b.x === x && b.y === y && b.type === building)?.id ?? null
      }
      else if (sound) {
        audioScheduler.playUi('reject', session.state.tick)
      }
      const placedText = t('play.placed', accessibility.locale, { name: accessibility.locale === 'en' ? name : t('building.' + building, accessibility.locale) })
      report(error ?? (!releaseTool && tool === building ? `${placedText} (Shift held — click to place another)` : placedText))
      return
    }
    const picked = inspectBuildingAt(session, me, cursor)
    if (picked !== null) {
      const now = typeof performance !== 'undefined' ? performance.now() : Date.now()
      const isDoubleClick = lastBuildingClick !== null && lastBuildingClick.id === picked && (now - lastBuildingClick.at) <= 360
      const clickedBuilding = session.state.buildings.get(picked)
      if (isDoubleClick && clickedBuilding && clickedBuilding.owner === me) {
        const sameType = [...session.state.buildings.values()]
          .filter(b => b.owner === me && b.type === clickedBuilding.type)
          .sort((a, b) => a.id - b.id)
        if (sameType.length > 1) {
          const idx = sameType.findIndex(b => b.id === picked)
          const next = sameType[(idx + 1) % sameType.length]!
          selected = next.id
          lastBuildingClick = { id: next.id, at: now }
          visit({ x: next.x, y: next.y })
          return
        }
      }
      selected = picked
      lastBuildingClick = { id: picked, at: now }
      if (sound && clickedBuilding) {
        if (clickedBuilding.phase === 'active') audioScheduler.playBuildingSignature(clickedBuilding.type, session.state.tick)
        else audioScheduler.playUi('select', session.state.tick)
      }
    }
    else {
      selected = null
      lastBuildingClick = null
    }
    const pile = !selected && unclaimedAt(session, me, cursor, accessibility.locale)
    if (pile) report(pile)
    else emit()
  }

  const placeOnce = (event: MouseEvent | KeyboardEvent) => !event.shiftKey && !!tool && (tool === 'pioneer' || tool === 'geologist' || !!session?.context.building.has(tool))
  const modifiers = (event: MouseEvent | KeyboardEvent) => ({ shift: event.shiftKey, alt: event.altKey, ctrl: event.ctrlKey || event.metaKey })
  /** Own units on the map with their canvas positions, matching the scene without scanning map tiles. */
  const unitsOnScreen = () => {
    if (!session) return { soldiers: [] as { id: number, at: Point }[], thieves: [] as { id: number, at: Point }[], vehicles: [] as { id: number, kind: 'siege' | 'ship', at: Point }[] }
    const units = ownUnitViews(session, me, motion(), accessibility.reduceMotion || reduceMotion())
    return {
      soldiers: units.soldiers.map(u => ({ id: u.id, at: renderer.screen(u.view) })),
      thieves: units.thieves.map(u => ({ id: u.id, at: renderer.screen(u.view) })),
      vehicles: units.vehicles.map(u => ({ id: u.id, kind: u.kind, at: renderer.screen(u.view) })),
    }
  }
  const soldiersOnScreen = (): { id: number, at: Point }[] => unitsOnScreen().soldiers
  const vehicleAt = (point: Point, vehicles = unitsOnScreen().vehicles): { id: number, kind: 'siege' | 'ship' } | null => {
    const z = renderer.camera.zoom
    const hits = vehicles.filter(({ at }) => Math.abs(point.x - at.x) <= 14 * z && point.y >= at.y - 24 * z && point.y <= at.y + 8 * z)
    return hits.sort((a, b) => Math.hypot(point.x - a.at.x, point.y - a.at.y + 8 * z) - Math.hypot(point.x - b.at.x, point.y - b.at.y + 8 * z) || a.id - b.id)[0] ?? null
  }
  const soldierAt = (point: Point, people = soldiersOnScreen()): number | null => {
    const z = renderer.camera.zoom
    const hits = people.filter(({ at }) => Math.abs(point.x - at.x) <= 9 * z && point.y >= at.y - 32 * z && point.y <= at.y + 4 * z)
    return hits.sort((a, b) => Math.hypot(point.x - a.at.x, point.y - a.at.y + 14 * z) - Math.hypot(point.x - b.at.x, point.y - b.at.y + 14 * z) || a.id - b.id)[0]?.id ?? null
  }
  const command = (target: Point, mods: ReturnType<typeof modifiers>, fromMenu = false): void => {
    const order = troops.order(target, mods)
    if (!order) { report('Mark soldiers first: click one, or drag a rectangle around them.'); return }
    if (!session) return
    const { type, ...fields } = order
    if (type === 'attack' && peacetimeMinutes > 0 && truceRemainingSeconds(peacetimeMinutes, session.state.tick) > 0) {
      const rem = formatClock(truceRemainingSeconds(peacetimeMinutes, session.state.tick))
      if (sound) audioScheduler.playUi('reject', session.state.tick)
      report(`Peacetime truce active (${rem} remaining) — hostile attacks are disabled until the truce lifts.`)
      return
    }
    const landed = ashore(session, order.soldiers)
    if (!landed.length) { report(ordersText('disembark')); return }
    fields.soldiers = marchingParty(session, me, landed)
    if (!fields.soldiers.length) { report(ordersText('lastGuard')); return }
    const error = send(type, fields)
    if (!error) renderer.ping(target, type === 'attack' ? 'attack' : 'move')
    if (fromMenu) {
      if (!error) tool = null
      report(error ?? ordersText(link ? 'requested' : 'sent', { count: fields.soldiers.length }))
      return
    }
    const how = type === 'attack' ? 'march to attack' : 'mode' in fields && fields.mode === 'patrol' ? 'patrol between here and there' : 'append' in fields ? 'add that waypoint' : 'mode' in fields && fields.mode === 'forced' ? 'march there, ignoring enemies' : 'march there'
    report(error ?? `${fields.soldiers.length} ${fields.soldiers.length === 1 ? 'soldier will' : 'soldiers will'} ${how}.`)
  }
  function orderHint(): string {
    if (boxing()) return ordersText(corner ? 'second' : 'first')
    if (tool === 'orders:type') return ordersText('chooseType')
    return ordersText('target')
  }

  function confirmAim(): void {
    if (!session || !ready || !assetsReady || !preciseTool || preciseTool !== tool || !cursor || viewer) return
    if (session.context.building.has(tool) && session.placement(me, tool, cursor.x, cursor.y)) { emit(); return }
    canvas.focus({ preventScroll: true })
    act(true)
  }

  function cancelOrder(): void {
    gestures.cancel()
    corner = null
    suggestion = null
    const pick = tool === 'trade-point' ? tradePick : null
    tradePick = null
    tool = null
    report(ordersText('cancelled'))
    if (pick) pick(null)
    else canvas.focus({ preventScroll: true })
  }

  function cornerBand() {
    if (!corner || !cursor || !session || !boxing()) return null
    const a = renderer.tileScreen(session, me, corner)
    const b = renderer.tileScreen(session, me, cursor)
    return { x0: a.x, y0: a.y, x1: b.x, y1: b.y }
  }

  function selectArea(rect: { x0: number, y0: number, x1: number, y1: number }, mods: { shift: boolean }, touch: boolean): void {
    thief = null
    const { x0, y0, x1, y1 } = rect, z = renderer.camera.zoom
    const inside = soldiersOnScreen().filter(({ at }) => at.x >= Math.min(x0, x1) && at.x <= Math.max(x0, x1) && at.y - 14 * z >= Math.min(y0, y1) && at.y - 14 * z <= Math.max(y0, y1)).map(s => s.id)
    const explicit = boxing()
    troops.band(inside, { shift: mods.shift || tool === 'orders:add' })
    if (explicit) { tool = null; corner = null }
    const count = troops.selected().length
    if (touch || explicit) report(ordersText(inside.length ? 'marked' : 'empty', { count }))
    else report(count ? `${count} soldiers marked. Right-click to move them; hold Ctrl to ignore enemies, Shift to add waypoints, Alt to patrol.` : 'No soldiers in that area.')
  }

  function targetOrder(tile: Point, at?: Point): void {
    if (!session || !tool) return
    if (boxing()) {
      if (!corner) { corner = tile; report(orderHint()); return }
      const rect = cornerBand()
      if (rect) selectArea(rect, { shift: false }, true)
      return
    }
    const action = tool.slice('orders:'.length)
    if (action === 'type') {
      const hit = soldierAt(at ?? renderer.tileScreen(session, me, tile))
      if (!hit) { report(ordersText('chooseType')); return }
      thief = null
      tool = null
      troops.click(hit, { alt: true })
      report(ordersText('marked', { count: troops.selected().length }))
      return
    }
    if (action === 'sneak' || action === 'steal') {
      if (!thief || !session.state.settlers.get(thief)?.thief) { cancelOrder(); return }
      const error = send('thief', { thief, x: tile.x, y: tile.y, steal: action === 'steal' })
      if (!error) tool = null
      report(error ?? ordersText('thiefSent'))
      return
    }
    if (action === 'attack-move') {
      command(tile, { ctrl: false, alt: false, shift: false }, true)
      return
    }
    command(tile, { ctrl: action === 'forced', alt: action === 'patrol', shift: action === 'waypoint' }, true)
  }

  function useGroup(n: number, store: boolean): void {
    if (!session || !ready) return
    if (tool?.startsWith('orders:')) { tool = null; corner = null }
    if (!store) {
      thief = null
      selected = null
      if (tool !== 'trade-point') { tool = null; suggestion = null }
    }
    const location = troops.key(n, { alt: store })
    if (location) visit(location)
    const count = troops.selected().length
    report(ordersText(store ? 'stored' : location ? 'centered' : count ? 'recalled' : 'unused', { n, count }))
  }

  function wounded(): void {
    troops.wounded()
    const count = troops.selected().length
    report(ordersText(count ? 'injured' : 'healthy', { count }))
  }

  let lastHoverPlacement: string | null | undefined
  const gestures = bindMapGestures(canvas, renderer.camera, lifetime.signal, {
    guest: options.guest,
    select: event => event.button === 0 && (boxing() || (!tool && event.pointerType === 'mouse')),
    hover(event) {
      if (!session || preciseTool || event.pointerType === 'touch') return
      const next = renderer.pick(session, event.clientX, event.clientY, measureCanvas())
      if (!next) return
      if (cursor && cursor.x === next.x && cursor.y === next.y) return
      cursor = next
      if (tool && session.context.building.has(tool)) {
        const reason = session.placement(me, tool, next.x, next.y)
        if (reason !== lastHoverPlacement) {
          lastHoverPlacement = reason
          emit()
        }
      }
      else lastHoverPlacement = undefined
    },
    release: handleRelease,
  })
  function handleRelease(event: PointerEvent, release: MapRelease, at: Point): void {
    if (!ready || !assetsReady || !session) return
    if (preciseTool) {
      const tile = renderer.pick(session, event.clientX, event.clientY)
      if (tile && 'button' in release && release.button === 0) {
        cursor = tile
        followTarget = true
        emit()
      }
      return
    }
    if ('band' in release) {
      selectArea(release.band, modifiers(event), event.pointerType !== 'mouse')
    }
    else if (tool?.startsWith('orders:') && (release.button === 0 || release.button === 2)) {
      cursor = renderer.pick(session, event.clientX, event.clientY)
      if (cursor) targetOrder(cursor, at)
    }
    else if (release.button === 2) {
      cursor = renderer.pick(session!, event.clientX, event.clientY)
      // Right-clicking while placing a building cancels placement (classic Settlers III muscle memory).
      if (tool && session!.context.building.has(tool)) {
        cancelOrder()
        return
      }
      // A marked thief goes where he is sent; with ALT he pilfers there (manual: Moving and Using Thieves).
      if (cursor && thief !== null && session!.state.settlers.has(thief)) report(send('thief', { thief, x: cursor.x, y: cursor.y, steal: event.altKey }) ?? (event.altKey ? 'Your thief sets out to pilfer.' : 'Your thief is on his way.'))
      else if (cursor && (tool?.startsWith('siege-move:') || tool?.startsWith('siege-attack:') || tool?.startsWith('ship-move:') || tool?.startsWith('ship-disembark:'))) act()
      else if (cursor) command(cursor, modifiers(event))
    }
    else if (release.button === 0) {
      cursor = renderer.pick(session!, event.clientX, event.clientY)
      const units = tool ? null : unitsOnScreen()
      const hit = units ? soldierAt(at, units.soldiers) : null
      const sneak = units && hit === null ? soldierAt(at, units.thieves) : null
      const vehicle = units && hit === null && sneak === null ? vehicleAt(at, units.vehicles) : null
      thief = sneak
      if (sneak !== null) {
        troops.clear()
        if (sound) audioScheduler.playUi('select', session!.state.tick)
        report(event.pointerType === 'touch' ? ordersText('thief') : 'Thief marked. Right-click to send him; hold Alt to have him pilfer there.')
      }
      else if (hit !== null) {
        const now = typeof performance !== 'undefined' ? performance.now() : Date.now()
        const isDoubleClick = lastSoldierClick !== null && lastSoldierClick.id === hit && (now - lastSoldierClick.at) <= 360
        lastSoldierClick = { id: hit, at: now }
        if (isDoubleClick && units) {
          const clicked = session!.state.settlers.get(hit)
          const mapWide = event.ctrlKey || event.metaKey || event.altKey
          const rect = measureCanvas()
          const sameClass = clicked
            ? units.soldiers.filter(u => {
                if (session!.state.settlers.get(u.id)?.profession !== clicked.profession) return false
                return mapWide || (u.at.x >= 0 && u.at.x <= rect.width && u.at.y >= 0 && u.at.y <= rect.height)
              }).map(u => u.id)
            : [hit]
          troops.band(sameClass.length ? sameClass : [hit], { shift: event.shiftKey })
        }
        else {
          troops.click(hit, modifiers(event))
        }
        if (sound) audioScheduler.playUi('select', session!.state.tick)
        const count = troops.selected().length
        report(event.pointerType === 'touch' ? ordersText('marked', { count }) : `${count} ${count === 1 ? 'soldier' : 'soldiers'} marked. Right-click where they should go.`)
      }
      else if (vehicle !== null) {
        troops.clear()
        if (sound) audioScheduler.playUi('select', session!.state.tick)
        tool = vehicle.kind === 'siege' ? `siege-move:${vehicle.id}` : `ship-move:${vehicle.id}`
        report(vehicle.kind === 'siege'
          ? `Siege engine #${vehicle.id} selected. Click or right-click open ground to move, or an enemy building to bombard.`
          : `Vessel #${vehicle.id} selected. Click or right-click water to sail there.`)
      }
      else {
        if (!tool && !event.shiftKey) troops.clear()
        act(placeOnce(event))
      }
    }
  }
  canvas.addEventListener('keydown', event => {
    if (!session) return
    const key = event.key
    const hasMod = event.ctrlKey || event.metaKey || event.altKey
    if (!hasMod && (key === 'ArrowUp' || key === 'ArrowDown' || key === 'ArrowLeft' || key === 'ArrowRight')) {
      event.preventDefault()
      const map = session.state.map
      cursor ??= castle() ?? { x: 0, y: 0 }
      if (key === 'ArrowUp') cursor = { x: cursor.x, y: Math.max(0, cursor.y - 1) }
      else if (key === 'ArrowDown') cursor = { x: cursor.x, y: Math.min(map.height - 1, cursor.y + 1) }
      else if (key === 'ArrowLeft') cursor = { x: Math.max(0, cursor.x - 1), y: cursor.y }
      else cursor = { x: Math.min(map.width - 1, cursor.x + 1), y: cursor.y }
      followTarget = true
      emit()
      return
    }
    if (key === 'Enter') {
      event.preventDefault()
      cursor ??= castle() ?? { x: 0, y: 0 }
      if (ready && assetsReady && !event.repeat) {
        if (preciseTool) confirmAim()
        else act(placeOnce(event))
      }
      return
    }
    if (key === 'Tab' && !event.shiftKey && troops.selected().length) {
      // Preserve the wounded filter shortcut, then let Tab leave the map.
      const before = troops.selected().length
      wounded()
      if (troops.selected().length !== before) event.preventDefault()
      return
    }
    const digit = /^Digit([1-9])$/.exec(event.code)
    if (digit && ready && !event.metaKey && !event.shiftKey) {
      event.preventDefault()
      useGroup(Number(digit[1]), event.ctrlKey || event.altKey)
      return
    }
    if (event.code === 'Digit0' && ready && !hasMod) {
      event.preventDefault()
      thief = null
      tool = null; suggestion = null
      troops.field('')
      const count = troops.selected().length
      report(count ? `${count} field ${count === 1 ? 'soldier' : 'soldiers'} marked. Right-click to march or attack.` : 'No soldiers standing in the field.')
      return
    }
    if ((key === ' ' || key === 'p' || key === 'P') && !hasMod) {
      event.preventDefault()
      if (!link) { speed = speed === 0 ? 1 : 0; emit() }
      return
    }
    if (key === 'Escape') {
      if (tool) {
        // A cancelled route point reopens the trade planner.
        event.preventDefault()
        event.stopPropagation()
        cancelOrder()
        return
      }
      gestures.cancel(); tool = null; selected = null; thief = null; troops.clear()
      emit()
      return
    }
    if (!hasMod && (key === 'h' || key === 'H')) {
      cursor = castle(); center()
      if (cursor) renderer.ping(cursor)
      emit()
      return
    }
    if (!hasMod && (key === '+' || key === '=')) {
      event.preventDefault()
      gestures.zoom(1.15)
      drawDirty = true
      return
    }
    if (!hasMod && (key === '-' || key === '_')) {
      event.preventDefault()
      gestures.zoom(1 / 1.15)
      drawDirty = true
      return
    }
    if (!hasMod && !link && (key === '[' || key === ']')) {
      event.preventDefault()
      const ladder = [0, 1, 2, 4] as const
      const idx = ladder.indexOf(speed as 0 | 1 | 2 | 4)
      const nextIdx = key === ']' ? Math.min(ladder.length - 1, Math.max(0, idx) + 1) : Math.max(0, (idx < 0 ? 1 : idx) - 1)
      speed = ladder[nextIdx]!
      emit()
      return
    }
    if (!hasMod && (key === 'a' || key === 'A') && ready) {
      event.preventDefault()
      if (!troops.selected().length) troops.field('')
      if (!troops.selected().length) {
        report('No soldiers standing in the field to attack-move.')
        return
      }
      thief = null
      tool = 'orders:attack-move'
      suggestion = null
      report('Attack-move: click a destination or enemy fort. Soldiers will engage enemies along the way.')
      return
    }
    if (!hasMod && (key === 'z' || key === 'Z')) {
      event.preventDefault()
      const factor = 1 / renderer.camera.zoom
      if (Math.abs(factor - 1) > 0.01) gestures.zoom(factor)
      drawDirty = true
      report('Camera zoom reset to 100%.')
      return
    }
    if (event.altKey && !event.ctrlKey && !event.metaKey && (key === 'b' || key === 'B')) {
      event.preventDefault()
      const ownBuildings = [...session.state.buildings.values()].filter(b => b.owner === me).sort((a, b) => a.id - b.id)
      if (ownBuildings.length) {
        const current = selected !== null ? session.state.buildings.get(selected) : null
        const sameType = current && current.owner === me ? ownBuildings.filter(b => b.type === current.type) : []
        const pool = sameType.length > 1 ? sameType : ownBuildings
        const idx = current ? pool.findIndex(b => b.id === current.id) : -1
        const step = event.shiftKey ? -1 : 1
        const next = pool[(idx + step + pool.length) % pool.length]!
        selected = next.id
        tool = null; suggestion = null; thief = null; troops.clear()
        visit(next)
      }
      return
    }
    if (!hasMod && (key === 'n' || key === 'N')) {
      event.preventDefault()
      const { needs } = workplaces(session, me, selected, accessibility.locale)
      if (needs.length) {
        const idx = selected !== null ? needs.findIndex(item => item.id === selected) : -1
        const next = needs[(idx + 1) % needs.length]!
        selected = next.id
        tool = null; suggestion = null; thief = null; troops.clear()
        visit(next)
        renderer.ping(next, 'alert')
      }
      else report('All active workplaces are supplied and working.')
      return
    }
    if (!hasMod && (key === 'c' || key === 'C')) {
      event.preventDefault()
      const { sites } = workplaces(session, me, selected, accessibility.locale)
      if (sites.length) {
        const idx = selected !== null ? sites.findIndex(item => item.id === selected) : -1
        const next = sites[(idx + 1) % sites.length]!
        selected = next.id
        tool = null; suggestion = null; thief = null; troops.clear()
        visit(next)
        renderer.ping(next, 'gold')
      }
      else report('No construction sites are currently in progress.')
      return
    }
    if (!hasMod && (key === 'm' || key === 'M')) {
      event.preventDefault()
      const forts = garrisons(session, me)
      if (forts.length) {
        const idx = selected !== null ? forts.findIndex(item => item.id === selected) : -1
        const next = forts[(idx + 1) % forts.length]!
        selected = next.id
        tool = null; suggestion = null; thief = null; troops.clear()
        visit(next)
        renderer.ping(next, 'gold')
      }
      else report('No military forts or towers built yet.')
      return
    }
    if (!hasMod && (key === 's' || key === 'S')) {
      void persist()
      return
    }
  }, { signal: lifetime.signal })
  // Keep squad control groups (1–9, 0), attack-move (A), and zoom reset (Z) working even after sidebar clicks steal canvas focus.
  if (typeof window !== 'undefined') {
    window.addEventListener('keydown', event => {
      if (!session || !ready || event.defaultPrevented || event.target === canvas) return
      const el = event.target as HTMLElement | null
      if (el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || el.isContentEditable)) return
      if (canvas.ownerDocument?.querySelector('dialog[open], [role="dialog"]')) return
      const digit = /^Digit([1-9])$/.exec(event.code)
      if (digit && !event.metaKey && !event.shiftKey) {
        event.preventDefault()
        useGroup(Number(digit[1]), event.ctrlKey || event.altKey)
        return
      }
      const hasMod = event.ctrlKey || event.metaKey || event.altKey
      if (hasMod) return
      if (event.code === 'Digit0') {
        event.preventDefault()
        thief = null; tool = null; suggestion = null
        troops.field('')
        const count = troops.selected().length
        report(count ? `${count} field ${count === 1 ? 'soldier' : 'soldiers'} marked. Right-click to march or attack.` : 'No soldiers standing in the field.')
      }
      else if (event.key === 'a' || event.key === 'A') {
        event.preventDefault()
        if (!troops.selected().length) troops.field('')
        if (!troops.selected().length) { report('No soldiers standing in the field to attack-move.'); return }
        thief = null; tool = 'orders:attack-move'; suggestion = null
        report('Attack-move: click a destination or enemy fort. Soldiers will engage enemies along the way.')
      }
      else if (event.key === 'z' || event.key === 'Z') {
        event.preventDefault()
        const factor = 1 / renderer.camera.zoom
        if (Math.abs(factor - 1) > 0.01) gestures.zoom(factor)
        drawDirty = true
        report('Camera zoom reset to 100%.')
      }
    }, { signal: lifetime.signal })
  }
  const emptyMarked: ReadonlySet<number> = new Set()
  let drawDirty = true
  let drawnSession: Session | null = null, drawnTick = -1, drawnTime = -1
  let drawnCamX = NaN, drawnCamY = NaN, drawnCamZoom = NaN, drawnW = -1, drawnH = -1
  let drawnCursorX = NaN, drawnCursorY = NaN, drawnTool: string | null = null, drawnSelected: number | null = null
  let drawnPrecise = false, drawnReduced = false, drawnHasBand = false, drawnAssets = false, drawnMarkedSig = ''
  let drawnMarkedSet: ReadonlySet<number> = emptyMarked
  const resize = new ResizeObserver(entries => {
    if (entries?.length) {
      for (let i = 0; i < entries.length; i++) {
        const entry = entries[i]!
        if (entry.target === canvas) {
          canvasW = entry.contentRect.width
          canvasH = entry.contentRect.height
          canvasRectDirty = true
        }
        else if (entry.target === overview) {
          overviewW = Math.round(entry.contentRect.width) * 2
          overviewH = Math.round(entry.contentRect.height) * 2
        }
      }
    }
    else {
      canvasW = 0; canvasH = 0; overviewW = 0; overviewH = 0; canvasRectDirty = true
    }
    drawDirty = true
    renderer.resize()
    drawOverview()
  })
  resize.observe(canvas)
  if (overview) resize.observe(overview)
  let viewportHidden = false
  const simScale = typeof location !== 'undefined' ? parseSimScale(location.search) : 1
  let guestDrawElapsed = 0, edgeTravel = 0
  const clock = useAnimationFrame(delta => {
    if (viewportHidden) return
    if (viewer) {
      drawDirty = true
      try { viewer.frame(delta, accessibility.reduceMotion || reduceMotion()) }
      catch (error) {
        const failed = viewerFailure
        closeReplay()
        failed?.(error)
      }
      return
    }
    if (sound && (sinceAmbience += delta) >= 750) refreshAmbience()
    if (speed > 0) elapsed += delta / 1000
    if (session && ready && assetsReady && speed > 0) {
      // Fixed simulation ticks make the economy independent of the display refresh rate.
      const tickRate = session.rules.tickRate
      const runSpeed = effectiveSimSpeed(speed, simScale, Boolean(link))
      const budget = frameTickBudget(runSpeed, speed)
      sinceUpdate += delta; sinceSave += delta
      accumulator = Math.min(accumulator + delta / 1000 * runSpeed * tickRate, tickRate * budget.maxAccumulatorFactor)
      const ticks = Math.floor(accumulator)
      if (link) { runMatch(); accumulator = 0 }
      else if (ticks > 0 && localGame) {
        const game = localGame
        accumulator -= advanceFrameTicks(ticks, () => {
          game.advance(1)
          if (pendingMarch) {
            if (marchBlocked(game.session, me, pendingMarch)) message = 'Your soldiers cannot reach that spot. Try nearby open ground.'
            pendingMarch = null
          }
        }, undefined, { maxTicks: budget.maxTicks, budgetMs: budget.budgetMs })
        if (sound) audioScheduler.updateWorkerSounds(game.session, me, spatialAudio())
      }
      if (sinceUpdate >= budget.hudEmitMs) { sinceUpdate = 0; emit() }
      sinceMinimap += delta
      if (sinceMinimap >= 500) { sinceMinimap = 0; drawOverview() }
      if (sinceSave >= 30000) {
        sinceSave = 0
        const rIC = typeof requestIdleCallback === 'function' ? requestIdleCallback : null
        if (rIC) rIC(() => { if (!disposed) void persist() }, { timeout: 2500 })
        else void persist()
      }
    }
    if (session) {
      if (camGlide) {
        const glideNow = typeof performance !== 'undefined' ? performance.now() : Date.now()
        const p = Math.min(1, Math.max(0, (glideNow - camGlide.started) / camGlide.duration))
        const ease = 1 - (1 - p) * (1 - p) * (1 - p)
        renderer.camera.x = Math.round(camGlide.fromX + (camGlide.toX - camGlide.fromX) * ease)
        renderer.camera.y = Math.round(camGlide.fromY + (camGlide.toY - camGlide.fromY) * ease)
        drawDirty = true
        if (p >= 1) camGlide = null
      }
      if (edgeScroll && edgePointer && canvasW > 80 && canvasH > 80 && !gestures.band()) {
        const margin = 28
        let dirX = 0, dirY = 0, edgeDepth = 0
        if (edgePointer.x < margin) { dirX = 1; edgeDepth = Math.max(edgeDepth, (margin - edgePointer.x) / margin) }
        else if (edgePointer.x > canvasW - margin) { dirX = -1; edgeDepth = Math.max(edgeDepth, (edgePointer.x - (canvasW - margin)) / margin) }
        if (edgePointer.y < margin) { dirY = 1; edgeDepth = Math.max(edgeDepth, (margin - edgePointer.y) / margin) }
        else if (edgePointer.y > canvasH - margin) { dirY = -1; edgeDepth = Math.max(edgeDepth, (edgePointer.y - (canvasH - margin)) / margin) }
        if (dirX !== 0 || dirY !== 0) {
          // Smooth ramp-in near the viewport edge and normalized diagonal velocity (1/sqrt(2)) with whole-pixel steps.
          const ramp = 0.45 + 0.55 * Math.min(1, edgeDepth)
          const diag = dirX !== 0 && dirY !== 0 ? 0.70710678 : 1
          edgeTravel += (delta / 1000) * 440 * ramp * diag
          const step = Math.floor(edgeTravel)
          edgeTravel -= step
          if (step > 0) {
            cancelCameraGlide()
            renderer.camera.x += dirX * step
            renderer.camera.y += dirY * step
            drawDirty = true
          }
        }
      }
      if (followTarget && cursor) {
        followTarget = false
        const shift = revealTarget(canvas, renderer.tileScreen(session, me, cursor))
        renderer.camera.x += shift.x
        renderer.camera.y += shift.y
      }
      const { x, y, zoom } = renderer.camera
      if (overview && !speed && session.state.tick !== overviewTick) drawOverview()
      else if (overview && (x !== lastX || y !== lastY || zoom !== lastZoom)) drawOverview(false)
      const reduced = accessibility.reduceMotion || reduceMotion()
      const precise = !!preciseTool || (!!jumpedTile && jumpedTile === cursor)
      const band = gestures.band() ?? cornerBand()
      const markedIds = thief === null ? troops.selected() : [thief]
      const markedSig = markedIds.length === 0 ? '' : markedIds.length === 1 ? String(markedIds[0]) : markedIds.join(',')
      const cx = cursor ? cursor.x : NaN, cy = cursor ? cursor.y : NaN
      const tick = session.state.tick
      const interactiveDirty = drawDirty || renderer.hasActivePings() || !!transition || !!band || drawnHasBand || assetsReady !== drawnAssets
        || session !== drawnSession || x !== drawnCamX || y !== drawnCamY || zoom !== drawnCamZoom
        || canvas.width !== drawnW || canvas.height !== drawnH
        || !Object.is(cx, drawnCursorX) || !Object.is(cy, drawnCursorY)
        || tool !== drawnTool || selected !== drawnSelected
        || precise !== drawnPrecise || reduced !== drawnReduced || markedSig !== drawnMarkedSig
      if (canvas.ownerDocument?.hidden) return
      if (!interactiveDirty && tick === drawnTick && (elapsed === drawnTime || reduced)) return
      // Cap passive background redraws (homepage guest preview at ~20fps, paused idle view at ~15fps)
      // while snapping instantaneously to 60fps on any camera, cursor, selection, or simulation change.
      if (!interactiveDirty && (options.guest || (speed === 0 && tick === drawnTick))) {
        const capMs = options.guest ? 50 : 66
        guestDrawElapsed += delta
        if (guestDrawElapsed < capMs) return
        guestDrawElapsed = 0
      }
      else {
        guestDrawElapsed = 0
      }
      drawDirty = false
      if (markedSig !== drawnMarkedSig) drawnMarkedSet = markedIds.length ? new Set(markedIds) : emptyMarked
      drawnSession = session; drawnTick = tick; drawnTime = elapsed
      drawnCamX = x; drawnCamY = y; drawnCamZoom = zoom; drawnW = canvas.width; drawnH = canvas.height
      drawnCursorX = cx; drawnCursorY = cy; drawnTool = tool; drawnSelected = selected
      drawnPrecise = precise; drawnReduced = reduced; drawnHasBand = !!band; drawnAssets = assetsReady; drawnMarkedSig = markedSig
      let placement: string | null = null
      if (tool && cursor && session.context.building.has(tool)) {
        const pKey = `${me}:${tick}:${session.state.navigation}:${tool}:${cursor.x}:${cursor.y}`
        if (placementCacheSession !== session || placementCacheKey !== pKey) {
          placementCacheSession = session
          placementCacheKey = pKey
          placementCacheValue = session.placement(me, tool, cursor.x, cursor.y)
        }
        placement = placementCacheValue
      }
      if (canvas.style) {
        const retinaCursor = (name: string, hx: number, hy: number, fallback: string): string =>
          `image-set(url('/images/cursors/s3-${name}.png') 1x, url('/images/cursors/s3-${name}@2x.png') 2x) ${hx} ${hy}, ${fallback}`
        let nextCursor = retinaCursor('pointer', 4, 4, 'default')
        const map = session.state.map
        const hoverTile = cursor && cursor.x >= 0 && cursor.y >= 0 && cursor.x < map.width && cursor.y < map.height
          ? cursor.y * map.width + cursor.x
          : -1
        const hoverTerrain = hoverTile >= 0 ? session.context.terrain[map.terrain[hoverTile]!] : undefined
        if (tool && session.context.building.has(tool)) {
          nextCursor = placement === null
            ? retinaCursor('build', 4, 4, 'crosshair')
            : retinaCursor('invalid', 16, 16, 'not-allowed')
        }
        else if (tool === 'orders:attack-move' || tool?.startsWith('siege-attack:') || tool?.startsWith('spell:')) {
          nextCursor = retinaCursor('attack', 4, 4, 'crosshair')
        }
        else if (tool?.startsWith('ship-move:')) {
          nextCursor = hoverTerrain && !hoverTerrain.water
            ? retinaCursor('invalid', 16, 16, 'not-allowed')
            : retinaCursor('move', 16, 16, 'pointer')
        }
        else if (markedIds.length > 0 && !tool) {
          let hostileHover = false
          if (hoverTile >= 0) {
            const viewerState = session.state.players[me - 1]
            const isVis = viewerState?.visible[hoverTile] === 1
            if (isVis) {
              const bid = session.context.index.buildingAt[hoverTile]!
              if (bid > 0) {
                const hb = session.state.buildings.get(bid)
                if (hb && hb.owner !== me && hostile(session.state, me, hb.owner)) hostileHover = true
              }
              if (!hostileHover) {
                const sid = session.context.index.settlerAt[hoverTile]!
                if (sid > 0) {
                  const hs = session.state.settlers.get(sid)
                  if (hs && hs.owner !== me && hostile(session.state, me, hs.owner)) hostileHover = true
                }
              }
            }
          }
          if (hostileHover) {
            nextCursor = retinaCursor('attack', 4, 4, 'crosshair')
          }
          else if (hoverTerrain && (!hoverTerrain.walkable || hoverTerrain.water)) {
            nextCursor = retinaCursor('invalid', 16, 16, 'not-allowed')
          }
          else {
            nextCursor = retinaCursor('move', 16, 16, 'pointer')
          }
        }
        else if (tool?.startsWith('work-area:') || tool?.startsWith('rally:') || tool?.startsWith('ship-disembark:') || tool?.startsWith('siege-move:') || tool?.startsWith('orders:') || thief !== null) {
          nextCursor = hoverTerrain && hoverTerrain.water
            ? retinaCursor('invalid', 16, 16, 'not-allowed')
            : retinaCursor('move', 16, 16, 'pointer')
        }
        if (canvas.style.cursor !== nextCursor) canvas.style.cursor = nextCursor
      }
      const tutorialBeacon = options.guest && tool && cursor && placement === null && session.context.building.has(tool) ? cursor : null
      renderer.draw(session, { terrainSource: link, motion: motion(), player: me, cursor, tool, precise, selected, time: elapsed, reduceMotion: reduced, placement, marked: drawnMarkedSet, band, statusOverlay, logisticsHeatmap, atmosphere, colorblind, rallyPoint, soldierGroups: troops.soldierGroupMap(), tutorialBeacon })
    }
  })
  emit()
  return {
    useGroup,
    roster() {
      if (!session || !ready) return []
      return troopRoster(session, me, troops.selected())
    },
    selectTroops(choice: number | string) {
      if (!session || !ready || viewer || tool === 'trade-point') return
      gestures.cancel()
      corner = null; tool = null; selected = null; thief = null; suggestion = null
      if (typeof choice === 'number') troops.toggle(choice)
      else troops.field(choice)
      report(ordersText('marked', { count: troops.selected().length }))
    },
    locateTroop(id: number) {
      if (!session || !ready || viewer) return false
      const row = troopRoster(session, me, []).find(p => p.id === id)
      if (!row) return false
      visit({ x: row.x, y: row.y })
      return true
    },
    wounded,
    cancelOrder,
    mapPlaces() {
      if (!ready || !assetsReady || !session || !places || viewer) return null
      const { width, height } = session.state.map
      const rect = measureCanvas()
      const centerTile = renderer.pick(session, rect.width / 2, rect.height / 2, rect)
      const tile = (preciseTool ? cursor : suggestion) ?? centerTile ?? cursor ?? castle()
      return { width, height, x: tile?.x ?? 0, y: tile?.y ?? 0, saved: [...places.list()] }
    },
    editPlace(tile: Point, name: string | null) {
      if (!ready || !assetsReady || !session || !places || viewer) return null
      if (!(name === null ? places.remove(tile) : places.set(tile, name))) return null
      drawOverview(false)
      if (localGame) void persist()
      return [...places.list()]
    },
    previewTile({ x, y }: Point) {
      if (!session || !ready || !assetsReady || viewer || !inside(session.state.map, x, y)) return
      gestures.cancel()
      if (tool && !boxing() && tool !== 'orders:type') preciseTool = tool
      followTarget = true
      jumpedTile = { x, y }
      visit(jumpedTile)
    },
    fineAim() {
      if (!session || !ready || !assetsReady || !tool || boxing() || tool === 'orders:type' || viewer) return
      cursor = suggestion ?? cursor ?? castle()
      if (!cursor) return
      gestures.cancel()
      preciseTool = tool
      followTarget = true
      report(t('aim.hint', accessibility.locale))
      canvas.focus({ preventScroll: true })
    },
    adjustAim(direction: number) {
      if (!session || !preciseTool || preciseTool !== tool || !cursor) return
      const next = adjustTarget(session.state.map, cursor, direction)
      if (!next) return
      cursor = next
      followTarget = true
      emit()
    },
    confirmAim,
    clearMarks() {
      troops.clear()
      thief = null
      corner = null
      tool = null
      report(ordersText('cleared'))
    },
    choose(kind: string | null) {
      if (!ready || !session) return
      gestures.cancel()
      corner = null
      preciseTool = null
      tool = kind
      suggestion = null
      if (sound) audioScheduler.playUi(kind ? 'panel' : 'pip', session.state.tick)
      if (kind && session.context.building.has(kind)) {
        // Prefer known resources, retaining legal ground as a fallback.
        const c = castle(), found = c ? suggestedSite(session, me, kind, c) : null
        if (found) {
          cursor = suggestion = found
          if (isTraining(session)) followTarget = true
        }
        const work = session.context.building.get(kind)!.workflow
        const harvest = work.kind === 'harvest', mine = work.kind === 'extract' && !!work.food
        const warning = found && mine && !surveyedMineForecast(session.view(me), session.rules, kind)(found)
          ? t('play.noOre', accessibility.locale)
          : found && harvest && !observe(session, me).harvestable(kind, found.x, found.y)
            ? t('play.noResources', accessibility.locale)
            : t('play.clear', accessibility.locale)
        const entry = catalogItem(session, kind, me, accessibility.locale)
        if (!found && mine && (goldTarget(session, me) || landBattle(session))) report(t('map.ore', accessibility.locale))
        else {
          const name = accessibility.locale === 'en' ? entry?.name ?? kind : t('building.' + kind, accessibility.locale)
          const summary = entry?.description ?? name
          report(found ? `${summary} ${warning}` : t('play.noRoom', accessibility.locale, { name }))
        }
      }
      else if (kind === 'geologist') {
        const survey = isTraining(session) ? trainingProgress(session, session.view(me), accessibility.locale)?.survey : null
        const mountain = survey ? { x: survey.x, y: survey.y } : suggestedSurvey(session, me)
        if (mountain) {
          cursor = suggestion = mountain
          if (survey) followTarget = true
        }
        report(mountain ? t('map.survey', accessibility.locale) : t('map.explore', accessibility.locale))
      }
      else if (kind?.startsWith('plot:')) {
        const [, id, building] = kind.split(':')
        const person = session.state.settlers.get(Number(id))
        if (!person || person.owner !== me || person.profession !== 'pioneer' || person.aboard || !building) { tool = null; return }
        suggestion = suggestedPlot(session, me, person.id, building)
        visit(suggestion ?? { x: person.x, y: person.y })
        report(t(suggestion ? 'plot.aim' : 'plot.manual', accessibility.locale))
      }
      else if (kind?.startsWith('survey:')) {
        const person = surveyTeam(session, me).find(p => p.id === Number(kind.slice(7)) && !p.job)
        if (!person) { tool = null; report(t('geo.unavailable', accessibility.locale)); return }
        suggestion = suggestedSurvey(session, me, person.id)
        visit(suggestion ?? { x: person.x, y: person.y })
        report(mapInstruction())
      }
      else if (kind?.startsWith('claim:')) {
        const person = session.state.settlers.get(Number(kind.slice(6)))
        if (!person || person.owner !== me || person.profession !== 'pioneer' || person.aboard) { tool = null; return }
        visit({ x: person.x, y: person.y })
        report(mapInstruction())
      }
      else if (kind?.startsWith('ship-')) {
        const ship = session.state.ships?.find(s => s.owner === me && s.id === Number(kind.split(':')[1]))
        if (!ship) { tool = null; return }
        visit({ x: ship.x, y: ship.y })
        report(t(kind.startsWith('ship-move:') ? 'crew.sail' : 'crew.land', accessibility.locale))
      }
      else if (kind?.startsWith('siege-')) {
        const attack = kind.startsWith('siege-attack:')
        const at = siegeFocus(session.view(me), session.rules, Number(kind.split(':')[1]), attack)
        if (!at) { tool = null; report(t(attack ? 'siege.noTarget' : 'siege.lost', accessibility.locale)); return }
        visit(at)
        report(mapInstruction())
      }
      else if (kind?.startsWith('orders:')) report(orderHint())
      else if (kind === 'march' || kind === 'mobilize') report('Click open ground to send your soldiers there, or an enemy tower or castle to attack it.')
      else if (kind?.startsWith('spell:')) {
        const priest = session.view(me).settlers.find(p => p.owner === me && p.id === Number(kind.split(':')[2]) && p.profession === session!.rules.religion?.priest)
        if (!priest || priest.cast || priest.inside || priest.aboard) { tool = null; report(t('faith.unavailable', accessibility.locale)); return }
        visit({ x: priest.x, y: priest.y })
        report(mapInstruction())
      }
      else if (kind?.startsWith('trade-target:')) report(`Click where the marketplace's donkeys should carry the ${kind.split(':')[2] ?? 'plank'}.`)
      else if (kind?.startsWith('sea-landing:')) report('Click open land of your own beside the water. A free cargo ship carries the goods there from this landing dock.')
      else if (kind === 'pioneer') report(t('map.where', accessibility.locale))
      else if (kind) report(mapInstruction())
      else report(t('map.select', accessibility.locale))
      canvas.focus()
    },
    cancelCast(priest: number) {
      tool = null
      report(send('cancel-cast', { priest }) ?? t('faith.stopped', accessibility.locale))
    },
    confirmCast() {
      if (tool?.startsWith('spell:') && cursor) act()
    },
    confirmSiege() {
      if (tool?.startsWith('siege-attack:') && cursor) act()
    },
    placeSuggested() {
      const survey = tool === 'geologist' || tool?.startsWith('survey:')
      if (!ready || !assetsReady || !session || !suggestion || !tool || (!survey && !session.context.building.has(tool))) return
      // Workers can cross a footprint between selecting a tool and tapping the
      // automatic build button. Manual clicks and Enter still use the exact tile.
      if (!survey && session.placement(me, tool, suggestion.x, suggestion.y)) {
        const home = castle()
        const current = home && suggestedSite(session, me, tool, home)
        if (!current) {
          report('The suggested site is occupied. Try again when it clears or choose another site.')
          return
        }
        suggestion = current
      }
      cursor = suggestion
      act(true)
      canvas.focus()
    },
    previewAlert() {
      if (sound) audioScheduler.previewAlert()
    },
    async toggleSound() {
      if (!ready || soundPending || disposed) return
      autoArmed = true
      if (sound) {
        sound = false
        audioScheduler.setMuted(true)
        try { localStorage.setItem('settlers:soundMuted', '1') }
        catch { /* ignore */ }
        emit()
        return
      }
      soundPending = true
      audioFailed = false
      emit()
      try {
        await audio.prepare()
        if (disposed) return
        audioScheduler.resetSession(session?.state.events ?? [])
        applySoundSettings()
        audioScheduler.setMuted(false)
        sound = true
        try { localStorage.removeItem('settlers:soundMuted') }
        catch { /* ignore */ }
        startLoops()
      }
      catch {
        audioScheduler.setMuted(true)
        sound = false
        audioFailed = true
      }
      finally {
        soundPending = false
        if (!disposed) emit()
      }
    },
    playUiSound(kind: UiSoundKind) {
      if (sound && session) audioScheduler.playUi(kind, session.state.tick)
    },
    speed(value: number) { if (link) { report('An online match runs at one speed for everyone.'); return } speed = value; emit() },
    /** Switches the overview's territory, settler or building display (manual: The Overview Map). */
    overview(change: Partial<MinimapOptions>) { minimap = { ...minimap, ...change }; drawOverview(); emit() },
    /** Says something to the player in the dispatch line, for work the page does around the game. */
    notify(text: string) { report(text) },
    tradeRecipient(point: Point) { return session ? markedRecipient(session, me, point) : undefined },
    tradeStock(id: number) { return session ? loadingStock(session, me, id) : {} },
    pickTradePoint(waypoint: boolean, callback: (point: Point | null) => void) {
      if (!ready || !session || viewer) return
      tradePick = callback
      tool = 'trade-point'; suggestion = null; thief = null; troops.clear()
      report(waypoint ? 'Choose a waypoint. Escape returns to the planner.' : 'Choose a delivery tile. Escape returns to the planner.')
      canvas.focus()
    },
    startShipment(plan: Shipment): string | null {
      if (!session || !ready) return 'The settlement is not ready.'
      const command = shipmentOrder(tradeNetwork(session, me), plan)
      if ('error' in command) return command.error
      const error = send(command.type, command.fields)
      if (!error) report(link ? 'Route requested.' : 'Trade route started.')
      return error
    },
    recoverCargo(ship: number, recoverAt: number): string | null {
      const error = send('recall-cargo', { ship, recoverAt })
      if (!error) report(link ? 'Unload requested.' : 'The ship will unload at the selected dock.')
      return error
    },
    manageShipment(origin: number, ship: number, change: 'stop' | 'pause' | 'resume'): string | null {
      if (!session || !ready) return 'The settlement is not ready.'
      const error = ship ? send('recall-cargo', { ship, fromHarbor: origin })
        : send('trade-route', { building: origin, ...(change === 'stop' ? { cancel: true } : { paused: change === 'pause' }) })
      if (!error) report(link ? 'Route change requested.' : ship ? 'Cargo orders stopped. Any load will return to the dock.' : change === 'stop' ? 'Route ended.' : change === 'pause' ? 'Route paused.' : 'Route resumed.')
      return error
    },
    goto(x: number, y: number) { visit({ x, y }) },
    visitStock(good: string, place: StockPlace) {
      if (!session || !ready || !assetsReady || viewer) return false
      const found = nextStockLocation(session, me, good, place, lastStock)
      if (!found) { report(t('stock.unseen', accessibility.locale)); return false }
      lastStock = found.cursor
      tool = null; suggestion = null; selected = null; thief = null
      const { x, y, number, count } = found
      message = t('stock.found', accessibility.locale, { place: t('stock.' + place, accessibility.locale), x, y, number, count })
      visit({ x, y })
      return true
    },
    visitEnemyFort() {
      if (!session || !ready || !assetsReady || viewer) return
      const forts = visibleEnemyForts(session, me)
      if (!forts.length) { lastEnemyFort = null; emit(); return }
      const index = forts.findIndex(f => f.id === lastEnemyFort)
      const { id, x, y } = forts[(index + 1) % forts.length]!
      lastEnemyFort = id
      if (tool !== 'march' && tool !== 'mobilize') tool = null
      suggestion = null; selected = null; thief = null
      message = t('army.found', accessibility.locale, { x, y })
      visit({ x, y })
      canvas.focus()
    },
    visitInvader() {
      if (!session || !ready || !assetsReady || viewer) return
      const targets = visibleInvaders(session.view(me))
      if (!targets.length) { lastInvader = null; emit(); return }
      const index = targets.findIndex(unit => unit.id === lastInvader)
      const { id, x, y } = targets[(index + 1) % targets.length]!
      lastInvader = id
      // Cancel pending placement without disbanding the player's marked troops.
      tool = null; suggestion = null; selected = null; thief = null
      visit({ x, y })
      canvas.focus()
    },
    visitEvent(key: string) {
      if (!session || !ready || !assetsReady || viewer) return false
      // Online play continues under the dialog. Resolve against the current view
      // so a destroyed, hidden or captured target cannot be inspected.
      const event = settlementHistory(session.view(me), session.rules.tickRate).find(entry => entry.key === key)
      if (!event?.at) return false
      selected = event.building
      tool = null; suggestion = null; thief = null; troops.clear()
      message = event.text
      visit(event.at)
      return true
    },
    home() { cursor = castle(); center(true); emit() },
    save: persist, load,
    isRecording: () => !!localGame?.isRecording(),
    hasReplay: () => !!lastRecording || !!localGame?.isRecording(),
    startRecording() {
      requireLocalLaunch()
      if (!localGame || options.guest) throw new Error('Start a single-player settlement to record a replay.')
      localGame.startRecording()
      lastRecording = null
      report('Recording this settlement. Open Saved games to watch, stop or download the replay.')
    },
    stopRecording() {
      if (!localGame?.isRecording()) return
      lastRecording = localGame.stopRecording()
      report('Recording stopped. Download the replay before leaving Play.')
    },
    recording() {
      const recording = localGame?.recording() ?? lastRecording
      if (!recording) throw new Error('Record a game first.')
      return recording
    },
    async watchReplay(surface: HTMLCanvasElement, recording: Replay, status: (value: PlaybackStatus) => void, failed: (error: unknown) => void) {
      requireLocalLaunch()
      if (!atlasForReplay || options.guest) throw new Error('The replay map is unavailable.')
      const { mountReplay } = await import('./replay-viewer')
      if (disposed) throw new Error('This game session has been disposed.')
      viewer = mountReplay(surface, atlasForReplay, recording, status)
      viewerFailure = failed
      return viewer
    },
    closeReplay,
    setAssetOverlay(overlay: AtlasOverlay | null) {
      pendingOverlay = overlay
      if (atlasForReplay) atlasForReplay.overlay = overlay
      renderer.setOverlay(overlay)
      overlayIconFn = renderer.overlayIcon
      catalogs.clear()
      drawDirty = true
      emit()
    },
    setCustomSounds(wavs: Record<string, ArrayBuffer> | null) {
      void audio.setCustomSounds?.(wavs)
    },
    setCustomMusic(tracks: Parameters<NonNullable<typeof audio.setCustomMusic>>[0]) {
      void audio.setCustomMusic?.(tracks)
    },
    saveCopy(name: string, progress: CampaignProgress) {
      requireLocalLaunch()
      if (options.guest || !localGame || !session) throw new Error('Open a single-player settlement to save a copy.')
      return packageLocalSaveCopy(name, localGame, session, mapName(session), generatedSeed(session), progress)
    },
    restoreCopy(copy: SaveCopy, current: CampaignProgress) {
      requireLocalLaunch()
      if (options.guest) throw new Error('Open a single-player settlement to load a copy.')
      const { game, progress } = openSaveCopy(copy, current)
      adopt(game)
      speed = 0
      const slot = sessionCampaignSlot(game.session)
      if (slot) progress.recordOutcome(slot, game.session.view(me).mission!.outcome)
      report(t('play.opened', accessibility.locale))
      void persist()
      return progress
    },
    trainingWorkArea() {
      if (!ready || !session || link || !isTraining(session)) return
      const point = trainingProgress(session, session.view(me), accessibility.locale)?.work
      if (point) report(send('work-area', point) ?? t('map.moved', accessibility.locale))
    },
    workArea(target?: 'shaft' | 'survey') {
      if (!ready || !session || !selected) return
      const building = session.state.buildings.get(selected)
      if (!building || building.owner !== me) return
      const workflow = session.rules.buildings.find(rule => rule.id === building.type)?.workflow
      if (!workflow || !hasWorkingArea(session.rules, workflow)) return
      if (target) {
        const point = target === 'shaft' ? building : workplaces(session, me, selected).detail?.meal?.survey
        if (!point) return
        const error = send('work-area', { building: building.id, x: point.x, y: point.y })
        if (!error) {
          tool = null
          if (sound) audioScheduler.playUi('work-area', session.state.tick)
        }
        report(error ?? t('map.moved', accessibility.locale))
        return
      }
      const area = building.workArea
      suggestion = null
      tool = `work-area:${building.id}`; cursor = { x: area.x, y: area.y }; thief = null; troops.clear()
      report(t('map.working', accessibility.locale))
      canvas.focus()
    },
    async restartOpening(signal: AbortSignal) {
      requireLocalLaunch()
      const current = localGame
      if (!current || options.guest) throw new Error('No local game to restart.')
      const next = await restartLocalGame(current, signal)
      try {
        signal.throwIfAborted()
        requireLocalLaunch()
        if (current !== localGame) throw new Error('The settlement has changed.')
      }
      catch (error) { next.session.dispose(); throw error }
      startLocal(next, 0)
      report(t('restart.paused', accessibility.locale))
      void persist()
    },
    async restart(landscape: Landscape = 'generated', requestedSeed?: number, signal?: AbortSignal) {
      requireLocalLaunch()
      const seed = requestedSeed === undefined ? 1 + Math.floor(Math.random() * 1_000_000) : validateMapSeed(requestedSeed)
      const next = landscape === 'tutorial'
        ? await tutorialSession(seed)
        : landscape === 'rival'
          ? rivalSession(seed)
          : newSession(seed, landscape === 'amazons' ? 'amazon' : landscape === 'egyptians' ? 'egyptian' : landscape === 'asians' ? 'asian' : 'roman')
      if (disposed || signal?.aborted) { next.dispose(); return }
      startLocal(next)
      report(describeRestartLandscape(landscape))
      void persist()
    },
    switchGuestCiv(civ: Race) {
      if (!options.guest || !ready || disposed) return
      const seed = 1 + Math.floor(Math.random() * 1_000_000)
      const next = newSession(seed, civ)
      startLocal(next)
      report(`Switched guest sandbox to ${civ.charAt(0).toUpperCase() + civ.slice(1)} settlement.`)
    },
    visitSoldier(id: number) {
      if (!session || !ready || !assetsReady || viewer) return false
      const s = session.state.settlers.get(id)
      if (!s?.soldier || s.owner !== me || s.aboard || s.inside) return false
      selected = null; tool = null; suggestion = null; thief = null
      troops.band([id])
      visit({ x: s.x, y: s.y })
      return true
    },
    visitBuilding(id: number) {
      if (!session || !ready || !assetsReady || viewer) return false
      const b = session.state.buildings.get(id)
      if (!b || b.owner !== me) return false
      selected = id
      tool = null; suggestion = null; thief = null; troops.clear()
      visit({ x: b.x, y: b.y })
      return true
    },
    cycleOfType(type?: string) {
      if (!session || !ready || !assetsReady || viewer) return false
      const ownBuildings = [...session.state.buildings.values()].filter(b => b.owner === me).sort((a, b) => a.id - b.id)
      if (!ownBuildings.length) return false
      const current = selected !== null ? session.state.buildings.get(selected) : null
      const matchType = type ?? (current?.owner === me ? current.type : undefined)
      const sameType = matchType ? ownBuildings.filter(b => b.type === matchType) : []
      const pool = sameType.length ? sameType : ownBuildings
      const idx = current ? pool.findIndex(b => b.id === current.id) : -1
      const next = pool[(idx + 1) % pool.length]!
      selected = next.id
      tool = null; suggestion = null; thief = null; troops.clear()
      visit({ x: next.x, y: next.y })
      return true
    },
    prioritizeSite() {
      const b = selected && session?.state.buildings.get(selected)
      if (!b || b.owner !== me || b.phase === 'active') return
      report(send('prioritize-site', { building: b.id }) ?? (link ? 'Site priority requested.' : 'This site is first for new assignments.'))
    },
    prioritizeSiteById(buildingId: number) {
      const b = session?.state.buildings.get(buildingId)
      if (!b || b.owner !== me || b.phase === 'active') return
      report(send('prioritize-site', { building: b.id }) ?? (link ? 'Site priority requested.' : 'Site moved to top of construction queue.'))
    },
    toggle() {
      const b = selected && session?.state.buildings.get(selected)
      if (!b || b.owner !== me) return
      const suspended = !b.suspended
      const storage = session?.rules.storageOrders && b.phase === 'active' && session.context.building.get(b.type)?.storage
      const feedback = storage ? t(link ? 'storage.sent' : suspended ? 'storage.paused' : 'storage.accepting', accessibility.locale)
        : link ? 'Work change requested.' : suspended ? 'Work paused.' : 'Work resumed.'
      report(send('suspend', { building: b.id, suspended }) ?? feedback)
    },
    demolition() {
      if (!ready || disposed || selected === null) return null
      const bPos = session?.state.buildings.get(selected)
      const demolishAt = bPos ? { x: bPos.x, y: bPos.y } : null
      const target = prepareDemolition(() => disposed ? null : session, me, selected, id => send('demolish', { building: id }), link ? 'live-seat' : 'local', accessibility.locale)
      if (!target) return null
      return { name: target.name, lastFort: target.lastFort, refund: target.refund, territoryAtRisk: target.territoryAtRisk, downstreamConsumers: target.downstreamConsumers, confirm() {
        const error = target.confirm()
        if (!error) {
          if (session && demolishAt) {
            renderer.effect(session, demolishAt, 'demolish')
            renderer.ping(demolishAt, 'demolish')
          }
          selected = null
        }
        report(error ?? t(link ? 'demolition.sent' : 'demolition.done', accessibility.locale))
        if (!error) void persist()
      } }
    },
    store(good: string) {
      if (!session) return
      const stored = session.state.players[me - 1]!.settings.stored
      const next = stored.includes(good) ? stored.filter(g => g !== good) : [...stored, good]
      const locale = accessibility.locale
      const name = locale === 'en' ? good : t('good.' + good, locale)
      // A local order advances one tick and may reserve the final space itself.
      const stores = !link && next.includes(good) ? storageAreas(session, me) : null
      const error = send('settings', { settings: { stored: next } })
      if (error || link) return report(error ?? t('storage.sent', locale))
      if (!next.includes(good)) return report(t('storage.stopped', locale, { good: name }))
      const warning = stores && storageWarning(storageFor(stores, good))
      report(warning ? t('storage.waiting', locale, { good: name, reason: t(warning, locale) }) : t('play.deposit', locale, { good: name }))
    },
    setStoragePreset(preset: 'all' | 'gold' | 'metals' | 'clear') {
      if (!session) return
      const goods = session.rules.goods
      const next = preset === 'clear'
        ? []
        : preset === 'gold'
          ? goods.filter(g => g === 'gold' || g === 'goldore' || g === 'gems')
          : preset === 'metals'
            ? goods.filter(g => ['iron', 'ironore', 'coal', 'gold', 'goldore', 'sulfur', 'gunpowder'].includes(g))
            : [...goods]
      const error = send('settings', { settings: { stored: next } })
      const label = preset === 'clear' ? 'Storage cleared (no goods stored).' : preset === 'gold' ? 'Storage set to Gold & Gems only.' : preset === 'metals' ? 'Storage set to Metals & Coal.' : 'Storage set to accept all goods.'
      report(error ?? label)
    },
    recruit(profession: string) {
      if (!session) return
      report(send('recruit', { profession, count: 1 }) ?? `A ${profession} will be recruited when a barracks has the weapon and a carrier is free.`)
    },
    cancelRecruit(profession: string) {
      if (!session) return
      report(send('cancel-recruit', { profession, count: 1 }) ?? `One waiting ${profession} order cancelled.`)
    },
    prepareArmy() {
      if (!session || link) return
      const settings = openingSettings(session, session.view(me))
      if (settings) report(send('settings', { settings }) ?? 'Army priorities set. Adjust the worker limits, food shares or recruitment at any time.')
    },
    recruitAutomatic() {
      if (!session) return
      const next = !session.state.players[me - 1]!.settings.recruit?.automatic
      report(send('settings', { settings: { recruitAutomatic: next } }) ?? (next ? 'Barracks recruit whenever weapons arrive.' : 'Barracks recruit only the soldiers you order.'))
    },
    setRecruitPolicy(patch: { waitForRank3?: boolean, ratios?: Record<string, number> | null }) {
      if (!session) return
      report(send('recruit-policy', patch) ?? (patch.waitForRank3 !== undefined ? (patch.waitForRank3 ? 'Barracks will hold recruitment until Rank 3.' : 'Barracks recruit at any rank.') : 'Updated barracks recruit mix ratio.'))
    },
    setGarrisonPolicy(policy: 'balanced' | 'border-first' | 'manual') {
      if (!session) return
      report(send('garrison-policy', { policy }) ?? `Garrison fill policy set to ${policy}.`)
    },
    setAutoRetreat(percent: 0 | 30 | 50) {
      if (!session) return
      report(send('auto-retreat', { percent }) ?? (percent === 0 ? 'Wounded auto-retreat disabled.' : `Wounded soldiers below ${percent}% HP will auto-retreat to healers.`))
    },
    promote(profession: string) {
      if (!session) return
      report(send('promote', { profession }) ?? `New ${profession} soldiers will join a rank higher. Soldiers already serving keep their rank.`)
    },
    recallGeologist(settler: number, job: number) {
      const error = send('geologist', job ? { action: 'cancel', settler, job } : { action: 'recall', settler })
      if (!error && (tool === 'geologist' || tool === 'survey:' + settler)) { tool = null; suggestion = null }
      report(error ?? t(job ? 'geo.cancelled' : 'geo.recalled', accessibility.locale, { id: settler }))
    },
    dismiss(profession: string, settler?: number) {
      if (!session) return
      const message = profession === 'thief' ? t('thief.dismissed', accessibility.locale) : t('labor.dismissed', accessibility.locale)
      report(send('dismiss', { profession, count: 1, ...(settler ? { settler } : {}) }) ?? message)
    },
    thieves() {
      if (!session) return
      const before = new Set(session.view(me).settlers.filter(p => p.thief).map(p => p.id))
      const error = send('thieves', { count: 1 })
      if (error) { report(error); return }
      const recruit = session.view(me).settlers.find(p => p.owner === me && p.thief && !before.has(p.id))
      if (recruit) {
        thief = recruit.id
        troops.clear()
        tool = null
        corner = null
      }
      report(t(recruit ? 'thief.recruited' : 'thief.requested', accessibility.locale))
    },
    markThief(id: number) {
      const p = session?.state.settlers.get(id)
      if (!p?.thief || p.owner !== me || p.aboard || p.inside) return false
      gestures.cancel()
      troops.clear()
      thief = id
      tool = null
      corner = null
      selected = null
      visit({ x: p.x, y: p.y })
      report(ordersText('thief'))
      return true
    },
    recallThief(id: number) {
      if (!session) return
      const error = send('recall-thief', { thief: id })
      if (!error && id === thief && (tool === 'orders:sneak' || tool === 'orders:steal')) tool = null
      report(error ?? t('thief.recalled', accessibility.locale))
    },
    urgent(key: string, count = 1) {
      if (!session) return
      const fields = session.rules.craftRotation ? { tool: key, count } : { tool: key }
      const error = send('urgent-tool', fields)
      if (sound) audioScheduler.playUi(error ? 'reject' : 'confirm', session.state.tick)
      report(error ?? t('forge.sent', accessibility.locale, { good: t('good.' + key, accessibility.locale), count: fields.count ?? 1 }))
    },
    changeCraft(index: number, action: 'first' | 'cancel', expected: string[]) {
      if (!session) return
      const error = send('change-craft', { index, action, expected })
      if (sound) audioScheduler.playUi(error ? 'reject' : 'pip', session.state.tick)
      report(error ?? t(action === 'first' ? 'forge.moved' : 'forge.cancelled', accessibility.locale))
    },
    weight(key: string, delta: number) {
      if (!session) return
      const value = Math.max(0, Math.min(10, (session.state.players[me - 1]!.settings.toolWeights[key] ?? 1) + delta))
      if (sound) audioScheduler.playUi(delta >= 0 ? 'adjust-up' : 'adjust-down', session.state.tick)
      report(send('settings', { settings: { toolWeights: { [key]: value } } }) ?? t('forge.weightSet', accessibility.locale, { good: t('good.' + key, accessibility.locale), value }))
    },
    /** Moves a good in the transport chain: up or down one place, or to the top or bottom (manual: Transportation Priorities). */
    priority(key: string, move: 'up' | 'down' | 'top' | 'bottom') {
      if (!session) return
      const list = [...session.state.players[me - 1]!.settings.transportPriority], at = list.indexOf(key)
      if (at < 0) return
      list.splice(at, 1)
      const to = move === 'top' ? 0 : move === 'bottom' ? list.length : Math.max(0, Math.min(list.length, at + (move === 'up' ? -1 : 1)))
      list.splice(to, 0, key)
      if (sound) audioScheduler.playUi(move === 'up' || move === 'top' ? 'adjust-up' : 'adjust-down', session.state.tick)
      report(send('settings', { settings: { transportPriority: list } }) ?? `${key} is carried ${to + 1}${to === 0 ? 'st' : to === 1 ? 'nd' : to === 2 ? 'rd' : 'th'} in line.`)
    },
    distribute(good: string, type: string, delta: number) {
      if (!session) return
      const value = Math.max(0, Math.min(10, (session.state.players[me - 1]!.settings.distribution?.[good]?.[type] ?? 1) + delta))
      const locale = accessibility.locale
      if (sound) audioScheduler.playUi(delta >= 0 ? 'adjust-up' : 'adjust-down', session.state.tick)
      report(send('settings', { settings: { distribution: { [good]: { [type]: value } } } }) ?? t('shares.changed', locale, { good: t('good.' + good, locale), type: t('building.' + type, locale), value }))
    },
    limit(kind: 'builders' | 'diggers', delta: number) {
      if (!session) return
      const settings = session.state.players[me - 1]!.settings, key = kind === 'builders' ? 'builderLimit' : 'diggerLimit'
      const value = Math.max(0, Math.min(1000, settings[key] + delta))
      if (sound) audioScheduler.playUi(delta >= 0 ? 'adjust-up' : 'adjust-down', session.state.tick)
      report(send('settings', { settings: { [key]: value } }) ?? t('labor.' + kind, accessibility.locale, { n: value }))
    },
    lowerReserve(value: number) {
      if (!session) return
      if (workforcePanel(session, me)?.releaseRatio !== value) {
        report(t('labor.retry', accessibility.locale))
        return
      }
      if (sound) audioScheduler.playUi('adjust-down', session.state.tick)
      report(send('settings', { settings: { carrierRatio: value } }) ?? t('play.ratio', accessibility.locale, { n: value }))
    },
    carrierRatio(delta: number) {
      if (!session) return
      const value = Math.max(0, Math.min(100, session.state.players[me - 1]!.settings.carrierRatio + delta))
      if (sound) audioScheduler.playUi(delta >= 0 ? 'adjust-up' : 'adjust-down', session.state.tick)
      report(send('settings', { settings: { carrierRatio: value } }) ?? t('play.ratio', accessibility.locale, { n: value }))
    },
    /** Siege, naval, trade, diplomacy, skirmish, campaign, scenario, and accessibility controls. */
    buildSiege(building: number) { if (!session) return; if (sound) audioScheduler.playUi('confirm', session.state.tick); report(send('build-siege', { building }) ?? t('siege.ordered', accessibility.locale)) },
    cancelSiege(building: number) { if (session) { if (sound) audioScheduler.playUi('click', session.state.tick); report(send('cancel-siege', { building }) ?? t('siege.cancelled', accessibility.locale)) } },
    haltSiege(siege: number) { if (session) { if (sound) audioScheduler.playUi('click', session.state.tick); report(send('halt-siege', { siege: [siege] }) ?? t('siege.halted', accessibility.locale)) } },
    resupplySiege(siege: number) { if (!session) return; if (sound) audioScheduler.playCombatCue('catapult-load', session.state.tick); report(send('resupply-siege', { siege }) ?? t('siege.loading', accessibility.locale)) },
    attackSiege(siege: number, building: number) { if (!session) return; if (sound) audioScheduler.playUi('order', session.state.tick); report(send('attack-siege', { siege: [siege], building }) ?? 'Siege bombardment ordered.') },
    zoom: gestures.zoom,
    zoomReset() {
      const factor = 1 / renderer.camera.zoom
      if (Math.abs(factor - 1) > 0.01) gestures.zoom(factor)
      report('Camera zoom reset to 100%.')
    },
    buildShip(building: number, kind: 'ferry' | 'cargo') { if (!session) return; report(send('build-ship', { building, kind }) ?? `${kind === 'ferry' ? 'Ferry' : 'Cargo ship'} construction ordered.`) },
    moveShip(ship: number, x: number, y: number) { if (!session) return; report(send('move-ship', { ship, x, y }) ?? `Vessel sailing to (${x}, ${y}).`) },
    embarkShip(ship: number, settlers: number[]) { if (!session) return; report(send('embark-ship', { ship, settlers }) ?? 'Embarkation ordered.') },
    carrierOrder(ship: number, cancel = false) {
      report(send(cancel ? 'cancel-boarding' : 'call-carrier', { ship }) ?? t(cancel ? 'crew.cancelled' : 'crew.called', accessibility.locale))
    },
    gatherPioneer(ship: number) {
      if (!session) return
      const order = pioneerMuster(session, me, ship)
      report(order ? send('specialists', order) ?? t('crew.gathering', accessibility.locale) : t('crew.noShore', accessibility.locale))
    },
    boardPioneers(ship: number) {
      if (!session) return
      const ferry = session.state.ships?.find(s => s.id === ship && s.owner === me && s.kind === 'ferry')
      if (!ferry) return
      const settlers = embarkCandidates(session, me, ferry, [], true)
      report(send('embark-ship', { ship, settlers }) ?? t('crew.boarding', accessibility.locale))
    },
    landNearby(ship: number) {
      report(send('disembark-ship', { ship }) ?? t('crew.landed', accessibility.locale))
    },
    claimSuggested() {
      if (!tool?.startsWith('plot:') || !suggestion) return
      cursor = suggestion
      act()
    },
    cancelClaim(settler: number) {
      report(send('cancel-claim', { settler }) ?? t('plot.cancelled', accessibility.locale))
    },
    resumeClaim(settler: number) {
      const p = session?.state.settlers.get(settler)
      if (!p?.plot || p.owner !== me) return
      report(send('claim-site', { settler, ...p.plot }) ?? t('plot.sent', accessibility.locale))
    },
    buildPlot(settler: number) {
      const p = session?.state.settlers.get(settler)
      if (!p?.plot || p.owner !== me) return
      tool = p.plot.building
      suggestion = null
      visit({ x: p.plot.x, y: p.plot.y })
      act(true)
      canvas.focus()
    },
    claimHere(settler: number) {
      const p = session?.state.settlers.get(settler)
      if (!p || p.owner !== me) return
      report(send('specialists', { profession: 'pioneer', count: 1, settler, x: p.x, y: p.y }) ?? t('crew.sent', accessibility.locale))
    },
    rallySoldiers(shipId: number) {
      if (!session) return
      const move = ferryRallyOrder(session, me, shipId, troops.selected())
      if ('error' in move) { report(move.error); return }
      const count = move.soldiers.length
      report(send('move-soldiers', move) ?? `${count} ${count === 1 ? 'soldier is' : 'soldiers are'} gathering by ferry #${shipId}. Choose Embark when they reach the shore.`)
    },
    embarkNearby(shipId: number) {
      if (!session) return
      const ship = (session.state.ships ?? []).find(s => s.id === shipId && s.owner === me)
      if (!ship) { report('Vessel not found.'); return }
      const marked = troops.selected()
      const candidates = embarkCandidates(session, me, ship, marked)
      const full = ship.passengers.length >= craftedMeta(session.rules).ferryCapacity
      if (!candidates.length) { report(full ? `Ferry #${shipId} is full.` : marked.length ? 'No marked soldiers are ready to board. Rally them or clear the selection.' : 'Bring soldiers, pioneers or geologists to the shore beside the ferry first.'); return }
      report(send('embark-ship', { ship: shipId, settlers: candidates }) ?? `${candidates.length} settlers boarded ferry #${shipId}.`)
    },
    disembarkShip(ship: number, x: number, y: number) { if (!session) return; report(send('disembark-ship', { ship, x, y }) ?? `Disembarking near (${x}, ${y}).`) },
    /** Sends a cargo ship to unload on the player's own shore, for land that has no landing dock yet. */
    seaLanding(ship: number, fromHarbor: number, x: number, y: number, orders: { good: string, amount: number }[]) { if (!session) return; report(send('sea-route', { ship, fromHarbor, x, y, orders }) ?? `Sea cargo will be landed near (${x}, ${y}).`) },
    seaRoute(ship: number, fromHarbor: number, toHarbor: number, orders: { good: string, amount: number }[]) { if (!session) return; report(send('sea-route', { ship, fromHarbor, toHarbor, orders }) ?? 'Sea cargo route assigned.') },
    setTradeRoute(building: number, target: Point, orders: { good: string, amount: number }[], waypoints?: Point[]) { if (!session) return; report(send('trade-route', tradeRouteOrder(building, target, orders, waypoints)) ?? 'Overland trade route assigned.') },
    cancelDonkey(donkey: number) { if (!session) return; report(send('cancel-donkey', { donkey }) ?? 'Donkey cargo order cancelled.') },
    seekHealing(soldier: number) {
      const error = send('seek-healing', { soldier })
      if (error) refusal('seek-healing', null, error)
      else report(t(link ? 'clinic.sent' : 'clinic.retreat', accessibility.locale))
    },
    guardOrder(order: GuardOrder) {
      if (!session || !selected) return
      const error = send('garrison', { building: selected, ...order })
      if (error) refusal('garrison', selected, error)
      else report(t(link ? 'guard.sent' : 'guard.' + order.action + 'Done', accessibility.locale))
    },
    negotiate(partner: DiplomaticPartner, action: DiplomaticAction) {
      const { player: target, status, offer, offered } = partner
      const error = send('negotiate', { target, status, offer, offered, action })
      report(error ?? t(link ? 'diplomacy.sent' : 'diplomacy.recorded', accessibility.locale))
    },
    setDiplomacy(target: number, status: 'war' | 'peace' | 'ally') {
      const error = send('diplomacy', { target, status })
      report(error ?? t(link ? 'diplomacy.sent' : 'diplomacy.recorded', accessibility.locale))
    },
    sendTribute(target: number, good: string, amount = 8) {
      const error = send('send-tribute', { target, good, amount })
      if (!error && session) {
        const home = castle()
        if (home) renderer.popup(session, home, `−${amount} ${good} → P${target}`, '#93c5fd')
      }
      report(error ?? `Sent ${amount} ${good} tribute.`)
    },
    setAccessibility(change: Partial<AccessibilityPreferences>) {
      accessibility = normalizeAccessibility({ ...accessibility, ...change })
      renderer.setQuality(accessibility.graphicsQuality)
      if (sound) {
        applySoundSettings()
        startLoops()
      }
      if (!saveAccessibility(accessibility)) message = t('a11y.sessionOnly', accessibility.locale)
      applyLocale()
      emit()
    },
    async startHighMeadow(signal: AbortSignal, progress: (percent: number) => void) {
      requireLocalLaunch()
      const next = await prepareHighMeadow({ signal, progress })
      if (!next) return
      if (signal.aborted || disposed) { next.session.dispose(); return }
      try { requireLocalLaunch() }
      catch (error) { next.session.dispose(); throw error }
      startLocal(next, 0)
      report('High Meadow is paused. Send pikeman #58 to the healer before you resume.')
      void persist()
    },
    startSkirmish(config: SkirmishConfig) {
      requireLocalLaunch()
      startLocal(createLocalGame(createSkirmishSession(config), config.players))
      report(`Skirmish started on ${config.template} (${config.size}, seed ${config.seed}).`)
      void persist()
    },
    startDailyChallenge(challenge: DailyChallenge) {
      requireLocalLaunch()
      const config = dailyChallengeConfig(challenge)
      const next = createSkirmishSession(config)
      next.identity.content = { id: `daily:${challenge.dateKey}`, digest: `seed:${challenge.seed}` }
      startLocal(createLocalGame(next, config.players))
      report(`Daily Challenge (${challenge.dateKey}) started on ${challenge.template} · seed ${challenge.seed}.`)
      void persist()
    },
    startDailyPuzzle(puzzle: DailyPuzzle) {
      requireLocalLaunch()
      const config = dailyPuzzleConfig(puzzle)
      const next = createSkirmishSession(config)
      next.identity.content = { id: `puzzle:${puzzle.dateKey}`, digest: `seed:${puzzle.seed}` }
      startLocal(createLocalGame(next, config.players))
      report(`Daily 5-Min Puzzle (${puzzle.title}) started · Gold Par ${Math.round(puzzle.goldParSeconds / 60)}m.`)
      void persist()
    },
    startCampaign(slot: string, progress = new CampaignProgress(), opts?: { heroic?: boolean }) {
      requireLocalLaunch()
      const spec = CAMPAIGN_BY_SLOT.get(slot)
      if (!spec) throw new Error('Unknown campaign mission.')
      if (!progress.isUnlocked(slot) && sessionCampaignSlot(session) !== slot) {
        const required = spec.unlocksAfter.map(req => CAMPAIGN_BY_SLOT.get(req)!.title)
        throw new Error(`Complete ${required.join(' and ')} to unlock ${spec.title}.`)
      }
      const mapUrl = officialCampaignMapUrl(slot)
      if (mapUrl && typeof fetch === 'function') {
        void fetchOfficialMapBytes(mapUrl).then(bytes => {
          if (disposed) return
          if (bytes) {
            try {
              const loaded = createCampaignSessionFromOriginal(spec, bytes, opts)
              startLocal(createLocalGame(loaded.session, loaded.seats, loaded.briefing))
              report(`${campaignTitle(spec, accessibility.locale)}${opts?.heroic ? ' (Heroic)' : ''} · Original 1998 map loaded.`)
              void persist()
              return
            }
            catch { /* Fall through to procedural campaign map below */ }
          }
          const { session: fallback } = progress.launch(slot, session, opts)
          startLocal(fallback)
          report(t('campaign.started', accessibility.locale, {
            name: `${campaignTitle(spec, accessibility.locale)}${opts?.heroic ? ' (Heroic)' : ''}`,
            civ: accessibility.locale === 'en' ? spec.civilization : t('civ.' + spec.civilization, accessibility.locale),
          }))
          void persist()
        })
        return
      }
      const { session: next } = progress.launch(slot, session, opts)
      startLocal(next)
      report(t('campaign.started', accessibility.locale, {
        name: `${campaignTitle(spec, accessibility.locale)}${opts?.heroic ? ' (Heroic)' : ''}`,
        civ: accessibility.locale === 'en' ? spec.civilization : t('civ.' + spec.civilization, accessibility.locale),
      }))
      void persist()
    },
    async startOfficialClassicMap(slug: string, signal?: AbortSignal) {
      requireLocalLaunch()
      const meta = officialClassicMapBySlug(slug)
      if (!meta) throw new Error(`Unknown classic map "${slug}".`)
      const bytes = await fetchOfficialMapBytes(meta.url, signal)
      if (!bytes) throw new Error(`Could not load classic map "${meta.name}".`)
      if (disposed || signal?.aborted) return
      const loaded = loadUserS3Map(bytes, `${meta.name}.map`, 1)
      startLocal(createLocalGame(loaded.session, loaded.seats, loaded.briefing))
      report(`Loaded classic 1998 map ${meta.name} (${meta.size}×${meta.size}, ${loaded.playerCount} players).`)
      void persist()
    },
    async loadScenario(doc: ScenarioDocument, seed = 1) {
      requireLocalLaunch()
      const { compileLocalScenario } = await import('./editor-ui')
      if (disposed) return
      const next = compileLocalScenario(doc, seed)
      startLocal(next)
      report(`Custom scenario "${doc.name}" loaded.`)
      void persist()
    },
    startOriginalMap(loaded: LoadedOriginalMap) {
      requireLocalLaunch()
      startLocal(createLocalGame(loaded.session, loaded.seats, loaded.briefing))
      report(`Loaded ${loaded.mapName}. Open the Guide for the map briefing.`)
      void persist()
    },
    setViewportVisible(visible: boolean) {
      viewportHidden = !visible
      if (visible) { drawDirty = true; guestDrawElapsed = 0 }
    },
    chatSitrep(): SitrepSnapshot | null {
      if (!session || !ready) return null
      const view = session.view(me)
      let soldiers = 0
      for (const s of session.state.settlers.values()) {
        if (s.owner === me && s.soldier) soldiers++
      }
      const center = cursor ?? castle() ?? { x: Math.floor(view.width / 2), y: Math.floor(view.height / 2) }
      return {
        settlers: view.population,
        soldiers,
        buildings: view.buildings.filter(b => b.owner === me && b.phase === 'active').length,
        planks: view.goods.plank ?? 0,
        stone: view.goods.stone ?? 0,
        gold: view.goods.gold ?? 0,
        iron: view.goods.iron ?? 0,
        food: (view.goods.bread ?? 0) + (view.goods.fish ?? 0) + (view.goods.meat ?? 0),
        tileX: Math.max(0, Math.min(view.width - 1, Math.round(center.x))),
        tileY: Math.max(0, Math.min(view.height - 1, Math.round(center.y))),
      }
    },
    focusChatPin(x: number, y: number): boolean {
      if (!session || !ready || !assetsReady) return false
      const { map } = session.state
      const cx = Math.max(0, Math.min(map.width - 1, Math.round(x)))
      const cy = Math.max(0, Math.min(map.height - 1, Math.round(y)))
      const point = { x: cx, y: cy }
      visit(point)
      renderer.ping(point, 'gold')
      return true
    },
    formation(stance: 'line' | 'defend') {
      if (!session || !ready) return
      let ids = ashore(session, troops.selected())
      if (!ids.length) {
        troops.field('')
        ids = ashore(session, troops.selected())
      }
      ids = marchingParty(session, me, ids)
      if (!ids.length) { report('No field soldiers available for formation orders.'); return }
      const { map } = session.state
      if (stance === 'defend') {
        const forts = garrisons(session, me)
        const anchor = forts[0] ? { x: forts[0].x, y: forts[0].y } : castle()
        if (!anchor) return
        const error = send('move-soldiers', { soldiers: ids, ...marchDestination(session, me, anchor) })
        if (!error) renderer.ping(anchor, 'move')
        report(error ?? `${ids.length} soldiers rallying to defend (${anchor.x}, ${anchor.y}).`)
        return
      }
      let sx = 0, sy = 0, n = 0
      for (const id of ids) {
        const u = session.state.settlers.get(id)
        if (!u) continue
        sx += u.x; sy += u.y; n++
      }
      if (!n) return
      const cx = Math.round(sx / n), cy = Math.round(sy / n)
      const half = Math.floor(ids.length / 2)
      let issued = 0
      for (let i = 0; i < ids.length; i++) {
        const tx = Math.max(1, Math.min(map.width - 2, cx + (i - half)))
        const ty = Math.max(1, Math.min(map.height - 2, cy))
        if (!send('move-soldiers', { soldiers: [ids[i]!], x: tx, y: ty })) issued++
      }
      renderer.ping({ x: cx, y: cy }, 'move')
      report(issued ? `${issued} soldiers forming a defensive battle line.` : 'Could not form a battle line here.')
    },
    toggleStatusOverlay() {
      statusOverlay = !statusOverlay
      report(statusOverlay ? 'Workshop status overlay ON (green: active, amber: waiting, red: stalled).' : 'Workshop status overlay OFF.')
    },
    toggleLogisticsHeatmap() {
      logisticsHeatmap = !logisticsHeatmap
      report(logisticsHeatmap ? 'Logistics congestion & footpath heatmap ON (F7).' : 'Logistics heatmap OFF.')
    },
    setAtmosphere(mode: AtmosphereMode) {
      atmosphere = mode
      drawDirty = true
      if (sound && session) audioScheduler.setWeather(weatherOf(mode), session.state.tick)
      report(`Atmosphere set to ${mode}.`)
    },
    setColorblind(enabled: boolean) {
      colorblind = enabled
      setColorblindMode(enabled)
      renderer.invalidate()
      drawDirty = true
      drawOverview()
      report(enabled ? 'Colorblind-safe Okabe-Ito palette enabled.' : 'Classic Settlers III faction palette restored.')
    },
    setEdgeScroll(enabled: boolean) {
      edgeScroll = enabled
      if (!enabled) edgePointer = null
      report(enabled ? 'Viewport edge-scrolling ON (move mouse to screen edge to pan).' : 'Viewport edge-scrolling OFF.')
    },
    setMusicTrack(track: JukeboxTrack) {
      if (session) audioScheduler.setMusicTrack(track, session.state.tick)
      else audioScheduler.setMusicTrack(track, 0)
      report(track === 'auto' ? 'Music Jukebox set to automatic dynamic scoring.' : `Music Jukebox locked to ${track} theme.`)
    },
    exportPostcard(): string | null {
      if (!session || !ready) return null
      const player = session.state.players[me - 1]
      const seconds = Math.floor(session.state.tick / session.rules.tickRate)
      const view = session.view(me)
      const dataUrl = renderer.exportPostcardDataUrl({
        title: mapName(session),
        civilization: player ? player.civilization.charAt(0).toUpperCase() + player.civilization.slice(1) : 'Roman',
        time: clockTime(seconds),
        population: view.population,
        score: computeSettlementScore(session, me).total,
      })
      if (dataUrl) report('Settlement postcard PNG captured.')
      return dataUrl
    },
    setRallyPoint(point?: Point | null) {
      if (!session || !ready) return
      if (point === null) {
        rallyPoint = null
        drawDirty = true
        report('Barracks rally point cleared.')
        return
      }
      if (point) {
        rallyPoint = { x: point.x, y: point.y }
        drawDirty = true
        renderer.ping(rallyPoint, 'gold')
        if (sound) audioScheduler.playUi('rally', session.state.tick)
        report(`Barracks rally point set at (${rallyPoint.x}, ${rallyPoint.y}).`)
        return
      }
      tool = 'rally'
      report('Click on the map to place your Barracks Rally Flag.')
    },
    startPatrolTool() {
      if (!session || !ready) return
      tool = 'patrol'
      report('Click a destination on the map to start an A↔B soldier patrol.')
    },
    clearPatrols() {
      patrols.length = 0
      report('All active patrol routes cleared.')
    },
    toggleAutoHealWounded() {
      autoHealWounded = !autoHealWounded
      if (sound && session) audioScheduler.playUi('click', session.state.tick)
      report(autoHealWounded ? 'Auto-retreat wounded soldiers (<45% HP) to Healer\'s Huts ON.' : 'Auto-retreat wounded soldiers OFF.')
    },
    filterWoundedSelection() {
      if (!session || !ready) return
      const before = troops.selected().length
      if (before === 0) {
        troops.field()
        troops.wounded()
      }
      else {
        troops.wounded()
      }
      const after = troops.selected().length
      if (sound) audioScheduler.playUi('click', session.state.tick)
      report(after ? `Selected ${after} wounded soldier${after === 1 ? '' : 's'} — send them to a Healer's Hut.` : 'No wounded field soldiers found.')
      emit()
    },
    getMatchHistory(): readonly HistoryPoint[] {
      if (!session) return []
      matchHistory.record(session)
      const pts = matchHistory.points()
      return pts.length ? pts : [sampleMatchHistory(session)]
    },
    specializeStorage(buildingId: number, good: string | null) {
      if (!session || !ready) return
      const err = send('specialize-storage', { building: buildingId, good })
      report(err ?? (good ? `Storehouse #${buildingId} specialized to ${good}.` : `Storehouse #${buildingId} returned to general storage.`))
    },
    runSandboxCommand(cmd: SandboxCommandId, daily = false): string {
      if (!session || !ready) return 'Start a settlement first.'
      const res = runSandboxCommand(session, me, cmd, { online: !!link, daily })
      report(res.message)
      emit()
      return res.message
    },
    toggleAutoPromote() {
      autoPromote = !autoPromote
      if (sound && session) audioScheduler.playUi('click', session.state.tick)
      report(autoPromote ? 'Auto-Promote soldier ranks ON when manna reaches each threshold.' : 'Auto-Promote soldier ranks OFF.')
    },
    toggleAutoToolsmith() {
      autoToolsmith = !autoToolsmith
      if (sound && session) audioScheduler.playUi('click', session.state.tick)
      report(autoToolsmith ? 'Auto-Toolsmith Emergency Guard ON: missing craftable tools will be queued automatically.' : 'Auto-Toolsmith Emergency Guard OFF.')
    },
    recallFleet() {
      if (!session || !ready) return
      const orders = planFleetRecallOrders(session, me)
      if (!orders.length) {
        report('All vessels are already docked near your harbor or shipyard.')
        return
      }
      let sent = 0
      for (const order of orders) {
        if (!send('move-ship', { ship: order.shipId, x: order.target.x, y: order.target.y })) {
          renderer.ping(order.target, 'gold')
          sent++
        }
      }
      if (sound) audioScheduler.playUi('rally', session.state.tick)
      report(sent ? `Recalled ${sent} vessel${sent === 1 ? '' : 's'} to your nearest harbor.` : 'Could not recall vessels.')
    },
    jumpIdleUnit() {
      if (!session || !ready) return
      const idle = findIdleUnitLocations(session, me)
      if (!idle.length) {
        report('No idle geologists, pioneers, thieves, priests, ships or donkeys found.')
        return
      }
      const target = idle[idleUnitCycleIndex % idle.length]!
      idleUnitCycleIndex = (idleUnitCycleIndex + 1) % idle.length
      visit(target)
      renderer.ping(target, 'gold')
      if (sound) audioScheduler.playUi('click', session.state.tick)
      report(`${target.label} is idle at (${target.x}, ${target.y}) [${idle.length} idle].`)
    },
    setPeacetime(minutes: number) {
      peacetimeMinutes = Math.max(0, Math.min(90, Math.trunc(minutes)))
      truceAnnouncedLifted = false
      if (session && ready) send('set-peacetime', { minutes: peacetimeMinutes })
      if (sound && session) audioScheduler.playUi('click', session.state.tick)
      report(peacetimeMinutes > 0 ? `Peacetime truce set to ${peacetimeMinutes} min.` : 'Peacetime truce disabled.')
    },
    demolishDepletedMines() {
      if (!session || !ready) return
      const mines = findDepletedMines(session, me)
      if (!mines.length) { report('No depleted mines found — all active mines still have ore.'); return }
      let count = 0
      for (const m of mines) {
        if (!send('demolish', { building: m.buildingId })) {
          renderer.effect(session, { x: m.x, y: m.y }, 'demolish')
          renderer.ping({ x: m.x, y: m.y }, 'demolish')
          count++
        }
      }
      report(count ? `Demolished ${count} depleted mine${count === 1 ? '' : 's'} to reclaim workers and territory.` : 'Could not demolish depleted mines.')
    },
    dropFlare(point?: Point, kind: 'assist' | 'attack' | 'defend' = 'assist') {
      if (!session || !ready) return
      const target = point ?? cursor ?? castle()
      if (!target) return
      if (kind === 'attack') {
        renderer.ping(target, 'attack')
        renderer.popup(session, target, '⚔ Attack Here', '#fca5a5')
        pushMinimapPulse(target, '#f87171')
      }
      else if (kind === 'defend') {
        renderer.ping(target, 'alert')
        renderer.popup(session, target, '🛡 Defend Here', '#fcd34d')
        pushMinimapPulse(target, '#fbbf24')
      }
      else {
        renderer.effect(session, target, 'flare')
        renderer.popup(session, target, '⚑ Assist Here', '#7dd3fc')
        pushMinimapPulse(target, '#38bdf8')
      }
      drawOverview(false)
      if (sound) audioScheduler.playUi('flare', session.state.tick)
      const label = kind === 'attack' ? 'Attack' : kind === 'defend' ? 'Defend' : 'Assist'
      report(`Tactical ${label} ping dropped at (${target.x}, ${target.y}).`)
    },
    commandAlly(order: 'attack' | 'defend' | 'economy' | 'tribute') {
      if (!session || !ready || !localGame) {
        report('AI ally commands are available in local 2v2 skirmishes.')
        return
      }
      const view = session.view(me)
      const allies = session.state.players.filter(p =>
        p.id !== me && p.controller === 'computer' && (view.diplomacy?.[diplomacyKey(me, p.id)] ?? 'war') === 'ally',
      )
      if (!allies.length) {
        report('You have no allied AI commanders in this match.')
        return
      }
      const ally = allies[0]!
      if (order === 'tribute') {
        const allyView = session.view(ally.id)
        const candidates = ['plank', 'stone', 'bread', 'iron', 'gold', 'coal']
        const bestGood = candidates.reduce((best, g) => ((allyView.goods[g] ?? 0) > (allyView.goods[best] ?? 0) ? g : best), 'plank')
        const have = allyView.goods[bestGood] ?? 0
        if (have < 4) {
          report(`${ally.name} has too few surplus resources to send tribute yet.`)
          return
        }
        const amount = Math.min(8, Math.max(4, Math.floor(have / 3)))
        const error = localGame.sendAs(ally.id, 'send-tribute', { target: me, good: bestGood, amount })
        if (!error) {
          const home = castle()
          if (home) renderer.popup(session, home, `+${amount} ${bestGood} from ${ally.name}`, '#86efac')
          if (sound) audioScheduler.playUi('milestone', session.state.tick)
        }
        report(error ?? `${ally.name} dispatched ${amount} ${bestGood} to your settlement!`)
        return
      }
      if (order === 'economy') {
        const error = localGame.sendAs(ally.id, 'settings', { settings: buildDoctrineSettings('boom', session.rules) })
        report(error ?? `${ally.name} shifted focus to rapid settlement & resource expansion.`)
        return
      }
      const allySoldiers = [...session.state.settlers.values()]
        .filter(s => s.owner === ally.id && s.soldier && !s.inside && s.aboard === undefined)
        .map(s => s.id)
      if (!allySoldiers.length) {
        report(`${ally.name} has no free field soldiers to march right now.`)
        return
      }
      if (order === 'defend') {
        const home = cursor ?? castle()
        if (!home) return
        const error = localGame.sendAs(ally.id, 'move-soldiers', { soldiers: allySoldiers, x: home.x, y: home.y })
        if (!error) {
          renderer.ping(home, 'alert')
          renderer.popup(session, home, `${ally.name} Reinforcing`, '#93c5fd')
        }
        report(error ?? `${ally.name} is marching ${allySoldiers.length} soldiers to defend (${home.x}, ${home.y}).`)
        return
      }
      // order === 'attack'
      const enemyForts = view.buildings.filter(b =>
        b.phase === 'active' && !!session!.context.building.get(b.type)?.military
        && (view.diplomacy?.[diplomacyKey(me, b.owner)] ?? 'war') === 'war' && b.owner !== me,
      )
      const targetFort = enemyForts[0]
      if (targetFort) {
        const error = localGame.sendAs(ally.id, 'attack', { soldiers: allySoldiers, building: targetFort.id })
        if (!error) {
          renderer.ping({ x: targetFort.x, y: targetFort.y }, 'attack')
          renderer.popup(session, { x: targetFort.x, y: targetFort.y }, `${ally.name} Assault!`, '#fca5a5')
        }
        report(error ?? `${ally.name} launched an assault with ${allySoldiers.length} soldiers on enemy fort (${targetFort.x}, ${targetFort.y})!`)
        return
      }
      if (!cursor) { report('No visible enemy fort or cursor target found for your ally.'); return }
      const error = localGame.sendAs(ally.id, 'move-soldiers', { soldiers: allySoldiers, x: cursor.x, y: cursor.y })
      if (!error) {
        renderer.ping(cursor, 'attack')
        renderer.popup(session, cursor, `${ally.name} Marching!`, '#fca5a5')
      }
      report(error ?? `${ally.name} marched ${allySoldiers.length} soldiers toward (${cursor.x}, ${cursor.y})!`)
    },
    saveBookmark(slot: 1 | 2 | 3 | 4) {
      if (!session || !ready) return
      const rect = measureCanvas()
      const center = renderer.pick(session, rect.width / 2, rect.height / 2, rect) ?? castle()
      if (!center) return
      const names: Record<1 | 2 | 3 | 4, string> = { 1: 'Heartland', 2: 'Frontier', 3: 'Quarry', 4: 'Harbor' }
      bookmarks.set(slot, { slot, x: center.x, y: center.y, zoom: renderer.camera.zoom, label: names[slot] })
      if (sound) audioScheduler.playUi('click', session.state.tick)
      report(`Saved camera bookmark F${slot} at (${center.x}, ${center.y}).`)
    },
    jumpBookmark(slot: 1 | 2 | 3 | 4) {
      if (!session || !ready) return
      const bm = bookmarks.get(slot)
      if (!bm) { report(`Bookmark F${slot} is empty. Press Ctrl+F${slot} to save this camera view.`); return }
      renderer.camera.zoom = bm.zoom
      visit({ x: bm.x, y: bm.y })
      renderer.ping({ x: bm.x, y: bm.y }, 'gold')
      if (sound) audioScheduler.playUi('click', session.state.tick)
    },
    garrisonAll(policy: 'fill' | 'strip') {
      if (!session || !ready) return
      const forts = garrisons(session, me)
      if (!forts.length) { report('No active towers or castles found.'); return }
      let ordersIssued = 0
      if (policy === 'fill') {
        for (const f of forts) {
          for (const role of f.roles) {
            const missing = Math.max(0, role.capacity - role.assigned)
            for (let i = 0; i < missing; i++) {
              if (!send('garrison', { building: f.id, action: 'call', role: role.role })) ordersIssued++
            }
          }
        }
        report(ordersIssued ? `Called ${ordersIssued} soldier${ordersIssued === 1 ? '' : 's'} to reinforce your forts.` : 'All forts are already at full capacity or no field soldiers are free.')
      }
      else {
        for (const f of forts) {
          const inside = f.roster.filter(r => r.duty === 'inside')
          // Always retain at least 1 guard in every fort so borders are never abandoned.
          for (let i = 1; i < inside.length; i++) {
            if (!send('garrison', { building: f.id, action: 'release', soldier: inside[i]!.id })) ordersIssued++
          }
        }
        report(ordersIssued ? `Released ${ordersIssued} spare guard${ordersIssued === 1 ? '' : 's'} to the field army.` : 'Every fort is already down to a single skeleton guard.')
      }
    },
    suspendAllOfType(type: string, suspended: boolean) {
      if (!session || !ready) return
      let count = 0
      for (const b of session.state.buildings.values()) {
        if (b.owner !== me || b.phase !== 'active' || b.type !== type || !!b.suspended === suspended) continue
        if (!send('suspend', { building: b.id, suspended })) count++
      }
      const name = session.context.building.get(type)?.name ?? type
      report(count ? `${suspended ? 'Paused' : 'Resumed'} ${count} ${name}${count === 1 ? '' : 's'}.` : `No active ${name}s needed changing.`)
    },
    applyDoctrine(id: DoctrineId) {
      if (!session || !ready) return
      const doctrine = ECONOMY_DOCTRINES.find(d => d.id === id)
      if (!doctrine) return
      const settings = buildDoctrineSettings(id, session.rules)
      const error = send('settings', { settings })
      if (sound) audioScheduler.playUi(error ? 'reject' : 'confirm', session.state.tick)
      report(error ?? `Applied "${doctrine.name}" economy doctrine.`)
    },
    placeCluster(clusterId: ClusterBlueprintId) {
      if (!session || !ready) return
      const origin = cursor ?? castle()
      if (!origin) return
      const blueprint = ECONOMY_CLUSTERS.find(c => c.id === clusterId)
      const planned = planClusterSites(session, me, clusterId, origin)
      if (!planned.length) {
        report(`No open territory near (${origin.x}, ${origin.y}) for ${blueprint?.name ?? clusterId}.`)
        return
      }
      let placed = 0
      for (const site of planned) {
        if (!send('build', { building: site.building, x: site.x, y: site.y })) {
          placed++
          renderer.ping({ x: site.x, y: site.y }, 'gold')
        }
      }
      if (placed > 0) {
        renderer.popup(session, planned[0]!, `+${placed} ${blueprint?.name ?? 'Cluster'}`, '#a7f3d0')
        if (sound) audioScheduler.playUi('milestone', session.state.tick)
      }
      report(placed
        ? `Staked ${placed}/${blueprint?.buildings.length ?? placed} sites for ${blueprint?.name ?? clusterId}.`
        : `Could not stake ${blueprint?.name ?? clusterId} here.`)
    },
    repairBuilding(buildingId: number) {
      if (!session || !ready) return
      const b = session.state.buildings.get(buildingId)
      const error = send('repair', { building: buildingId })
      if (!error && b) {
        renderer.ping({ x: b.x, y: b.y }, 'gold')
        renderer.popup(session, { x: b.x, y: b.y }, 'Repaired!', '#86efac')
        if (sound) audioScheduler.playUi('milestone', session.state.tick)
      }
      report(error ?? 'Building structural repairs completed.')
    },
    scoutAutoExplore() {
      if (!session || !ready) return
      const markedIds = troops.selected()
      const scouts = markedIds.length
        ? markedIds
        : [...session.state.settlers.values()]
            .filter(s => s.owner === me && s.soldier && !s.inside && s.aboard === undefined && s.path.length === 0)
            .slice(0, 3)
            .map(s => s.id)
      const anchor = scouts.length ? session.state.settlers.get(scouts[0]!) : null
      const origin = anchor ? { x: anchor.x, y: anchor.y } : (cursor ?? castle())
      if (!origin) return
      const target = nextScoutWaypoint(session, me, origin)
      if (!target) { report('The entire reachable island is already explored!'); return }
      if (scouts.length) {
        const error = send('move-soldiers', { soldiers: scouts, x: target.x, y: target.y })
        if (!error) {
          renderer.ping(target, 'move')
          renderer.popup(session, target, 'Scouting Fog', '#7dd3fc')
        }
        report(error ?? `Dispatched ${scouts.length} scout${scouts.length === 1 ? '' : 's'} into shrouded territory (${target.x}, ${target.y}).`)
        return
      }
      const idleThief = [...session.state.settlers.values()].find(s => s.owner === me && s.profession === 'thief' && s.path.length === 0)
      if (idleThief) {
        const error = send('thief', { thief: idleThief.id, x: target.x, y: target.y, steal: false })
        if (!error) {
          renderer.ping(target, 'move')
          renderer.popup(session, target, 'Thief Scouting', '#c4b5fd')
        }
        report(error ?? `Thief #${idleThief.id} scouting shrouded terrain (${target.x}, ${target.y}).`)
        return
      }
      report('Select or recruit at least one field soldier or thief to auto-scout fog of war.')
    },
    stakeBuildRow(count = 3) {
      if (!session || !ready || !tool || !session.context.building.has(tool)) {
        report('Select a building from the catalog first to stake a row.')
        return
      }
      const start = cursor ?? castle()
      if (!start) return
      const end = { x: Math.min(session.state.map.width - 2, start.x + count * 5), y: start.y }
      const sites = planBuildLine(session, me, tool, start, end, count)
      if (!sites.length) { report(`No open row of tiles starting at (${start.x}, ${start.y}).`); return }
      let placed = 0
      for (const pt of sites) {
        if (!send('build', { building: tool, x: pt.x, y: pt.y })) {
          placed++
          renderer.ping(pt, 'gold')
        }
      }
      const name = session.context.building.get(tool)?.name ?? tool
      if (placed > 0) {
        renderer.popup(session, sites[0]!, `+${placed} ${name}s`, '#fde68a')
        if (sound) audioScheduler.playUi('milestone', session.state.tick)
      }
      report(placed ? `Staked a row of ${placed} ${name}${placed === 1 ? '' : 's'}.` : `Could not stake a row of ${name}s here.`)
    },
    setBarracksRally(buildingId: number, target?: Point | null) {
      if (!session || !ready) return
      if (target === undefined) {
        tool = `barracks-rally:${buildingId}`
        report('Click on the map to plant this Barracks Rally Banner.')
        emit()
        return
      }
      const payload = target ? { building: buildingId, x: target.x, y: target.y } : { building: buildingId, clear: true }
      const error = send('set-rally', payload)
      if (!error && target) {
        renderer.ping(target, 'gold')
        renderer.popup(session, target, 'Rally Flag', '#fde68a')
        if (sound) audioScheduler.playUi('rally', session.state.tick)
      }
      report(error ?? (target ? `Barracks rally banner planted at (${target.x}, ${target.y}).` : 'Barracks rally flag cleared.'))
    },
    filterMarkedClass(profession: string) {
      if (!session || !ready) return
      const matching = troops.selected().filter(id => session!.state.settlers.get(id)?.profession === profession)
      if (!matching.length) return
      troops.band(matching, { shift: false })
      if (sound) audioScheduler.playUi('select', session.state.tick)
      report(`Filtered selection to ${matching.length} ${profession}${matching.length === 1 ? '' : 's'}.`)
    },
    setSoldierStance(stance: 'aggressive' | 'hold') {
      if (!session || !ready) return
      const markedIds = troops.selected()
      if (!markedIds.length) { report('Mark one or more field soldiers first.'); return }
      const error = send('set-stance', { soldiers: markedIds, stance })
      if (!error) {
        const lead = session.state.settlers.get(markedIds[0]!)
        if (lead) renderer.popup(session, { x: lead.x, y: lead.y }, stance === 'hold' ? 'Hold Ground' : 'Aggressive', stance === 'hold' ? '#93c5fd' : '#fca5a5')
        if (sound) audioScheduler.playUi('order', session.state.tick)
      }
      report(error ?? `${markedIds.length} soldier${markedIds.length === 1 ? '' : 's'} set to ${stance === 'hold' ? 'Hold Ground' : 'Aggressive'} stance.`)
    },
    formLineFormation(facing?: Point) {
      if (!session || !ready) return
      const markedIds = troops.selected()
      if (!markedIds.length) { report('Mark a squad of soldiers before forming battle ranks.'); return }
      const units = markedIds
        .map(id => session!.state.settlers.get(id))
        .filter((s): s is NonNullable<typeof s> => !!s && s.owner === me && !!s.soldier && !s.inside && s.aboard === undefined)
      if (!units.length) return
      const ax = Math.round(units.reduce((sum, s) => sum + s.x, 0) / units.length)
      const ay = Math.round(units.reduce((sum, s) => sum + s.y, 0) / units.length)
      const anchor: Point = { x: ax, y: ay }
      let target = facing ?? cursor ?? null
      if (!target || (target.x === anchor.x && target.y === anchor.y)) {
        const enemy = [...session.state.buildings.values()].find(b => b.owner !== me && b.phase === 'active')
        target = enemy ? { x: enemy.x, y: enemy.y } : { x: anchor.x + 8, y: anchor.y }
      }
      const plan = planBattleFormation(
        units.map(u => ({ id: u.id, profession: u.profession })),
        anchor,
        target,
        session.state.map.width,
        session.state.map.height,
      )
      let ordered = 0
      for (const slot of plan) {
        if (!send('move-soldiers', { soldiers: [slot.id], x: slot.x, y: slot.y, mode: 'move' })) ordered++
      }
      if (ordered > 0) {
        renderer.popup(session, anchor, 'Two-Rank Line!', '#fde047')
        if (sound) audioScheduler.playUi('order', session.state.tick)
        report(`Formed ${ordered} soldier${ordered === 1 ? '' : 's'} into melee-front / bowmen-rear ranks.`)
      }
    },
    stampBlueprint(blueprintId: string) {
      if (!session || !ready) return 0
      const bp = SUPPLY_BLUEPRINTS.find(b => b.id === blueprintId)
      const anchor = cursor ?? castle()
      if (!bp || !anchor) return 0
      const plots = planBlueprintSites(session, me, blueprintId, anchor, 20)
      let placed = 0
      for (const plot of plots) {
        if (!send('build', { building: plot.building, x: plot.x, y: plot.y })) placed++
      }
      if (placed > 0) {
        renderer.popup(session, anchor, `${bp.name} (${placed})`, '#86efac')
        if (sound) audioScheduler.playUi('place', session.state.tick)
        report(`Stamped ${bp.name}: placed ${placed}/${bp.buildings.length} construction sites.`)
      }
      else {
        report(`No clear ground near cursor for ${bp.name}. Pan over open meadow and try again.`)
      }
      return placed
    },
    marchFormation(formation: FormationKind, target?: Point) {
      if (!session || !ready) return
      const markedIds = troops.selected()
      if (!markedIds.length) { report('Mark a squad of soldiers before ordering a formation.'); return }
      const goal = target ?? cursor ?? castle()
      if (!goal) return
      const slots = computeFormationTargets(session, me, markedIds, goal, formation)
      let ordered = 0
      for (const slot of slots) {
        if (!send('move-soldiers', { soldiers: [slot.id], x: slot.to.x, y: slot.to.y })) ordered++
      }
      if (ordered > 0) {
        renderer.ping(goal, 'move')
        renderer.popup(session, goal, `${formation.toUpperCase()} Formation`, '#fde68a')
        if (sound) audioScheduler.playUi('order', session.state.tick)
      }
      report(ordered ? `Ordered ${ordered} soldiers into ${formation} formation at (${goal.x}, ${goal.y}).` : 'Could not form up at that tile.')
    },
    autoSurveyGeologist() {
      if (!session || !ready) return
      const geo = [...session.state.settlers.values()].find(s => s.owner === me && s.profession === 'geologist' && !s.inside && s.aboard === undefined)
      const origin = geo ? { x: geo.x, y: geo.y } : (cursor ?? castle())
      if (!origin) return
      const site = nextGeologistSite(session, me, origin)
      if (!site) { report('No unsurveyed owned mountain ridges found nearby.'); return }
      const error = geo
        ? send('geologist', { action: 'survey', settler: geo.id, x: site.x, y: site.y })
        : send('specialists', { profession: 'geologist', x: site.x, y: site.y, count: 1 })
      if (!error) {
        renderer.ping(site, 'gold')
        renderer.popup(session, site, 'Survey Ridge', '#fde68a')
        if (sound) audioScheduler.playUi('order', session.state.tick)
      }
      report(error ?? `Dispatched geologist to survey mountain ridge at (${site.x}, ${site.y}).`)
    },
    sweepFrontierPioneers() {
      if (!session || !ready) return
      const pio = [...session.state.settlers.values()].find(s => s.owner === me && s.profession === 'pioneer' && !s.inside && s.aboard === undefined)
      const origin = pio ? { x: pio.x, y: pio.y } : (cursor ?? castle())
      if (!origin) return
      const site = nextPioneerFrontier(session, me, origin)
      if (!site) { report('No neutral frontier border tiles found nearby.'); return }
      const error = send('specialists', { profession: 'pioneer', x: site.x, y: site.y, count: 2 })
      if (!error) {
        renderer.ping(site, 'gold')
        renderer.popup(session, site, 'Claim Frontier', '#86efac')
        if (sound) audioScheduler.playUi('order', session.state.tick)
      }
      report(error ?? `Dispatched pioneers to sweep neutral frontier at (${site.x}, ${site.y}).`)
    },
    playBuildingInspectSound(buildingType: string) {
      if (sound && session) audioScheduler.playBuildingSignature(buildingType, session.state.tick)
    },
    playUi(kind: UiSoundKind) {
      if (sound && session) audioScheduler.playUi(kind, session.state.tick)
    },
    captureChroniclePostcard(): string | null {
      if (!session || typeof document === 'undefined') return null
      try {
        const out = document.createElement('canvas')
        const w = Math.max(640, canvas.width || 960)
        const h = Math.max(360, canvas.height || 540)
        const barH = 56
        out.width = w
        out.height = h + barH
        const octx = out.getContext('2d')
        if (!octx) return null
        octx.fillStyle = '#16110b'
        octx.fillRect(0, 0, w, h + barH)
        octx.drawImage(canvas, 0, 0, w, h)
        // Golden parchment frame & chronicle footer bar
        octx.strokeStyle = '#d4a24c'
        octx.lineWidth = 4
        octx.strokeRect(2, 2, w - 4, h + barH - 4)
        octx.fillStyle = 'rgba(20, 14, 9, 0.96)'
        octx.fillRect(4, h, w - 8, barH - 4)
        const mePlayer = session.state.players[me - 1]
        const civ = (mePlayer?.civilization ?? 'roman').toUpperCase()
        const mins = Math.floor(session.state.tick / Math.max(1, session.rules.tickRate) / 60)
        const buildingsCount = [...session.state.buildings.values()].filter(b => b.owner === me && b.phase === 'active').length
        const popCount = [...session.state.settlers.values()].filter(s => s.owner === me).length
        octx.fillStyle = '#f5d476'
        octx.font = 'bold 17px Georgia, serif'
        octx.fillText(`THE SETTLERS III REMAKE · ${civ} SETTLEMENT`, 18, h + 24)
        octx.fillStyle = '#e7d7b8'
        octx.font = '12px system-ui, sans-serif'
        octx.fillText(`${mapName(session)} · ${popCount} settlers · ${buildingsCount} buildings · ${mins}m · settlers-remake.app`, 18, h + 43)
        const url = out.toDataURL('image/png')
        const link = document.createElement('a')
        link.href = url
        link.download = `settlers-iii-chronicle-${civ.toLowerCase()}-${Date.now()}.png`
        link.click()
        report('Saved framed Chronicle Postcard (.png)!')
        return url
      }
      catch {
        report('Could not capture Chronicle Postcard.')
        return null
      }
    },
    setProductionCap(ruleId: string, cap: number) {
      if (!session || !ready) return
      const rule = DEFAULT_PRODUCTION_CAPS.find(r => r.id === ruleId)
      if (!rule) return
      const clean = Math.max(0, Math.min(500, Math.round(cap)))
      productionCaps[ruleId] = clean
      if (clean > 0) {
        for (const d of evaluateProductionCaps(session, me, productionCaps)) {
          send('suspend', { building: d.buildingId, suspended: d.suspended })
        }
      }
      report(clean > 0 ? `${rule.label} set to ${clean} units.` : `${rule.label} removed (unlimited).`)
    },
    balanceFrontierGarrisons() {
      if (!session || !ready) return
      const plan = planFrontierGarrisons(session, me)
      if (!plan.length) {
        report('Need at least two active military buildings to balance frontier garrisons.')
        return
      }
      const forts = new Map(garrisons(session, me).map(f => [f.id, f]))
      let moved = 0
      // Strip safe interior forts first so freed soldiers can fill frontier forts.
      for (const order of plan) {
        if (order.action !== 'strip') continue
        const f = forts.get(order.buildingId)
        if (!f) continue
        const inside = f.roster.filter(r => r.duty === 'inside')
        for (let i = 1; i < inside.length; i++) {
          if (!send('garrison', { building: f.id, action: 'release', soldier: inside[i]!.id })) moved++
        }
      }
      for (const order of plan) {
        if (order.action !== 'fill') continue
        const f = forts.get(order.buildingId)
        if (!f) continue
        for (const role of f.roles) {
          const missing = Math.max(0, role.capacity - role.assigned)
          for (let i = 0; i < missing; i++) {
            if (!send('garrison', { building: f.id, action: 'call', role: role.role })) moved++
          }
        }
      }
      const front = plan[0] ? session.state.buildings.get(plan[0].buildingId) : null
      if (front) {
        renderer.ping({ x: front.x, y: front.y }, 'gold')
        renderer.popup(session, { x: front.x, y: front.y }, 'Frontier Balanced', '#fde68a')
      }
      report(moved ? `Balanced frontier garrisons (${moved} garrison orders issued).` : 'Frontier forts are already reinforced and interior forts trimmed.')
    },
    jumpAlert() {
      if (!session || !ready) return
      const events = settlementHistory(session.view(me), session.rules.tickRate)
        .filter(ev => ev.at !== null)
      if (!events.length) {
        const home = castle()
        if (home) { visit(home); renderer.ping(home, 'gold'); report('No recent map alerts. Centered on your keep.') }
        return
      }
      lastAlertIndex = (lastAlertIndex + 1) % Math.min(8, events.length)
      const target = events[lastAlertIndex]!
      visit(target.at!)
      renderer.ping(target.at!, target.category === 'combat' ? 'attack' : target.type === 'intervention' ? 'spell' : 'alert')
      report(target.text)
    },
    jumpIdleSpecialist() {
      if (!session || !ready) return
      const priestProf = session.rules.religion?.priest
      const idle = [...session.state.settlers.values()]
        .filter(s => s.owner === me && !s.inside && s.aboard === undefined && s.action === 'idle'
          && (s.profession === 'pioneer' || s.profession === 'geologist' || s.profession === 'thief' || (priestProf && s.profession === priestProf && !s.cast)))
        .sort((a, b) => a.id - b.id)
      if (!idle.length) { report('No idle specialists right now.'); return }
      const next = idle.find(s => lastSpecialistId === null || s.id > lastSpecialistId) ?? idle[0]!
      lastSpecialistId = next.id
      visit({ x: next.x, y: next.y })
      renderer.ping({ x: next.x, y: next.y }, 'gold')
      report(`Idle ${next.profession} #${next.id} at (${next.x}, ${next.y}).`)
    },
    jumpStalled() {
      if (!session || !ready) return
      const stalled = [...session.state.buildings.values()]
        .filter(b => b.owner === me && b.phase === 'active' && !b.suspended && !!b.shortage)
        .sort((a, b) => a.id - b.id)
      if (!stalled.length) { report('No stalled workplaces right now.'); return }
      const next = stalled.find(b => selected === null || b.id > selected) ?? stalled[0]!
      selected = next.id
      visit({ x: next.x, y: next.y })
      renderer.ping({ x: next.x, y: next.y }, 'alert')
      const rule = session.context.building.get(next.type)
      report(`${rule?.name ?? next.type} needs ${next.shortage}.`)
    },
    draftSpecialists(profession: 'pioneer' | 'geologist' | 'thief', count: number) {
      if (!session || !ready) return
      const anchor = cursor ?? castle()
      if (!anchor) return
      const safe = Math.max(1, Math.min(10, Math.round(count)))
      const error = send('specialists', { profession, x: anchor.x, y: anchor.y, count: safe })
      if (!error) renderer.ping(anchor, 'gold')
      report(error ?? `Drafted ${safe} ${profession}${safe === 1 ? '' : 's'} toward (${anchor.x}, ${anchor.y}).`)
    },
    scoreSubmission(forcedOutcome?: 'won' | 'milestone'): HighscoreSubmission | null {
      if (!session || !ready) return null
      const player = session.state.players[me - 1]
      if (!player) return null
      const viewOutcome = session.view(me).mission?.outcome
      const outcome: 'won' | 'milestone' = forcedOutcome ?? (viewOutcome === 'won' ? 'won' : 'milestone')
      const breakdown = computeSettlementScore(session, me, outcome === 'won')
      const slot = sessionCampaignSlot(session)
      const contentId = session.identity.content.id
      const mode: ScoreMode = link
        ? 'multiplayer'
        : slot
          ? 'campaign'
          : contentId.startsWith('user-map:') || contentId.startsWith('demo:')
            ? 'original'
            : contentId.startsWith('rival') || session.state.mission?.definition.id.startsWith('skirmish-') || contentId === HIGH_MEADOW
              ? 'skirmish'
              : 'sandbox'
      const title = slot
        ? (CAMPAIGN_BY_SLOT.get(slot)?.title ?? mapName(session))
        : contentId.startsWith('daily:')
          ? `Daily Challenge ${contentId.slice('daily:'.length)}`
          : contentId.startsWith('puzzle:')
            ? `Daily Puzzle ${contentId.slice('puzzle:'.length)}`
            : mapName(session)
      let replayJson: string | undefined
      try {
        const rec = localGame?.recording() ?? lastRecording
        if (rec) {
          const serialized = JSON.stringify(rec)
          if (serialized.length <= 500_000) replayJson = serialized
        }
      }
      catch { /* optional replay attachment */ }
      return {
        civilization: (player.civilization as HighscoreSubmission['civilization']) ?? 'roman',
        mode,
        mapName: title,
        outcome,
        score: breakdown.total,
        settlers: breakdown.population,
        buildings: breakdown.activeBuildings,
        territory: breakdown.ownedTiles,
        goldBars: breakdown.goldBars,
        durationSeconds: breakdown.durationSeconds,
        checksum: session.checksum(),
        ...(slot ? { campaignSlot: slot } : {}),
        ...(replayJson ? { replayJson } : {}),
      }
    },
    dispose() {
      if (disposed) return
      // A last checkpoint is written before storage is released; the session itself stops now.
      const final = checkpoints && localGame && ready && !loading ? checkpoints.save(localGame.save()) : Promise.resolve()
      closeReplay(); lastRecording = null; atlasForReplay = null
      if (settlementIcon === renderer.settlementIcon) {
        settlementIcon = undefined
        overlayIconFn = undefined
        catalogs.clear()
      }
      if (scratch) { scratch.width = 0; scratch.height = 0 }
      minimapImage = null
      disposed = true; audioScheduler.dispose(); link?.close(); clock.stop(); resize.disconnect(); session?.dispose(); renderer.dispose()
      void final.finally(() => { checkpoints?.dispose(); lifetime.abort(); platform?.dispose() })
    },
  }
}
