import { Action } from '@stacksjs/actions'
import { config } from '@stacksjs/config'
import { dailyChallengeFor, recentArchiveDates, utcDateKey } from '../../../resources/game/daily-challenge'
import { listWorkshopMaps } from '../../Workshop/Store'

function escapeXml(value: string): string {
  return value
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

export default new Action({
  name: 'Community RSS Feed',
  description: 'Publishes RSS 2.0 feeds for Daily Frontier Trials and Community Workshop Maps',
  method: 'GET',
  async handle(request) {
    const feed = String(request.getParam('feed') ?? 'daily').replace(/\.xml$/i, '').toLowerCase()
    const baseUrl = String(config.app?.url || 'https://settlers-remake.app').replace(/\/+$/, '')

    let channelTitle = 'The Settlers III Remake · Daily Frontier Trials'
    let channelDesc = 'Deterministic daily shared-seed RTS challenges, edicts, and speedrun targets.'
    let channelLink = `${baseUrl}/daily`
    const items: string[] = []

    if (feed === 'workshop') {
      channelTitle = 'The Settlers III Remake · Community Workshop Maps'
      channelDesc = 'Latest player-created Settlers III scenarios and skirmish maps.'
      channelLink = `${baseUrl}/workshop`
      try {
        const listing = listWorkshopMaps({ sort: 'newest', limit: 20 })
        for (const r of listing.maps) {
          const link = `${baseUrl}/workshop?map=${r.id}`
          const pub = new Date(r.createdAt || Date.now()).toUTCString()
          items.push(
            `    <item>
      <title>${escapeXml(r.title)}</title>
      <link>${escapeXml(link)}</link>
      <guid isPermaLink="true">${escapeXml(link)}</guid>
      <description>${escapeXml(`${r.description || 'Custom Settlers III map'} — By ${r.authorName} (${r.width}x${r.height}, ${r.playerCount}P)`)}</description>
      <pubDate>${escapeXml(pub)}</pubDate>
    </item>`,
          )
        }
      }
      catch { /* empty feed if table not yet seeded */ }
    }
    else {
      const todayKey = utcDateKey()
      const dates = [todayKey, ...recentArchiveDates(todayKey, 13)]
      for (const dk of dates) {
        const c = dailyChallengeFor(dk)
        const link = `${baseUrl}/daily?date=${dk}`
        const pub = new Date(`${dk}T00:01:00Z`).toUTCString()
        items.push(
          `    <item>
      <title>${escapeXml(`Daily Trial ${dk}: ${c.edictTitle} (${c.civilization} vs ${c.rivalCiv})`)}</title>
      <link>${escapeXml(link)}</link>
      <guid isPermaLink="true">${escapeXml(link)}</guid>
      <description>${escapeXml(`${c.edictTagline} Seed #${c.seed} on ${c.template} (${c.format}). Gold par: ${Math.round(c.parTimes.goldSeconds / 60)}m.`)}</description>
      <pubDate>${escapeXml(pub)}</pubDate>
    </item>`,
        )
      }
    }

    const xml = `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0">
  <channel>
    <title>${escapeXml(channelTitle)}</title>
    <link>${escapeXml(channelLink)}</link>
    <description>${escapeXml(channelDesc)}</description>
    <language>en-us</language>
    <lastBuildDate>${new Date().toUTCString()}</lastBuildDate>
${items.join('\n')}
  </channel>
</rss>`

    return new Response(xml, {
      status: 200,
      headers: {
        'Content-Type': 'application/rss+xml; charset=utf-8',
        'Cache-Control': 'public, max-age=300, stale-while-revalidate=1800',
      },
    })
  },
})
