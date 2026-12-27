import { describe, expect, it } from 'bun:test'
import { Rooms } from '../../app/Multiplayer/Rooms'

describe('public multiplayer room browser', () => {
  it('lists open public lobbies and spectatable running matches while hiding private or full rooms', () => {
    const rooms = new Rooms(() => {}, () => Date.now())

    const openPublic = rooms.create({ id: 1, name: 'Julius' }, undefined, { maxPlayers: 4, civilization: 'roman', isPublic: true })
    const privateRoom = rooms.create({ id: 2, name: 'Brutus' }, undefined, { maxPlayers: 2, civilization: 'roman', isPublic: false })
    const fullLobby = rooms.create({ id: 3, name: 'Cleopatra' }, undefined, { maxPlayers: 2, civilization: 'egyptian', isPublic: true })
    rooms.join(fullLobby.code, { id: 4, name: 'Antony' }, { civilization: 'roman' })

    const watchable = rooms.create({ id: 5, name: 'Hattori' }, undefined, { maxPlayers: 2, civilization: 'asian', isPublic: true, sharing: 'map' })
    rooms.addBot(watchable.code, 5, { civilization: 'amazon', team: 2, difficulty: 'easy' })
    rooms.start(watchable.code, 5)

    const unwatchable = rooms.create({ id: 6, name: 'Penthesilea' }, undefined, { maxPlayers: 2, civilization: 'amazon', isPublic: true, sharing: 'off' })
    rooms.addBot(unwatchable.code, 6, { civilization: 'roman', team: 2, difficulty: 'easy' })
    rooms.start(unwatchable.code, 6)

    const listed = rooms.listPublicRooms()
    const codes = listed.map(r => r.code)

    expect(codes).toContain(openPublic.code)
    expect(codes).toContain(watchable.code)
    expect(codes).not.toContain(privateRoom.code)
    expect(codes).not.toContain(fullLobby.code)
    expect(codes).not.toContain(unwatchable.code)

    // Open lobbies are sorted before live running matches
    expect(listed[0]?.code).toBe(openPublic.code)
    expect(listed[0]?.status).toBe('lobby')
    expect(listed[0]?.hostName).toBe('Julius')
    expect(listed[0]?.seatsFilled).toBe(1)
    expect(listed[0]?.maxPlayers).toBe(4)

    const live = listed.find(r => r.code === watchable.code)
    expect(live?.status).toBe('running')
    expect(live?.sharing).toBe(true)
    expect(live?.bots).toBe(1)

    rooms.dispose()
  })
})
