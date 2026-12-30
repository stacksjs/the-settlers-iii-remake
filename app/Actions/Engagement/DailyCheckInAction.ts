import { Action } from '@stacksjs/actions'
import { recordDailyCheckIn } from '../../Engagement/Store'
import { answer, playerOf } from '../../Multiplayer/Http'

export default new Action({
  name: 'Daily Check-In',
  description: 'Claim daily visit Renown, sync timezone/locale, and merge guest local streak',
  method: 'POST',
  async handle(request) {
    return answer(async () => {
      const player = await playerOf(request)
      const body = request.all() as Record<string, unknown>
      return recordDailyCheckIn(player, {
        timezone: typeof body.timezone === 'string' ? body.timezone : undefined,
        locale: typeof body.locale === 'string' ? body.locale : undefined,
        localStreak: (body.localStreak && typeof body.localStreak === 'object') ? body.localStreak as Record<string, unknown> : undefined,
      })
    })
  },
})
