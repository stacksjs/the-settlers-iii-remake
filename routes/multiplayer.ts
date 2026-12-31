import { route } from '@stacksjs/router'

/**
 * Online matches. Every route needs a signed-in account. Only the watch route
 * can read an active match without a seat. Mounted under `/api/multiplayer` by `app/Routes.ts`.
 */
route.get('/rooms', 'Actions/Multiplayer/ListRoomsAction').middleware('throttle:60,1')
route.post('/rooms', 'Actions/Multiplayer/CreateRoomAction').middleware('throttle:15,1')
route.post('/quickmatch', 'Actions/Multiplayer/QuickMatchAction').middleware('throttle:40,1')
route.delete('/quickmatch', 'Actions/Multiplayer/LeaveQuickMatchAction').middleware('throttle:30,1')
route.post('/rooms/restore', 'Actions/Multiplayer/RestoreRoomAction').middleware('throttle:10,1')
route.get('/rooms/:code', 'Actions/Multiplayer/ShowRoomAction').middleware('throttle:60,1')
route.post('/rooms/:code/join', 'Actions/Multiplayer/JoinRoomAction').middleware('throttle:30,1')
route.post('/rooms/:code/seat', 'Actions/Multiplayer/UpdateSeatAction').middleware('throttle:40,1')
route.post('/rooms/:code/bots', 'Actions/Multiplayer/AddBotAction').middleware('throttle:30,1')
route.post('/rooms/:code/bots/remove', 'Actions/Multiplayer/RemoveBotAction').middleware('throttle:30,1')
route.post('/rooms/:code/leave', 'Actions/Multiplayer/LeaveRoomAction').middleware('throttle:30,1')
route.post('/rooms/:code/start', 'Actions/Multiplayer/StartRoomAction').middleware('throttle:20,1')
route.post('/rooms/:code/rematch', 'Actions/Multiplayer/RematchAction').middleware('throttle:15,1')
route.post('/rooms/:code/disconnect', 'Actions/Multiplayer/DisconnectRoomAction').middleware('throttle:30,1')
route.post('/rooms/:code/reconnect', 'Actions/Multiplayer/ReconnectRoomAction').middleware('throttle:30,1')
route.get('/rooms/:code/lobby-chat', 'Actions/Multiplayer/LobbyChatAction')
route.post('/rooms/:code/lobby-chat', 'Actions/Multiplayer/SendLobbyChatAction').middleware('throttle:30,1')
route.get('/rooms/:code/chat', 'Actions/Multiplayer/MatchChatAction')
route.post('/rooms/:code/chat', 'Actions/Multiplayer/SendChatAction').middleware('throttle:30,1')
route.post('/rooms/:code/orders', 'Actions/Multiplayer/SendOrderAction').middleware('throttle:240,1')
route.get('/rooms/:code/snapshot', 'Actions/Multiplayer/SnapshotAction').middleware('throttle:30,1')
route.get('/rooms/:code/save', 'Actions/Multiplayer/SaveRoomAction').middleware('throttle:15,1')
route.get('/rooms/:code/watch/:player', 'Actions/Multiplayer/WatchRoomAction').middleware('throttle:60,1')
route.get('/rooms/:code/view', 'Actions/Multiplayer/ViewRoomAction').middleware('throttle:60,1')
route.get('/rooms/:code/stream', 'Actions/Multiplayer/StreamRoomAction').middleware('throttle:30,1')
