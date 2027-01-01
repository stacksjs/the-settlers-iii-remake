import type { Snapshot } from './controller'
import { t, type SupportedLocale } from './i18n'
import { formatDailyShareSnippet, copyImageBlobToClipboard, renderSocialBragCard, shareSocialPayload } from './social-share'
import { playStandaloneVoiceCue } from '@stacksjs/ts-game-engine/audio/voice-pack'

export type ShareOutcomeMode = 'victory' | 'defeat' | 'chronicle'

export function formatPlayShareCaption(v: Snapshot, mode: ShareOutcomeMode, locale: SupportedLocale = 'en'): string {
  const race = v.civilization || 'roman'
  const civ = locale === 'en' ? race.charAt(0).toUpperCase() + race.slice(1) : t('civ.' + race, locale)
  const score = (v.score?.total ?? 0).toLocaleString(locale)
  return t('shared.caption', locale, { prefix: t('shared.' + mode, locale), civ, settlers: v.population, buildings: v.buildings, score, time: v.time })
}

export async function renderPlayShareCard(
  v: Snapshot,
  canvas: HTMLCanvasElement | null,
  title: string,
  mode: ShareOutcomeMode,
): Promise<Blob | null> {
  return renderSocialBragCard({
    canvas,
    title,
    subtitle: `${v.civilization} · ${v.time}`,
    civilization: v.civilization || 'roman',
    outcome: mode,
    score: v.score?.total ?? 0,
    settlers: v.population,
    soldiers: v.army.soldiers.reduce((acc, s) => acc + s.count, 0),
    buildings: v.buildings,
    durationLabel: v.time,
    seed: v.seed,
    mapName: v.map,
  })
}

export async function sharePlayCard(v: Snapshot, caption: string, url: string, blob: Blob | null, locale: SupportedLocale = 'en'): Promise<string> {
  const outcome = await shareSocialPayload({
    title: 'The Settlers III Remake',
    text: caption,
    url,
    imageBlob: blob,
    filename: `settlers-iii-${v.civilization || 'roman'}.png`,
  })
  return outcome === 'native' || outcome === 'web-share'
    ? t('shared.native', locale)
    : outcome === 'clipboard'
      ? t('shared.copied', locale)
      : outcome === 'cancelled'
        ? t('shared.cancelled', locale)
        : t('shared.manual', locale)
}

export async function copyPlayCardImage(blob: Blob | null, locale: SupportedLocale = 'en'): Promise<string> {
  if (!blob) return ''
  const ok = await copyImageBlobToClipboard(blob)
  return ok
    ? t('shared.image', locale)
    : t('shared.noImage', locale)
}

export function downloadPlayCardPng(url: string | null, v: Snapshot, locale: SupportedLocale = 'en'): string {
  if (!url) return ''
  const link = document.createElement('a')
  link.href = url
  link.download = `settlers-iii-${v.civilization || 'roman'}-${v.seed ?? 'card'}.png`
  link.click()
  return t('shared.downloaded', locale)
}

export async function copyPlayDailySnippet(
  v: Snapshot,
  todayChallenge: { dateKey: string, title: string, seed: number },
  locale: SupportedLocale = 'en',
): Promise<string> {
  const snippet = formatDailyShareSnippet({
    dateKey: todayChallenge.dateKey,
    title: todayChallenge.title,
    civilization: v.civilization || 'roman',
    seed: v.seed ?? todayChallenge.seed,
    score: v.score?.total ?? 0,
    settlers: v.population,
    durationLabel: v.time,
    won: v.outcome === 'won',
  }, typeof location !== 'undefined' ? location.origin : 'https://settlers-remake.app')
  return copyPlayText(snippet, t('shared.daily', locale), locale)
}

export async function copyPlayText(text: string, successMessage: string, locale: SupportedLocale = 'en'): Promise<string> {
  try {
    await navigator.clipboard.writeText(text)
    return successMessage
  }
  catch {
    return t('shared.noClipboard', locale)
  }
}

let webWakeSentinel: { released: boolean, release: () => Promise<void> } | null = null

export async function syncWebWakeLock(active: boolean): Promise<void> {
  if (typeof navigator === 'undefined') return
  const wl = (navigator as unknown as { wakeLock?: { request?: (t: 'screen') => Promise<{ released: boolean, release: () => Promise<void> }> } }).wakeLock
  if (!wl?.request) return
  if (active) {
    if (webWakeSentinel && !webWakeSentinel.released) return
    try { webWakeSentinel = await wl.request('screen') }
    catch { /* browser requires visibility / user activation */ }
  }
  else if (webWakeSentinel && !webWakeSentinel.released) {
    try { await webWakeSentinel.release() }
    catch { /* ignore */ }
    webWakeSentinel = null
  }
}

export function speakPlayHeraldLine(
  line: string,
  cueId: string,
  isVoiceOn: () => boolean,
  onSpeakingChange: (speaking: boolean) => void,
  locale: SupportedLocale = 'en',
): void {
  if (!isVoiceOn()) return
  onSpeakingChange(true)
  void playStandaloneVoiceCue(cueId, 0.82, () => onSpeakingChange(false)).then(played => {
    if (played || !isVoiceOn()) return
    if (typeof speechSynthesis === 'undefined') {
      onSpeakingChange(false)
      return
    }
    try {
      speechSynthesis.cancel()
      const u = new SpeechSynthesisUtterance(line)
      u.lang = locale
      u.rate = 0.98
      u.pitch = 1.0
      u.volume = 0.72
      u.onend = () => onSpeakingChange(false)
      u.onerror = () => onSpeakingChange(false)
      speechSynthesis.speak(u)
    }
    catch {
      onSpeakingChange(false)
    }
  })
}

export function collectHeraldBuildingList(counts?: Snapshot['buildingCounts']): Array<{ type: string, phase: string }> {
  const list: Array<{ type: string, phase: string }> = []
  for (const [type, c] of Object.entries(counts ?? {})) {
    for (let i = 0; i < c.active; i++) list.push({ type, phase: 'active' })
    for (let i = 0; i < c.sites; i++) list.push({ type, phase: 'building' })
  }
  return list
}
