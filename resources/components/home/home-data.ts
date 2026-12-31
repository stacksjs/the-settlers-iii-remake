export const HOME_REPOSITORY = 'https://github.com/stacksjs/the-settlers-iii-remake'

export const HOME_FEATURES = [
  { icon: 'i-hugeicons-package-01', title: 'Real logistics', body: 'Carriers fetch each plank and stone from where it lies, diggers level the site, and builders build from delivered material. Construction deliveries come before storage.' },
  { icon: 'i-hugeicons-tools', title: 'Tools and trades', body: 'Woodcutters need an axe, miners a pick, sawyers a saw. A workplace without its tool says so instead of hiring a phantom worker.' },
  { icon: 'i-hugeicons-sword-01', title: 'Soldiers and temples', body: 'Recruit soldiers with forged weapons, garrison towers and capture territory. Wine, beer, rice spirits and honey mead fuel 16 temple miracles and promotions.' },
  { icon: 'i-hugeicons-target-01', title: 'Allies and rivals', body: 'Choose up to three computer players. Fight for territory, race to stockpile gold or capture every enemy castle and tower.' },
  { icon: 'i-hugeicons-floppy-disk', title: 'Seeds and saves', body: 'Reuse any map seed for the same landscape. Settlements, deterministic replays and mission progress save cleanly across web, macOS and iOS.' },
  { icon: 'i-hugeicons-keyboard', title: 'Keyboard first', body: 'Choosing a building moves the cursor to the nearest valid site and Enter places it. Dialogs contain focus and restore it when closed.' },
]

export const HOME_CIVILIZATIONS = [
  {
    id: 'romans',
    civ: 'roman',
    name: 'Romans',
    deity: 'Jupiter',
    crest: 'Golden Centurion Galea',
    specialty: 'Timber & Wine',
    offering: 'Wine',
    strength: 'Balanced legions',
    portrait: '/images/factions/romans.webp',
    alt: 'Illustrated golden Roman centurion helmet with crimson plume and winged eagle brow',
    themeClass: 's3-civ-romans',
    ribbonClass: 's3-ribbon-romans',
    body: 'Balanced timber, stone and wine temples built for steady expansion, iron foundries and disciplined legions.',
  },
  {
    id: 'egyptians',
    civ: 'egyptian',
    name: 'Egyptians',
    deity: 'Horus',
    crest: 'Royal Nemes & Uraeus',
    specialty: 'Stone & Beer',
    offering: 'Beer',
    strength: 'Desert stonework',
    portrait: '/images/factions/egyptians.webp',
    alt: 'Illustrated royal-blue and white striped Egyptian Pharaoh nemes crown with golden falcon diadem',
    themeClass: 's3-civ-egyptians',
    ribbonClass: 's3-ribbon-egyptians',
    body: 'Master stonemasons raising desert monuments, breweries and sunlit gold economies along fertile rivers.',
  },
  {
    id: 'asians',
    civ: 'asian',
    name: 'Asians',
    deity: "Ch'ih-Yu",
    crest: 'Jade-Steel Dragon Kabuto',
    specialty: 'Rice & Archery',
    offering: 'Rice Spirits',
    strength: 'Charcoal & bows',
    portrait: '/images/factions/asians.webp',
    alt: 'Illustrated polished jade-steel Asian samurai kabuto helmet with crimson laces and sculpted golden dragon crest',
    themeClass: 's3-civ-asians',
    ribbonClass: 's3-ribbon-asians',
    body: 'Resourceful charcoal burners, rice terraces and sharp archery powered by distilled temple offerings.',
  },
  {
    id: 'amazons',
    civ: 'amazon',
    name: 'Amazons',
    deity: "Q'nqüra",
    crest: 'Emerald Winged Diadem',
    specialty: 'Honey & Mead',
    offering: 'Honey Mead',
    strength: 'Forest raids',
    portrait: '/images/factions/amazons.webp',
    alt: 'Illustrated burnished gold and emerald-bronze Amazon warrior-queen helmet with emerald gem and forest feather plume',
    themeClass: 's3-civ-amazons',
    ribbonClass: 's3-ribbon-amazons',
    body: 'Forest-bound beekeepers, honey mead sanctuaries and agile raiding parties from the classic expansion.',
  },
]

export const HOME_FEATURED_CAPTURE = {
  id: 'settlement',
  src: '/showcase/settlement.webp',
  src2x: '/showcase/settlement@2x.webp',
  alt: 'A thriving Roman settlement with woodcutters, foresters, stonecutters, a sawmill, and settlers carrying planks and stone inside the carved-bronze game HUD.',
  title: 'A living Roman supply chain',
  badge: 'Full Game HUD',
  caption: 'Woodcutters fell timber, carriers haul every log to the sawmill, and builders raise new workshops inside the original stone control frame and bronze command bar.',
}

export const HOME_MODES = [
  { id: 'tutorial', src: '/showcase/tutorial.webp', src2x: '/showcase/tutorial@2x.webp', alt: 'The original tutorial map from the Amazons demo, with a guard tower, goods on the ground and many soldiers standing around.', title: 'The original tutorial map', badge: 'Amazons Demo Map', caption: 'Decoded from the free Amazons demo, with its own terrain, tower, tools and starting goods.' },
  { id: 'rival', src: '/showcase/rival.webp', src2x: '/showcase/rival@2x.webp', alt: 'A Roman castle with a sawmill and other workshops among trees, with the objectives panel open.', title: 'Skirmish against a computer rival', badge: 'AI Skirmish', caption: 'The rival expands, builds and fights through the same commands you use. Capture every enemy castle and tower to win.' },
]

// Every figure here is empirically verified against the packed atlases, audio bank, and campaign catalog.
export const HOME_STATS = [
  { value: '65,996', label: 'original 1998 sprite frames' },
  { value: '192', label: 'original 1998 audio recordings' },
  { value: '73', label: 'illustrated story chapters' },
  { value: '4 Civs', label: '100% original 1998 buildings & units' },
]

export const HOME_AUTHENTIC_UNITS = [
  { src: '/images/hud-hd/units/swordsman.webp', label: 'Swordsman' },
  { src: '/images/hud-hd/units/pikeman.webp', label: 'Pikeman' },
  { src: '/images/hud-hd/units/bowman.webp', label: 'Bowman' },
  { src: '/images/hud-hd/units/priest.webp', label: 'Priest' },
  { src: '/images/hud-hd/units/catapult.webp', label: 'Catapult' },
  { src: '/images/hud-hd/units/war-gong.webp', label: 'War Gong' },
  { src: '/images/hud-hd/units/amazon-swordsman.webp', label: 'Amazon' },
  { src: '/images/hud-hd/units/amazon-ferry.webp', label: 'Ferry' },
]

export const HOME_AUTHENTIC_SPELLS = [
  { src: '/images/hud-hd/spells/roman-eye.webp', label: 'Divine Eye' },
  { src: '/images/hud-hd/spells/gilding.webp', label: 'Gilding' },
  { src: '/images/hud-hd/spells/green-thumb.webp', label: 'Green Thumb' },
  { src: '/images/hud-hd/spells/freeze-foes.webp', label: 'Freeze Foes' },
  { src: '/images/hud-hd/spells/summon-forest.webp', label: 'Summon Forest' },
  { src: '/images/hud-hd/spells/destroy-arrows.webp', label: 'Break Arrows' },
]

export const HOME_AUTHENTIC_CURSORS = [
  { src: '/images/cursors/s3-pointer.png', src2x: '/images/cursors/s3-pointer@2x.png', label: 'Pointer' },
  { src: '/images/cursors/s3-build.png', src2x: '/images/cursors/s3-build@2x.png', label: 'Build' },
  { src: '/images/cursors/s3-move.png', src2x: '/images/cursors/s3-move@2x.png', label: 'March' },
  { src: '/images/cursors/s3-attack.png', src2x: '/images/cursors/s3-attack@2x.png', label: 'Attack' },
  { src: '/images/cursors/s3-invalid.png', src2x: '/images/cursors/s3-invalid@2x.png', label: 'Blocked' },
]

export const HOME_SOUND_PREVIEWS = [
  { id: 'wood', src: '/audio/sfx/wood.mp3', label: 'Woodcutter Axe & Timber', tag: 'DAT 00' },
  { id: 'smithWeapon', src: '/audio/sfx/smithWeapon.mp3', label: 'Anvil & Weapon Forge', tag: 'DAT 00' },
  { id: 'catapult', src: '/audio/sfx/catapult.mp3', label: 'Roman Catapult Launch', tag: 'DAT 00' },
  { id: 'amazonGong', src: '/audio/sfx/amazonGong.mp3', label: 'Amazon War Gong', tag: '44.1 kHz' },
  { id: 'templeChant', src: '/audio/sfx/templeChant.mp3', label: 'Divine Temple Chant', tag: 'DAT 00' },
  { id: 'birds', src: '/audio/sfx/birds.mp3', label: 'Woodland Birds Ambience', tag: 'DAT 00' },
]

export const HOME_CRAFT_PILLARS = [
  { icon: 'i-hugeicons-layers-01', title: '100% Original 1998 DAT Art', body: 'Waving player-colored door flags, stocked warehouse bays, jumping fish and coastal waves, animated windmills, grazing donkeys, Amazon apiaries, temple offering bowls, rotating catapults, and 1998 context cursors.' },
  { icon: 'i-hugeicons-flash', title: 'Deterministic 60fps Engine', body: 'Bit-identical fixed-tick simulation with sub-3 ms land and sub-6 ms sea Chrome frame times, 2x faster save and restore, checksum-verified replays, and zero-desync PvP.' },
  { icon: 'i-hugeicons-laptop-phone-sync', title: 'Web, 20 MB macOS & iOS', body: 'Play immediately in any browser with offline service-worker caching, or install the Apple-signed 20 MB macOS app and Craft iOS edition with Retina HUD.' },
]

export const HOME_STORY_ARCS = [
  { badge: 'Prologue', title: 'Guided Tutorial', count: '1 chapter', deity: 'Jupiter', body: 'Learn the complete wood, stone, tool, and troop chain on a hand-tuned island.' },
  { badge: 'Base Trilogy', title: 'Romans, Egyptians & Asians', count: '24 chapters', deity: 'Triad', body: 'Three eight-chapter campaigns across Mediterranean coasts, desert oases, and misted terraces.' },
  { badge: 'Mission CD', title: 'The Second Trials', count: '24 chapters', deity: 'Triad', body: 'Harder multi-island sieges, maritime logistics, and allied fronts for seasoned commanders.' },
  { badge: 'Expansions', title: 'Amazons & Three Gods', count: '24 chapters', deity: "Q'nqüra", body: 'Lead the highland Amazon campaign and the twelve-chapter Three Gods grand finale.' },
]

export const HOME_STEPS = [
  { n: 'I', label: 'Foundation', title: 'Place a building', body: 'Pick a hut and click open ground. Diggers level the site and builders raise it from delivered planks and stone.' },
  { n: 'II', label: 'Craftsmen', title: 'Settlers walk to work', body: 'When a trade needs a tool, a new worker collects it first. Missing tools are shown at the workplace.' },
  { n: 'III', label: 'Supply Chain', title: 'Goods flow', body: 'Logs become planks, planks become buildings. Every good is carried by a carrier across the landscape, one at a time.' },
]

export const HOME_STATUS = [
  { icon: 'i-hugeicons-target-01', title: 'Tracked in the open', body: 'Follow new features, known gaps and the evidence behind them on the public roadmap.' },
  { icon: 'i-hugeicons-layers-01', title: 'Honest about gaps', body: 'A fidelity audit lists verified matches and known gaps. A feature is only done when its acceptance checks pass in a real browser.' },
  { icon: 'i-hugeicons-gamepad-01', title: 'Checked in a real browser', body: 'Changes to main run production browser checks, with real clicks, keys and a working settlement.' },
]
