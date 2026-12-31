import process from 'node:process'
import { config } from '@stacksjs/config'

const ALLOWED_WEBHOOK_HOSTS = new Set([
  'discord.com',
  'discordapp.com',
  'hooks.slack.com',
])

export function isAllowedWebhookUrl(raw: string): boolean {
  if (!raw || typeof raw !== 'string') return false
  try {
    const parsed = new URL(raw)
    if (parsed.protocol !== 'https:') return false
    return ALLOWED_WEBHOOK_HOSTS.has(parsed.hostname.toLowerCase())
  }
  catch {
    return false
  }
}

async function sendWebhook(url: string, payload: Record<string, unknown>): Promise<boolean> {
  if (process.env.NODE_ENV === 'test' || !isAllowedWebhookUrl(url)) return false
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(5000),
    })
    return res.ok
  }
  catch {
    return false
  }
}

/** Posts today's Daily Trial seed, edict, and yesterday's podium to configured Discord & Slack community channels. */
export async function postDailyRolloverWebhook(opts: {
  dateKey: string
  edictTitle: string
  seed: number
  civilization: string
  rivalCiv: string
  spotlightTitle?: string
  podiumSummary?: string
}): Promise<{ discord: boolean, slack: boolean }> {
  const baseUrl = String(config.app?.url || 'https://settlers-remake.app').replace(/\/+$/, '')
  const discordUrl = String(config.services?.discord?.webhookUrl || '')
  const slackUrl = String(config.services?.slack?.webhookUrl || '')
  const headline = `Settlers III Daily Trial · ${opts.dateKey} (${opts.edictTitle})`
  const details = [
    `Seed #${opts.seed} · ${opts.civilization} vs ${opts.rivalCiv}`,
    opts.spotlightTitle ? `Workshop Spotlight: ${opts.spotlightTitle}` : '',
    opts.podiumSummary ? `Yesterday's Podium: ${opts.podiumSummary}` : '',
    `${baseUrl}/daily`,
  ].filter(Boolean).join('\n')

  const [discord, slack] = await Promise.all([
    discordUrl
      ? sendWebhook(discordUrl, {
          username: 'Royal Herald',
          embeds: [{ title: headline, description: details, color: 0xD98A1C, url: `${baseUrl}/daily` }],
        })
      : Promise.resolve(false),
    slackUrl
      ? sendWebhook(slackUrl, { text: `*${headline}*\n${details}` })
      : Promise.resolve(false),
  ])
  return { discord, slack }
}

/** Posts a Guild Rally Horn alert to a guild's optional configured Discord/Slack webhook URL. */
export async function postGuildRallyWebhook(webhookUrl: string, opts: {
  guildTag: string
  leaderName: string
  targetName: string
  rallyMinutes: number
}): Promise<boolean> {
  if (!webhookUrl) return false
  const baseUrl = String(config.app?.url || 'https://settlers-remake.app').replace(/\/+$/, '')
  const isSlack = webhookUrl.includes('hooks.slack.com')
  const title = `[${opts.guildTag}] Guild Rally Forming against ${opts.targetName}!`
  const body = `${opts.leaderName} sounded the Rally Horn! Join the combined legion within ${opts.rallyMinutes}m: ${baseUrl}/kingdom?tab=war`
  return sendWebhook(
    webhookUrl,
    isSlack
      ? { text: `*${title}*\n${body}` }
      : { username: 'Royal Herald', embeds: [{ title, description: body, color: 0xC83E2B, url: `${baseUrl}/kingdom?tab=war` }] },
  )
}

/** Broadcasts a Realm World Boss defeat proclamation to configured Discord/Slack webhooks. */
export async function postWorldBossVictoryWebhook(opts: {
  bossName: string
  totalDamage: number
  participants: number
  topCommander: string
}): Promise<{ discord: boolean, slack: boolean }> {
  const baseUrl = String(config.app?.url || 'https://settlers-remake.app').replace(/\/+$/, '')
  const discordUrl = String(config.services?.discord?.webhookUrl || '')
  const slackUrl = String(config.services?.slack?.webhookUrl || '')
  const title = `World Boss Vanquished: ${opts.bossName}!`
  const desc = `${opts.participants} commanders dealt ${opts.totalDamage.toLocaleString('en-US')} total damage. Top striker: ${opts.topCommander}. Realm victory crates await in your Capital!\n${baseUrl}/kingdom?tab=war`
  const [discord, slack] = await Promise.all([
    discordUrl ? sendWebhook(discordUrl, { username: 'Royal Herald', embeds: [{ title, description: desc, color: 0xE5A93B, url: `${baseUrl}/kingdom?tab=war` }] }) : Promise.resolve(false),
    slackUrl ? sendWebhook(slackUrl, { text: `*${title}*\n${desc}` }) : Promise.resolve(false),
  ])
  return { discord, slack }
}

/** Broadcasts a Community Cup champion proclamation to configured Discord/Slack webhooks. */
export async function postTournamentChampionWebhook(opts: {
  cupName: string
  championName: string
  code: string
}): Promise<{ discord: boolean, slack: boolean }> {
  const baseUrl = String(config.app?.url || 'https://settlers-remake.app').replace(/\/+$/, '')
  const discordUrl = String(config.services?.discord?.webhookUrl || '')
  const slackUrl = String(config.services?.slack?.webhookUrl || '')
  const title = `Community Cup Champion Crowned: ${opts.championName}!`
  const desc = `${opts.championName} won "${opts.cupName}"!\n${baseUrl}/multiplayer?cupCode=${encodeURIComponent(opts.code)}`
  const [discord, slack] = await Promise.all([
    discordUrl ? sendWebhook(discordUrl, { username: 'Royal Herald', embeds: [{ title, description: desc, color: 0x22C55E, url: `${baseUrl}/multiplayer` }] }) : Promise.resolve(false),
    slackUrl ? sendWebhook(slackUrl, { text: `*${title}*\n${desc}` }) : Promise.resolve(false),
  ])
  return { discord, slack }
}
