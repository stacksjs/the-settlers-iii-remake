/** One turn of an online match, as the server sends it. */
interface Turn { n: number }
/** What the server gives a returning player: recent seat updates or a fresh observation when those are too old. */
export type CaughtUp<T extends Turn> = { turns: T[] } | { envelope: unknown, turn: number }
export interface PresenceLink<T extends Turn> {
  /** Tells the server this player has left the page; the match waits for them, up to the server's limit. */
  away?: () => Promise<void>
  /** Tells the server this player is back and asks for what was missed after the given turn. */
  back?: (lastSeenTurn: number) => Promise<CaughtUp<T>>
}
export interface PresenceHooks<T extends Turn> {
  /** The last update received for this seat. */
  seen: () => number
  stage: (turn: T) => void
  adopt: (world: { envelope: unknown, turn: number }) => void
  report: (text: string) => void
}
export interface Presence<T extends Turn = Turn> {
  /** A live seat packet, possibly racing the reconnect response. */
  receive: (turn: T) => void
  /** The page was hidden or is being closed. */
  hidden: () => void
  /** The page is shown again. */
  shown: () => Promise<void>
  /** The live stream dropped and came back. */
  reconnected: () => Promise<void>
}

/**
 * Keeps the server informed of whether this player is at the page, and brings this copy of the world up to the
 * match when they return. Leaving and returning reach the server in the order they happened, and a return that
 * arrives while another is still being answered is asked again afterward, so no missed turn is skipped.
 */
export function createPresence<T extends Turn>(link: PresenceLink<T>, hooks: PresenceHooks<T>): Presence<T> {
  const pending = new Map<number, T>()
  let away = false, leaving: Promise<void> | null = null, returning = false, again = false
  const comeBack = async (): Promise<void> => {
    if (!link.back) return
    if (returning) { again = true; return }
    returning = true
    try {
      if (leaving) await leaving
      const caught = await link.back(hooks.seen())
      if ('turns' in caught) for (const turn of [...caught.turns].sort((a, b) => a.n - b.n)) hooks.stage(turn)
      else hooks.adopt(caught)
      if (away) { away = false; hooks.report('You are back in the match.') }
    }
    catch (error) { hooks.report(error instanceof Error ? error.message : 'Could not rejoin the match.') }
    finally {
      returning = false
      const live = [...pending.values()].sort((a, b) => a.n - b.n)
      pending.clear()
      for (const turn of live) if (turn.n > hooks.seen()) hooks.stage(turn)
      if (again) { again = false; await comeBack() }
    }
  }
  return {
    receive(turn) {
      if (turn.n <= hooks.seen()) return
      if (!returning) return hooks.stage(turn)
      // The stream can reopen before the server replies with the missing
      // turns. Keep a bounded tail. A real gap still triggers a fresh seat.
      pending.set(turn.n, turn)
      if (pending.size > 12) pending.delete(Math.min(...pending.keys()))
    },
    hidden() {
      if (away || !link.away) return
      away = true
      const call = link.away
      // Start the keepalive disconnect request synchronously when idle so it dispatches inside pagehide before unload.
      let next: Promise<void>
      if (leaving) {
        next = leaving.then(() => call()).catch(() => {})
      }
      else {
        try { next = Promise.resolve(call()).catch(() => {}) }
        catch { next = Promise.resolve() }
      }
      const tracked = next.finally(() => { if (leaving === tracked) leaving = null })
      leaving = tracked
    },
    shown: () => away ? comeBack() : Promise.resolve(),
    reconnected: comeBack,
  }
}
