import { mail, templateByName } from '@stacksjs/email'
import { listUnsubscribeHeaders } from '@stacksjs/notifications'
import { heraldMailFrame } from '../Engagement/MailFrame'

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
  /** The language stored with the player. Any other than the game's is written in English. */
  locale?: string
}

export async function sendStreakRescueEmail(params: StreakRescueMailParams) {
  const { t, baseUrl, unsub, variables } = await heraldMailFrame(params.userId, 'streak_rescue', params.locale)
  const subject = t('email.streak_rescue.subject', { streak: params.streak, hours: params.hoursLeft })

  let html = ''
  let text = ''
  try {
    const rendered = await templateByName('streak-rescue', {
      subject,
      variables: {
        ...variables,
        eyebrow: t('email.streak_rescue.eyebrow', { hours: params.hoursLeft }),
        heading: t('email.streak_rescue.heading', { streak: params.streak, player: params.playerName }),
        lead: t('email.streak_rescue.lead'),
        edictTitle: params.edictTitle,
        body: t('email.streak_rescue.body', { matchup: params.matchup, seed: params.seed }),
        actionUrl: `${baseUrl}/play?daily=1`,
        actionLabel: t('email.streak_rescue.action'),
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
