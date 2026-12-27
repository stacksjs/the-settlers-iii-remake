import { route } from '@stacksjs/router'

/**
 * Authenticated social features: commander profile editing, friends,
 * direct whispers, room invites, and unread counters. Mounted under `/api/social`.
 */
route.get('/profile', 'Actions/Social/MyProfileAction')
route.post('/profile', 'Actions/Social/UpdateProfileAction')
route.get('/friends', 'Actions/Social/FriendsOverviewAction')
route.post('/friends/request', 'Actions/Social/RequestFriendAction')
route.post('/friends/:id/accept', 'Actions/Social/AcceptFriendAction')
route.post('/friends/:id/decline', 'Actions/Social/DeclineFriendAction')
route.post('/friends/:id/remove', 'Actions/Social/DeclineFriendAction')
route.post('/friends/block', 'Actions/Social/BlockPlayerAction')
route.post('/friends/unblock', 'Actions/Social/UnblockPlayerAction')
route.post('/invites', 'Actions/Social/CreateRoomInviteAction')
route.post('/invites/:id/dismiss', 'Actions/Social/DismissRoomInviteAction')
route.get('/chat/:userId', 'Actions/Social/ReadDirectMessagesAction')
route.post('/chat/:userId', 'Actions/Social/SendDirectMessageAction')
route.get('/unread', 'Actions/Social/UnreadSocialAction')
