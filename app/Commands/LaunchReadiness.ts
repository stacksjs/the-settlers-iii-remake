import process from 'node:process'
import { defineCommand } from '@stacksjs/cli'
import { buildAndroidAssetLinks } from '../Actions/WellKnown/AndroidAssetLinksAction'

export interface LaunchAuditItem {
  area: string
  status: 'ok' | 'warn' | 'fail'
  detail: string
}

export function auditLocalLaunchEnv(env: Record<string, string | undefined> = process.env): LaunchAuditItem[] {
  const items: LaunchAuditItem[] = []
  const backup = String(env.DB_BACKUP_DESTINATION || '').trim()
  items.push({
    area: 'env:DB_BACKUP_DESTINATION',
    status: backup ? 'ok' : 'warn',
    detail: backup ? `Offsite backups configured (${backup})` : 'Unset — nightly 02:30 UTC backups stay on local disk only (set disk://backups)',
  })

  const vapidPub = String(env.VAPID_PUBLIC_KEY || '').trim()
  const vapidPriv = String(env.VAPID_PRIVATE_KEY || '').trim()
  const vapidSub = String(env.VAPID_SUBJECT || '').trim()
  items.push({
    area: 'env:VAPID_*',
    status: vapidPub && vapidPriv && vapidSub ? 'ok' : 'warn',
    detail: vapidPub && vapidPriv && vapidSub
      ? 'Web Push VAPID keypair configured'
      : 'Unset — run `./buddy push:vapid` and encrypt into .env.production to activate browser Web Push',
  })

  const alertTarget = String(env.ALERT_WEBHOOK_URL || env.ALERTS_EMAIL || '').trim()
  items.push({
    area: 'env:ALERTS',
    status: alertTarget ? 'ok' : 'warn',
    detail: alertTarget ? 'Operational failure alerts configured' : 'Unset — set ALERT_WEBHOOK_URL or ALERTS_EMAIL for scheduler/backup alerts',
  })

  const assetLinks = buildAndroidAssetLinks(env)
  items.push({
    area: 'env:ANDROID_APP_LINK_SHA256',
    status: assetLinks.configured ? 'ok' : 'warn',
    detail: assetLinks.configured
      ? `Android App Links configured (${assetLinks.fingerprints.length} fingerprint(s) for ${assetLinks.packageName})`
      : 'Unset — /.well-known/assetlinks.json serves [] until release keystore SHA-256 fingerprint is set',
  })

  const analytics = String(env.ANALYTICSHQ_SITE_ID || '').trim()
  items.push({
    area: 'env:ANALYTICSHQ_SITE_ID',
    status: analytics ? 'ok' : 'warn',
    detail: analytics ? 'AnalyticsHQ connected' : 'Unset — connect via `./buddy hq:connect analytics --env production` if desired',
  })

  return items
}

export async function auditLiveOrigin(originUrl: string): Promise<LaunchAuditItem[]> {
  const origin = new URL(originUrl)
  const items: LaunchAuditItem[] = []

  const home = await fetch(new URL('/', origin), { redirect: 'manual', cache: 'no-store', signal: AbortSignal.timeout(10000) })
  const homeHtml = await home.text()
  const csp = home.headers.get('content-security-policy') || home.headers.get('content-security-policy-report-only') || ''
  items.push({
    area: 'live:headers:csp',
    status: csp ? 'ok' : 'fail',
    detail: csp ? `CSP active (${csp.slice(0, 72)}...)` : 'Missing Content-Security-Policy header on /',
  })

  const hasCoreHeaders = Boolean(
    home.headers.get('x-content-type-options') === 'nosniff'
    && home.headers.get('x-frame-options') === 'SAMEORIGIN'
    && home.headers.get('referrer-policy'),
  )
  items.push({
    area: 'live:headers:core',
    status: hasCoreHeaders ? 'ok' : 'fail',
    detail: hasCoreHeaders ? 'Core security headers verified on /' : 'Missing one or more core security headers on /',
  })

  items.push({
    area: 'live:og:home',
    status: homeHtml.includes('og:title') && homeHtml.includes('og:image') ? 'ok' : 'fail',
    detail: homeHtml.includes('og:title') && homeHtml.includes('og:image') ? 'OpenGraph tags present on /' : 'Missing og:title or og:image on /',
  })

  const readinessRes = await fetch(new URL('/api/readiness', origin), { cache: 'no-store', signal: AbortSignal.timeout(10000) })
  const readiness = await readinessRes.json() as { ok?: boolean, status?: string, version?: string, empire?: { todaySpotlightReady?: boolean }, voices?: { ready?: boolean, cueCount?: number } }
  items.push({
    area: 'live:readiness',
    status: readiness.ok && readiness.status === 'healthy' ? 'ok' : 'fail',
    detail: `v${readiness.version ?? '?'} status=${readiness.status ?? 'unknown'} voices=${readiness.voices?.cueCount ?? 0}`,
  })
  items.push({
    area: 'live:spotlight',
    status: readiness.empire?.todaySpotlightReady ? 'ok' : 'warn',
    detail: readiness.empire?.todaySpotlightReady ? 'Today\'s Workshop Spotlight is active' : 'todaySpotlightReady=false — run `./buddy seed:day1` or visit /workshop',
  })

  for (const wk of ['/.well-known/security.txt', '/.well-known/apple-app-site-association', '/.well-known/assetlinks.json']) {
    const res = await fetch(new URL(wk, origin), { cache: 'no-store', signal: AbortSignal.timeout(10000) })
    await res.body?.cancel()
    items.push({
      area: `live:${wk}`,
      status: res.status === 200 ? 'ok' : 'fail',
      detail: `HTTP ${res.status} (${res.headers.get('content-type') ?? 'unknown'})`,
    })
  }

  const sitemapRes = await fetch(new URL('/sitemap.xml', origin), { cache: 'no-store', signal: AbortSignal.timeout(10000) })
  const sitemapXml = await sitemapRes.text()
  items.push({
    area: 'live:sitemap',
    status: sitemapRes.status === 200 && sitemapXml.includes('/menu') ? 'ok' : 'fail',
    detail: sitemapXml.includes('/menu') ? 'sitemap.xml valid and includes /menu' : 'sitemap.xml missing /menu entry',
  })

  return items
}

export default defineCommand({
  name: 'ops:launch-check',
  description: 'Audit local production secrets and (optionally) live deployment security, OG tags, well-known files, and Day-1 spotlight readiness',
  options: {
    '--url, -u <url>': { description: 'Live HTTPS origin to verify (e.g. https://settlers-remake.app)', default: '' },
  },
  async handle(options) {
    const report: LaunchAuditItem[] = [...auditLocalLaunchEnv()]
    const url = typeof options.url === 'string' ? options.url.trim() : ''
    if (url) {
      report.push(...await auditLiveOrigin(url))
    }

    let fails = 0
    let warns = 0
    for (const item of report) {
      const icon = item.status === 'ok' ? '✓' : item.status === 'warn' ? '!' : '✗'
      if (item.status === 'fail') fails++
      if (item.status === 'warn') warns++
      console.log(`  [${icon}] ${item.area.padEnd(34)} ${item.detail}`)
    }
    console.log(`\nLaunch audit complete: ${report.length - fails - warns} ok, ${warns} warnings, ${fails} failures.`)
    if (fails > 0) process.exitCode = 1
  },
})
