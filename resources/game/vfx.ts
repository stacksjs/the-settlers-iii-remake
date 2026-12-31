import type { Point, Session } from './engine'

export type ParticleKind =
  | 'spark'
  | 'ember'
  | 'dust'
  | 'chip'
  | 'wake'
  | 'spell-bless'
  | 'spell-freeze'
  | 'spell-curse'
  | 'splash'
  | 'ghost'
  | 'death'

export interface VfxParticle {
  active: boolean
  kind: ParticleKind
  /** Isometric view-space coordinates (pre-camera zoom/pan). */
  vx: number
  vy: number
  /** Velocity in view-space units per second. */
  dx: number
  dy: number
  gravity: number
  age: number
  life: number
  size: number
  color: string
  owner?: number
  variant?: string
  dir?: number
}

export interface VfxPopup {
  active: boolean
  vx: number
  vy: number
  text: string
  color: string
  age: number
  life: number
}

export interface SupplyChainLink {
  from: Point
  to: Point
  direction: 'upstream' | 'downstream'
  label: string
}

const UPSTREAM_PARTNERS: Record<string, readonly { type: string, label: string }[]> = {
  sawmill: [{ type: 'woodcutter', label: 'logs' }],
  woodcutter: [{ type: 'forester', label: 'trees' }],
  mill: [{ type: 'grain-farm', label: 'grain' }],
  bakery: [{ type: 'mill', label: 'flour' }, { type: 'waterworks', label: 'water' }],
  slaughterhouse: [{ type: 'pig-farm', label: 'pigs' }],
  'pig-farm': [{ type: 'grain-farm', label: 'grain' }, { type: 'waterworks', label: 'water' }],
  'donkey-farm': [{ type: 'grain-farm', label: 'grain' }, { type: 'waterworks', label: 'water' }],
  brewery: [{ type: 'grain-farm', label: 'grain' }, { type: 'waterworks', label: 'water' }],
  distillery: [{ type: 'rice-farm', label: 'rice' }, { type: 'waterworks', label: 'water' }],
  'mead-brewery': [{ type: 'beekeeper', label: 'honey' }, { type: 'waterworks', label: 'water' }],
  alchemist: [{ type: 'sulfur-mine', label: 'sulfur' }, { type: 'coal-mine', label: 'coal' }, { type: 'charcoal-maker', label: 'coal' }],
  'gunpowder-maker': [{ type: 'sulfur-mine', label: 'sulfur' }, { type: 'coal-mine', label: 'coal' }, { type: 'charcoal-maker', label: 'coal' }],
  'iron-smelter': [{ type: 'iron-mine', label: 'iron ore' }, { type: 'coal-mine', label: 'coal' }, { type: 'charcoal-maker', label: 'coal' }],
  'gold-smelter': [{ type: 'gold-mine', label: 'gold ore' }, { type: 'coal-mine', label: 'coal' }, { type: 'charcoal-maker', label: 'coal' }],
  weaponsmith: [{ type: 'iron-smelter', label: 'iron' }, { type: 'coal-mine', label: 'coal' }, { type: 'charcoal-maker', label: 'coal' }],
  toolsmith: [{ type: 'iron-smelter', label: 'iron' }, { type: 'coal-mine', label: 'coal' }, { type: 'charcoal-maker', label: 'coal' }],
  barracks: [{ type: 'weaponsmith', label: 'weapons' }],
  'small-temple': [{ type: 'winery', label: 'wine' }, { type: 'brewery', label: 'beer' }, { type: 'distillery', label: 'rice wine' }, { type: 'mead-brewery', label: 'mead' }],
  'large-temple': [{ type: 'winery', label: 'wine' }, { type: 'brewery', label: 'beer' }, { type: 'distillery', label: 'rice wine' }, { type: 'mead-brewery', label: 'mead' }],
  shipyard: [{ type: 'sawmill', label: 'planks' }],
  'catapult-hall': [{ type: 'sawmill', label: 'planks' }, { type: 'iron-smelter', label: 'iron' }],
  'ballista-hall': [{ type: 'sawmill', label: 'planks' }, { type: 'iron-smelter', label: 'iron' }],
  'cannon-hall': [{ type: 'sawmill', label: 'planks' }, { type: 'iron-smelter', label: 'iron' }],
  'gong-hall': [{ type: 'sawmill', label: 'planks' }, { type: 'gold-smelter', label: 'gold' }],
}

/** Finds nearby active upstream & downstream supply-chain partners for a selected building. */
export function supplyChainLinks(session: Session, player: number, buildingId: number, maxRange = 28): SupplyChainLink[] {
  const focus = session.state.buildings.get(buildingId)
  if (!focus || focus.owner !== player) return []
  const links: SupplyChainLink[] = []
  const upSpecs = UPSTREAM_PARTNERS[focus.type] ?? []

  for (const spec of upSpecs) {
    let best: { x: number, y: number, dist: number } | null = null
    for (const b of session.state.buildings.values()) {
      if (b.owner !== player || b.id === focus.id || b.type !== spec.type || b.phase !== 'active') continue
      const d = Math.hypot(b.x - focus.x, b.y - focus.y)
      if (d <= maxRange && (!best || d < best.dist)) best = { x: b.x, y: b.y, dist: d }
    }
    if (best) links.push({ from: { x: best.x, y: best.y }, to: { x: focus.x, y: focus.y }, direction: 'upstream', label: spec.label })
  }

  // Downstream consumers that depend on `focus.type`
  for (const [consumerType, specs] of Object.entries(UPSTREAM_PARTNERS)) {
    const match = specs.find(s => s.type === focus.type)
    if (!match) continue
    let best: { x: number, y: number, dist: number } | null = null
    for (const b of session.state.buildings.values()) {
      if (b.owner !== player || b.id === focus.id || b.type !== consumerType || b.phase !== 'active') continue
      const d = Math.hypot(b.x - focus.x, b.y - focus.y)
      if (d <= maxRange && (!best || d < best.dist)) best = { x: b.x, y: b.y, dist: d }
    }
    if (best) links.push({ from: { x: focus.x, y: focus.y }, to: { x: best.x, y: best.y }, direction: 'downstream', label: match.label })
  }

  return links.slice(0, 6)
}

/** Subtle damped camera shake offset in pixels (strictly 0 when reduceMotion is active). */
export function cameraShakeOffset(intensity: number, timeMs: number, reduceMotion: boolean): { x: number, y: number } {
  if (reduceMotion || intensity <= 0.02) return { x: 0, y: 0 }
  const amp = Math.min(4.2, intensity)
  return {
    x: Math.sin(timeMs * 0.075) * amp,
    y: Math.cos(timeMs * 0.095) * amp * 0.72,
  }
}

/** Zero-GC fixed-capacity ring-buffer particle & floating-popup pool for world-space VFX. */
export function createVfxPool(capacity = 320, popupCapacity = 24) {
  const pool: VfxParticle[] = Array.from({ length: capacity }, () => ({
    active: false,
    kind: 'spark',
    vx: 0,
    vy: 0,
    dx: 0,
    dy: 0,
    gravity: 0,
    age: 0,
    life: 0.5,
    size: 2,
    color: '#ffe082',
  }))
  const popups: VfxPopup[] = Array.from({ length: popupCapacity }, () => ({
    active: false,
    vx: 0,
    vy: 0,
    text: '',
    color: '#ffe58f',
    age: 0,
    life: 1.4,
  }))
  let cursor = 0
  let activeCount = 0
  let highWater = 0
  let popupCursor = 0
  let activePopups = 0
  let popupHighWater = 0
  let shake = 0

  function spawn(init: Omit<VfxParticle, 'active' | 'age'>): void {
    const idx = cursor
    const p = pool[idx]!
    cursor = idx + 1 === capacity ? 0 : idx + 1
    if (!p.active) activeCount++
    if (idx + 1 > highWater) highWater = idx + 1
    p.active = true
    p.kind = init.kind
    p.vx = init.vx
    p.vy = init.vy
    p.dx = init.dx
    p.dy = init.dy
    p.gravity = init.gravity
    p.age = 0
    p.life = Math.max(0.08, init.life)
    p.size = init.size
    p.color = init.color
    p.owner = init.owner
    p.variant = init.variant
    p.dir = init.dir
  }

  function burst(kind: ParticleKind, vx: number, vy: number, count = 8): void {
    for (let i = 0; i < count; i++) {
      const angle = (Math.PI * 2 * i) / Math.max(1, count) + (Math.random() - 0.5) * 0.5
      if (kind === 'spark') {
        const speed = 18 + Math.random() * 28
        spawn({ kind, vx, vy: vy - 8, dx: Math.cos(angle) * speed, dy: Math.sin(angle) * speed * 0.65 - 16, gravity: 58, life: 0.28 + Math.random() * 0.2, size: 1.8 + Math.random() * 1.4, color: Math.random() < 0.5 ? '#fff3b0' : '#ffbe55' })
      }
      else if (kind === 'ember') {
        spawn({ kind, vx: vx + (Math.random() - 0.5) * 8, vy: vy - 26, dx: 4 + (Math.random() - 0.5) * 9, dy: -(14 + Math.random() * 14), gravity: -4, life: 0.75 + Math.random() * 0.5, size: 1.6 + Math.random() * 1.2, color: Math.random() < 0.5 ? '#ff9f43' : '#ffd166' })
      }
      else if (kind === 'dust') {
        const speed = 6 + Math.random() * 14
        spawn({ kind, vx: vx + (Math.random() - 0.5) * 14, vy: vy - 3, dx: Math.cos(angle) * speed, dy: -(6 + Math.random() * 10), gravity: -2, life: 0.55 + Math.random() * 0.4, size: 3.4 + Math.random() * 3.2, color: '#d8ccb4' })
      }
      else if (kind === 'chip') {
        const speed = 12 + Math.random() * 18
        spawn({ kind, vx, vy: vy - 6, dx: Math.cos(angle) * speed, dy: -(12 + Math.random() * 14), gravity: 52, life: 0.38 + Math.random() * 0.22, size: 2.1, color: '#b58752' })
      }
      else if (kind === 'wake') {
        spawn({ kind, vx, vy: vy + 3, dx: (Math.random() - 0.5) * 4, dy: (Math.random() - 0.5) * 2, gravity: 0, life: 0.9, size: 5 + Math.random() * 4, color: '#e2f4ff' })
      }
      else if (kind === 'spell-bless') {
        spawn({ kind, vx: vx + (Math.random() - 0.5) * 26, vy: vy + (Math.random() - 0.5) * 12, dx: (Math.random() - 0.5) * 6, dy: -(22 + Math.random() * 24), gravity: -6, life: 0.85 + Math.random() * 0.45, size: 2.2 + Math.random() * 1.8, color: Math.random() < 0.5 ? '#ffe896' : '#fff8d6' })
      }
      else if (kind === 'spell-freeze') {
        const speed = 10 + Math.random() * 18
        spawn({ kind, vx: vx + (Math.random() - 0.5) * 18, vy: vy - 4, dx: Math.cos(angle) * speed, dy: Math.sin(angle) * speed * 0.5 - 8, gravity: 10, life: 0.7 + Math.random() * 0.4, size: 2.6 + Math.random() * 1.6, color: Math.random() < 0.5 ? '#9ce7ff' : '#e6f9ff' })
      }
      else if (kind === 'spell-curse') {
        const speed = 8 + Math.random() * 14
        spawn({ kind, vx: vx + (Math.random() - 0.5) * 18, vy: vy - 2, dx: Math.cos(angle) * speed, dy: -(10 + Math.random() * 14), gravity: -3, life: 0.75 + Math.random() * 0.4, size: 3 + Math.random() * 2, color: Math.random() < 0.5 ? '#e05692' : '#9c3678' })
      }
      else if (kind === 'splash') {
        spawn({ kind, vx, vy, dx: 0, dy: 0, gravity: 0, life: 0.34, size: 2.5, color: '#cce8fa' })
      }
    }
  }

  function spawnGhost(vx: number, vy: number, color = '#f8fafc', owner = 0, variant?: string, dir = 0): void {
    spawn({ kind: 'death', vx, vy, dx: 0, dy: 0, gravity: 0, life: 0.48, size: 6, color, owner, variant, dir })
    spawn({ kind: 'ghost', vx, vy: vy - 6, dx: (Math.random() - 0.5) * 4, dy: -22, gravity: -2, life: 1.8, size: 5.5, color, owner, variant, dir })
  }

  function popup(vx: number, vy: number, text: string, color = '#ffe58f', life = 1.45): void {
    if (!text) return
    const idx = popupCursor
    const item = popups[idx]!
    popupCursor = idx + 1 === popupCapacity ? 0 : idx + 1
    if (!item.active) activePopups++
    if (idx + 1 > popupHighWater) popupHighWater = idx + 1
    item.active = true
    item.vx = vx
    item.vy = vy
    item.text = text
    item.color = color
    item.age = 0
    item.life = Math.max(0.4, life)
  }

  function addShake(amount: number): void {
    shake = Math.min(4.2, Math.max(shake, amount))
  }

  function step(dtSeconds: number): void {
    const dt = Math.max(0, Math.min(0.1, dtSeconds))
    if (shake > 0) shake = Math.max(0, shake - dt * 11)
    if (activeCount > 0) {
      let live = 0
      let nextHigh = 0
      const limit = highWater
      for (let i = 0; i < limit; i++) {
        const p = pool[i]!
        if (!p.active) continue
        p.age += dt
        if (p.age >= p.life) {
          p.active = false
          continue
        }
        p.dy += p.gravity * dt
        p.vx += p.dx * dt
        p.vy += p.dy * dt
        live++
        nextHigh = i + 1
      }
      activeCount = live
      highWater = nextHigh
      if (live === 0) cursor = 0
    }
    if (activePopups > 0) {
      let livePopups = 0
      let nextPopupHigh = 0
      const limit = popupHighWater
      for (let i = 0; i < limit; i++) {
        const item = popups[i]!
        if (!item.active) continue
        item.age += dt
        if (item.age >= item.life) {
          item.active = false
          continue
        }
        item.vy -= 18 * dt
        livePopups++
        nextPopupHigh = i + 1
      }
      activePopups = livePopups
      popupHighWater = nextPopupHigh
      if (livePopups === 0) popupCursor = 0
    }
  }

  function clear(): void {
    for (let i = 0; i < highWater; i++) pool[i]!.active = false
    for (let i = 0; i < popupHighWater; i++) popups[i]!.active = false
    activeCount = 0
    highWater = 0
    cursor = 0
    activePopups = 0
    popupHighWater = 0
    popupCursor = 0
    shake = 0
  }

  return {
    pool,
    popups,
    get activeCount() { return activeCount },
    get highWater() { return highWater },
    get activePopups() { return activePopups },
    get popupHighWater() { return popupHighWater },
    get shake() { return shake },
    burst,
    spawnGhost,
    popup,
    addShake,
    step,
    clear,
  }
}
