import { route } from '@stacksjs/router'

/**
 * Online matches. Every route needs a signed-in account. Only the watch route
 * can read an active match without a seat. Mounted under `/api/multiplayer` by `app/Routes.ts`.
 */
route.get('/rooms', 'Actions/Multiplayer/ListRoomsAction')
route.post('/rooms', 'Actions/Multiplayer/CreateRoomAction')
route.post('/quickmatch', 'Actions/Multiplayer/QuickMatchAction')
route.delete('/quickmatch', 'Actions/Multiplayer/LeaveQuickMatchAction')
route.post('/rooms/restore', 'Actions/Multiplayer/RestoreRoomAction')
route.get('/rooms/:code', 'Actions/Multiplayer/ShowRoomAction')
route.post('/rooms/:code/join', 'Actions/Multiplayer/JoinRoomAction')
route.post('/rooms/:code/seat', 'Actions/Multiplayer/UpdateSeatAction')
route.post('/rooms/:code/bots', 'Actions/Multiplayer/AddBotAction')
route.post('/rooms/:code/bots/remove', 'Actions/Multiplayer/RemoveBotAction')
route.post('/rooms/:code/leave', 'Actions/Multiplayer/LeaveRoomAction')
route.post('/rooms/:code/start', 'Actions/Multiplayer/StartRoomAction')
route.post('/rooms/:code/rematch', 'Actions/Multiplayer/RematchAction')
route.post('/rooms/:code/disconnect', 'Actions/Multiplayer/DisconnectRoomAction')
route.post('/rooms/:code/reconnect', 'Actions/Multiplayer/ReconnectRoomAction')
route.get('/rooms/:code/lobby-chat', 'Actions/Multiplayer/LobbyChatAction')
route.post('/rooms/:code/lobby-chat', 'Actions/Multiplayer/SendLobbyChatAction')
route.get('/rooms/:code/chat', 'Actions/Multiplayer/MatchChatAction')
route.post('/rooms/:code/chat', 'Actions/Multiplayer/SendChatAction')
route.post('/rooms/:code/orders', 'Actions/Multiplayer/SendOrderAction')
route.get('/rooms/:code/snapshot', 'Actions/Multiplayer/SnapshotAction')
route.get('/rooms/:code/save', 'Actions/Multiplayer/SaveRoomAction')
route.get('/rooms/:code/watch/:player', 'Actions/Multiplayer/WatchRoomAction')
route.get('/rooms/:code/view', 'Actions/Multiplayer/ViewRoomAction')
route.get('/rooms/:code/stream', 'Actions/Multiplayer/StreamRoomAction')
