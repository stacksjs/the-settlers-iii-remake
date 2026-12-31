import type { CaughtUp } from '../../resources/game/match-presence'
import { describe, expect, test } from 'bun:test'
import { SeatReader, type SeatPacket } from '@stacksjs/ts-game-engine/netcode/seat-frame'
import { Room, RoomError } from '../../app/Multiplayer/Room'
import { createPresence } from '../../resources/game/match-presence'

type Turn = SeatPacket

/** A started two-player match and the guest's copy of it, joined to the server room the way the page's link is. */
function match() {
  const room = new Room('MATCH-01', { id: 101, name: 'Host' }, 7)
  room.join({ id: 202, name: 'Guest' })
  room.start(101)
  const reader = new SeatReader(2)
  const first = room.snapshotFor(202)
  let copy = reader.open(first.envelope), seen = first.turn
  function step() {
    room.step()
    return room.turnFor(202)
  }
  const said: string[] = [], calls: string[] = []
  const stage = (turn: Turn): void => {
    if (turn.n !== seen + 1) throw new Error(`Turn ${turn.n} staged after ${seen}`)
    copy.dispose()
    copy = reader.open(turn)
    expect(copy.state.tick).toBe(turn.tick)
    seen = turn.n
  }
  const link = {
    async away() { calls.push('away'); room.markDisconnected(202) },
    async back(lastSeenTurn: number): Promise<CaughtUp<Turn>> {
      calls.push(`back ${lastSeenTurn}`)
      const answer = room.reconnect(202, lastSeenTurn)
      return answer.mode === 'turns' ? { turns: answer.turns } : { envelope: answer.snapshot.envelope, turn: answer.snapshot.turn }
    },
  }
  const hooks = { seen: () => seen, stage, adopt: (world: { envelope: unknown, turn: number }) => { copy.dispose(); copy = reader.open(world.envelope); seen = world.turn; calls.push(`adopt ${world.turn}`) }, report: (text: string) => { said.push(text) } }
  return { room, link, hooks, step, stage, said, calls, seen: () => seen, view: () => copy.view(2) }
}

describe('a player who leaves the page and returns (S3-095)', () => {
  test('hiding the page holds the match, and showing it again resumes it and says so', async () => {
    const m = match(), presence = createPresence(m.link, m.hooks)
    m.stage(m.step())
    presence.hidden()
    presence.hidden()
    await presence.shown().catch(() => {})
    // The first return above already brought the player back; a match is held only while they are away.
    expect(m.calls).toEqual(['away', 'back 1'])
    expect(m.room.status).toBe('running')
    expect(m.said).toEqual(['You are back in the match.'])

    presence.hidden()
    await Promise.resolve()
    await Promise.resolve()
    expect(m.room.status).toBe('paused')
    expect(() => m.step()).toThrow(RoomError)
    await presence.shown()
    expect(m.room.status).toBe('running')
    m.stage(m.step())
    expect(m.said).toEqual(['You are back in the match.', 'You are back in the match.'])
  })

  test('showing a page that was never hidden asks the server nothing', async () => {
    const m = match(), presence = createPresence(m.link, m.hooks)
    await presence.shown()
    expect(m.calls).toEqual([])
    expect(m.said).toEqual([])
  })

  test('a stream that dropped and came back is handed the turns it missed, in order, without a notice', async () => {
    const m = match(), presence = createPresence(m.link, m.hooks)
    m.stage(m.step())
    m.room.submit(101, 'diplomacy', { target: 2, status: 'peace' })
    const missed = [m.step(), m.step(), m.step()]
    await presence.reconnected()
    expect(m.calls).toEqual(['back 1'])
    expect(m.seen()).toBe(missed[2]!.n)
    expect(m.view()).toEqual(m.room.viewFor(202))
    expect(m.said).toEqual([])
    // Nothing was missed the second time.
    await presence.reconnected()
    expect(m.seen()).toBe(missed[2]!.n)
  })

  for (const mode of ['turns', 'snapshot'] as const) {
    test(`live packets wait for a delayed ${mode} response and overlapping turns apply once`, async () => {
      const m = match()
      m.stage(m.step())
      const missed = m.step()
      const answer = await m.link.back(mode === 'turns' ? 1 : -1)
      const gate = Promise.withResolvers<CaughtUp<Turn>>()
      const presence = createPresence({ back: () => gate.promise }, m.hooks)
      const ready = presence.reconnected()
      const next = m.step()
      const live = presence.receive
      live(next)
      live(missed)
      live(next)
      expect(m.seen()).toBe(1)
      gate.resolve(answer)
      await ready
      expect(m.seen()).toBe(next.n)
      expect(m.view()).toEqual(m.room.viewFor(202))
      expect(m.said).toEqual([])
      live(m.step())
      expect(m.seen()).toBe(next.n + 1)
    })
  }

  test('a copy the server can no longer catch up turn by turn takes a new seat snapshot', async () => {
    const m = match(), presence = createPresence(m.link, { ...m.hooks, seen: () => -1 })
    m.room.step()
    m.room.step()
    await presence.reconnected()
    expect(m.calls).toEqual(['back -1', 'adopt 2'])
    expect(m.view()).toEqual(m.room.viewFor(202))
  })

  test('leaving reaches the server before returning, however quickly the page comes back', async () => {
    const m = match(), order: string[] = []
    let release: () => void = () => {}
    const slow = { away: () => new Promise<void>((resolve) => { release = () => { order.push('away'); m.room.markDisconnected(202); resolve() } }), back: async (n: number) => { order.push('back'); return m.link.back(n) } }
    const presence = createPresence(slow, m.hooks)
    presence.hidden()
    const returned = presence.shown()
    await Promise.resolve()
    expect(order).toEqual([])
    release()
    await returned
    expect(order).toEqual(['away', 'back'])
    expect(m.room.status).toBe('running')
  })

  test('a return that arrives while another is being answered is asked again afterward', async () => {
    const m = match()
    let answers = 0, open: (() => void) | null = null
    const gated = { back: async (n: number) => { answers++; if (answers === 1) await new Promise<void>((resolve) => { open = resolve }); return m.link.back(n) } }
    const presence = createPresence(gated, m.hooks)
    const first = presence.reconnected()
    await Promise.resolve()
    await Promise.resolve()
    // A turn is played while the first answer is on its way, and the stream reports itself back again.
    const late = m.room.step()
    void presence.reconnected()
    open!()
    await first
    expect(answers).toBe(2)
    expect(m.seen()).toBe(late.n)
  })

  test('a refused return is said to the player and leaves the copy as it was', async () => {
    const m = match()
    const presence = createPresence({ away: m.link.away, back: async () => { throw new Error('You are not in this match.') } }, m.hooks)
    presence.hidden()
    await presence.shown()
    expect(m.said).toEqual(['You are not in this match.'])
    expect(m.seen()).toBe(0)
  })

  test('a link that cannot report presence is left alone', async () => {
    const m = match(), presence = createPresence({}, m.hooks)
    presence.hidden()
    await presence.shown()
    await presence.reconnected()
    expect(m.said).toEqual([])
    expect(m.room.status).toBe('running')
  })
})
