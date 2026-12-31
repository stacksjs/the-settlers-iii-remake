import { config } from '@stacksjs/config'
import { createNotificationTemplates, defineNotificationTemplates } from '@stacksjs/notifications/templates'

export const engagementTemplates = createNotificationTemplates(
  defineNotificationTemplates({
    rival_overtaken: {
      copy: {
        en: {
          subject: '{{challenger}} passed your Daily Trial score!',
          body: '{{challenger}} scored {{score}} pts on {{mapName}} (+{{delta}} pts ahead of your {{previousScore}} pts). Watch their replay or reclaim #1 before UTC midnight.',
        },
        de: {
          subject: '{{challenger}} hat deinen Tages-Trial-Rekord überboten!',
          body: '{{challenger}} erreichte {{score}} Punkte auf {{mapName}} (+{{delta}} Punkte vor deinen {{previousScore}} Punkten). Sieh dir das Replay an oder hol dir Platz 1 zurück!',
        },
        pl: {
          subject: '{{challenger}} pobił Twój wynik w Dziennym Wyzwaniu!',
          body: '{{challenger}} zdobył {{score}} pkt na {{mapName}} (+{{delta}} pkt przed Twoim wynikiem {{previousScore}} pkt). Odzyskaj 1. miejsce przed północą UTC!',
        },
        fr: {
          subject: '{{challenger}} a dépassé votre score du Défi Quotidien !',
          body: '{{challenger}} a marqué {{score}} pts sur {{mapName}} (+{{delta}} pts devant vos {{previousScore}} pts). Reprenez la 1re place avant minuit UTC !',
        },
      },
      action: { path: '/play?daily=1&challenge={{scoreId}}', label: { en: 'Reclaim #1', de: 'Platz 1 zurückholen', pl: 'Odzyskaj #1', fr: 'Reprendre #1' } },
    },
    streak_at_risk: {
      copy: {
        en: {
          subject: 'Your {{streak}}-day Settlers III streak resets in {{hoursLeft}}h',
          body: 'Today\'s {{edict}} trial ({{civ}} vs {{rivalCiv}}, Seed #{{seed}}) closes at 00:00 UTC. Complete a quick contract or win the trial to keep your flame alive.',
        },
        de: {
          subject: 'Deine {{streak}}-Tage-Serie endet in {{hoursLeft}} Std.',
          body: 'Der heutige {{edict}}-Trial ({{civ}} vs {{rivalCiv}}, Seed #{{seed}}) endet um 00:00 UTC. Schließe einen Auftrag ab oder gewinne den Trial!',
        },
        pl: {
          subject: 'Twoja {{streak}}-dniowa seria kończy się za {{hoursLeft}} godz.',
          body: 'Dzisiejsze wyzwanie {{edict}} ({{civ}} vs {{rivalCiv}}, Seed #{{seed}}) zamyka się o 00:00 UTC. Ukończ kontrakt lub wygraj dzisiejszy trial!',
        },
        fr: {
          subject: 'Votre série de {{streak}} jours se termine dans {{hoursLeft}}h',
          body: 'Le défi {{edict}} du jour ({{civ}} vs {{rivalCiv}}, Seed #{{seed}}) ferme à 00:00 UTC. Terminez un contrat ou remportez le défi !',
        },
      },
      action: { path: '/play?daily=1', label: { en: 'Defend Streak', de: 'Serie verteidigen', pl: 'Obroń serię', fr: 'Défendre la série' } },
    },
    streak_shield_used: {
      copy: {
        en: {
          subject: 'Your Streak Shield saved a {{streak}}-day flame!',
          body: 'One banked Streak Shield was spent automatically to bridge yesterday\'s miss. Win today\'s trial to keep climbing.',
        },
        de: {
          subject: 'Dein Serien-Schild hat deine {{streak}}-Tage-Serie gerettet!',
          body: 'Ein gespeicherter Serien-Schild hat gestern automatisch ausgeholfen. Spiele heute, um deine Serie auszubauen.',
        },
        pl: {
          subject: 'Tarcza Serii uratowała Twoją {{streak}}-dniową passę!',
          body: 'Jedna Tarcza Serii została automatycznie użyta za wczorajszy dzień. Wygraj dzisiejsze wyzwanie!',
        },
        fr: {
          subject: 'Votre Bouclier de Série a sauvé votre série de {{streak}} jours !',
          body: 'Un Bouclier de Série a couvert votre absence d\'hier automatiquement. Jouez aujourd\'hui pour continuer.',
        },
      },
      action: { path: '/daily', label: { en: 'Open Daily Hub', de: 'Tages-Zentrale öffnen', pl: 'Otwórz Centrum Dnia', fr: 'Ouvrir le Hub Quotidien' } },
    },
    daily_podium: {
      copy: {
        en: {
          subject: 'Rank #{{rank}} on yesterday\'s Daily Trial!',
          body: 'Congratulations! You finished #{{rank}} on Daily Trial {{dateKey}} with {{score}} pts and earned +{{renown}} bonus Season Renown.',
        },
        de: {
          subject: 'Platz #{{rank}} im gestrigen Tages-Trial!',
          body: 'Glückwunsch! Du hast im Tages-Trial {{dateKey}} Platz #{{rank}} mit {{score}} Punkten belegt und +{{renown}} Saison-Ruhm erhalten.',
        },
        pl: {
          subject: 'Miejsce #{{rank}} we wczorajszym Dziennym Wyzwaniu!',
          body: 'Gratulacje! Zająłeś miejsce #{{rank}} ({{dateKey}}) z wynikiem {{score}} pkt i zdobyłeś +{{renown}} Chwały Sezonu.',
        },
        fr: {
          subject: 'Rang #{{rank}} au Défi Quotidien d\'hier !',
          body: 'Bravo ! Vous terminez #{{rank}} le {{dateKey}} avec {{score}} pts et gagnez +{{renown}} Renommée de Saison.',
        },
      },
      action: { path: '/daily', label: { en: 'View Podium', de: 'Podium ansehen', pl: 'Zobacz podium', fr: 'Voir le podium' } },
    },
    spotlight_featured: {
      copy: {
        en: {
          subject: 'Your Workshop map "{{mapTitle}}" is today\'s Featured Spotlight!',
          body: 'Commanders worldwide are playing "{{mapTitle}}" on today\'s Daily Frontier Hub. Enjoy your Featured Architect renown!',
        },
        de: {
          subject: 'Deine Workshop-Karte „{{mapTitle}}“ ist heute im Rampenlicht!',
          body: 'Kommandanten weltweit spielen „{{mapTitle}}“ heute in der Tages-Zentrale. Glückwunsch zum Feature!',
        },
        pl: {
          subject: 'Twoja mapa „{{mapTitle}}“ jest dziś w Wyróżnieniach!',
          body: 'Dowódcy na całym świecie grają dziś w „{{mapTitle}}“ w Dziennym Centrum Granicy.',
        },
        fr: {
          subject: 'Votre carte « {{mapTitle}} » est à la une aujourd\'hui !',
          body: 'Les commandants du monde entier jouent à « {{mapTitle}} » sur le Hub Quotidien.',
        },
      },
      action: { path: '/daily#spotlight', label: { en: 'View Spotlight', de: 'Spotlight ansehen', pl: 'Zobacz wyróżnienie', fr: 'Voir à la une' } },
    },
    season_tier_up: {
      copy: {
        en: {
          subject: 'Royal Chronicle Tier {{tier}} unlocked!',
          body: 'You reached Tier {{tier}} in {{seasonName}} and unlocked "{{rewardLabel}}". Claim and equip it on the Daily Hub.',
        },
        de: {
          subject: 'Königliche Chronik Stufe {{tier}} freigeschaltet!',
          body: 'Du hast Stufe {{tier}} in {{seasonName}} erreicht und „{{rewardLabel}}“ freigeschaltet. Jetzt abholen!',
        },
        pl: {
          subject: 'Odblokowano poziom {{tier}} Kroniki Królewskiej!',
          body: 'Osiągnąłeś poziom {{tier}} w {{seasonName}} i odblokowałeś „{{rewardLabel}}“. Odbierz nagrodę!',
        },
        fr: {
          subject: 'Palier {{tier}} de la Chronique Royale débloqué !',
          body: 'Vous avez atteint le palier {{tier}} dans {{seasonName}} et débloqué « {{rewardLabel}} ».',
        },
      },
      action: { path: '/daily#season', label: { en: 'Claim Reward', de: 'Belohnung abholen', pl: 'Odbierz nagrodę', fr: 'Réclamer' } },
    },
    weekly_chronicle: {
      copy: {
        en: {
          subject: 'Your Weekly Settlers III Royal Chronicle · {{streak}}d streak',
          body: 'This week: {{contracts}} contracts claimed, {{renown}} Season Renown, and a fresh Weekly Grand Decree awaits. Today\'s featured map is "{{spotlightTitle}}".',
        },
        de: {
          subject: 'Deine wöchentliche Siedler-III-Chronik · {{streak}}-Tage-Serie',
          body: 'Diese Woche: {{contracts}} Aufträge erfüllt, {{renown}} Saison-Ruhm, und ein neuer Wöchentlicher Erlass wartet. Heute im Rampenlicht: „{{spotlightTitle}}“.',
        },
        pl: {
          subject: 'Tygodniowa Kronika Settlers III · seria {{streak}} dni',
          body: 'W tym tygodniu: {{contracts}} ukończonych kontraktów, {{renown}} Chwały Sezonu i nowy Tygodniowy Dekret. Mapa dnia: „{{spotlightTitle}}“.',
        },
        fr: {
          subject: 'Votre Chronique hebdomadaire Settlers III · série {{streak}}j',
          body: 'Cette semaine : {{contracts}} contrats validés, {{renown}} Renommée, et un nouveau Décret Hebdomadaire. Carte à la une : « {{spotlightTitle}} ».',
        },
      },
      action: { path: '/daily', label: { en: 'Open Royal Chronicle', de: 'Chronik öffnen', pl: 'Otwórz Kronikę', fr: 'Ouvrir la Chronique' } },
    },
    win_back_day3: {
      copy: {
        en: {
          subject: 'Your Eternal Capital has stacked fresh timber & gold',
          body: 'Your Herald reports full sawmills, a fresh Daily Trial ({{edict}}), and new Community Workshop maps waiting for your command.',
        },
        de: {
          subject: 'Deine Ewige Hauptstadt hat neues Holz & Gold gesammelt',
          body: 'Dein Herold meldet volle Sägewerke, einen neuen Tages-Trial ({{edict}}) und frische Workshop-Karten.',
        },
        pl: {
          subject: 'Twoja Wieczna Stolica zgromadziła świeże drewno i złoto',
          body: 'Herold melduje pełne tartaki, nowe Dzienne Wyzwanie ({{edict}}) i świeże mapy Warsztatu.',
        },
        fr: {
          subject: 'Votre Capitale Éternelle a accumulé du bois et de l\'or frais',
          body: 'Votre Héraut signale des scieries pleines, un nouveau Défi ({{edict}}) et de nouvelles cartes Atelier.',
        },
      },
      action: { path: '/kingdom', label: { en: 'Return to Capital', de: 'Zur Hauptstadt', pl: 'Wróć do Stolicy', fr: 'Retour à la Capitale' } },
    },
    win_back_day10: {
      copy: {
        en: {
          subject: 'A new Celestial Era chapter opened on the Eternal Frontier',
          body: 'New Frontier Oases, Weekly Decrees, and top community replays await whenever you are ready to march again.',
        },
        de: {
          subject: 'Ein neues Kapitel der Himmels-Ära ist angebrochen',
          body: 'Neue Grenz-Oasen, Wochen-Erlasse und Community-Karten warten auf deine Rückkehr.',
        },
        pl: {
          subject: 'Nowy rozdział Ery Niebiańskiej otworzył się na Granicy',
          body: 'Nowe oazy graniczne, tygodniowe dekrety i najlepsze powtórki społeczności czekają na Twój powrót.',
        },
        fr: {
          subject: 'Un nouveau chapitre de l\'Ère Céleste s\'est ouvert',
          body: 'De nouvelles oasis frontalières, des décrets hebdomadaires et des replays vous attendent.',
        },
      },
      action: { path: '/daily', label: { en: 'Explore the Frontier', de: 'Grenze erkunden', pl: 'Odkryj Granicę', fr: 'Explorer la Frontière' } },
    },
    kingdom_build_done: {
      copy: {
        en: {
          subject: '{{buildingName}} (Lv. {{level}}) completed!',
          body: 'Construction finished in {{kingdomName}}. Collect your harvest and queue the next upgrade.',
        },
        de: {
          subject: '{{buildingName}} (Stufe {{level}}) fertiggestellt!',
          body: 'Der Ausbau in {{kingdomName}} ist abgeschlossen. Sammle deine Vorräte ein und plane den nächsten Bau.',
        },
        pl: {
          subject: '{{buildingName}} (poz. {{level}}) ukończony!',
          body: 'Budowa w {{kingdomName}} zakończona. Odbierz zbiory i zaplanuj kolejne ulepszenie.',
        },
        fr: {
          subject: '{{buildingName}} (Niv. {{level}}) terminé !',
          body: 'Construction achevée à {{kingdomName}}. Récoltez vos ressources et lancez l\'amélioration suivante.',
        },
      },
      action: { path: '/kingdom', label: { en: 'Inspect Capital', de: 'Hauptstadt ansehen', pl: 'Odwiedź Stolicę', fr: 'Inspecter la Capitale' } },
    },
    kingdom_research_done: {
      copy: {
        en: {
          subject: 'Imperial Academy completed {{techName}} (Lv. {{level}})!',
          body: 'Your scholars finished researching {{techName}} Lv. {{level}}. Assign the next study in the Imperial Academy.',
        },
        de: {
          subject: 'Akademie hat {{techName}} (Stufe {{level}}) erforscht!',
          body: 'Deine Gelehrten haben {{techName}} Stufe {{level}} vollendet. Wähle die nächste Forschung in der Akademie.',
        },
        pl: {
          subject: 'Akademia Cesarska ukończyła {{techName}} (poz. {{level}})!',
          body: 'Twoi uczeni zakończyli badania nad {{techName}} poz. {{level}}. Wybierz kolejną technologię.',
        },
        fr: {
          subject: 'L\'Académie Impériale a terminé {{techName}} (Niv. {{level}}) !',
          body: 'Vos érudits ont achevé {{techName}} Niv. {{level}}. Lancez la recherche suivante.',
        },
      },
      action: { path: '/kingdom?tab=academy', label: { en: 'Open Academy', de: 'Akademie öffnen', pl: 'Otwórz Akademię', fr: 'Ouvrir l\'Académie' } },
    },
    kingdom_fleet_returned: {
      copy: {
        en: {
          subject: 'Your fleet returned to {{kingdomName}}!',
          body: '{{routeName}} docked safely carrying fresh resources and Imperial Renown.',
        },
        de: {
          subject: 'Deine Flotte ist in {{kingdomName}} eingelaufen!',
          body: '{{routeName}} hat sicher angelegt und reiche Vorräte sowie Ruhm mitgebracht.',
        },
        pl: {
          subject: 'Twoja flota wróciła do {{kingdomName}}!',
          body: 'Ekspedycja {{routeName}} bezpiecznie zawinęła do portu ze skarbami i Chwałą.',
        },
        fr: {
          subject: 'Votre flotte est rentrée à {{kingdomName}} !',
          body: '{{routeName}} a accosté avec des ressources fraîches et de la Renommée Impériale.',
        },
      },
      action: { path: '/kingdom?tab=war', label: { en: 'Claim Cargo', de: 'Ladung abholen', pl: 'Odbierz ładunek', fr: 'Récupérer la cargaison' } },
    },
    kingdom_storage_full: {
      copy: {
        en: {
          subject: 'Storage silos nearly full in {{kingdomName}}',
          body: 'Your warehouses are over 95% full ({{goods}}). Spend surplus on upgrades, troops, or your Guild Citadel!',
        },
        de: {
          subject: 'Lager in {{kingdomName}} sind fast voll',
          body: 'Deine Lagerhäuser sind zu über 95% gefüllt ({{goods}}). Investiere in Ausbauten, Truppen oder eure Gilden-Zitadelle!',
        },
        pl: {
          subject: 'Magazyny w {{kingdomName}} są prawie pełne',
          body: 'Twoje spichlerze przekroczyły 95% pojemności ({{goods}}). Wydaj nadwyżkę na rozbudowę lub Cytadelę Gildii!',
        },
        fr: {
          subject: 'Entrepôts presque pleins à {{kingdomName}}',
          body: 'Vos réserves dépassent 95% ({{goods}}). Investissez dans des améliorations, des troupes ou votre Citadelle !',
        },
      },
      action: { path: '/kingdom', label: { en: 'Collect Harvest', de: 'Vorräte verwalten', pl: 'Zarządzaj zapasami', fr: 'Gérer les réserves' } },
    },
    kingdom_scout_spotted: {
      copy: {
        en: {
          subject: 'Scout from {{attackerName}} spotted near {{kingdomName}}',
          body: 'Watchtower sentries spotted an enemy scout surveying your outer walls. Check your garrison and Vault level.',
        },
        de: {
          subject: 'Späher von {{attackerName}} vor {{kingdomName}} gesichtet',
          body: 'Deine Wachtürme haben einen feindlichen Späher entdeckt. Prüfe deine Garnison und dein Lagergewölbe.',
        },
        pl: {
          subject: 'Zwiadowca {{attackerName}} zauważony pod {{kingdomName}}',
          body: 'Strażnicy wieży dostrzegli wrogiego zwiadowcę. Sprawdź garnizon i poziom Skarbca.',
        },
        fr: {
          subject: 'Éclaireur de {{attackerName}} repéré près de {{kingdomName}}',
          body: 'Vos sentinelles ont repéré un éclaireur ennemi. Vérifiez votre garnison et votre Coffre.',
        },
      },
      action: { path: '/kingdom?tab=war', label: { en: 'Open War Room', de: 'Kriegsraum öffnen', pl: 'Otwórz Salę Wojenną', fr: 'Salle de Guerre' } },
    },
    kingdom_raid_incoming: {
      copy: {
        en: {
          subject: 'Incoming Raid! {{attackerName}} marches on {{kingdomName}}',
          body: 'Enemy banners arrive in ~{{minutes}}m! Rally your garrison, activate a Temple Blessing, summon Guild Reinforcements, or raise a Peace Shield.',
        },
        de: {
          subject: 'Angriff im Anmarsch! {{attackerName}} marschiert auf {{kingdomName}}',
          body: 'Feindliche Truppen treffen in ca. {{minutes}} Min. ein! Rufe Gilden-Verstärkung, aktiviere einen Tempelsegen oder einen Friedensschild.',
        },
        pl: {
          subject: 'Nadciąga najazd! {{attackerName}} maszeruje na {{kingdomName}}',
          body: 'Wróg dotrze za ok. {{minutes}} min! Zbierz garnizon, włącz błogosławieństwo świątyni lub wezwij wsparcie gildii.',
        },
        fr: {
          subject: 'Raid imminent ! {{attackerName}} marche sur {{kingdomName}}',
          body: 'L\'ennemi arrive dans ~{{minutes}}m ! Mobilisez votre garnison, activez une Bénédiction ou un Bouclier de Paix.',
        },
      },
      action: { path: '/kingdom?tab=war', label: { en: 'Defend Capital', de: 'Hauptstadt verteidigen', pl: 'Broń Stolicy', fr: 'Défendre la Capitale' } },
    },
    kingdom_raid_report: {
      copy: {
        en: {
          subject: 'Battle Chronicle: {{attackerName}} vs {{defenderName}} ({{outcome}})',
          body: '{{summary}} Open your War Room to inspect every round, heal wounded settlers, or launch a Revenge Raid.',
        },
        de: {
          subject: 'Schlachtbericht: {{attackerName}} vs {{defenderName}} ({{outcome}})',
          body: '{{summary}} Öffne den Kriegsraum für den vollständigen Bericht, Heiler oder einen Vergeltungszug.',
        },
        pl: {
          subject: 'Kronika Bitwy: {{attackerName}} vs {{defenderName}} ({{outcome}})',
          body: '{{summary}} Otwórz Salę Wojenną, aby wyleczyć rannych lub wysłać odwet.',
        },
        fr: {
          subject: 'Chronique de Bataille : {{attackerName}} vs {{defenderName}} ({{outcome}})',
          body: '{{summary}} Ouvrez la Salle de Guerre pour soigner vos blessés ou lancer une riposte.',
        },
      },
      action: { path: '/kingdom?tab=war', label: { en: 'Read Chronicle', de: 'Bericht lesen', pl: 'Czytaj raport', fr: 'Lire le rapport' } },
    },
    guild_rally_forming: {
      copy: {
        en: {
          subject: '[{{guildTag}}] Guild Rally forming against {{targetName}}!',
          body: '{{leaderName}} sounded the Rally Horn! Join the combined legion within {{minutes}}m to march together.',
        },
        de: {
          subject: '[{{guildTag}}] Gilden-Sammelangriff gegen {{targetName}}!',
          body: '{{leaderName}} hat das Kriegshorn geblasen! Schließe dich dem gemeinsamen Heer in {{minutes}} Min. an.',
        },
        pl: {
          subject: '[{{guildTag}}] Zbiórka Gildii przeciwko {{targetName}}!',
          body: '{{leaderName}} zadął w Róg Zbiórki! Dołącz do legionu w ciągu {{minutes}} min.',
        },
        fr: {
          subject: '[{{guildTag}}] Ralliement de Guilde contre {{targetName}} !',
          body: '{{leaderName}} a sonné le Cor de Ralliement ! Rejoignez la légion sous {{minutes}}m.',
        },
      },
      action: { path: '/kingdom?tab=war', label: { en: 'Join Rally', de: 'Angriff beitreten', pl: 'Dołącz do zbiórki', fr: 'Rejoindre' } },
    },
    guild_wonder_stage: {
      copy: {
        en: {
          subject: '[{{guildTag}}] Guild Wonder reached Stage {{stage}}!',
          body: 'Your alliance completed Stage {{stage}} of {{wonderName}}! A 48-hour +15% Guild Harvest Festival is now active across all member Capitals.',
        },
        de: {
          subject: '[{{guildTag}}] Gilden-Weltwunder erreicht Stufe {{stage}}!',
          body: 'Eure Allianz hat Stufe {{stage}} von {{wonderName}} vollendet! Ein 48-stündiges +15% Erntefest ist jetzt aktiv.',
        },
        pl: {
          subject: '[{{guildTag}}] Cud Gildii osiągnął Etap {{stage}}!',
          body: 'Wasz sojusz ukończył Etap {{stage}} cudu {{wonderName}}! 48-godzinne Święto Zbiorów (+15%) jest aktywne.',
        },
        fr: {
          subject: '[{{guildTag}}] La Merveille de Guilde atteint l\'Étape {{stage}} !',
          body: 'Votre alliance a achevé l\'Étape {{stage}} de {{wonderName}} ! Un Festival des Récoltes (+15%, 48h) est actif.',
        },
      },
      action: { path: '/kingdom?tab=wonder', label: { en: 'Visit Guild Citadel', de: 'Gilden-Zitadelle öffnen', pl: 'Odwiedź Cytadelę', fr: 'Visiter la Citadelle' } },
    },
  }),
  { baseUrl: () => String(config.app?.url || 'https://settlers-remake.app').replace(/\/+$/, '') },
)
