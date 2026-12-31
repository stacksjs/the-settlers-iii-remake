export interface BracketMatch {
  id: string
  round: number
  slot: number
  playerA: string | null
  playerB: string | null
  winner: string | null
  roomCode?: string | null
  nextMatchId: string | null
  nextSlot: 'A' | 'B' | null
}

export interface TournamentBracket {
  title: string
  size: 4 | 8
  rounds: number
  matches: BracketMatch[]
}

/**
 * Creates a deterministic 4-player or 8-player single-elimination community cup
 * bracket with automatic BYE advancement when fewer entrants are listed.
 */
export function createBracket(entrants: readonly string[], title = 'Settlers III Community Cup'): TournamentBracket {
  const clean = entrants.map(e => e.trim()).filter(Boolean)
  const size: 4 | 8 = clean.length > 4 ? 8 : 4
  const rounds = size === 8 ? 3 : 2
  const seeded: Array<string | null> = Array.from({ length: size }, (_, i) => clean[i] ?? null)
  const matches: BracketMatch[] = []

  // Build rounds from 1 to `rounds`
  for (let r = 1; r <= rounds; r++) {
    const count = size / (2 ** r)
    for (let s = 0; s < count; s++) {
      const id = `R${r}M${s + 1}`
      const nextMatchId = r < rounds ? `R${r + 1}M${Math.floor(s / 2) + 1}` : null
      const nextSlot: 'A' | 'B' | null = r < rounds ? (s % 2 === 0 ? 'A' : 'B') : null
      matches.push({
        id,
        round: r,
        slot: s,
        playerA: r === 1 ? seeded[s * 2] ?? null : null,
        playerB: r === 1 ? seeded[s * 2 + 1] ?? null : null,
        winner: null,
        nextMatchId,
        nextSlot,
      })
    }
  }

  let bracket: TournamentBracket = { title: title.trim() || 'Settlers III Community Cup', size, rounds, matches }
  // Auto-advance Round 1 BYEs
  for (const m of bracket.matches) {
    if (m.round !== 1) continue
    if (m.playerA && !m.playerB) bracket = advanceBracketMatch(bracket, m.id, m.playerA)
    else if (!m.playerA && m.playerB) bracket = advanceBracketMatch(bracket, m.id, m.playerB)
  }
  return bracket
}

/** Advances the winner of `matchId` into the next bracket round immutably. */
export function advanceBracketMatch(bracket: TournamentBracket, matchId: string, winnerName: string): TournamentBracket {
  const target = bracket.matches.find(m => m.id === matchId)
  if (!target) return bracket
  if (winnerName !== target.playerA && winnerName !== target.playerB) return bracket

  const matches = bracket.matches.map(m => ({ ...m }))
  const cur = matches.find(m => m.id === matchId)!
  cur.winner = winnerName
  if (cur.nextMatchId && cur.nextSlot) {
    const next = matches.find(m => m.id === cur.nextMatchId)
    if (next) {
      if (cur.nextSlot === 'A') next.playerA = winnerName
      else next.playerB = winnerName
      if (next.winner && next.winner !== next.playerA && next.winner !== next.playerB) next.winner = null
    }
  }
  return { ...bracket, matches }
}

/** Returns the tournament champion once the final round has a decided winner. */
export function bracketChampion(bracket: TournamentBracket): string | null {
  const finalMatch = bracket.matches.find(m => m.round === bracket.rounds)
  return finalMatch?.winner ?? null
}

/** Encodes a Community Cup bracket into a compact URL-safe query parameter (`?cup=...`). */
export function encodeBracketParam(bracket: TournamentBracket): string {
  const compact = {
    t: bracket.title.slice(0, 48),
    e: bracket.matches.filter(m => m.round === 1).flatMap(m => [m.playerA ?? '', m.playerB ?? '']),
    w: bracket.matches.filter(m => m.winner).map(m => [m.id, m.winner!]),
  }
  const json = JSON.stringify(compact)
  const bytes = new TextEncoder().encode(json)
  let bin = ''
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]!)
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

/** Restores a shared `?cup=...` URL parameter back into a verified TournamentBracket. */
export function decodeBracketParam(encoded: string): TournamentBracket | null {
  try {
    const padded = encoded.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((encoded.length + 3) % 4)
    const bin = atob(padded)
    const bytes = new Uint8Array(bin.length)
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i)
    const parsed = JSON.parse(new TextDecoder().decode(bytes)) as { t?: unknown, e?: unknown, w?: unknown }
    if (!Array.isArray(parsed.e) || parsed.e.length < 2) return null
    const entrants = parsed.e.map(x => String(x ?? '').trim()).filter(Boolean)
    if (entrants.length < 2) return null
    let bracket = createBracket(entrants, typeof parsed.t === 'string' ? parsed.t : 'Settlers III Community Cup')
    if (Array.isArray(parsed.w)) {
      for (const pair of parsed.w) {
        if (Array.isArray(pair) && typeof pair[0] === 'string' && typeof pair[1] === 'string') {
          bracket = advanceBracketMatch(bracket, pair[0], pair[1])
        }
      }
    }
    return bracket
  }
  catch {
    return null
  }
}

/** Plays a short, pleasant two-note brass ready-check horn via Web Audio API. */
export function playReadyHorn(): boolean {
  try {
    const AudioCtor = typeof AudioContext !== 'undefined'
      ? AudioContext
      : (globalThis as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
    if (!AudioCtor) return false
    const ctx = new AudioCtor()
    const now = ctx.currentTime
    const notes = [392.0, 523.25] // G4 -> C5 herald fifth/fourth call
    for (let i = 0; i < notes.length; i++) {
      const osc = ctx.createOscillator()
      const gain = ctx.createGain()
      osc.type = 'triangle'
      osc.frequency.setValueAtTime(notes[i]!, now + i * 0.14)
      gain.gain.setValueAtTime(0.0001, now + i * 0.14)
      gain.gain.linearRampToValueAtTime(0.12, now + i * 0.14 + 0.03)
      gain.gain.exponentialRampToValueAtTime(0.0001, now + i * 0.14 + 0.36)
      osc.connect(gain)
      gain.connect(ctx.destination)
      osc.start(now + i * 0.14)
      osc.stop(now + i * 0.14 + 0.38)
    }
    setTimeout(() => { void ctx.close().catch(() => {}) }, 700)
    return true
  }
  catch {
    return false
  }
}
