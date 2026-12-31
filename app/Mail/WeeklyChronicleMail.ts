import { mail, templateByName } from '@stacksjs/email'
import { listUnsubscribeHeaders } from '@stacksjs/notifications'
import { heraldMailFrame } from '../Engagement/MailFrame'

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
  /** The language stored with the player. Any other than the game's is written in English. */
  locale?: string
}

export async function sendWeeklyChronicleEmail(params: WeeklyChronicleMailParams) {
  const { t, formatNumber, baseUrl, unsub, variables } = await heraldMailFrame(params.userId, 'weekly_chronicle', params.locale)
  const subject = t('email.weekly_chronicle.subject', { streak: params.streak })

  let html = ''
  let text = ''
  try {
    const rendered = await templateByName('weekly-chronicle', {
      subject,
      variables: {
        ...variables,
        eyebrow: t('email.weekly_chronicle.eyebrow', { season: params.seasonName }),
        heading: t('email.weekly_chronicle.heading', { player: params.playerName }),
        streakLabel: t('email.weekly_chronicle.streak'),
        streak: formatNumber(params.streak),
        contractsLabel: t('email.weekly_chronicle.contracts'),
        contracts: formatNumber(params.contracts),
        renownLabel: t('email.weekly_chronicle.renown'),
        renown: formatNumber(params.renown),
        decreeLabel: t('email.weekly_chronicle.decree'),
        decreeTitle: params.decreeTitle,
        spotlightLabel: t('email.weekly_chronicle.spotlight'),
        spotlightTitle: params.spotlightTitle,
        actionUrl: `${baseUrl}/daily`,
        actionLabel: t('email.weekly_chronicle.action'),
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
