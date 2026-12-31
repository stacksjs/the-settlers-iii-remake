import { afterAll, beforeEach, describe, expect, it } from 'bun:test'
import { db } from '@stacksjs/database'
import { recordHighscore } from '../../app/Highscores/Store'
import { Rooms } from '../../app/Multiplayer/Rooms'
import {
  acceptFriendRequestFor,
  blockUserFor,
  createRoomInviteFor,
  declineOrRemoveFriendship,
  dismissRoomInviteFor,
  getFriendsOverview,
  getMyProfile,
  getPublicProfile,
  getUnreadSocialCounts,
  listPublicPlayers,
  readDirectMessagesFor,
  sendDirectMessageFor,
  sendFriendRequestFor,
  unblockUserFor,
  updatePlayerProfile,
} from '../../app/Social/Store'
import { computeCommanderBadges, computeCommanderRank } from '../../resources/game/social'

const USER_A = { id: 980_001, name: 'Gaius' }
const USER_B = { id: 980_002, name: 'Nefertiti' }
const USER_C = { id: 980_003, name: 'Kenshin' }

function cleanup(): void {
  const ids = [USER_A.id, USER_B.id, USER_C.id]
  for (const sql of [
    'DELETE FROM "direct_messages" WHERE "sender_id" IN (?, ?, ?) OR "recipient_id" IN (?, ?, ?)',
    'DELETE FROM "room_invites" WHERE "sender_id" IN (?, ?, ?) OR "recipient_id" IN (?, ?, ?)',
    'DELETE FROM "friendships" WHERE "requester_id" IN (?, ?, ?) OR "addressee_id" IN (?, ?, ?)',
    'DELETE FROM "player_profiles" WHERE "user_id" IN (?, ?, ?)',
    'DELETE FROM "highscores" WHERE "user_id" IN (?, ?, ?)',
  ]) {
    try {
      const count = (sql.match(/\?/g) ?? []).length
      db.unsafe(sql, count === 6 ? [...ids, ...ids] : ids).execute()
    }
    catch { /* table may not exist yet */ }
  }
}

describe('public profiles, friendships, direct chat, and lobby chat', () => {
  beforeEach(() => cleanup())
  afterAll(() => cleanup())

  it('computes commander ranks and earned badges from settlement history', () => {
    expect(computeCommanderRank({ bestScore: 0, victories: 0, matchesRecorded: 0 })).toBe('Settler')
    expect(computeCommanderRank({ bestScore: 3200, victories: 1, matchesRecorded: 1 })).toBe('Centurion')
    expect(computeCommanderRank({ bestScore: 15000, victories: 4, matchesRecorded: 5 })).toBe('Imperator')

    const badges = computeCommanderBadges({
      bestScore: 12500,
      victories: 10,
      matchesRecorded: 12,
      friendCount: 4,
      civCounts: { roman: 3, egyptian: 3, asian: 3, amazon: 3 },
      maxSettlers: 140,
      maxBuildings: 28,
      maxGold: 15,
      fastestWinSeconds: 720,
    })
    const ids = badges.map(b => b.id)
    expect(ids).toContain('first-victory')
    expect(ids).toContain('hall-legend')
    expect(ids).toContain('four-factions')
    expect(ids).toContain('architect')
    expect(ids).toContain('gold-baron')
    expect(ids).toContain('populace')
    expect(ids).toContain('swift')
    expect(ids).toContain('allies')
  })

  it('creates, edits, searches, and respects privacy on public commander profiles', async () => {
    const profileA = getMyProfile(USER_A)
    expect(profileA.handle).toBe('gaius')
    expect(profileA.isPublic).toBe(true)

    await recordHighscore(USER_A, {
      civilization: 'roman',
      mode: 'skirmish',
      mapName: 'Riverlands',
      outcome: 'won',
      score: 6400,
      settlers: 88,
      buildings: 22,
      territory: 640,
      goldBars: 11,
      durationSeconds: 580,
      checksum: 'aaa111222333',
    })

    const updated = updatePlayerProfile(USER_A, {
      handle: 'imperator-gaius',
      displayName: 'Imperator Gaius',
      favoriteCiv: 'roman',
      motto: 'All roads lead to the sawmill.',
      bio: 'Loves 2v2 co-op matches and early iron chains.',
      bannerStyle: 'imperial',
    })
    expect(updated.handle).toBe('imperator-gaius')
    expect(updated.bestScore).toBe(6400)
    expect(updated.victories).toBe(1)
    expect(updated.title).toBe('Tribune')
    expect(updated.badges.some(b => b.id === 'architect')).toBe(true)

    const dir = listPublicPlayers({ q: 'sawmill' })
    expect(dir.players.some(p => p.handle === 'imperator-gaius')).toBe(true)

    // Private profiles are hidden from strangers, visible to self.
    updatePlayerProfile(USER_A, { isPublic: false })
    expect(() => getPublicProfile('imperator-gaius', USER_B.id)).toThrow('private')
    expect(getPublicProfile('imperator-gaius', USER_A.id).handle).toBe('imperator-gaius')
  })

  it('supports friend requests, mutual auto-accept, room invites, direct chat, and blocking', async () => {
    const profileA = getMyProfile(USER_A)
    const profileB = getMyProfile(USER_B)
    getMyProfile(USER_C)

    // B sends request to A -> outgoing for B, incoming for A.
    const req1 = sendFriendRequestFor(USER_B, { handle: profileA.handle })
    expect(req1.status).toBe('outgoing')
    expect(getFriendsOverview(USER_A).incoming).toHaveLength(1)

    // A sends request to B -> auto-accepts immediately!
    const mutual = sendFriendRequestFor(USER_A, { handle: profileB.handle })
    expect(mutual.status).toBe('friend')
    expect(mutual.autoAccepted).toBe(true)

    // Direct messages work between accepted friends and refuse strangers.
    await expect(sendDirectMessageFor(USER_A, USER_C.id, 'Hello stranger')).rejects.toThrow('accepted friends')
    const sent = await sendDirectMessageFor(USER_A, USER_B.id, 'Ready for a 2v2?', 'AB23C')
    expect(sent.message.body).toBe('Ready for a 2v2?')
    expect(sent.message.roomCode).toBe('AB23C')

    expect(getUnreadSocialCounts(USER_B).unreadMessages).toBe(1)
    const thread = readDirectMessagesFor(USER_B, USER_A.id)
    expect(thread.messages).toHaveLength(1)
    expect(getUnreadSocialCounts(USER_B).unreadMessages).toBe(0)

    // Room invites work between friends and can be dismissed.
    const invite = await createRoomInviteFor(USER_A, USER_B.id, 'AB23C', '2v2 vs hard AI')
    expect(invite.roomCode).toBe('AB23C')
    expect(getFriendsOverview(USER_B).invites).toHaveLength(1)
    dismissRoomInviteFor(USER_B, invite.id)
    expect(getFriendsOverview(USER_B).invites).toHaveLength(0)

    // Request + manual accept with User C, then block + unblock.
    const reqC = sendFriendRequestFor(USER_C, { userId: USER_A.id })
    acceptFriendRequestFor(USER_A, reqC.friendshipId)
    expect(getFriendsOverview(USER_A).friends.some(f => f.userId === USER_C.id)).toBe(true)

    blockUserFor(USER_A, USER_C.id)
    expect(() => sendFriendRequestFor(USER_C, { userId: USER_A.id })).toThrow('Unable')
    expect(() => getPublicProfile(profileA.handle, USER_C.id)).toThrow('unavailable')
    unblockUserFor(USER_A, USER_C.id)

    // Unfriend User B cleanly.
    const ov = getFriendsOverview(USER_A)
    const friendB = ov.friends.find(f => f.userId === USER_B.id)!
    declineOrRemoveFriendship(USER_A, friendB.friendshipId)
    expect(getFriendsOverview(USER_A).friends.some(f => f.userId === USER_B.id)).toBe(false)
  })

  it('supports pre-match lobby chat without affecting match chat rules', () => {
    const published: string[] = []
    const registry = new Rooms((_code, event) => published.push(event))
    try {
      const room = registry.create(USER_A, 123, { maxPlayers: 4, chat: 'all' })
      registry.join(room.code, USER_B)
      const msgs = registry.postLobbyChat(room.code, USER_A.id, 'Pick Egyptians, I will play Romans!')
      expect(msgs).toHaveLength(1)
      expect(msgs[0]?.name).toBe('Gaius')
      expect(published).toContain('lobby-chat')
      expect(registry.readLobbyChat(room.code, USER_B.id)).toHaveLength(1)
      expect(registry.activeLobbyForUser(USER_A.id)).toBe(room.code)
      expect(registry.isRoomJoinable(room.code)).toBe(true)
    }
    finally {
      registry.dispose()
    }
  })
})
