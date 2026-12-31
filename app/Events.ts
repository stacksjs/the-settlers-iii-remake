import { defineEvents } from '@stacksjs/events'

declare module '@stacksjs/events' {
  interface AppEvents {
    'user:created': {
      id?: number
      name?: string
      email?: string
    }
    'daily:completed': {
      userId: number
      dateKey: string
      score: number
      streak: number
      medal: string
      earnedShield: boolean
    }
    'highscore:overtaken': {
      overtakenUserId: number
      challengerUserId: number
      challengerName: string
      dateKey: string
      mapName: string
      score: number
      previousScore: number
      delta: number
      scoreId: number
    }
    'season:tier-up': {
      userId: number
      seasonKey: string
      seasonName: string
      tier: number
      rewardLabel: string
      reason: string
    }
    'spotlight:featured': {
      dateKey: string
      workshopMapId: number
      mapTitle: string
      authorUserId: number
    }
    'kingdom:raid-incoming': {
      defenderUserId: number
      attackerUserId: number
      attackerName: string
      kingdomName: string
      marchId: number
      minutes: number
      arrivesAt: string
    }
    'kingdom:raid-resolved': {
      reportId: number
      attackerUserId: number
      defenderUserId: number
      attackerName: string
      defenderName: string
      winner: 'attacker' | 'defender'
      summary: string
    }
    'guild:wonder-advanced': {
      guildTag: string
      wonderName: string
      stage: number
      memberUserIds: number[]
    }
    'guild:rally-forming': {
      guildTag: string
      leaderUserId: number
      leaderName: string
      targetName: string
      marchId: number
      memberUserIds: number[]
    }
    'social:friend-request': {
      recipientUserId: number
      senderUserId: number
      senderName: string
      senderHandle: string
      friendshipId: number
    }
    'social:room-invite': {
      recipientUserId: number
      senderUserId: number
      senderName: string
      senderHandle: string
      roomCode: string
      note: string
    }
    'social:direct-message': {
      recipientUserId: number
      senderUserId: number
      senderName: string
      senderHandle: string
      messageId: number
      preview: string
      roomCode?: string
    }
  }
}

/**
 * **Events Configuration**
 *
 * Maps typed application events to listeners under `app/Listeners/` and `app/Actions/`.
 */
export default defineEvents({
  'user:registered': ['SendWelcomeEmail', 'Engagement/InitializePlayerEngagement'],
  'user:created': ['NotifyUser'],
  'daily:completed': ['Engagement/HandleDailyCompleted'],
  'highscore:overtaken': ['Engagement/HandleRivalOvertaken'],
  'season:tier-up': ['Engagement/HandleSeasonTierUp'],
  'spotlight:featured': ['Engagement/HandleSpotlightFeatured'],
  'kingdom:raid-incoming': ['Engagement/HandleKingdomRaidIncoming'],
  'kingdom:raid-resolved': ['Engagement/HandleKingdomRaidResolved'],
  'guild:wonder-advanced': ['Engagement/HandleGuildWonderAdvanced'],
  'guild:rally-forming': ['Engagement/HandleGuildRallyForming'],
  'social:friend-request': ['Engagement/HandleSocialFriendRequest'],
  'social:room-invite': ['Engagement/HandleSocialRoomInvite'],
  'social:direct-message': ['Engagement/HandleSocialDirectMessage'],
})
