export type UnitVisualId =
  | 'swordsman'
  | 'pikeman'
  | 'bowman'
  | 'priest'
  | 'thief'
  | 'geologist'
  | 'pioneer'
  | 'catapult'
  | 'ballista'
  | 'cannon'
  | 'war-gong'
  | 'ferry'
  | 'cargo'

const UNIT_SPECS: Record<UnitVisualId, { bg: string, stroke: string, glyph: string, label: string }> = {
  swordsman: { bg: '#3f1612', stroke: '#f59e0b', glyph: '⚔', label: 'Swordsman' },
  pikeman: { bg: '#2c1e12', stroke: '#fbbf24', glyph: '⇪', label: 'Pikeman' },
  bowman: { bg: '#16301f', stroke: '#4ade80', glyph: '➶', label: 'Bowman' },
  priest: { bg: '#2d1c42', stroke: '#e879f9', glyph: '☀', label: 'Priest' },
  thief: { bg: '#1c1d24', stroke: '#94a3b8', glyph: '◈', label: 'Thief' },
  geologist: { bg: '#332512', stroke: '#facc15', glyph: '⛏', label: 'Geologist' },
  pioneer: { bg: '#172e28', stroke: '#2dd4bf', glyph: '⚑', label: 'Pioneer' },
  catapult: { bg: '#3b2012', stroke: '#fb923c', glyph: '☄', label: 'Catapult' },
  ballista: { bg: '#1d2d44', stroke: '#60a5fa', glyph: '➤', label: 'Ballista' },
  cannon: { bg: '#2b1b18', stroke: '#f87171', glyph: '✹', label: 'Cannon' },
  'war-gong': { bg: '#1d3324', stroke: '#a3e635', glyph: '◎', label: 'War Gong' },
  ferry: { bg: '#102a43', stroke: '#38bdf8', glyph: '⛵', label: 'Ferry' },
  cargo: { bg: '#1b2c3a', stroke: '#93c5fd', glyph: '⚓', label: 'Cargo Ship' },
}

function toDataUrl(svg: string): string {
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`
}

const FACTION_PORTRAIT_KEYS = new Set([
  'swordsman', 'pikeman', 'bowman', 'priest', 'geologist', 'pioneer', 'thief', 'ferry', 'cargo',
])

const PROFESSION_PORTRAIT_MAP: Record<string, string> = {
  carrier: 'carrier',
  digger: 'digger',
  builder: 'builder',
  woodcutter: 'woodcutter',
  sawyer: 'woodcutter',
  forester: 'forester',
  stonecutter: 'stonecutter',
  farmer: 'farmer',
  'grain-farmer': 'farmer',
  'pig-farmer': 'farmer',
  'donkey-farmer': 'farmer',
  winegrower: 'farmer',
  'rice-farmer': 'farmer',
  beekeeper: 'farmer',
  fisher: 'fisher',
  smith: 'smith',
  weaponsmith: 'smith',
  toolsmith: 'smith',
  baker: 'baker',
  butcher: 'baker',
  brewer: 'baker',
  winemaker: 'baker',
  'mead-brewer': 'baker',
  alchemist: 'baker',
  miner: 'miner',
  healer: 'healer',
  waterworker: 'waterworker',
  melter: 'melter',
  'iron-smelter': 'melter',
  'gold-smelter': 'melter',
  miller: 'miller',
  charcoal: 'charcoal',
  'charcoal-burner': 'charcoal',
  'charcoal-maker': 'charcoal',
}

/** Returns the authentic 1998 Settlers III portrait medallion URL for any unit, profession, specialist, siege engine, or ship. */
export function unitIconDataUrl(kind: string, civilization?: string): string {
  const normalized = kind === 'gong' ? 'war-gong' : kind.toLowerCase()
  if (normalized in UNIT_SPECS) {
    if ((civilization === 'amazon' || civilization === 'egyptian' || civilization === 'asian') && FACTION_PORTRAIT_KEYS.has(normalized)) {
      return `/images/hud-hd/units/${civilization}-${normalized}.webp`
    }
    return `/images/hud-hd/units/${normalized}.webp`
  }
  const mapped = PROFESSION_PORTRAIT_MAP[normalized]
  if (mapped) return `/images/hud-hd/units/${mapped}.webp`
  return '/images/hud-hd/units/carrier.webp'
}

export function unitLabel(kind: string): string {
  const key = kind as UnitVisualId
  return UNIT_SPECS[key]?.label ?? kind
}

export interface CareerAchievement {
  id: string
  title: string
  detail: string
  tier: 'bronze' | 'silver' | 'gold'
  glyph: string
  unlocked: boolean
}

export interface AchievementInput {
  bestScore: number
  victories: number
  matchesRecorded: number
  rankedWins: number
  eloRating: number
  friendCount: number
  civCounts: Record<'roman' | 'egyptian' | 'asian' | 'amazon', number>
  totalSettlers: number
  totalBuildings: number
  totalGold: number
  fastestWinSeconds: number | null
}

/** Evaluates 16+ Settlers III Gold career milestones for profile display and unlockable titles. */
export function evaluateCareerAchievements(stats: AchievementInput): CareerAchievement[] {
  const civsPlayed = (['roman', 'egyptian', 'asian', 'amazon'] as const).filter(c => (stats.civCounts[c] ?? 0) > 0).length
  const list: Omit<CareerAchievement, 'unlocked'>[] = [
    { id: 'first-settlement', title: 'First Hearth', detail: 'Record your first completed or milestone settlement.', tier: 'bronze', glyph: '⌂' },
    { id: 'first-victory', title: 'Laurel of Victory', detail: 'Claim your first decisive victory.', tier: 'bronze', glyph: '★' },
    { id: 'five-victories', title: 'Seasoned Strategist', detail: 'Achieve 5 recorded victories.', tier: 'silver', glyph: '⚔' },
    { id: 'fifteen-victories', title: 'Imperator of the Isles', detail: 'Achieve 15 recorded victories.', tier: 'gold', glyph: '♛' },
    { id: 'all-four-realms', title: 'Architect of Four Realms', detail: 'Record settlements with Romans, Egyptians, Asians, and Amazons.', tier: 'gold', glyph: '✦' },
    { id: 'two-realms', title: 'Cross-Realm Captain', detail: 'Command at least 2 distinct civilizations.', tier: 'bronze', glyph: '◈' },
    { id: 'gold-treasury', title: 'Lord of Gold', detail: 'Amass 250+ cumulative gold bars across recorded matches.', tier: 'silver', glyph: '●' },
    { id: 'grand-treasury', title: 'Midas of the Archipelago', detail: 'Amass 1,000+ cumulative gold bars.', tier: 'gold', glyph: '◆' },
    { id: 'metropolis', title: 'Grand Urbanist', detail: 'Construct 200+ cumulative settlement buildings.', tier: 'silver', glyph: '▲' },
    { id: 'bustling-realm', title: 'People\'s Patron', detail: 'Lead 1,000+ cumulative settlers across campaigns and skirmishes.', tier: 'silver', glyph: '⚑' },
    { id: 'speedrunner', title: 'Lightning Legion', detail: 'Win a match in under 15 minutes.', tier: 'gold', glyph: '⚡' },
    { id: 'high-score', title: 'Hall of Fame Legend', detail: 'Break 15,000 settlement score in a single game.', tier: 'gold', glyph: '☀' },
    { id: 'ranked-debut', title: 'Arena Challenger', detail: 'Win your first ranked online match.', tier: 'bronze', glyph: '🛡' },
    { id: 'ranked-master', title: 'Tournament Contender', detail: 'Reach 1,400+ competitive ELO rating.', tier: 'gold', glyph: '🏆' },
    { id: 'coalition-builder', title: 'Coalition Envoy', detail: 'Forge alliances with 3+ friends.', tier: 'silver', glyph: '🤝' },
    { id: 'veteran-chronicler', title: 'Chronicler of Gold', detail: 'Record 10+ total matches across any modes.', tier: 'silver', glyph: '📜' },
  ]
  const checks: Record<string, boolean> = {
    'first-settlement': stats.matchesRecorded >= 1,
    'first-victory': stats.victories >= 1,
    'five-victories': stats.victories >= 5,
    'fifteen-victories': stats.victories >= 15,
    'all-four-realms': civsPlayed >= 4,
    'two-realms': civsPlayed >= 2,
    'gold-treasury': stats.totalGold >= 250,
    'grand-treasury': stats.totalGold >= 1000,
    metropolis: stats.totalBuildings >= 200,
    'bustling-realm': stats.totalSettlers >= 1000,
    speedrunner: stats.fastestWinSeconds !== null && stats.fastestWinSeconds > 0 && stats.fastestWinSeconds <= 900,
    'high-score': stats.bestScore >= 15000,
    'ranked-debut': stats.rankedWins >= 1,
    'ranked-master': stats.eloRating >= 1400,
    'coalition-builder': stats.friendCount >= 3,
    'veteran-chronicler': stats.matchesRecorded >= 10,
  }
  return list.map(item => ({ ...item, unlocked: !!checks[item.id] }))
}

export function achievementMedallionDataUrl(tier: 'bronze' | 'silver' | 'gold', glyph: string, unlocked: boolean): string {
  const rim = !unlocked ? '#57534e' : tier === 'gold' ? '#fde047' : tier === 'silver' ? '#e2e8f0' : '#fdba74'
  const fill = !unlocked ? '#1c1917' : tier === 'gold' ? '#713f12' : tier === 'silver' ? '#334155' : '#431407'
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 36 36"><circle cx="18" cy="18" r="15" fill="${fill}" stroke="${rim}" stroke-width="2.2"/><circle cx="18" cy="18" r="11.5" fill="none" stroke="${rim}" stroke-opacity="0.35" stroke-width="1"/><text x="18" y="23" text-anchor="middle" font-size="14" font-family="ui-sans-serif,system-ui,sans-serif" fill="${rim}">${glyph}</text></svg>`
  return toDataUrl(svg)
}
