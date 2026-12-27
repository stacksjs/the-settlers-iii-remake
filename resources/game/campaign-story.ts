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

const ARCHETYPE_OPENING: Record<CampaignMissionSpec['archetype'], string> = {
  'tutorial-economy': 'Your settlers have arrived in a quiet clearing with timber, stone, and basic tools at hand. Establish a woodcutter and sawmill so raw logs become planks, and prove this small camp can sustain itself.',
  'economy-gold': 'Scouts report rich mineral veins hidden inside the nearby peaks. Send geologists to survey the mountains, open coal and gold mines, feed the miners well, and smelt enough gleaming gold bars to satisfy the council.',
  'territory-expansion': 'Fertile valleys stretch far beyond your first border stones, but rival pioneers are already eyeing the same timber and granite. Construct a steady lumber-and-stone chain, raise guard towers along the frontier, and claim the heartland.',
  elimination: 'Rival banners fly across the contested landscape, and their workshops are already humming. Build a resilient weapons economy, promote your soldiers at the temples, and capture every enemy castle and guard tower.',
  'allied-coalition': 'You do not stand alone in this chapter. An allied settlement shares your banner against a formidable rival coalition. Secure your own supply lines early, reinforce the front, and crush the opposing forces together.',
  'island-conquest': 'Open water divides your homeland from the enemy stronghold. Raise a shipyard along the coast, build transport ferries, muster a disciplined landing force, and establish a beachhead on the rival shore.',
  'timed-defense': 'Enemy raiding parties are already probing your perimeter, determined to topple your last fortress before reinforcements can arrive. Fortify your border towers, keep weapons flowing to the barracks, and hold out until the bell tolls.',
  'three-gods-showdown': 'Every faction has converged for the decisive reckoning. Gold, territory, faith, and steel all meet on one grand battlefield. Outbuild, outmaneuver, and overcome every rival fortress to claim the final verdict of the Trial.',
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

  return {
    arc: {
      ...arc,
      crest: spec.campaign === 'three-gods' ? (FACTION_CREST[spec.civilization] ?? arc.crest) : arc.crest,
    },
    chapterLabel,
    chapterTitle,
    deityQuote,
    opening: ARCHETYPE_OPENING[spec.archetype] + opponentContext,
    counsel,
    victoryEpilogue,
    defeatReflection,
    victoryPlate: '/images/story/victory-triumph.webp',
    defeatPlate: '/images/story/defeat-citadel.webp',
  }
}
