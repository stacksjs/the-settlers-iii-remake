import { db } from '@stacksjs/database'
import { defineListener } from '@stacksjs/events'
import { useDatabase } from '@stacksjs/notifications'
import { ensureEngagementBroadcastHub } from '../../Engagement/BroadcastHub'
import { dispatchUserPush } from '../../Engagement/PushDispatcher'
import { engagementTemplates } from '../../Engagement/Templates'

export default defineListener({
  listensTo: 'highscore:overtaken',
  async handle(payload: {
    overtakenUserId: number
    challengerUserId: number
    challengerName: string
    dateKey: string
    mapName: string
    score: number
    previousScore: number
    delta: number
    scoreId: number
  }) {
    if (!payload?.overtakenUserId || payload.overtakenUserId === payload.challengerUserId) return
    try {
      ensureEngagementBroadcastHub()
      const locRows = await db.unsafe('SELECT "locale" FROM "player_engagements" WHERE "user_id" = ? LIMIT 1', [payload.overtakenUserId]).execute() as unknown as { locale?: string }[]
      const locale = locRows[0]?.locale === 'de' ? 'de' : 'en'
      const rendered = engagementTemplates.render('rival_overtaken', {
        challenger: payload.challengerName,
        mapName: payload.mapName,
        score: payload.score.toLocaleString('en-US'),
        previousScore: payload.previousScore.toLocaleString('en-US'),
        delta: payload.delta.toLocaleString('en-US'),
        scoreId: String(payload.scoreId || ''),
      }, locale)

      const url = payload.scoreId ? `/play?daily=1&challenge=${payload.scoreId}` : '/play?daily=1'
      await useDatabase().send({
        userId: payload.overtakenUserId,
        type: 'rival.overtaken',
        data: {
          title: rendered.subject,
          body: rendered.body,
          url,
          challengerName: payload.challengerName,
          score: payload.score,
          delta: payload.delta,
          scoreId: payload.scoreId,
        },
        idempotencyKey: `overtake:${payload.dateKey}:${payload.overtakenUserId}:${payload.challengerUserId}:${payload.score}`,
      })

      await dispatchUserPush(payload.overtakenUserId, 'rivals', {
        title: rendered.subject,
        body: rendered.body,
        url,
        tag: `rival-${payload.dateKey}`,
      })
    }
    catch { /* non-fatal listener error */ }
  },
})
