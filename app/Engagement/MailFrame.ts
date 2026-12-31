import type { LocaleTranslator } from '@stacksjs/i18n'
import { config } from '@stacksjs/config'
import { translatorFor } from '@stacksjs/i18n'
import { notificationUnsubscribeLinks } from '@stacksjs/notifications'

type HeraldEmail = 'streak_rescue' | 'weekly_chronicle' | 'win_back'

/** The recipient's language and the footer every Royal Herald email carries. */
export async function heraldMailFrame(userId: number, category: HeraldEmail, reader?: string | null) {
  const { locale, t, formatNumber }: LocaleTranslator = await translatorFor(reader)
  const baseUrl = String(config.app?.url || 'https://settlers-remake.app').replace(/\/+$/, '')
  const unsub = notificationUnsubscribeLinks(userId, {
    channel: 'email',
    category,
    baseUrl,
    pagePath: '/unsubscribe',
    endpointPath: '/api/engagement/unsubscribe',
    preferencesPath: '/profile#alerts',
    notice: t(`email.${category}.notice`),
  })

  return {
    t,
    formatNumber,
    baseUrl,
    unsub,
    variables: {
      lang: locale,
      appName: config.app?.name || 'The Settlers III Remake',
      logoUrl: `${baseUrl}/images/app-icon-128.png`,
      unsubscribeUrl: unsub.url,
      preferencesUrl: unsub.preferencesUrl || `${baseUrl}/profile#alerts`,
      notice: t(`email.${category}.notice`),
      unsubscribeLabel: t('email.unsubscribe'),
      preferencesLabel: t('email.preferences'),
    },
  }
}
