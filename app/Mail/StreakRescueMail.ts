import { config } from '@stacksjs/config'
import { mail, templateByName } from '@stacksjs/email'
import { listUnsubscribeHeaders, notificationFrameStrings, notificationUnsubscribeLinks } from '@stacksjs/notifications'

export interface StreakRescueMailParams {
  userId: number
  email: string
  playerName: string
  streak: number
  hoursLeft: number
  edictTitle: string
  seed: number
  matchup: string
  dateKey: string
  locale?: 'en' | 'de' | 'pl' | 'fr' | string
}

export async function sendStreakRescueEmail(params: StreakRescueMailParams) {
  const baseUrl = String(config.app?.url || 'https://settlers-remake.app').replace(/\/+$/, '')
  const rawLoc = String(params.locale || 'en').slice(0, 2).toLowerCase()
  const locale: 'en' | 'de' | 'pl' | 'fr' = rawLoc === 'de' || rawLoc === 'pl' || rawLoc === 'fr' ? rawLoc : 'en'
  const frame = notificationFrameStrings(locale === 'de' ? 'de' : 'en')
  const unsub = notificationUnsubscribeLinks(params.userId, {
    channel: 'email',
    category: 'streak_rescue',
    baseUrl,
    pagePath: '/unsubscribe',
    endpointPath: '/api/engagement/unsubscribe',
    preferencesPath: '/profile#alerts',
    notice: locale === 'de'
      ? 'Du erhältst diese Nachricht, weil Serien-Erinnerungen per E-Mail aktiviert sind.'
      : 'You received this because Streak Rescue emails are enabled.',
  })
  const subject = locale === 'de'
    ? `Deine ${params.streak}-Tage-Serie endet in ${params.hoursLeft} Std.`
    : `Your ${params.streak}-day Settlers III streak resets in ${params.hoursLeft}h`

  let html = ''
  let text = ''
  try {
    const rendered = await templateByName('streak-rescue', {
      subject,
      variables: {
        lang: locale,
        appName: config.app?.name || 'The Settlers III Remake',
        playerName: params.playerName,
        streak: params.streak,
        hoursLeft: params.hoursLeft,
        edictTitle: params.edictTitle,
        seed: params.seed,
        matchup: params.matchup,
        actionUrl: `${baseUrl}/play?daily=1`,
        actionLabel: locale === 'de' ? 'Serie verteidigen' : 'Defend Your Streak',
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
    text = `${subject}\n\nPlay Today's Trial (${params.matchup}, Seed #${params.seed}): ${baseUrl}/play?daily=1\nUnsubscribe: ${unsub.url}`
  }

  return mail.sendOrFail({
    to: params.email,
    subject,
    html: html || undefined,
    text,
    headers: listUnsubscribeHeaders(unsub),
    idempotencyKey: `streak-rescue:${params.userId}:${params.dateKey}`,
  })
}
