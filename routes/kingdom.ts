import { route } from '@stacksjs/router'

/**
 * The Eternal Empire — Persistent Capital, Infinite Spiral World Atlas,
 * PvP Scouting/Raiding/Defense, Live Siege Writeback, Imperial Academy & Guild Citadels.
 * Mounted under `/api/kingdom` with `auth` middleware via `app/Routes.ts`.
 */
route.get('/state', 'Actions/Kingdom/ShowKingdomStateAction').middleware('throttle:60,1')
route.post('/found', 'Actions/Kingdom/FoundKingdomAction').middleware('throttle:10,1')
route.post('/harvest', 'Actions/Kingdom/CollectKingdomHarvestAction').middleware('throttle:40,1')
route.post('/crates/:id/open', 'Actions/Kingdom/OpenSupplyCrateAction').middleware('throttle:30,1')
route.post('/buildings', 'Actions/Kingdom/ConstructBuildingAction').middleware('throttle:30,1')
route.post('/buildings/:id/upgrade', 'Actions/Kingdom/UpgradeBuildingAction').middleware('throttle:30,1')
route.post('/buildings/:id/haste', 'Actions/Kingdom/HasteBuildingAction').middleware('throttle:30,1')
route.post('/buildings/:id/relocate', 'Actions/Kingdom/RelocateBuildingAction').middleware('throttle:20,1')
route.delete('/buildings/:id', 'Actions/Kingdom/DemolishBuildingAction').middleware('throttle:20,1')
route.post('/research/start', 'Actions/Kingdom/StartResearchAction').middleware('throttle:20,1')
route.post('/research/haste', 'Actions/Kingdom/HasteResearchAction').middleware('throttle:30,1')
route.post('/queue', 'Actions/Kingdom/QueueNextActionAction').middleware('throttle:20,1')
route.post('/ascend', 'Actions/Kingdom/AscendEmpireAction').middleware('throttle:10,1')
route.post('/pve-siege', 'Actions/Kingdom/LaunchPvESiegeAction').middleware('throttle:10,1')
route.post('/train', 'Actions/Kingdom/TrainGarrisonAction').middleware('throttle:30,1')
route.post('/veterans/promote', 'Actions/Kingdom/PromoteVeteransAction').middleware('throttle:15,1')
route.post('/healers/heal', 'Actions/Kingdom/HealWoundedAction').middleware('throttle:20,1')
route.post('/blessing', 'Actions/Kingdom/ActivateBlessingAction').middleware('throttle:15,1')
route.post('/peace-shield', 'Actions/Kingdom/ActivatePeaceShieldAction').middleware('throttle:10,1')
route.post('/peaceful-mode', 'Actions/Kingdom/TogglePeacefulModeAction').middleware('throttle:10,1')

// Shared Infinite Spiral World Map, Scouting, Raiding, Guild Rallies & Battle Chronicles
route.get('/world', 'Actions/Kingdom/ShowWorldViewportAction').middleware('throttle:60,1')
route.get('/world/targets', 'Actions/Kingdom/FindRaidTargetsAction').middleware('throttle:30,1')
route.get('/world/search', 'Actions/Kingdom/SearchWorldEmpiresAction').middleware('throttle:30,1')
route.post('/marches', 'Actions/Kingdom/DispatchMarchAction').middleware('throttle:30,1')
route.post('/marches/:id/recall', 'Actions/Kingdom/RecallMarchAction').middleware('throttle:20,1')
route.post('/marches/:id/join-rally', 'Actions/Kingdom/JoinGuildRallyAction').middleware('throttle:20,1')
route.get('/reports', 'Actions/Kingdom/ListRaidReportsAction').middleware('throttle:60,1')
route.post('/reports/:id/read', 'Actions/Kingdom/MarkRaidReportReadAction').middleware('throttle:60,1')
route.post('/guild/donate', 'Actions/Kingdom/DonateGuildCitadelAction').middleware('throttle:30,1')
route.post('/guild/diplomacy', 'Actions/Kingdom/ManageGuildDiplomacyAction').middleware('throttle:15,1')
route.post('/guild/motd', 'Actions/Kingdom/UpdateGuildMotdAction').middleware('throttle:15,1')
route.post('/siege/start', 'Actions/Kingdom/StartLiveSiegeAction').middleware('throttle:15,1')
route.post('/siege/complete', 'Actions/Kingdom/CompleteLiveSiegeAction').middleware('throttle:15,1')

// Wave T Endgame: Weekend World Boss, Standing Sea Trade Routes & City Blueprints
route.get('/boss', 'Actions/Kingdom/ShowWorldBossAction').middleware('throttle:60,1')
route.post('/boss/strike', 'Actions/Kingdom/StrikeWorldBossAction').middleware('throttle:15,1')
route.get('/trade-routes', 'Actions/Kingdom/ListTradeRoutesAction').middleware('throttle:60,1')
route.post('/trade-routes', 'Actions/Kingdom/CreateTradeRouteAction').middleware('throttle:20,1')
route.delete('/trade-routes/:id', 'Actions/Kingdom/DeleteTradeRouteAction').middleware('throttle:20,1')
route.post('/blueprint/apply', 'Actions/Kingdom/ApplyBlueprintAction').middleware('throttle:15,1')
