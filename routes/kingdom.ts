import { route } from '@stacksjs/router'

/**
 * The Eternal Empire — Persistent Capital, Infinite Spiral World Atlas,
 * PvP Scouting/Raiding/Defense, Live Siege Writeback, Imperial Academy & Guild Citadels.
 * Mounted under `/api/kingdom` with `auth` middleware via `app/Routes.ts`.
 */
route.get('/state', 'Actions/Kingdom/ShowKingdomStateAction')
route.post('/found', 'Actions/Kingdom/FoundKingdomAction').middleware('throttle:10,1')
route.post('/harvest', 'Actions/Kingdom/CollectKingdomHarvestAction').middleware('throttle:40,1')
route.post('/crates/:id/open', 'Actions/Kingdom/OpenSupplyCrateAction').middleware('throttle:30,1')
route.post('/buildings', 'Actions/Kingdom/ConstructBuildingAction').middleware('throttle:30,1')
route.post('/buildings/:id/upgrade', 'Actions/Kingdom/UpgradeBuildingAction').middleware('throttle:30,1')
route.post('/buildings/:id/haste', 'Actions/Kingdom/HasteBuildingAction').middleware('throttle:30,1')
route.post('/research/start', 'Actions/Kingdom/StartResearchAction').middleware('throttle:20,1')
route.post('/train', 'Actions/Kingdom/TrainGarrisonAction').middleware('throttle:30,1')
route.post('/healers/heal', 'Actions/Kingdom/HealWoundedAction').middleware('throttle:20,1')
route.post('/blessing', 'Actions/Kingdom/ActivateBlessingAction').middleware('throttle:15,1')
route.post('/peace-shield', 'Actions/Kingdom/ActivatePeaceShieldAction').middleware('throttle:10,1')
route.post('/peaceful-mode', 'Actions/Kingdom/TogglePeacefulModeAction').middleware('throttle:10,1')

// Shared Infinite Spiral World Map, Scouting, Raiding, Guild Rallies & Battle Chronicles
route.get('/world', 'Actions/Kingdom/ShowWorldViewportAction')
route.get('/world/targets', 'Actions/Kingdom/FindRaidTargetsAction')
route.post('/marches', 'Actions/Kingdom/DispatchMarchAction').middleware('throttle:30,1')
route.post('/marches/:id/recall', 'Actions/Kingdom/RecallMarchAction').middleware('throttle:20,1')
route.post('/marches/:id/join-rally', 'Actions/Kingdom/JoinGuildRallyAction').middleware('throttle:20,1')
route.get('/reports', 'Actions/Kingdom/ListRaidReportsAction')
route.post('/reports/:id/read', 'Actions/Kingdom/MarkRaidReportReadAction')
route.post('/guild/donate', 'Actions/Kingdom/DonateGuildCitadelAction').middleware('throttle:30,1')
route.post('/guild/diplomacy', 'Actions/Kingdom/ManageGuildDiplomacyAction').middleware('throttle:15,1')
route.post('/siege/start', 'Actions/Kingdom/StartLiveSiegeAction').middleware('throttle:15,1')
route.post('/siege/complete', 'Actions/Kingdom/CompleteLiveSiegeAction').middleware('throttle:15,1')
