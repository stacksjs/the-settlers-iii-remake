import { describe, expect, test } from 'bun:test'
import { templateByName } from '@stacksjs/email'
import { translatorFor } from '@stacksjs/i18n'
import { heraldMailFrame } from '../../app/Engagement/MailFrame'

describe('emails and notices follow the language stored with a player', () => {
  test('matches regional tags, and writes to everyone else in English', async () => {
    expect((await translatorFor('de-AT')).locale).toBe('de')
    expect((await translatorFor('es')).locale).toBe('en')
    expect((await translatorFor(null)).locale).toBe('en')
  })

  test('concurrent readers keep their own language', async () => {
    const readers = await Promise.all(['fr', 'pl', 'de', 'en'].map(translatorFor))
    expect(readers.map(({ t }) => t('notices.raid.attack_won'))).toEqual(['Victoire', 'Zwycięstwo', 'Sieg', 'Victory'])
    expect(readers[2]!.t('notices.guild_war.body', { points: readers[2]!.formatNumber(12500), tier: 'Gold' })).toContain('12.500 Kriegspunkte')
  })

  test.each([
    ['en', 'Unsubscribe', 'awaits, Livia'],
    ['de', 'Abbestellen', 'wartet, Livia'],
    ['fr', 'Se désabonner', 'vous attend, Livia'],
    ['pl', 'Wypisz się', 'czeka, Livia'],
  ])('writes the streak email in %s from heading to footer', async (locale, unsubscribe, heading) => {
    const { t, variables } = await heraldMailFrame(1, 'streak_rescue', locale)
    const { html } = await templateByName('streak-rescue', {
      subject: t('email.streak_rescue.subject', { streak: 7, hours: 3 }),
      variables: {
        ...variables,
        eyebrow: t('email.streak_rescue.eyebrow', { hours: 3 }),
        heading: t('email.streak_rescue.heading', { streak: 7, player: 'Livia' }),
        lead: t('email.streak_rescue.lead'),
        edictTitle: 'Iron Harvest',
        body: t('email.streak_rescue.body', { matchup: 'Roman vs Asian', seed: 42 }),
        actionUrl: 'https://example.com/play',
        actionLabel: t('email.streak_rescue.action'),
      },
    })
    expect(html).toContain(`<html lang="${locale}"`)
    expect(html).toContain(heading)
    expect(html).toContain(unsubscribe)
    expect(html).toContain('Iron Harvest')
    expect(html).not.toMatch(/undefined|\{\{|email\.streak_rescue|\{\w+\}/)
  })
})
