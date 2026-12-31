import { db } from '@stacksjs/database'
import { useDatabase } from '@stacksjs/notifications'
import { Job } from '@stacksjs/queue'
import { IMPERIAL_TECH_TREE, KINGDOM_BUILDINGS, type KingdomBuildingType } from '@stacksjs/ts-game-engine/kingdom/kingdom-sim'
import { ensureEngagementBroadcastHub } from '../Engagement/BroadcastHub'
import { dispatchUserPush, updateKingdomLiveActivity } from '../Engagement/PushDispatcher'
import { engagementTemplates } from '../Engagement/Templates'
import { reconcileKingdomNow } from '../Kingdom/Store'
import { normalizeLocale } from '../Mail/WinBackMail'

export default new Job({
  name: 'KingdomTimerCompleteJob',
  description: 'Delayed completion handler for Eternal Empire building upgrades and Imperial Academy research with localized SSE inbox, quiet-hours push & Live Activity cleanup',
  queue: 'kingdom',
  tries: 3,
  backoff: [10, 30, 120],
  async handle(payload: { userId: number, kingdomId: number, kind: 'building' | 'research', entityId: number, expectedCompletesAt?: string, expectedLevel?: number }) {
    if (!payload?.kingdomId || !payload?.userId) return { completed: false }
    const rec = await reconcileKingdomNow(payload.kingdomId, new Date())
    const locRows = await db.unsafe('SELECT "locale" FROM "player_engagements" WHERE "user_id" = ? LIMIT 1', [payload.userId]).execute() as unknown as { locale?: string }[]
    const locale = normalizeLocale(locRows[0]?.locale)
    ensureEngagementBroadcastHub()

    if (payload.kind === 'building') {
      const b = rec.buildings.find(item => item.id === payload.entityId)
      if (!b || b.status !== 'active') return { completed: false }
      if (payload.expectedLevel !== undefined && b.level !== payload.expectedLevel) return { completed: false, stale: true }
      if (payload.expectedCompletesAt && b.completesAt && b.completesAt !== payload.expectedCompletesAt) return { completed: false, stale: true }
      const spec = KINGDOM_BUILDINGS[b.buildingType as KingdomBuildingType]
      const rendered = engagementTemplates.render('kingdom_build_done', {
        buildingName: spec?.name ?? b.buildingType,
        level: b.level,
        kingdomName: rec.kingdom.name,
      }, locale)
      await useDatabase().send({
        userId: payload.userId,
        type: 'kingdom.build_done',
        data: { title: rendered.subject, body: rendered.body, url: '/kingdom', buildingId: b.id, level: b.level },
        idempotencyKey: `kingdom-build:${b.id}:lv${b.level}`,
      })
      await dispatchUserPush(payload.userId, 'kingdom_timers', {
        title: rendered.subject,
        body: rendered.body,
        url: '/kingdom',
        tag: `build-${b.id}`,
      })
      const tokenRow = await db.unsafe('SELECT "live_activity_token" FROM "kingdom_buildings" WHERE "id" = ? LIMIT 1', [b.id]).execute() as unknown as { live_activity_token?: string }[]
      if (tokenRow[0]?.live_activity_token) {
        await updateKingdomLiveActivity(tokenRow[0].live_activity_token, 'end', {
          status: `${spec?.name ?? 'Building'} Complete`,
          detail: `Level ${b.level} active in ${rec.kingdom.name}`,
          progress: 1,
        })
        await db.unsafe('UPDATE "kingdom_buildings" SET "live_activity_token" = \'\' WHERE "id" = ?', [b.id]).execute()
      }
      return { completed: true, kind: 'building', level: b.level }
    }

    if (payload.kind === 'research') {
      const rows = await db.unsafe(
        'SELECT "id", "tech_id", "level", "status", "completes_at" FROM "kingdom_researches" WHERE "id" = ? AND "user_id" = ? LIMIT 1',
        [payload.entityId, payload.userId],
      ).execute() as unknown as { id: number, tech_id: string, level: number, status: string, completes_at?: string }[]
      const res = rows[0]
      if (!res || res.status !== 'idle') return { completed: false }
      if (payload.expectedLevel !== undefined && res.level !== payload.expectedLevel) return { completed: false, stale: true }
      if (payload.expectedCompletesAt && res.completes_at && res.completes_at !== payload.expectedCompletesAt) return { completed: false, stale: true }
      const tech = IMPERIAL_TECH_TREE.find(t => t.id === res.tech_id)
      const rendered = engagementTemplates.render('kingdom_research_done', {
        techName: tech?.name ?? res.tech_id,
        level: res.level,
      }, locale)
      await useDatabase().send({
        userId: payload.userId,
        type: 'kingdom.research_done',
        data: { title: rendered.subject, body: rendered.body, url: '/kingdom?tab=academy', techId: res.tech_id, level: res.level },
        idempotencyKey: `kingdom-research:${res.id}:lv${res.level}`,
      })
      await dispatchUserPush(payload.userId, 'kingdom_timers', {
        title: rendered.subject,
        body: rendered.body,
        url: '/kingdom?tab=academy',
        tag: `research-${res.id}`,
      })
      return { completed: true, kind: 'research', level: res.level }
    }

    return { completed: true }
  },
})
