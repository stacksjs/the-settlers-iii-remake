import process from 'node:process'
import { config } from '@stacksjs/config'
import { db } from '@stacksjs/database'
import { log } from '@stacksjs/logging'
import { filterChannelsByPreferences } from '@stacksjs/notifications'
import {
  craftActivityState,
  isDeadPushToken,
  isUnregisteredApplePush,
  send,
  sendLiveActivity,
  type WebPushSubscription,
} from '@stacksjs/push'
import { job } from '@stacksjs/queue'
import { decryptWebhookSecret, encryptWebhookSecret } from '@stacksjs/security'
import { OUTBOUND_NOTIFICATION_CATEGORIES } from '../../resources/game/notification-categories'
import { isInPlayerQuietHours } from './Sequences'

const VALID_PUSH_CATEGORIES = new Set<string>(OUTBOUND_NOTIFICATION_CATEGORIES)
let pushDecryptFailureCount = 0

export function getPushDecryptFailureCount(): number {
  return pushDecryptFailureCount
}

/** Sanitizes a Web Push RFC 8030 Topic header value to `[A-Za-z0-9_-]{1,32}`. */
export function sanitizeWebPushTopic(raw: string): string {
  const clean = String(raw || 'herald').replace(/[^A-Za-z0-9_-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 32)
  return clean || 'herald'
}

function isTransientPushError(res: { status?: number, statusCode?: number, error?: unknown }): boolean {
  const code = Number(res?.status ?? res?.statusCode ?? 0)
  if (code === 429 || (code >= 500 && code <= 599)) return true
  const msg = String(res?.error || '')
  return /\b(?:429|500|502|503|504|ETIMEDOUT|ECONNRESET|EAI_AGAIN)\b/i.test(msg)
}

interface RawPushDevice {
  id: number
  user_id: number
  platform: string
  driver: 'web-push' | 'apns' | 'fcm' | 'expo'
  token_hash: string
  endpoint_or_token: string
  p256dh: string
  auth_secret: string
  failed_count: number
}

export interface UserPushPayload {
  title: string
  body: string
  url: string
  tag: string
  badge?: number
  priority?: 'high' | 'normal'
}

export interface SendPushOptions {
  bypassQuietHours?: boolean
  now?: Date
}

const ALLOWED_WEB_PUSH_HOST_SUFFIXES = [
  'fcm.googleapis.com',
  'android.googleapis.com',
  'updates.push.services.mozilla.com',
  '.push.apple.com',
  '.notify.windows.com',
]

/** Validates a Web Push subscription endpoint against SSRF (HTTPS, port 443, public push service host). */
export function isAllowedWebPushEndpoint(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl)
    if (parsed.protocol !== 'https:') return false
    if (parsed.username || parsed.password) return false
    if (parsed.port && parsed.port !== '443') return false
    const host = parsed.hostname.toLowerCase()
    if (!host || host === 'localhost' || /^\d+\.\d+\.\d+\.\d+$/.test(host) || host.includes(':')) return false
    if (host === 'push.example.test') {
      const envName = String(process.env.NODE_ENV || process.env.APP_ENV || '').toLowerCase()
      return envName === 'test'
    }
    return ALLOWED_WEB_PUSH_HOST_SUFFIXES.some(suffix =>
      suffix.startsWith('.') ? host.endsWith(suffix) : host === suffix,
    )
  }
  catch {
    return false
  }
}

function pushSecretKeys(): string[] {
  const envName = String(process.env.NODE_ENV || process.env.APP_ENV || 'development').toLowerCase()
  const primary = String(config.app?.key || process.env.APP_KEY || '').trim()
  if (!primary) {
    if (envName === 'production') {
      throw new Error('APP_KEY is required in production to encrypt push device credentials.')
    }
    return ['settlers-iii-local-push-master-key-v1']
  }
  const norm = (k: string) => (k.length >= 16 ? k : k.padEnd(32, '0'))
  const prev = String(process.env.APP_PREVIOUS_KEYS || '')
    .split(',')
    .map(s => s.trim())
    .filter(Boolean)
    .map(norm)
  return [norm(primary), ...prev]
}

export function encryptPushField(plain: string): string {
  if (!plain) return ''
  const [primary] = pushSecretKeys()
  return `enc:v1:${encryptWebhookSecret(plain, primary!)}`
}

export function decryptPushField(stored: string): { value: string, decryptFailed: boolean } {
  if (!stored) return { value: '', decryptFailed: false }
  if (!stored.startsWith('enc:v1:')) return { value: stored, decryptFailed: false }
  const cipher = stored.slice('enc:v1:'.length)
  for (const key of pushSecretKeys()) {
    try {
      const val = decryptWebhookSecret(cipher, key)
      if (val) return { value: val, decryptFailed: false }
    }
    catch { /* try next rotation key */ }
  }
  return { value: '', decryptFailed: true }
}

export function getVapidConfig(): { publicKey: string, privateKey: string, subject: string } | null {
  const runtimeEnv = process.env
  const publicKey = String(runtimeEnv.VAPID_PUBLIC_KEY || '').trim()
  const privateKey = String(runtimeEnv.VAPID_PRIVATE_KEY || '').trim()
  if (!publicKey || !privateKey) return null
  const subject = String(runtimeEnv.VAPID_SUBJECT || 'mailto:hello@settlers-remake.app').trim()
  return { publicKey, privateKey, subject }
}

async function deletePushDevice(deviceId: number): Promise<void> {
  try {
    await db.unsafe('DELETE FROM "push_devices" WHERE "id" = ?', [deviceId]).execute()
  }
  catch { /* ignore cleanup failure */ }
}

async function markPushFailure(deviceId: number, currentFailures: number): Promise<void> {
  if (currentFailures + 1 >= 5) {
    await deletePushDevice(deviceId)
    return
  }
  try {
    await db.unsafe('UPDATE "push_devices" SET "failed_count" = "failed_count" + 1, "updated_at" = ? WHERE "id" = ?', [
      new Date().toISOString(),
      deviceId,
    ]).execute()
  }
  catch { /* ignore */ }
}

/**
 * Dispatches push via the queued `SendPushNoticeJob` when a non-sync queue worker is active,
 * or executes `sendUserPush` directly in local/sync environments.
 */
export async function dispatchUserPush(
  userId: number,
  category: string,
  payload: UserPushPayload,
  opts: SendPushOptions = {},
): Promise<{ attempted: number, delivered: number, pruned: number, queued?: boolean }> {
  if (!VALID_PUSH_CATEGORIES.has(category)) {
    log.warn('Rejected push dispatch for unknown notification category', { category, userId })
    return { attempted: 0, delivered: 0, pruned: 0 }
  }
  const driver = String(config.queue?.default || 'sync')
  if (config.queue?.enabled && driver !== 'sync' && driver !== 'memory') {
    try {
      await job('SendPushNoticeJob', {
        userId,
        category,
        notification: payload,
        bypassQuietHours: Boolean(opts.bypassQuietHours),
      }).onQueue('push').dispatch()
      return { attempted: 0, delivered: 0, pruned: 0, queued: true }
    }
    catch { /* fall through to direct send */ }
  }
  return sendUserPush(userId, category, payload, opts)
}

/**
 * Dispatches a push notification across all registered opt-in devices for `userId`
 * (Web Push VAPID, native APNs, native FCM, or Expo), enforcing `notification_preferences`,
 * quiet hours (unless explicitly bypassed for urgent raids when opted in),
 * decrypted secrets, and dead-token pruning via `onDeadToken` & `isDeadPushToken`.
 */
export async function sendUserPush(
  userId: number,
  category: string,
  payload: UserPushPayload,
  opts: SendPushOptions = {},
): Promise<{ attempted: number, delivered: number, pruned: number }> {
  if (!VALID_PUSH_CATEGORIES.has(category)) {
    log.warn('Rejected direct push for unknown notification category', { category, userId })
    return { attempted: 0, delivered: 0, pruned: 0 }
  }
  let allowed: string[] = []
  try {
    allowed = await filterChannelsByPreferences(userId, ['push'], category)
  }
  catch {
    return { attempted: 0, delivered: 0, pruned: 0 }
  }
  if (!allowed.includes('push')) return { attempted: 0, delivered: 0, pruned: 0 }

  // Enforce player quiet hours centrally across all push paths
  try {
    const engRows = await db.unsafe(
      'SELECT "timezone", "quiet_hours_start", "quiet_hours_end", "urgent_raid_bypass_quiet" FROM "player_engagements" WHERE "user_id" = ? LIMIT 1',
      [userId],
    ).execute() as unknown as { timezone?: string, quiet_hours_start?: string, quiet_hours_end?: string, urgent_raid_bypass_quiet?: number }[]
    const eng = engRows[0]
    if (eng) {
      const canBypass = Boolean(opts.bypassQuietHours) && Number(eng.urgent_raid_bypass_quiet ?? 0) === 1
      if (!canBypass && isInPlayerQuietHours(opts.now ?? new Date(), eng.quiet_hours_start || '22:00', eng.quiet_hours_end || '08:00', eng.timezone || 'UTC')) {
        return { attempted: 0, delivered: 0, pruned: 0 }
      }
    }
  }
  catch { /* allow send if table not yet queried */ }

  let devices: RawPushDevice[] = []
  try {
    devices = await db.unsafe(
      'SELECT "id", "user_id", "platform", "driver", "token_hash", "endpoint_or_token", "p256dh", "auth_secret", "failed_count" FROM "push_devices" WHERE "user_id" = ? LIMIT 15',
      [userId],
    ).execute() as unknown as RawPushDevice[]
  }
  catch {
    return { attempted: 0, delivered: 0, pruned: 0 }
  }

  if (!devices.length) return { attempted: 0, delivered: 0, pruned: 0 }

  const vapid = getVapidConfig()
  let attempted = 0
  let delivered = 0
  let pruned = 0
  const nowIso = new Date().toISOString()

  for (const device of devices) {
    const ep = decryptPushField(device.endpoint_or_token)
    const p256 = decryptPushField(device.p256dh)
    const auth = decryptPushField(device.auth_secret)
    if (ep.decryptFailed || p256.decryptFailed || auth.decryptFailed) {
      pushDecryptFailureCount++
      log.warn('Skipping push device due to key rotation / decrypt error (preserving row)', { deviceId: device.id })
      continue
    }
    const endpointOrToken = ep.value
    const p256dh = p256.value
    const authSecret = auth.value
    if (!endpointOrToken) {
      await deletePushDevice(device.id)
      pruned++
      continue
    }

    if (device.driver === 'web-push') {
      if (!vapid || !p256dh || !authSecret || !isAllowedWebPushEndpoint(endpointOrToken)) continue
      attempted++
      let prunedThis = false
      const subscription: WebPushSubscription = {
        endpoint: endpointOrToken,
        keys: { p256dh, auth: authSecret },
      }
      try {
        const res = await send(
          subscription,
          {
            title: payload.title,
            body: payload.body,
            data: { url: payload.url, tag: payload.tag },
            collapseId: payload.tag,
          },
          {
            driver: 'web-push',
            webPush: {
              vapid: { publicKey: vapid.publicKey, privateKey: vapid.privateKey },
              subject: vapid.subject,
              ttl: 43_200,
              urgency: payload.priority === 'high' ? 'high' : 'normal',
              topic: sanitizeWebPushTopic(payload.tag),
            },
            onDeadToken: async () => {
              if (!prunedThis) {
                prunedThis = true
                pruned++
                await deletePushDevice(device.id)
              }
            },
          },
        )
        if (res.success) {
          delivered++
          await db.unsafe('UPDATE "push_devices" SET "last_delivered_at" = ?, "failed_count" = 0 WHERE "id" = ?', [nowIso, device.id]).execute()
        }
        else if (isDeadPushToken(res) && !prunedThis) {
          prunedThis = true
          pruned++
          await deletePushDevice(device.id)
        }
        else if (!prunedThis && !isTransientPushError(res as { status?: number, statusCode?: number, error?: unknown })) {
          await markPushFailure(device.id, device.failed_count)
        }
      }
      catch (err) {
        log.debug('[push] web-push delivery skipped/failed', { deviceId: device.id, error: String(err) })
        if (!prunedThis && !isTransientPushError({ error: err })) await markPushFailure(device.id, device.failed_count)
      }
      continue
    }

    if (device.driver === 'apns' || device.driver === 'fcm' || device.driver === 'expo') {
      attempted++
      let prunedThis = false
      try {
        const res = await send(
          endpointOrToken,
          {
            title: payload.title,
            body: payload.body,
            data: { url: payload.url, tag: payload.tag },
            badge: payload.badge,
            sound: 'default',
            priority: payload.priority ?? 'normal',
            collapseId: payload.tag,
          },
          {
            driver: device.driver,
            onDeadToken: async () => {
              if (!prunedThis) {
                prunedThis = true
                pruned++
                await deletePushDevice(device.id)
              }
            },
          },
        )
        if (res.success) {
          delivered++
          await db.unsafe('UPDATE "push_devices" SET "last_delivered_at" = ?, "failed_count" = 0 WHERE "id" = ?', [nowIso, device.id]).execute()
        }
        else if (isDeadPushToken(res) && !prunedThis) {
          prunedThis = true
          pruned++
          await deletePushDevice(device.id)
        }
        else if (!prunedThis && !String(res.message || '').includes('requires')) {
          await markPushFailure(device.id, device.failed_count)
        }
      }
      catch (err) {
        log.debug('[push] native push delivery skipped/failed', { driver: device.driver, deviceId: device.id, error: String(err) })
        if (!prunedThis) await markPushFailure(device.id, device.failed_count)
      }
    }
  }

  return { attempted, delivered, pruned }
}

/**
 * Updates or ends an iOS Dynamic Island / Lock Screen Live Activity via APNs.
 * Always sends the complete `contentState` (never a patch) and gracefully no-ops when APNs isn't configured.
 */
export async function updateKingdomLiveActivity(
  activityToken: string,
  event: 'update' | 'end',
  state: { status: string, detail: string, progress: number, trailingText?: string },
): Promise<{ delivered: boolean, unregistered: boolean }> {
  const dec = decryptPushField(String(activityToken || '').trim())
  if (dec.decryptFailed) return { delivered: false, unregistered: false }
  const token = dec.value.trim()
  if (!token) return { delivered: false, unregistered: false }
  try {
    const res = await sendLiveActivity(token, {
      event,
      contentState: craftActivityState({
        status: state.status,
        detail: state.detail,
        progress: Math.max(0, Math.min(1, state.progress)),
        ...(state.trailingText ? { trailingText: state.trailingText } : {}),
      }),
      staleDate: new Date(Date.now() + 30 * 60_000),
      ...(event === 'end' ? { dismissalDate: new Date(Date.now() + 60_000) } : {}),
    })
    const first = res.data?.results?.[0]
    const unregistered = Boolean(first && isUnregisteredApplePush(first))
    return { delivered: Boolean(res.success), unregistered }
  }
  catch {
    return { delivered: false, unregistered: false }
  }
}
