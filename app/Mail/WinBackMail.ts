import { config } from '@stacksjs/config'
import { mail, templateByName } from '@stacksjs/email'
import { listUnsubscribeHeaders, notificationFrameStrings, notificationUnsubscribeLinks } from '@stacksjs/notifications'

export type SupportedLocale = 'en' | 'de' | 'pl' | 'fr'

export function normalizeLocale(raw?: string | null): SupportedLocale {
  const code = String(raw || 'en').slice(0, 2).toLowerCase()
  return code === 'de' || code === 'pl' || code === 'fr' ? code : 'en'
}

export interface WinBackMailParams {
  userId: number
  email: string
  playerName: string
  stage: 'win_back_day3' | 'win_back_day10'
  edictTitle: string
  lastActiveDateKey: string
  locale?: string
}

export async function sendWinBackEmail(params: WinBackMailParams) {
  const baseUrl = String(config.app?.url || 'https://settlers-remake.app').replace(/\/+$/, '')
  const locale = normalizeLocale(params.locale)
  const frame = notificationFrameStrings(locale === 'de' ? 'de' : 'en')
  const actionPath = params.stage === 'win_back_day3' ? '/kingdom' : '/daily'
  const unsub = notificationUnsubscribeLinks(params.userId, {
    channel: 'email',
    category: 'win_back',
    baseUrl,
    pagePath: '/unsubscribe',
    endpointPath: '/api/engagement/unsubscribe',
    preferencesPath: '/profile#alerts',
  })
  const subjects: Record<SupportedLocale, { day3: string, day10: string }> = {
    en: {
      day3: 'Your Eternal Capital has stacked fresh timber & gold',
      day10: 'A new Celestial Era chapter opened on the Eternal Frontier',
    },
    de: {
      day3: 'Deine Ewige Hauptstadt hat neues Holz & Gold gesammelt',
      day10: 'Ein neues Kapitel der Himmels-Ära ist angebrochen',
    },
    pl: {
      day3: 'Twoja Wieczna Stolica zgromadziła świeże drewno i złoto',
      day10: 'Nowy rozdział Ery Niebiańskiej otworzył się na Granicy',
    },
    fr: {
      day3: 'Votre Capitale Éternelle a accumulé du bois et de l’or frais',
      day10: 'Un nouveau chapitre de l’Ère Céleste s’est ouvert',
    },
  }
  const subject = params.stage === 'win_back_day3' ? subjects[locale].day3 : subjects[locale].day10

  let html = ''
  let text = ''
  try {
    const rendered = await templateByName('win-back', {
      subject,
      variables: {
        lang: locale,
        appName: config.app?.name || 'The Settlers III Remake',
        playerName: params.playerName,
        stage: params.stage,
        edictTitle: params.edictTitle,
        actionUrl: `${baseUrl}${actionPath}`,
        bannerUrl: `${baseUrl}/images/og/settlers-home.jpg`,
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
