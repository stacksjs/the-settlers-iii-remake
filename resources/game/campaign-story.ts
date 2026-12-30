import type { CampaignId, CampaignMissionSpec } from './campaigns'

export interface CampaignArcStory {
  id: CampaignId
  sagaTitle: string
  deity: string
  crest: string
  plate: string
  tagline: string
  prologue: string
  deityVoice: string
}

export interface MissionStory {
  arc: CampaignArcStory
  chapterLabel: string
  chapterTitle: string
  deityQuote: string
  opening: string
  counsel: string
  victoryEpilogue: string
  defeatReflection: string
  victoryPlate: string
  defeatPlate: string
  parGoldMinutes: number
  parSilverMinutes: number
}

export type StoryBeatKind = 'halfway' | 'first-contact' | 'final-push'

export interface CampaignStoryBeat {
  kind: StoryBeatKind
  speaker: string
  crest: string
  title: string
  line: string
}

const FACTION_CREST: Record<string, string> = {
  roman: '/images/factions/romans.webp',
  egyptian: '/images/factions/egyptians.webp',
  asian: '/images/factions/asians.webp',
  amazon: '/images/factions/amazons.webp',
}

export const CAMPAIGN_ARCS: Record<CampaignId, CampaignArcStory> = {
  tutorial: {
    id: 'tutorial',
    sagaTitle: 'The Trial Begins',
    deity: 'Jupiter & the Council',
    crest: '/images/factions/romans.webp',
    plate: '/images/story/olympus-trial.webp',
    tagline: 'Every empire starts with a single felled pine and one honest carrier.',
    prologue: 'High above the mortal islands, the supreme deity grows weary of the endless boasting of Jupiter, Horus, and Ch\'ih-Yu. Stripped of easy miracles, each god must now guide a humble mortal captain from a bare clearing to a living realm.',
    deityVoice: 'Jupiter',
  },
  'base-roman': {
    id: 'base-roman',
    sagaTitle: 'Jupiter\'s Wager',
    deity: 'Jupiter',
    crest: '/images/factions/romans.webp',
    plate: '/images/story/roman-saga.webp',
    tagline: 'Timber, stone, wine, and the iron discipline of the Roman legions.',
    prologue: 'Jupiter swears that Roman industry and well-fed legions will outlast every desert pyramid and mountain shrine. Guide his mortal captain across eight uncharted realms, turning pine forests and vineyards into an unbreakable empire.',
    deityVoice: 'Jupiter',
  },
  'base-egyptian': {
    id: 'base-egyptian',
    sagaTitle: 'Horus of the Nile',
    deity: 'Horus',
    crest: '/images/factions/egyptians.webp',
    plate: '/images/story/egyptian-saga.webp',
    tagline: 'Master stonework, sunlit breweries, and golden monuments built to endure.',
    prologue: 'Horus scoffs at wooden huts and sour wine. Under the blazing sun, his stonemasons quarry gleaming sandstone, brew rich temple beer, and forge gleaming gold bars to prove Egypt\'s eternal sovereignty across eight lands.',
    deityVoice: 'Horus',
  },
  'base-asian': {
    id: 'base-asian',
    sagaTitle: 'Ch\'ih-Yu\'s Dragon Flame',
    deity: 'Ch\'ih-Yu',
    crest: '/images/factions/asians.webp',
    plate: '/images/story/asian-saga.webp',
    tagline: 'Charcoal kilns, terraced rice fields, and swift arrows carried on the wind.',
    prologue: 'Ch\'ih-Yu trusts neither Roman marble nor Egyptian gold, only disciplined craft and relentless preparation. Raise charcoal burners, distill sacred rice spirits, and march beneath the dragon banner across eight contested provinces.',
    deityVoice: 'Ch\'ih-Yu',
  },
  'mission-roman': {
    id: 'mission-roman',
    sagaTitle: 'Eagles Beyond the Frontier',
    deity: 'Jupiter',
    crest: '/images/factions/romans.webp',
    plate: '/images/story/roman-saga.webp',
    tagline: 'Hard-fought frontier expeditions beyond the borders of the first trial.',
    prologue: 'The first wager settled nothing. Jupiter dispatches his veteran settlers across treacherous archipelagos, steep alpine passes, and contested river valleys where rival banners already wait behind stone watchtowers.',
    deityVoice: 'Jupiter',
  },
  'mission-egyptian': {
    id: 'mission-egyptian',
    sagaTitle: 'Sands of the Forgotten Oasis',
    deity: 'Horus',
    crest: '/images/factions/egyptians.webp',
    plate: '/images/story/egyptian-saga.webp',
    tagline: 'Caravan routes, sacred oases, and fierce battles for scarce gold.',
    prologue: 'Horus sends his master builders far from the fertile delta into disputed borderlands. Every quarry matters, every brewery fuels the priesthood, and every guard tower holds the desert line against encroaching armies.',
    deityVoice: 'Horus',
  },
  'mission-asian': {
    id: 'mission-asian',
    sagaTitle: 'Tempest of the Eastern Isles',
    deity: 'Ch\'ih-Yu',
    crest: '/images/factions/asians.webp',
    plate: '/images/story/asian-saga.webp',
    tagline: 'Amphibious crossings, mountain forges, and unbroken vigilance.',
    prologue: 'Storms sweep the outer islands where Ch\'ih-Yu\'s scouts have spotted rival ships on the horizon. Master the sea lanes, forge tempered weapons in mountain valleys, and defend the dragon shrines through eight stern tests.',
    deityVoice: 'Ch\'ih-Yu',
  },
  amazons: {
    id: 'amazons',
    sagaTitle: 'Q\'nqüra\'s Awakening',
    deity: 'Q\'nqüra',
    crest: '/images/factions/amazons.webp',
    plate: '/images/story/amazon-saga.webp',
    tagline: 'Honey mead sanctuaries, woodland apiaries, and fearless highland raids.',
    prologue: 'While the three boastful gods quarrel over islands and crowns, Q\'nqüra leads the Amazons out of the emerald highlands. Guided by forest wisdom, golden honey mead, and swift raiding hosts, they enter the trial on their own terms across twelve chapters.',
    deityVoice: 'Q\'nqüra',
  },
  'three-gods': {
    id: 'three-gods',
    sagaTitle: 'The Three Gods Reckoning',
    deity: 'Jupiter, Horus & Ch\'ih-Yu',
    crest: '/images/logo-heads.webp',
    plate: '/images/story/three-gods-finale.webp',
    tagline: 'Uneasy alliances, rotating banners, and the grand finale of the trial.',
    prologue: 'Stunned by the rise of the Amazons, the three old rivals are forced to share the war table. Take command of Romans, Egyptians, and Asians in turn across twelve decisive chapters leading to the final judgment of the gods.',
    deityVoice: 'The Council',
  },
}

const CHAPTER_TITLES: Record<CampaignId, readonly string[]> = {
  tutorial: ['First Timber in the Clearing'],
  'base-roman': [
    'The Golden Tribute of Latium',
    'Boundary Stones of the Valley',
    'Crossing the Wine-Dark Strait',
    'Sails Against the Northern Shore',
    'The Pact of Two Eagles',
    'Hold the River Watch',
    'Isles of Iron and Pine',
    'The Imperial Reckoning',
  ],
  'base-egyptian': [
    'Gold of the First Cataract',
    'Sandstone Horizons',
    'March on the Desert Citadel',
    'Reed Boats of the Delta',
    'Twin Banners of the Sun',
    'Stand Before the Oasis',
    'The Sunken Harbor',
    'Crown of the Solar Disk',
  ],
  'base-asian': [
    'The Gilded Mountain Vein',
    'Terraces of the Mist',
    'Arrows Over the Bamboo Pass',
    'The Jade Archipelago',
    'Alliance of the Iron Kiln',
    'Watchfire on the Ridge',
    'Storm Over the Outer Reef',
    'Dragon Throne Ascendant',
  ],
  'mission-roman': [
    'Treasury of the Frontier',
    'The Alpine Border March',
    'Siege of the Twin Forts',
    'Galleys of the Red Sea',
    'Shieldwall of the Coalition',
    'Sixteen Minutes at the Ford',
    'Landing at Iron Cape',
    'Triumph of the Eagle',
  ],
  'mission-egyptian': [
    'Vaults of the Red Quarry',
    'Pillars Along the Frontier',
    'Banners Over the Dune Ridge',
    'Harbors of the Azure Bay',
    'Oath of the Sandstone Lords',
    'Bastion of the Noon Sun',
    'Crossing the Salt Channels',
    'Judgment of Horus',
  ],
  'mission-asian': [
    'Foundry of the High Peak',
    'Stakes in the Cedar Valley',
    'Breaking the Iron Gate',
    'Fleet of the Quiet Cove',
    'Two Dragons, One Sky',
    'Hold the Mountain Shrine',
    'Invasion of the Twin Atolls',
    'Flame of Ch\'ih-Yu',
  ],
  amazons: [
    'Nectar of the First Glade',
    'Wardens of the Emerald Border',
    'Spears Through the Timberline',
    'War Canoes of the Emerald Sound',
    'Sisters of the Highland Pact',
    'Defense of the Honey Grove',
    'Raiders of the Mist Islands',
    'Fall of the Stone Bastion',
    'The Spreading Canopy',
    'Banner of the Wild Alliance',
    'Voyage to the Sunlit Shore',
    'Sovereign of the Sacred Forest',
  ],
  'three-gods': [
    'A Reluctant Treasury',
    'Carving the Contested Plain',
    'First Strike of the Triad',
    'Fleet of Three Banners',
    'Old Rivals, Shared Shield',
    'The Long Night Watch',
    'Archipelago of Storms',
    'Iron Hammer of the Council',
    'Claiming the Heartland',
    'The Grand Coalition',
    'Shores of the Final Crossing',
    'The Trial of the Gods',
  ],
}

const DEITY_QUOTES: Record<string, Record<CampaignMissionSpec['archetype'], string>> = {
  roman: {
    'tutorial-economy': '"Start with sharp axes and straight planks, Captain. Even Rome rose from its first clearing of pine."',
    'economy-gold': '"Fill the treasury with honest gold, Captain, and Jupiter shall toast your name with amphorae of Falernian wine."',
    'territory-expansion': '"Every watchtower planted on fresh soil proves Roman order outshines their chaos."',
    elimination: '"Forge iron, train disciplined legions, and leave not a single rival banner standing."',
    'allied-coalition': '"Stand shoulder to shoulder with your allies; two eagles hunting together break any shieldwall."',
    'island-conquest': '"Build sturdy ferries, load your finest swordsmen, and show them that Rome commands sea as well as land."',
    'timed-defense': '"Hold the frontier towers until the last trumpet sounds. A true Roman fort yields neither stone nor ground."',
    'three-gods-showdown': '"The whole council watches this reckoning. Raise the eagle over every bastion and settle the wager once and for all."',
  },
  egyptian: {
    'tutorial-economy': '"Shape timber and quarry stone with steady hands, for even the grandest temple begins with one clear road."',
    'economy-gold': '"Gold gleaming in the sunlight is the truest prayer to Horus. Mine the peaks and smelt without pause."',
    'territory-expansion': '"Raise stone towers across the valley until the horizon itself bears the mark of Egypt."',
    elimination: '"Brew fine beer for the temples and march with steady shields until every enemy fortress yields."',
    'allied-coalition': '"Honor your sworn ally in battle; united beneath the sun, no rival host can break your line."',
    'island-conquest': '"Launch vessels from the harbor and carry the banner of Horus across the bright waters."',
    'timed-defense': '"Stand firm behind your stone walls as the desert storm breaks. Endure, and victory belongs to Horus."',
    'three-gods-showdown': '"Let every rival witness the permanence of Egypt. Outbuild, outfight, and claim the solar crown."',
  },
  asian: {
    'tutorial-economy': '"Patience turns raw logs into shelter. Master the simplest craft first, and no empire will outlast you."',
    'economy-gold': '"Quiet discipline outlasts loud boasting. Stoke the charcoal kilns and smelt the gold we owe the council."',
    'territory-expansion': '"Expand with patience and foresight. A well-placed tower protects ten workshops behind it."',
    elimination: '"Sharpen your bows, honor the temple with rice spirits, and shatter the rival strongholds."',
    'allied-coalition': '"Move in harmony with your ally; when two dragons strike as one, even iron gates splinter."',
    'island-conquest': '"No channel is too wide for a determined shipyard. Cross the water and claim the distant shore."',
    'timed-defense': '"Keep watchfires burning and quivers full. Hold your ridge through every assault until the hour passes."',
    'three-gods-showdown': '"Now the dragon banner faces every challenger at once. Strike swiftly and prove Ch\'ih-Yu supreme."',
  },
  amazon: {
    'tutorial-economy': '"Respect the forest and it will build your hall. Gather timber cleanly and let the glade thrive."',
    'economy-gold': '"Let the three gods argue over statues while our forests flourish and our gold vaults fill."',
    'territory-expansion': '"Push the woodland border forward, guard every apiary, and let no outsider trespass unchallenged."',
    elimination: '"Brew honey mead for Q\'nqüra\'s blessing and strike swiftly before their stone walls grow tall."',
    'allied-coalition': '"Ride alongside your highland allies and surround their forts before they can muster a reply."',
    'island-conquest': '"Take to the sea with fearless warriors and carry the emerald crest to the enemy\'s own beach."',
    'timed-defense': '"Defend the sacred grove with iron resolve. Every invader who crosses the treeline will regret it."',
    'three-gods-showdown': '"The old gods underestimated the Amazons. Topple every rival citadel and claim the crown of the trial."',
  },
}

const FACTION_FLAVOR_OPENING: Record<string, Record<CampaignMissionSpec['archetype'], string>> = {
  roman: {
    'tutorial-economy': 'Your Roman colonists have stepped ashore in a sunlit pine clearing with timber, stone, and basic tools at hand. Raise a woodcutter and sawmill so raw logs become straight planks, proving this frontier camp can build for Rome.',
    'economy-gold': 'Imperial scouts have marked gleaming gold veins inside the nearby crags. Dispatch geologists to survey the peaks, open coal and gold mines fed by bakeries and fisheries, and smelt enough Roman bullion to satisfy Jupiter.',
    'territory-expansion': 'Fertile Mediterranean valleys stretch beyond your first boundary markers, while rival pioneers eye the same oak stands and quarries. Establish steady planks and stone, plant guard towers along the frontier, and claim the province.',
    elimination: 'Hostile banners fly across the contested valley and enemy workshops already smoke on the horizon. Forge Roman iron and weapons, offer Falernian wine at the temples to elevate your legions, and capture every rival stronghold.',
    'allied-coalition': 'An allied settlement marches beside your eagles against a formidable coalition. Secure your timber and bread chains early, coordinate your frontier towers, and break the hostile shieldwall together.',
    'island-conquest': 'Open blue water separates Latium\'s beachhead from the enemy citadel. Raise a Roman shipyard along the shore, launch sturdy transport ferries, muster promoted swordsmen and archers, and storm the distant coast.',
    'timed-defense': 'Enemy warbands are probing your outer watchtowers, hoping to shatter your colony before relief arrives. Reinforce your border garrisons, keep weapons streaming from the smithy, and hold every stone until the final horn.',
    'three-gods-showdown': 'Olympus watches as every rival empire converges on one decisive theater. Balance vineyards, foundries, temples, and legions from minute one, then topple every hostile bastion to settle Jupiter\'s wager.',
  },
  egyptian: {
    'tutorial-economy': 'Your Egyptian settlers stand beside a quiet grove with lumber and quarried sandstone ready to shape. Raise a woodcutter and sawmill to turn raw trunks into sturdy beams and anchor your settlement.',
    'economy-gold': 'Golden ore shimmers beneath the sunlit ridges above your camp. Send geologists to stake the mountain slopes, fuel your coal and gold mines with fresh bread and fish, and pour gleaming ingots for Horus.',
    'territory-expansion': 'Wide sunlit plains open beyond your sandstone boundary posts, inviting bold expansion. Keep stonecutters and sawmills humming, build watchtowers across the dunes and meadows, and extend Egypt\'s domain.',
    elimination: 'Rival settlements have fortified the opposite basin and are already forging steel. Build iron foundries, brew temple beer for Horus\'s favor, train steadfast legions, and seize every enemy castle and tower.',
    'allied-coalition': 'Sworn allies share the sun-banner with you against a dangerous rival pact. Grow your stone and iron output swiftly, keep your ally\'s flank clear, and march in unison against the enemy citadels.',
    'island-conquest': 'Sparkling sea channels divide your delta from the hostile stronghold. Construct a coastal shipyard, lay down transport ferries, board well-trained warriors, and establish a beachhead on the far island.',
    'timed-defense': 'Rival raiders are closing on your desert perimeter to topple your fortress before dawn. Staff your outer watchtowers, keep weapons and healers active, and endure every wave until victory is sealed.',
    'three-gods-showdown': 'Horus demands proof of Egypt\'s eternal craft against every challenger on the board. Command stone, beer, gold, and disciplined ranks to outlast and conquer every rival fortress.',
  },
  asian: {
    'tutorial-economy': 'Your Asian settlers have cleared a tranquil glade surrounded by dense timber and river stone. Construct a woodcutter and sawmill so raw logs become usable planks and your village awakens.',
    'economy-gold': 'Mountain scouts report rich veins hidden high in the misty peaks. Send geologists to mark the rockface, pair charcoal burners or coal mines with gold smelters, and fill Ch\'ih-Yu\'s treasury.',
    'territory-expansion': 'Mist-veiled valleys lie open beyond your wooden border stakes, ready for patient settlement. Sustain planks and stone, erect disciplined frontier towers, and weave the heartland under your dragon banner.',
    elimination: 'Opposing fortresses loom across the pass while enemy forges ring day and night. Stoke your charcoal kilns and weapon smithies, distill sacred rice spirits for temple blessings, and shatter every rival bastion.',
    'allied-coalition': 'Two allied banners stand united beneath one sky against an aggressive rival league. Build a resilient food-and-iron base early, reinforce contested crossings, and crush the enemy coalition together.',
    'island-conquest': 'Wide currents separate your quiet cove from the enemy\'s fortified island. Build a shipyard along clear shoreline, craft swift ferries, embark your finest archers and swordsmen, and seize the opposing shore.',
    'timed-defense': 'Hostile scouts have located your ridge and assaults are imminent. Keep watchfires lit, arm every warrior at the barracks, heal the wounded, and hold your strongholds until the defense clock runs dry.',
    'three-gods-showdown': 'All challengers meet on one contested archipelago under Ch\'ih-Yu\'s stern gaze. Unite charcoal, steel, rice spirits, and precision archery to break every opposing citadel.',
  },
  amazon: {
    'tutorial-economy': 'Your Amazon pioneers have settled in an emerald woodland clearing rich with ancient pines. Raise a woodcutter and sawmill so timber flows smoothly and the forest sanctuary takes root.',
    'economy-gold': 'Scouts have traced bright gold veins along the mossy highlands. Dispatch geologists early, supply your gold and coal mines with hearty rations, and fill Q\'nqüra\'s vaults with pure gold bars.',
    'territory-expansion': 'Deep woodland valleys beckon beyond your frontier stones, untouched and full of promise. Keep planks and stone moving smoothly, plant guard towers through the canopy, and claim the wild heartland.',
    elimination: 'Outsider banners encroach upon the sacred timberline with fortified castles of their own. Forge swift weapons, brew golden honey mead at the temples for Q\'nqüra\'s blessing, and topple every rival fortress.',
    'allied-coalition': 'A highland ally rides beside your Amazon host against a stubborn rival pact. Establish swift supply chains, strike enemy outposts together, and leave no opposing tower standing.',
    'island-conquest': 'Deep emerald waters separate your cove from the enemy\'s island stronghold. Raise a shipyard on the beach, build war ferries, embark fearless raiding parties, and storm the hostile coastline.',
    'timed-defense': 'Invaders are pushing toward the sacred honey groves from every approach. Fortify your border towers, maintain crisp weapon deliveries, and repel every assault until the hour of defense completes.',
    'three-gods-showdown': 'The three old gods finally face the full strength of the Amazons on one grand battlefield. Command mead temples, swift armies, and tireless industry to claim the crown of the trial.',
  },
}

const ARCHETYPE_PAR_MINUTES: Record<CampaignMissionSpec['archetype'], { gold: number, silver: number }> = {
  'tutorial-economy': { gold: 6, silver: 12 },
  'economy-gold': { gold: 14, silver: 24 },
  'territory-expansion': { gold: 12, silver: 22 },
  elimination: { gold: 22, silver: 36 },
  'allied-coalition': { gold: 24, silver: 38 },
  'island-conquest': { gold: 26, silver: 42 },
  'timed-defense': { gold: 35, silver: 40 },
  'three-gods-showdown': { gold: 32, silver: 48 },
}

export function campaignMedalPace(story: MissionStory, elapsedSeconds: number): 'gold' | 'silver' | 'bronze' {
  const mins = elapsedSeconds / 60
  if (mins <= story.parGoldMinutes) return 'gold'
  if (mins <= story.parSilverMinutes) return 'silver'
  return 'bronze'
}

export function campaignStoryBeat(spec: CampaignMissionSpec, kind: StoryBeatKind): CampaignStoryBeat {
  const story = campaignStoryFor(spec)
  const speaker = story.arc.deityVoice
  const crest = story.arc.crest
  if (kind === 'halfway') {
    return {
      kind,
      speaker,
      crest,
      title: `${speaker} praises your momentum`,
      line: `Halfway through ${story.chapterTitle}! Your workshops and carriers are hitting their stride. Keep the supply lines unbroken and press onward.`,
    }
  }
  if (kind === 'first-contact') {
    return {
      kind,
      speaker,
      crest,
      title: `Rival banners sighted in ${story.chapterTitle}`,
      line: `${speaker} warns: hostile scouts and towers are now in sight. Reinforce your border garrisons and prepare your soldiers before they strike.`,
    }
  }
  return {
    kind,
    speaker,
    crest,
    title: `Final stretch of ${story.chapterTitle}`,
    line: `Victory is within reach! ${speaker} watches from above as your settlement closes in on the decisive objective.`,
  }
}

const ARCHETYPE_COUNSEL: Record<CampaignMissionSpec['archetype'], string> = {
  'tutorial-economy': 'Start with a Woodcutter\'s hut beside dense trees and a Sawmill nearby so carriers keep trips short.',
  'economy-gold': 'Dispatch geologists early (Settlers -> Occupations -> Geologist). Pair every Gold mine and Coal mine with food producers so miners keep digging.',
  'territory-expansion': 'Place Small guard towers at the edges of your current border once planks and stone are flowing steadily.',
  elimination: 'Build an Iron mine, Coal mine, Iron melting works, Weapon smithy, and Barracks early. Offer temple drinks to promote stronger troops.',
  'allied-coalition': 'Coordinate your expansion so your ally isn\'t boxed in, and push toward enemy towers together once your barracks is staffed.',
  'island-conquest': 'Place a Shipyard on open shoreline, build a Ferry, then rally soldiers to the shore and embark them for the crossing.',
  'timed-defense': 'Keep a steady reserve of swordsmen and bowmen near your outer towers and repair momentum with a Healer\'s hut if the fighting turns fierce.',
  'three-gods-showdown': 'Balance economy and military from the first minute: secure mines, build temples for divine interventions, and guard every flank.',
}

export function campaignStoryFor(spec: CampaignMissionSpec): MissionStory {
  const arc = CAMPAIGN_ARCS[spec.campaign]
  const titles = CHAPTER_TITLES[spec.campaign]
  const chapterTitle = titles[spec.index - 1] ?? spec.title
  const quotes = DEITY_QUOTES[spec.civilization] ?? DEITY_QUOTES.roman!
  const deityQuote = quotes[spec.archetype]
  const chapterLabel = spec.campaign === 'tutorial'
    ? 'Prologue'
    : `Chapter ${spec.index} of ${titles.length}`

  const enemyNames = spec.opponents.filter(o => o.team !== 1).map(o => o.name)
  const allyNames = spec.opponents.filter(o => o.team === 1).map(o => o.name)
  const opponentContext = enemyNames.length
    ? ` Opposing you across the ${spec.template}: ${enemyNames.join(', ')}.${allyNames.length ? ` Fighting beside you: ${allyNames.join(', ')}.` : ''}`
    : ''
  const baseCounsel = ARCHETYPE_COUNSEL[spec.archetype]
  const counsel = spec.template === 'archipelago' && spec.archetype !== 'island-conquest'
    ? `${baseCounsel} Because this map is an archipelago, raise a Shipyard and Ferry early if you need to cross water.`
    : baseCounsel

  const victoryEpilogue = spec.campaign === 'tutorial'
    ? 'Fresh planks stack neatly beside the castle yard and every carrier knows their path. The council nods in approval: your captain is ready for the true Trial of the Gods.'
    : spec.index === titles.length
      ? `Golden banners rise over the harbor as ${arc.deity} claims the final laurels of ${arc.sagaTitle}. Messengers carry word across every island of your triumph.`
      : `Your settlement stands victorious in ${chapterTitle}. ${arc.deity} smiles upon the chronicle as the next frontier opens ahead.`

  const defeatReflection = `The settlement fell before ${chapterTitle} could be won. ${arc.deity} grants another sunrise: adjust your opening build order, fortify the border early, and reclaim the island.`

  const factionOpenings = FACTION_FLAVOR_OPENING[spec.civilization] ?? FACTION_FLAVOR_OPENING.roman!
  const par = ARCHETYPE_PAR_MINUTES[spec.archetype]

  return {
    arc: {
      ...arc,
      crest: spec.campaign === 'three-gods' ? (FACTION_CREST[spec.civilization] ?? arc.crest) : arc.crest,
    },
    chapterLabel,
    chapterTitle,
    deityQuote,
    opening: factionOpenings[spec.archetype] + opponentContext,
    counsel,
    victoryEpilogue,
    defeatReflection,
    victoryPlate: '/images/story/victory-triumph.webp',
    defeatPlate: '/images/story/defeat-citadel.webp',
    parGoldMinutes: par.gold,
    parSilverMinutes: par.silver,
  }
}
