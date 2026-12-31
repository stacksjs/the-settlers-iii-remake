import { config } from '@stacksjs/config'
import { mail, templateByName } from '@stacksjs/email'
import { listUnsubscribeHeaders, notificationFrameStrings, notificationUnsubscribeLinks } from '@stacksjs/notifications'
import { normalizeLocale, type SupportedLocale } from './WinBackMail'

export interface WeeklyChronicleMailParams {
  userId: number
  email: string
  playerName: string
  weekKey: string
  streak: number
  renown: number
  seasonName: string
  contracts: number
  spotlightTitle: string
  decreeTitle: string
  locale?: SupportedLocale | string
}

export async function sendWeeklyChronicleEmail(params: WeeklyChronicleMailParams) {
  const baseUrl = String(config.app?.url || 'https://settlers-remake.app').replace(/\/+$/, '')
  const locale = normalizeLocale(params.locale)
  const frame = notificationFrameStrings(locale === 'de' ? 'de' : 'en')
  const unsub = notificationUnsubscribeLinks(params.userId, {
    channel: 'email',
    category: 'weekly_chronicle',
    baseUrl,
    pagePath: '/unsubscribe',
    endpointPath: '/api/engagement/unsubscribe',
    preferencesPath: '/profile#alerts',
    notice: locale === 'de'
      ? 'Du erhältst diese Nachricht, weil die wöchentliche Chronik per E-Mail aktiviert ist.'
      : locale === 'pl'
        ? 'Otrzymujesz tę wiadomość, ponieważ cotygodniowa Kronika e-mail jest włączona.'
        : locale === 'fr'
          ? 'Vous recevez ce message car la Chronique hebdomadaire par e-mail est activée.'
          : 'You received this because Weekly Chronicle emails are enabled.',
  })
  const subject = locale === 'de'
    ? `Wöchentliche Siedler-III-Chronik · ${params.streak}-Tage-Serie`
    : locale === 'pl'
      ? `Tygodniowa Kronika Settlers III · seria ${params.streak} dni`
      : locale === 'fr'
        ? `Votre Chronique hebdomadaire Settlers III · série ${params.streak}j`
        : `Your Weekly Settlers III Chronicle · ${params.streak}d streak`

  let html = ''
  let text = ''
  try {
    const rendered = await templateByName('weekly-chronicle', {
      subject,
      variables: {
        lang: locale,
        appName: config.app?.name || 'The Settlers III Remake',
        playerName: params.playerName,
        streak: params.streak,
        renown: params.renown,
        seasonName: params.seasonName,
        contracts: params.contracts,
        spotlightTitle: params.spotlightTitle,
        decreeTitle: params.decreeTitle,
        actionUrl: `${baseUrl}/daily`,
        actionLabel: locale === 'de' ? 'Chronik öffnen' : 'Open Royal Chronicle',
        unsubscribeUrl: unsub.url,
        preferencesUrl: unsub.preferencesUrl || `${baseUrl}/profile#alerts`,
        unsubscribeNotice: unsub.notice || frame.unsubscribeNotice,
        unsubscribeLabel: frame.unsubscribe,
        preferencesLabel: frame.preferences,
      },
    })
    html = rendered.html
    text = rendered.text
  }
  catch {
    text = `${subject}\n\nStreak: ${params.streak}d | Contracts: ${params.contracts} | Renown: ${params.renown}\nOpen: ${baseUrl}/daily\nUnsubscribe: ${unsub.url}`
  }

  return mail.sendOrFail({
    to: params.email,
    subject,
    html: html || undefined,
    text,
    headers: listUnsubscribeHeaders(unsub),
    idempotencyKey: `weekly-chronicle:${params.userId}:${params.weekKey}`,
  })
}
