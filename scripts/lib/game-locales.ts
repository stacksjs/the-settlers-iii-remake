import { resolve } from 'node:path'
import { loadFromDirectorySync } from '@stacksjs/i18n'
import { GAME_LOCALES, words } from '../../resources/game/i18n'

/** Gives the game's translator every language from disk, where a browser would fetch them. */
export function registerGameLocales(): void {
  const catalogs = loadFromDirectorySync({ directory: resolve(import.meta.dir, '../../locales'), register: false })
  for (const locale of GAME_LOCALES) {
    const game = catalogs[locale]?.game
    if (!game || typeof game !== 'object') throw new Error(`locales/${locale}/game.yml is missing.`)
    words.addTranslations(locale, game)
  }
}
