import { Action } from '@stacksjs/actions'
import { dailyChallengeFor, utcDateKey } from '../../../resources/game/daily-challenge'
import { getPublicProfile } from '../../Social/Store'
import { getWorkshopMap } from '../../Workshop/Store'

function escapeXml(value: string): string {
  return value
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

function renderCardSvg(opts: { badge: string, title: string, subtitle: string, meta: string, accent?: string }): string {
  const accent = opts.accent || '#d98a1c'
  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630" viewBox="0 0 1200 630">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#140e09"/>
      <stop offset="55%" stop-color="#23170d"/>
      <stop offset="100%" stop-color="#0f0a06"/>
    </linearGradient>
    <linearGradient id="gold" x1="0" y1="0" x2="1" y2="0">
      <stop offset="0%" stop-color="#6e150e"/>
      <stop offset="50%" stop-color="${accent}"/>
      <stop offset="100%" stop-color="#6e150e"/>
    </linearGradient>
  </defs>
  <rect width="1200" height="630" fill="url(#bg)"/>
  <rect x="36" y="36" width="1128" height="558" rx="22" fill="#1a120b" stroke="${accent}" stroke-width="2" stroke-opacity="0.65"/>
  <rect x="36" y="36" width="1128" height="8" rx="4" fill="url(#gold)"/>
  <text x="84" y="132" fill="#f2c768" font-family="system-ui, -apple-system, sans-serif" font-size="22" font-weight="700" letter-spacing="4">${escapeXml(opts.badge.toUpperCase())}</text>
  <text x="84" y="232" fill="#fff4dc" font-family="Georgia, serif" font-size="56" font-weight="700">${escapeXml(opts.title.slice(0, 42))}</text>
  <text x="84" y="302" fill="#e7d5b5" font-family="system-ui, -apple-system, sans-serif" font-size="28">${escapeXml(opts.subtitle.slice(0, 82))}</text>
  <line x1="84" y1="450" x2="1116" y2="450" stroke="#3a2a19" stroke-width="2"/>
  <text x="84" y="514" fill="#d9b984" font-family="system-ui, -apple-system, sans-serif" font-size="24" font-weight="600">${escapeXml(opts.meta.slice(0, 96))}</text>
  <text x="1116" y="514" text-anchor="end" fill="#a89578" font-family="Georgia, serif" font-size="24">The Settlers III Remake</text>
</svg>`
}

export default new Action({
  name: 'Dynamic OpenGraph Card',
  description: 'Renders cached 1200x630 SVG OpenGraph share cards for Daily Trials, Commander Profiles, and Workshop Maps',
  method: 'GET',
  async handle(request) {
    const kind = String(request.getParam('kind') ?? 'daily').toLowerCase()
    const id = String(request.getParam('id') ?? '').trim()

    let svg: string
    if (kind === 'daily') {
      const dateKey = /^\d{4}-\d{2}-\d{2}$/.test(id) ? id : utcDateKey()
      const challenge = dailyChallengeFor(dateKey)
      svg = renderCardSvg({
        badge: `Daily Frontier Trial · ${challenge.format.toUpperCase()}`,
        title: `${challenge.edictTitle} · ${dateKey}`,
        subtitle: `${challenge.civilization.toUpperCase()} vs ${challenge.rivalCiv.toUpperCase()} · Seed #${challenge.seed} · ${challenge.template}`,
        meta: `Gold Par ${Math.round(challenge.parTimes.goldSeconds / 60)}m · Play free in your browser`,
      })
    }
    else if (kind === 'player') {
      let title = 'Commander'
      let subtitle = 'Settlers III Remake · Hall of Commanders'
      let meta = 'Daily Trials · Eternal Empire · Ranked 1v1'
      try {
        if (id) {
          const pub = getPublicProfile(id, null)
          const tag = pub.guildTag ? `[${pub.guildTag}] ` : ''
          title = `${tag}${pub.displayName}`
          subtitle = `@${pub.handle} · ${String(pub.favoriteCiv).toUpperCase()} Commander · ${Number(pub.eloRating || 1200)} ELO`
          meta = 'Inspect Royal Deeds, Hall of Eras, and Eternal Empire power'
        }
      }
      catch { /* private or unknown handle falls back cleanly without echoing untrusted input */ }
      svg = renderCardSvg({ badge: 'Commander Profile', title, subtitle, meta, accent: '#e0a938' })
    }
    else if (kind === 'workshop') {
      let title = 'Community Workshop Map'
      let subtitle = 'Playable Settlers III custom scenario'
      let meta = 'Upvote, play in browser, and set the #1 speedrun record'
      try {
        const mapId = Number(id)
        if (Number.isInteger(mapId) && mapId > 0) {
          const m = getWorkshopMap(mapId, null)
          title = m.title
          subtitle = `By ${m.authorName} · ${m.width}x${m.height} (${m.playerCount}P)`
          meta = `${Number(m.plays || 0)} plays · ${Number(m.upvotes || 0)} upvotes · Community Workshop`
        }
      }
      catch { /* fallback */ }
      svg = renderCardSvg({ badge: 'Workshop Scenario', title, subtitle, meta, accent: '#4ea86d' })
    }
    else if (kind === 'empire') {
      let title = 'The Eternal Empire'
      let subtitle = 'Persistent City Builder & Infinite World Atlas Conquest'
      let meta = 'Build districts, forge Wonders, raid rivals & conquer the Ashen Armada'
      try {
        if (id) {
          const pub = getPublicProfile(id, null)
          const tag = pub.guildTag ? `[${pub.guildTag}] ` : ''
          title = `${tag}${pub.displayName}'s Empire`
          subtitle = `Age ${Number(pub.empireAge || 1)} · ${Number(pub.empirePower || 0).toLocaleString('en-US')} Power · ${Number(pub.empireHonor || 1000)} Honor`
          meta = `${String(pub.favoriteCiv).toUpperCase()} Sovereign · @${pub.handle} · settlers-remake.app/kingdom`
        }
      }
      catch { /* private or unknown handle falls back cleanly */ }
      svg = renderCardSvg({ badge: 'Eternal Empire Showcase', title, subtitle, meta, accent: '#d97706' })
    }
    else {
      svg = renderCardSvg({
        badge: 'The Settlers III Remake',
        title: 'Build Your Eternal Empire',
        subtitle: 'Classic 1998 RTS economy, Daily Trials, and endless World Atlas conquest.',
        meta: 'Play in browser, macOS, and iOS — zero pay-to-win',
      })
    }

    return new Response(svg, {
      status: 200,
      headers: {
        'Content-Type': 'image/svg+xml; charset=utf-8',
        'Content-Security-Policy': 'default-src \'none\'; sandbox',
        'X-Content-Type-Options': 'nosniff',
        'Cache-Control': 'public, max-age=300, stale-while-revalidate=3600',
      },
    })
  },
})
