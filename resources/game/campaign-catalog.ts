import type { AIDifficulty } from '@stacksjs/ts-game-engine/simulation/ai-advanced'
import type { Race as Civilization } from '@stacksjs/ts-game-engine/simulation/faction-names'
import type { SkirmishResources, SkirmishSize, SkirmishTemplate } from '@stacksjs/ts-game-engine/generation/skirmish-generator'

export type CampaignId =
  | 'tutorial'
  | 'base-roman'
  | 'base-egyptian'
  | 'base-asian'
  | 'mission-roman'
  | 'mission-egyptian'
  | 'mission-asian'
  | 'amazons'
  | 'three-gods'

export type CampaignArchetype =
  | 'tutorial-economy'
  | 'economy-gold'
  | 'territory-expansion'
  | 'elimination'
  | 'allied-coalition'
  | 'island-conquest'
  | 'timed-defense'
  | 'three-gods-showdown'

export interface CampaignMediaRefs {
  briefing: string
  introCinematic: string | null
  victoryCinematic: string | null
}

export interface CampaignOpponentSpec {
  name: string
  civilization: Civilization
  team: number
  difficulty: AIDifficulty
}

export interface CampaignMissionSpec {
  /** Canonical planning slot matching docs/roadmap/campaigns.ts (e.g. 'tutorial', 'base-roman-01', 'amazons-12'). */
  slot: string
  campaign: CampaignId
  index: number
  title: string
  civilization: Civilization
  /** Mission slots required to unlock this mission. Empty means available immediately. */
  unlocksAfter: string[]
  briefingKey: string
  victoryKey: string
  defeatKey: string
  media: CampaignMediaRefs
  /**
   * Honest provenance marker: engineering fixtures exercise the full declarative
   * mission runtime and progression rules until licensed original binary maps
   * and original-executable observations (S3-002/006/007) replace them.
   */
  evidenceStatus: 'engineering-fixture'
  seed: number
  template: SkirmishTemplate
  size: SkirmishSize
  resources: SkirmishResources
  archetype: CampaignArchetype
  opponents: CampaignOpponentSpec[]
}

export interface CampaignGroupMeta {
  id: CampaignId
  name: string
  civilization: Civilization | 'mixed'
  issue: 'S3-076' | 'S3-077' | 'S3-078' | 'S3-079' | 'S3-080'
  count: number
}

export const CAMPAIGN_GROUPS: readonly CampaignGroupMeta[] = [
  { id: 'tutorial', name: 'Tutorial', civilization: 'roman', issue: 'S3-076', count: 1 },
  { id: 'base-roman', name: 'Base Roman', civilization: 'roman', issue: 'S3-076', count: 8 },
  { id: 'base-egyptian', name: 'Base Egyptian', civilization: 'egyptian', issue: 'S3-077', count: 8 },
  { id: 'base-asian', name: 'Base Asian', civilization: 'asian', issue: 'S3-078', count: 8 },
  { id: 'mission-roman', name: 'Mission CD Roman', civilization: 'roman', issue: 'S3-079', count: 8 },
  { id: 'mission-egyptian', name: 'Mission CD Egyptian', civilization: 'egyptian', issue: 'S3-079', count: 8 },
  { id: 'mission-asian', name: 'Mission CD Asian', civilization: 'asian', issue: 'S3-079', count: 8 },
  { id: 'amazons', name: 'Amazons Path', civilization: 'amazon', issue: 'S3-080', count: 12 },
  { id: 'three-gods', name: 'Three Gods Path', civilization: 'mixed', issue: 'S3-080', count: 12 },
]

const ARCHETYPES: readonly CampaignArchetype[] = [
  'economy-gold',
  'territory-expansion',
  'elimination',
  'island-conquest',
  'allied-coalition',
  'timed-defense',
  'island-conquest',
  'elimination',
  'territory-expansion',
  'allied-coalition',
  'island-conquest',
  'three-gods-showdown',
]

const TEMPLATES: readonly SkirmishTemplate[] = ['continent', 'riverlands', 'highlands', 'archipelago']
const ALL_CIVS: readonly Civilization[] = ['roman', 'egyptian', 'asian', 'amazon']
const DIFFICULTIES: readonly AIDifficulty[] = ['easy', 'normal', 'hard']

function buildSeries(
  campaign: Exclude<CampaignId, 'tutorial'>,
  prefix: string,
  label: string,
  count: number,
  seedBase: number,
  civFn: (index: number) => Civilization,
): CampaignMissionSpec[] {
  const list: CampaignMissionSpec[] = []
  for (let i = 1; i <= count; i++) {
    const slot = `${prefix}-${String(i).padStart(2, '0')}`
    const prev = i > 1 ? [`${prefix}-${String(i - 1).padStart(2, '0')}`] : []
    const civ = civFn(i)
    const archetype = campaign === 'three-gods' && i === count ? 'three-gods-showdown' : ARCHETYPES[(i - 1) % ARCHETYPES.length]!
    // A gold mission needs a map that has gold ore, which only the highlands carry.
    const template: SkirmishTemplate = archetype === 'island-conquest' ? 'archipelago' : archetype === 'economy-gold' ? 'highlands' : TEMPLATES[(seedBase + i) % TEMPLATES.length]!
    const size: SkirmishSize = i <= 3 ? 'small' : 'medium'
    const resources: SkirmishResources = i <= 2 ? 'high' : i >= count - 1 ? 'low' : 'medium'
    const diff: AIDifficulty = DIFFICULTIES[Math.min(2, Math.floor((i - 1) / Math.max(1, Math.floor(count / 3))))]!
    const rivalCiv = ALL_CIVS[(ALL_CIVS.indexOf(civ) + i) % ALL_CIVS.length]!
    const secondRivalCiv = ALL_CIVS[(ALL_CIVS.indexOf(civ) + i + 1) % ALL_CIVS.length]!
    const opponents: CampaignOpponentSpec[] = archetype === 'allied-coalition'
      ? [
          { name: 'Allied Vanguard', civilization: ALL_CIVS[(ALL_CIVS.indexOf(civ) + 3) % ALL_CIVS.length]!, team: 1, difficulty: diff },
          { name: 'Hostile Legion', civilization: rivalCiv, team: 2, difficulty: diff },
          { name: 'Rival Coalition', civilization: secondRivalCiv, team: 2, difficulty: diff },
        ]
      : archetype === 'three-gods-showdown'
        ? ([
            { name: 'Jupiter Host', civilization: 'roman', team: 2, difficulty: 'hard' },
            { name: 'Horus Host', civilization: 'egyptian', team: 2, difficulty: 'hard' },
            { name: 'Ch\'ih-Yu Host', civilization: 'asian', team: 2, difficulty: 'hard' },
          ] as CampaignOpponentSpec[]).filter(o => o.civilization !== civ).slice(0, 3)
        : [{ name: `${rivalCiv[0]!.toUpperCase()}${rivalCiv.slice(1)} Rival`, civilization: rivalCiv, team: 2, difficulty: diff }]
    list.push({
      slot,
      campaign,
      index: i,
      title: `${label} ${i}`,
      civilization: civ,
      unlocksAfter: prev,
      briefingKey: `campaign.${slot}.briefing`,
      victoryKey: `campaign.${slot}.victory`,
      defeatKey: `campaign.${slot}.defeat`,
      media: {
        briefing: `briefings/${slot}.txt`,
        introCinematic: i === 1 ? `cinematics/${campaign}-intro` : null,
        victoryCinematic: i === count ? `cinematics/${campaign}-finale` : null,
      },
      evidenceStatus: 'engineering-fixture',
      seed: seedBase + i * 97,
      template,
      size,
      resources,
      archetype,
      opponents,
    })
  }
  return list
}

const THREE_GODS_CIVS: readonly Civilization[] = ['roman', 'egyptian', 'asian']

export const CAMPAIGN_MISSIONS: readonly CampaignMissionSpec[] = [
  {
    slot: 'tutorial',
    campaign: 'tutorial',
    index: 1,
    title: 'Roman Tutorial Settlement',
    civilization: 'roman',
    unlocksAfter: [],
    briefingKey: 'campaign.tutorial.briefing',
    victoryKey: 'campaign.tutorial.victory',
    defeatKey: 'campaign.tutorial.defeat',
    media: { briefing: 'briefings/tutorial.txt', introCinematic: 'cinematics/tutorial-intro', victoryCinematic: null },
    evidenceStatus: 'engineering-fixture',
    seed: 1001,
    template: 'riverlands',
    size: 'small',
    resources: 'high',
    archetype: 'tutorial-economy',
    opponents: [{ name: 'Practice Outpost', civilization: 'egyptian', team: 2, difficulty: 'easy' }],
  },
  ...buildSeries('base-roman', 'base-roman', 'Base Roman', 8, 2000, () => 'roman'),
  ...buildSeries('base-egyptian', 'base-egyptian', 'Base Egyptian', 8, 3000, () => 'egyptian'),
  ...buildSeries('base-asian', 'base-asian', 'Base Asian', 8, 4000, () => 'asian'),
  ...buildSeries('mission-roman', 'mission-roman', 'Mission CD Roman', 8, 5000, () => 'roman'),
  ...buildSeries('mission-egyptian', 'mission-egyptian', 'Mission CD Egyptian', 8, 6000, () => 'egyptian'),
  ...buildSeries('mission-asian', 'mission-asian', 'Mission CD Asian', 8, 7000, () => 'asian'),
  ...buildSeries('amazons', 'amazons', 'Amazons Path', 12, 8000, () => 'amazon'),
  ...buildSeries('three-gods', 'three-gods', 'Three Gods Path', 12, 9000, i => THREE_GODS_CIVS[(i - 1) % 3]!),
]

export const CAMPAIGN_BY_SLOT: ReadonlyMap<string, CampaignMissionSpec> = new Map(CAMPAIGN_MISSIONS.map(m => [m.slot, m]))

/** Every briefing and cinematic the missions name. A list of what is asked for, not of what exists. */
export const CAMPAIGN_MEDIA_REFERENCES: ReadonlySet<string> = new Set(
  CAMPAIGN_MISSIONS.flatMap(m => [m.media.briefing, ...(m.media.introCinematic ? [m.media.introCinematic] : []), ...(m.media.victoryCinematic ? [m.media.victoryCinematic] : [])]),
)
/**
 * The briefings and cinematics this project actually holds. None has been imported: the demo data carries no
 * campaign media, so every mission's media is reported missing until a key is added here with its file.
 */
export const CAMPAIGN_MEDIA_AVAILABLE: ReadonlySet<string> = new Set()
