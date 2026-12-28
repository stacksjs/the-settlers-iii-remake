import type { Race } from './engine/faction-names'

export type HeraldMood = 'welcoming' | 'advising' | 'excited' | 'celebrating'

export interface HeraldPersona {
  race: Race
  name: string
  title: string
  deity: string
  portrait: string
  accent: string
  greeting: string
}

export interface HeraldStepSnapshot {
  buildings: ReadonlyArray<{ type: string, phase: string }>
  settlers: number
  soldiers: number
  signs: number
  hasRally: boolean
}

export interface HeraldStep {
  id: string
  chapter: number
  title: string
  mood: HeraldMood
  /** Suggested HUD tab or action button to highlight gently. */
  focusTarget: 'buildings' | 'goods' | 'settlers' | 'orders' | 'map'
  actionLabel: string
  /** Optional building slug to select directly when clicking the step's action button. */
  quickTool?: string
  /** Optional named helper action ('survey' | 'sweep' | 'rally' | 'formation' | 'share'). */
  quickAction?: 'survey' | 'sweep' | 'rally' | 'formation' | 'share'
  lines: (persona: HeraldPersona) => string
  check: (snap: HeraldStepSnapshot) => boolean
}

export const HERALD_PERSONAS: Record<Race, HeraldPersona> = {
  roman: {
    race: 'roman',
    name: 'Marcus',
    title: 'Roman Master Architect',
    deity: 'Jupiter',
    portrait: '/images/advisors/roman-herald.webp',
    accent: '#e8b34a',
    greeting: 'Salve, Governor! Jupiter watches from Olympus — let us raise a proud Roman colony from timber and stone.',
  },
  egyptian: {
    race: 'egyptian',
    name: 'Imhotep',
    title: 'Royal Scribe of the Nile',
    deity: 'Horus',
    portrait: '/images/advisors/egyptian-herald.webp',
    accent: '#5ea8f5',
    greeting: 'May Horus light our shores! Every granary, quarry, and temple begins with a single true cornerstone.',
  },
  asian: {
    race: 'asian',
    name: 'Master Shen',
    title: 'Imperial Strategist',
    deity: 'Ch\'ih-Yu',
    portrait: '/images/advisors/asian-herald.webp',
    accent: '#52c48c',
    greeting: 'Peace and balance, Commander. Ch\'ih-Yu rewards harmony between forest, forge, and disciplined steel.',
  },
  amazon: {
    race: 'amazon',
    name: 'Lyra',
    title: 'Highland Pathfinder',
    deity: 'Q\'nqüra',
    portrait: '/images/advisors/amazon-herald.webp',
    accent: '#7cd458',
    greeting: 'Well met under the canopy! Q\'nqüra guides swift hands — let us weave our forest stronghold with grace.',
  },
}

export const HERALD_STEPS: readonly HeraldStep[] = [
  {
    id: 'timber',
    chapter: 1,
    title: 'Raise Your Timber Chain',
    mood: 'welcoming',
    focusTarget: 'buildings',
    actionLabel: 'Select Woodcutter',
    quickTool: 'woodcutter',
    lines: p => `${p.greeting} Start by placing a Woodcutter's Hut beside the forest edge — carriers will haul every plank by hand!`,
    check: s => s.buildings.some(b => b.type === 'woodcutter'),
  },
  {
    id: 'sawmill',
    chapter: 2,
    title: 'Mill Planks & Cut Stone',
    mood: 'advising',
    focusTarget: 'buildings',
    actionLabel: 'Select Sawmill',
    quickTool: 'sawmill',
    lines: () => 'Splendid! Fresh logs will soon stack by the door. Now place a Sawmill nearby — and a Forester if you want endless timber.',
    check: s => s.buildings.some(b => b.type === 'sawmill'),
  },
  {
    id: 'residence',
    chapter: 3,
    title: 'Quarry Stone & Welcome Settlers',
    mood: 'advising',
    focusTarget: 'buildings',
    actionLabel: 'Select Stonecutter',
    quickTool: 'stonecutter',
    lines: () => 'Every great settlement thrives on stone and busy hands. Place a Stonecutter near boulders or raise a Residence to grow your workforce.',
    check: s => s.buildings.some(b => b.type === 'stonecutter' || b.type === 'small-residence' || b.type === 'medium-residence'),
  },
  {
    id: 'prospect',
    chapter: 4,
    title: 'Prospect the Mountain Ridges',
    mood: 'excited',
    focusTarget: 'settlers',
    actionLabel: 'Survey Ridge',
    quickAction: 'survey',
    lines: p => `Now look toward the grey mountain slopes! Send a Geologist to strike for coal, iron, and gold — ${p.deity} favors rich veins.`,
    check: s => s.signs > 0 || s.buildings.some(b => b.type.endsWith('-mine')),
  },
  {
    id: 'steel',
    chapter: 5,
    title: 'Forge Weapons & Muster Troops',
    mood: 'excited',
    focusTarget: 'buildings',
    actionLabel: 'Select Barracks',
    quickTool: 'barracks',
    lines: () => 'Iron and coal forge the shields of your realm. Build a Barracks or Guard Tower to train soldiers and secure your frontiers!',
    check: s => s.buildings.some(b => b.type === 'barracks' || b.type === 'guard-tower' || b.type === 'small-tower' || b.type === 'large-tower'),
  },
  {
    id: 'share-legacy',
    chapter: 6,
    title: 'Claim Territory & Share Your Chronicle',
    mood: 'celebrating',
    focusTarget: 'orders',
    actionLabel: 'Share Postcard',
    quickAction: 'share',
    lines: p => `Magnificent work! Your colony stands proud under ${p.deity}'s gaze. Snap a Chronicle Postcard anytime with F9 or command formations from Orders!`,
    check: s => s.buildings.length >= 6 && s.soldiers >= 1,
  },
]

const STORAGE_KEY = 's3-herald-state-v1'

export interface HeraldProgress {
  completedIds: string[]
  minimized: boolean
  muted: boolean
  activeIndex: number
}

export function loadHeraldProgress(): HeraldProgress {
  try {
    const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(STORAGE_KEY) : null
    if (!raw) return { completedIds: [], minimized: false, muted: false, activeIndex: 0 }
    const parsed = JSON.parse(raw) as Partial<HeraldProgress>
    return {
      completedIds: Array.isArray(parsed.completedIds) ? parsed.completedIds.filter((x): x is string => typeof x === 'string') : [],
      minimized: !!parsed.minimized,
      muted: !!parsed.muted,
      activeIndex: typeof parsed.activeIndex === 'number' && parsed.activeIndex >= 0 ? Math.min(HERALD_STEPS.length - 1, parsed.activeIndex) : 0,
    }
  }
  catch {
    return { completedIds: [], minimized: false, muted: false, activeIndex: 0 }
  }
}

export function saveHeraldProgress(progress: HeraldProgress): void {
  try {
    if (typeof localStorage !== 'undefined') localStorage.setItem(STORAGE_KEY, JSON.stringify(progress))
  }
  catch { /* ignore storage quota errors */ }
}

/** Returns the Herald persona for a given civilization (falling back cleanly to Marcus the Roman). */
export function heraldForRace(race: string | undefined): HeraldPersona {
  if (race === 'egyptian' || race === 'asian' || race === 'amazon' || race === 'roman') return HERALD_PERSONAS[race]
  return HERALD_PERSONAS.roman
}

/**
 * Evaluates live settlement state against the 6-chapter Herald quest arc and
 * returns any newly completed chapter along with the active chapter to show.
 */
export function evaluateHeraldProgress(
  progress: HeraldProgress,
  snap: HeraldStepSnapshot,
): { next: HeraldProgress, newlyCompleted: HeraldStep | null, current: HeraldStep, allDone: boolean } {
  const done = new Set(progress.completedIds)
  let newlyCompleted: HeraldStep | null = null
  for (const step of HERALD_STEPS) {
    if (!done.has(step.id) && step.check(snap)) {
      done.add(step.id)
      newlyCompleted ??= step
    }
  }
  const completedIds = HERALD_STEPS.filter(s => done.has(s.id)).map(s => s.id)
  const firstOpen = HERALD_STEPS.findIndex(s => !done.has(s.id))
  const allDone = firstOpen === -1
  const activeIndex = allDone ? HERALD_STEPS.length - 1 : Math.max(progress.activeIndex, firstOpen)
  const current = HERALD_STEPS[Math.min(HERALD_STEPS.length - 1, activeIndex)]!
  return {
    next: { ...progress, completedIds, activeIndex },
    newlyCompleted,
    current,
    allDone,
  }
}

/** Deterministic typewriter subtitle slice (instant full text when `reduceMotion` is true). */
export function typewriterSlice(fullText: string, elapsedMs: number, reduceMotion = false, charsPerSecond = 44): { text: string, done: boolean } {
  if (reduceMotion || elapsedMs < 0) return { text: fullText, done: true }
  const count = Math.min(fullText.length, Math.floor((elapsedMs / 1000) * charsPerSecond))
  return { text: fullText.slice(0, count), done: count >= fullText.length }
}

export interface HeraldAlert {
  id: string
  mood: 'urgent' | 'advising' | 'celebrating'
  title: string
  line: string
  actionLabel: string
  actionKind: 'invader' | 'mines' | 'share'
}

/**
 * Evaluates live mid-game settlement telemetry to surface reactive Herald alerts
 * (border invasions, depleted mines, or high-morale Kampfkraft milestones).
 */
export function evaluateHeraldAlert(
  persona: HeraldPersona,
  telemetry: { invaders: number, depletedMines: number, fightingPowerPercent: number },
): HeraldAlert | null {
  if (telemetry.invaders > 0) {
    return {
      id: `invaders:${telemetry.invaders > 3 ? 'wave' : 'scout'}`,
      mood: 'urgent',
      title: 'Border Under Threat!',
      line: `To arms! ${telemetry.invaders} hostile soldier${telemetry.invaders === 1 ? '' : 's'} crossed our frontier — rally our troops immediately!`,
      actionLabel: 'Jump to Threat',
      actionKind: 'invader',
    }
  }
  if (telemetry.depletedMines > 0) {
    return {
      id: `dry-mines:${telemetry.depletedMines}`,
      mood: 'advising',
      title: 'Exhausted Mine Vein',
      line: `${telemetry.depletedMines} mine${telemetry.depletedMines === 1 ? ' has' : 's have'} tapped dry. Salvage the timber and stone, and send a Geologist to a fresh ridge.`,
      actionLabel: 'Salvage Mines',
      actionKind: 'mines',
    }
  }
  if (telemetry.fightingPowerPercent >= 120) {
    return {
      id: 'kampfkraft-120',
      mood: 'celebrating',
      title: 'Golden Legion Morale',
      line: `Gleaming gold fills our vaults! ${persona.deity}'s warriors now strike at ${telemetry.fightingPowerPercent}% fighting power — a proud moment worth sharing!`,
      actionLabel: 'Share Chronicle',
      actionKind: 'share',
    }
  }
  return null
}

/** Returns a faction-flavored Herald epilogue toast for the Victory or Defeat Chronicle screen. */
export function heraldOutcomeLine(persona: HeraldPersona, outcome: 'won' | 'lost'): string {
  if (outcome === 'won') {
    return `${persona.name}: "Glory to ${persona.deity}! Every plank, loaf, and sword brought us to triumph — share your Chronicle Card with fellow commanders!"`
  }
  return `${persona.name}: "A hard lesson on the frontier, Governor. Hold the high ground, fortify early, and ${persona.deity} shall see us victorious next time."`
}

/** Plays a soft, warm faction-tuned harp/lute syllable blip while Herald subtitles typewrite. */
let sharedHeraldAudioCtx: AudioContext | null = null
export function playHeraldSyllable(race: Race, charIndex: number): boolean {
  try {
    const AudioCtor = typeof AudioContext !== 'undefined'
      ? AudioContext
      : (globalThis as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
    if (!AudioCtor) return false
    sharedHeraldAudioCtx ??= new AudioCtor()
    if (sharedHeraldAudioCtx.state === 'suspended') return false
    const scales: Record<Race, readonly number[]> = {
      roman: [293.66, 329.63, 392.0, 440.0],
      egyptian: [277.18, 329.63, 369.99, 440.0],
      asian: [261.63, 293.66, 329.63, 392.0],
      amazon: [246.94, 293.66, 329.63, 392.0],
    }
    const notes = scales[race] ?? scales.roman
    const freq = notes[charIndex % notes.length]!
    const now = sharedHeraldAudioCtx.currentTime
    const osc = sharedHeraldAudioCtx.createOscillator()
    const gain = sharedHeraldAudioCtx.createGain()
    osc.type = 'triangle'
    osc.frequency.setValueAtTime(freq, now)
    gain.gain.setValueAtTime(0.0001, now)
    gain.gain.linearRampToValueAtTime(0.026, now + 0.012)
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.075)
    osc.connect(gain)
    gain.connect(sharedHeraldAudioCtx.destination)
    osc.start(now)
    osc.stop(now + 0.08)
    return true
  }
  catch {
    return false
  }
}

