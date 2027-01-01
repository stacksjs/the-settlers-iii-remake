import { t, type SupportedLocale } from './i18n'

// Map names also identify a game in saves, scores and missions, so they stay English there
// and are only translated when shown.
const NAMES: Record<string, string> = {
  'Generated landscape': 'mapName.generated',
  'Original tutorial map': 'mapName.tutorial',
  'Computer rival': 'mapName.rival',
  'Imported map': 'mapName.imported',
  'Custom scenario': 'mapName.custom',
  'Skirmish match': 'mapName.skirmish',
  'Online duel': 'mapName.duel',
  'High Meadow': 'mapName.meadow',
}

export function shownMapName(name: string, locale: SupportedLocale): string {
  if (locale === 'en') return name
  const dated = /^Daily (Challenge|Puzzle) · (.+)$/.exec(name)
  if (dated) return `${t(dated[1] === 'Puzzle' ? 'mapName.puzzle' : 'mapName.daily', locale)} · ${dated[2]}`
  const key = NAMES[name]
  return key ? t(key, locale) : name
}

/** Computer seats are named 'Ally' and 'Rival 2' in the match itself. */
export function shownPlayerName(name: string, locale: SupportedLocale): string {
  if (locale === 'en') return name
  const rival = /^Rival (\d+)$/.exec(name)
  return rival ? t('mapName.rivalN', locale, { n: rival[1]! }) : name === 'Ally' ? t('map.ally', locale) : name
}

/** Award details start with their number, which the translated line repeats. */
export function shownAward(id: string, detail: string, locale: SupportedLocale): string {
  return locale === 'en' ? detail : t(`award.${id}.detail`, locale, { n: detail.split(' ')[0]! })
}
