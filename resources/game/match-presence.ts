/** One turn of an online match, as the server sends it. */
interface Turn { n: number }
/** What the server gives a returning player: the turns missed, or the whole world when those are too old. */
export type CaughtUp<T extends Turn> = { turns: T[] } | { envelope: unknown, turn: number }
export interface PresenceLink<T extends Turn> {
  /** Tells the server this player has left the page; the match waits for them, up to the server's limit. */
  away?: () => Promise<void>
  /** Tells the server this player is back and asks for what was missed after the given turn. */
  back?: (lastSeenTurn: number) => Promise<CaughtUp<T>>
}
export interface PresenceHooks<T extends Turn> {
  /** The last turn this copy of the world has been handed. */
  seen: () => number
  stage: (turn: T) => void
  adopt: (world: { envelope: unknown, turn: number }) => void
  report: (text: string) => void
}
export interface Presence {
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
export function createPresence<T extends Turn>(link: PresenceLink<T>, hooks: PresenceHooks<T>): Presence {
  let away = false, leaving: Promise<void> = Promise.resolve(), returning = false, again = false
  const comeBack = async (): Promise<void> => {
    if (!link.back) return
    if (returning) { again = true; return }
    returning = true
    try {
      await leaving
      const caught = await link.back(hooks.seen())
      if ('turns' in caught) for (const turn of [...caught.turns].sort((a, b) => a.n - b.n)) hooks.stage(turn)
      else hooks.adopt(caught)
      if (away) { away = false; hooks.report('You are back in the match.') }
    }
    catch (error) { hooks.report(error instanceof Error ? error.message : 'Could not rejoin the match.') }
    finally {
      returning = false
      if (again) { again = false; await comeBack() }
    }
  }
  return {
    hidden() {
      if (away || !link.away) return
      away = true
      const call = link.away
      leaving = leaving.then(() => call()).catch(() => {})
    },
    shown: () => away ? comeBack() : Promise.resolve(),
    reconnected: comeBack,
  }
}
