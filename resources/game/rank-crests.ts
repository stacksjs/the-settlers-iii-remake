export type RankTierName = 'Imperator' | 'Consul' | 'Praetor' | 'Tribune' | 'Centurion' | 'Legionary'
export type MedalTier = 'gold' | 'silver' | 'bronze'

const RANK_PALETTE: Record<RankTierName, { primary: string, accent: string, bg: string, glyph: string }> = {
  Imperator: { primary: '#fde047', accent: '#f59e0b', bg: '#451a03', glyph: '★' },
  Consul: { primary: '#fbbf24', accent: '#d97706', bg: '#3b1506', glyph: '◆' },
  Praetor: { primary: '#f59e0b', accent: '#b45309', bg: '#2c1208', glyph: '▲' },
  Tribune: { primary: '#cbd5e1', accent: '#94a3b8', bg: '#1e293b', glyph: '◈' },
  Centurion: { primary: '#d6a46c', accent: '#92400e', bg: '#29170b', glyph: '✦' },
  Legionary: { primary: '#a8a29e', accent: '#78716c', bg: '#1c1917', glyph: '●' },
}

const MEDAL_PALETTE: Record<MedalTier, { rim: string, fill: string, ribbon: string }> = {
  gold: { rim: '#fef08a', fill: '#eab308', ribbon: '#991b1b' },
  silver: { rim: '#f8fafc', fill: '#94a3b8', ribbon: '#1d4ed8' },
  bronze: { rim: '#fed7aa', fill: '#c26d3a', ribbon: '#065f46' },
}

function encodeSvg(svg: string): string {
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`
}

/** Returns a crisp heraldic SVG data-URL shield crest for any competitive ladder rank tier. */
export function rankCrestDataUrl(tier: string): string {
  const key = (tier in RANK_PALETTE ? tier : 'Legionary') as RankTierName
  const { primary, accent, bg, glyph } = RANK_PALETTE[key]
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 36 36"><defs><linearGradient id="g" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="${primary}"/><stop offset="100%" stop-color="${accent}"/></linearGradient></defs><path d="M18 2 L32 7 V18 C32 26 25 31.5 18 34 C11 31.5 4 26 4 18 V7 Z" fill="${bg}" stroke="url(#g)" stroke-width="2.4"/><path d="M18 6 L28 9.6 V17.6 C28 23.4 23.1 27.6 18 29.8 C12.9 27.6 8 23.4 8 17.6 V9.6 Z" fill="none" stroke="${primary}" stroke-opacity="0.35" stroke-width="1"/><text x="18" y="22.5" text-anchor="middle" font-size="14" font-family="Georgia,serif" font-weight="700" fill="${primary}">${glyph}</text></svg>`
  return encodeSvg(svg)
}

/** Returns a crisp laurel medal SVG data-URL for campaign gold/silver/bronze completions. */
export function medalCrestDataUrl(tier: MedalTier): string {
  const { rim, fill, ribbon } = MEDAL_PALETTE[tier]
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 36 36"><path d="M12 22 L9 34 L18 29 L27 34 L24 22 Z" fill="${ribbon}"/><circle cx="18" cy="14" r="10.5" fill="${fill}" stroke="${rim}" stroke-width="2.2"/><circle cx="18" cy="14" r="7" fill="none" stroke="${rim}" stroke-opacity="0.55" stroke-width="1"/><text x="18" y="18" text-anchor="middle" font-size="10" font-family="Georgia,serif" font-weight="700" fill="#1c1208">★</text></svg>`
  return encodeSvg(svg)
}
