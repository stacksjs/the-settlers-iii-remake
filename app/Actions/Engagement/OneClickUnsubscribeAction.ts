import { Action } from '@stacksjs/actions'
import { unsubscribeTokenFromRequest, unsubscribeWithToken } from '@stacksjs/notifications'
import { response } from '@stacksjs/router'
import { ensureEngagementTables } from '../../Engagement/Store'

export default new Action({
  name: 'One-Click Notification Unsubscribe',
  description: 'RFC 8058 signed HMAC unsubscribe endpoint turning off one channel+category preference',
  method: 'POST',
  skipCsrf: true,
  async handle(request) {
    ensureEngagementTables()
    const rawUrl = String((request as unknown as { url?: string }).url ?? 'https://localhost/api/engagement/unsubscribe')
    let token = await unsubscribeTokenFromRequest({
      url: rawUrl,
      json: async () => request.all(),
    })
    if (!token) {
      token = String(request.get('token') ?? '').trim()
    }
    const parsed = await unsubscribeWithToken(token)
    if (!parsed) {
      return response.json({ message: 'Invalid or malformed unsubscribe token.' }, { status: 422 })
    }
    return response.json({
      ok: true,
      channel: parsed.channel,
      category: parsed.category,
    })
  },
})
