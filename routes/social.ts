import { route } from '@stacksjs/router'

/**
 * Authenticated social features: commander profile editing, friends,
 * direct whispers, room invites, and unread counters. Mounted under `/api/social`.
 */
route.get('/profile', 'Actions/Social/MyProfileAction')
route.post('/profile', 'Actions/Social/UpdateProfileAction').middleware('throttle:20,1')
route.get('/friends', 'Actions/Social/FriendsOverviewAction')
route.post('/friends/request', 'Actions/Social/RequestFriendAction').middleware('throttle:30,1')
route.post('/friends/:id/accept', 'Actions/Social/AcceptFriendAction').middleware('throttle:30,1')
route.post('/friends/:id/decline', 'Actions/Social/DeclineFriendAction').middleware('throttle:30,1')
route.post('/friends/:id/remove', 'Actions/Social/DeclineFriendAction').middleware('throttle:30,1')
route.post('/friends/block', 'Actions/Social/BlockPlayerAction').middleware('throttle:30,1')
route.post('/friends/unblock', 'Actions/Social/UnblockPlayerAction').middleware('throttle:30,1')
route.post('/invites', 'Actions/Social/CreateRoomInviteAction').middleware('throttle:30,1')
route.post('/invites/:id/dismiss', 'Actions/Social/DismissRoomInviteAction')
route.get('/chat/:userId', 'Actions/Social/ReadDirectMessagesAction')
route.post('/chat/:userId', 'Actions/Social/SendDirectMessageAction').middleware('throttle:30,1')
route.get('/unread', 'Actions/Social/UnreadSocialAction')
route.get('/guild/chat', 'Actions/Social/GuildChatIndexAction').middleware('throttle:60,1')
route.post('/guild/chat', 'Actions/Social/SendGuildChatAction').middleware('throttle:30,1')
route.post('/guild/role', 'Actions/Social/SetGuildRoleAction').middleware('throttle:15,1')
route.post('/guild/kick', 'Actions/Social/KickGuildMemberAction').middleware('throttle:15,1')
route.post('/tournaments', 'Actions/Social/CreateTournamentAction').middleware('throttle:10,1')
route.post('/tournaments/:code/advance', 'Actions/Social/AdvanceTournamentAction').middleware('throttle:30,1')
route.post('/tournaments/:code/matches/:matchId/launch', 'Actions/Social/LaunchTournamentMatchAction').middleware('throttle:15,1')
route.get('/h2h/:userId', 'Actions/Social/RivalHeadToHeadAction').middleware('throttle:60,1')
route.post('/challenge-rematch', 'Actions/Social/CreateRivalChallengeAction').middleware('throttle:15,1')
route.post('/report', 'Actions/Social/ReportContentAction').middleware('throttle:10,1')
route.get('/export', 'Actions/Social/ExportMyGameDataAction').middleware('throttle:6,1')
