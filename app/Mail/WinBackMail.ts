import { mail, templateByName } from '@stacksjs/email'
import { listUnsubscribeHeaders } from '@stacksjs/notifications'
import { heraldMailFrame } from '../Engagement/MailFrame'

export interface WinBackMailParams {
  userId: number
  email: string
  playerName: string
  stage: 'win_back_day3' | 'win_back_day10'
  edictTitle: string
  lastActiveDateKey: string
  /** The language stored with the player. Any other than the game's is written in English. */
  locale?: string
}

export async function sendWinBackEmail(params: WinBackMailParams) {
  const { t, baseUrl, unsub, variables } = await heraldMailFrame(params.userId, 'win_back', params.locale)
  const actionPath = params.stage === 'win_back_day3' ? '/kingdom' : '/daily'
  const copy = params.stage === 'win_back_day3' ? 'email.win_back.day3' : 'email.win_back.day10'
  const subject = t(`${copy}.subject`)

  let html = ''
  let text = ''
  try {
    const rendered = await templateByName('win-back', {
      subject,
      variables: {
        ...variables,
        eyebrow: t('email.win_back.eyebrow'),
        heading: t(`${copy}.heading`, { player: params.playerName }),
        body: t(`${copy}.body`, { edict: params.edictTitle }),
        actionUrl: `${baseUrl}${actionPath}`,
        actionLabel: t(`${copy}.action`),
        bannerUrl: `${baseUrl}/images/og/settlers-home.jpg`,
      },
    })
    html = rendered.html
    text = rendered.text
  }
  catch {
    text = `${subject}\n\n${baseUrl}${actionPath}\nUnsubscribe: ${unsub.url}`
  }

  return mail.sendOrFail({
    to: params.email,
    subject,
    html: html || undefined,
    text,
    headers: listUnsubscribeHeaders(unsub),
    idempotencyKey: `winback:${params.userId}:${params.stage}:${params.lastActiveDateKey}`,
  })
}
