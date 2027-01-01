import type { Race } from '@stacksjs/ts-game-engine/simulation/faction-names'
import { t, tc, type SupportedLocale } from './i18n'

export type HeraldMood = 'welcoming' | 'advising' | 'excited' | 'celebrating'

export interface HeraldPersona {
  race: Race
  /** A proper name, the same in every language. The title and greeting live in the language files under `herald.`. */
  name: string
  portrait: string
  accent: string
}

export interface HeraldStepSnapshot {
  buildings: ReadonlyArray<{ type: string, phase: string }>
  settlers: number
  soldiers: number
  signs: number
  hasRally: boolean
}

/** One chapter. Its title, button and spoken line are `herald.<id>.title`, `.action` and `.line` in the language files. */
export interface HeraldStep {
  id: string
  chapter: number
  mood: HeraldMood
  /** Suggested HUD tab or action button to highlight gently. */
  focusTarget: 'buildings' | 'goods' | 'settlers' | 'orders' | 'map'
  /** Optional building slug to select directly when clicking the step's action button. */
  quickTool?: string
  /** Optional named helper action ('survey' | 'sweep' | 'rally' | 'formation' | 'share'). */
  quickAction?: 'survey' | 'sweep' | 'rally' | 'formation' | 'share'
  check: (snap: HeraldStepSnapshot) => boolean
}

export const HERALD_PERSONAS: Record<Race, HeraldPersona> = {
  roman: {
    race: 'roman',
    name: 'Marcus',
    portrait: '/images/advisors/roman-herald.webp',
    accent: '#e8b34a',
  },
  egyptian: {
    race: 'egyptian',
    name: 'Imhotep',
    portrait: '/images/advisors/egyptian-herald.webp',
    accent: '#5ea8f5',
  },
  asian: {
    race: 'asian',
    name: 'Master Shen',
    portrait: '/images/advisors/asian-herald.webp',
    accent: '#52c48c',
  },
  amazon: {
    race: 'amazon',
    name: 'Lyra',
    portrait: '/images/advisors/amazon-herald.webp',
    accent: '#7cd458',
  },
}

export const HERALD_STEPS: readonly HeraldStep[] = [
  {
    id: 'timber',
    chapter: 1,
    mood: 'welcoming',
    focusTarget: 'buildings',
    quickTool: 'woodcutter',
    check: s => s.buildings.some(b => b.type === 'woodcutter'),
  },
  {
    id: 'sawmill',
    chapter: 2,
    mood: 'advising',
    focusTarget: 'buildings',
    quickTool: 'sawmill',
    check: s => s.buildings.some(b => b.type === 'sawmill'),
  },
  {
    id: 'residence',
    chapter: 3,
    mood: 'advising',
    focusTarget: 'buildings',
    quickTool: 'stonecutter',
    check: s => s.buildings.some(b => b.type === 'stonecutter' || b.type === 'small-residence' || b.type === 'medium-residence'),
  },
  {
    id: 'prospect',
    chapter: 4,
    mood: 'excited',
    focusTarget: 'settlers',
    quickAction: 'survey',
    check: s => s.signs > 0 || s.buildings.some(b => b.type.endsWith('-mine')),
  },
  {
    id: 'steel',
    chapter: 5,
    mood: 'excited',
    focusTarget: 'buildings',
    quickTool: 'barracks',
    check: s => s.buildings.some(b => b.type === 'barracks' || b.type === 'guard-tower' || b.type === 'small-tower' || b.type === 'large-tower'),
  },
  {
    id: 'share-legacy',
    chapter: 6,
    mood: 'celebrating',
    focusTarget: 'orders',
    quickAction: 'share',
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

/** What the Herald says for a chapter, in the player's language. */
export function heraldStepLine(step: HeraldStep, persona: HeraldPersona, locale: SupportedLocale = 'en'): string {
  return t(`herald.${step.id}.line`, locale, {
    greeting: t(`herald.greeting.${persona.race}`, locale),
    deity: t(`deity.${persona.race}`, locale),
  })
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
  locale: SupportedLocale = 'en',
): HeraldAlert | null {
  if (telemetry.invaders > 0) {
    return {
      id: `invaders:${telemetry.invaders > 3 ? 'wave' : 'scout'}`,
      mood: 'urgent',
      title: t('herald.invaders.title', locale),
      line: tc('herald.invaders.line', telemetry.invaders, locale),
      actionLabel: t('herald.invaders.action', locale),
      actionKind: 'invader',
    }
  }
  if (telemetry.depletedMines > 0) {
    return {
      id: `dry-mines:${telemetry.depletedMines}`,
      mood: 'advising',
      title: t('herald.mines.title', locale),
      line: tc('herald.mines.line', telemetry.depletedMines, locale),
      actionLabel: t('herald.mines.action', locale),
      actionKind: 'mines',
    }
  }
  if (telemetry.fightingPowerPercent >= 120) {
    return {
      id: 'kampfkraft-120',
      mood: 'celebrating',
      title: t('herald.morale.title', locale),
      line: t('herald.morale.line', locale, { deity: t(`deity.${persona.race}`, locale), percent: telemetry.fightingPowerPercent }),
      actionLabel: t('herald.morale.action', locale),
      actionKind: 'share',
    }
  }
  return null
}

/** Returns a faction-flavored Herald epilogue toast for the Victory or Defeat Chronicle screen. */
export function heraldOutcomeLine(persona: HeraldPersona, outcome: 'won' | 'lost', locale: SupportedLocale = 'en'): string {
  return t(`herald.${outcome}`, locale, { name: persona.name, deity: t(`deity.${persona.race}`, locale) })
}

/**
 * Returns true when typewriter subtitle growth crosses a cadence stride boundary.
 * Callers route the subtle acoustic tick through the game's single shared
 * AudioScheduler so the page never allocates a second AudioContext.
 */
export function heraldCadenceDue(prevChars: number, nextChars: number, stride = 7): boolean {
  return nextChars > prevChars && Math.floor(nextChars / stride) > Math.floor(prevChars / stride)
}

