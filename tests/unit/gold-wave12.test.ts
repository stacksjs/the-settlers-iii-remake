import { describe, expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { createSession, describeMap, observe, ROMAN_ENGINEERING } from '../../resources/game/engine'
import { evaluatePlacementYield } from '../../resources/game/placement-yield'
import { findRedundantInteriorFort } from '../../resources/game/engine/ai-advanced'
import { computeDailyStreak } from '../../resources/game/daily-challenge'
import { advanceBracketMatch, createBracket, decodeBracketParam, encodeBracketParam } from '../../resources/game/tournament'
import { factionEnvoySealDataUrl, podiumLaurelDataUrl } from '../../resources/game/rank-crests'
import { copyNativeClipboardImage } from '../../resources/game/native-surface'
import { buildCommandPaletteItems } from '../../resources/game/play-palette'
import { resolvePlayHotkey } from '../../resources/game/play-hotkeys'
import { nearestPlacementSnapSpot } from '../../resources/game/renderer'
import { DEFAULT_KEYBINDS } from '../../resources/game/keybinds'
import { buildPlacementHint, buildSelectedUnitCard } from '../../resources/game/controller-inspect'
import { copyImageBlobToClipboard } from '../../resources/game/social-share'

const ROOT = join(import.meta.dir, '../..')

describe('Settlers Gold Wave 12', () => {
  test('evaluatePlacementYield counts trees and stone within working area radius', () => {
    const map = describeMap(ROMAN_ENGINEERING, {
      width: 48,
      height: 48,
      base: 'grass',
      seed: 17,
      features: [
        { kind: 'object', id: 'tree', x: 16, y: 24, radius: 5, density: 0.9 },
        { kind: 'object', id: 'stone', x: 31, y: 24, radius: 4, density: 0.9 },
      ],
    })
    const session = createSession({
      rules: ROMAN_ENGINEERING,
      map,
      seed: 17,
      players: [{ name: 'Rome', civilization: 'roman', start: { x: 24, y: 24 } }],
    })
    try {
      const wood = evaluatePlacementYield(session, 1, 'woodcutter', { x: 19, y: 24 })
      expect(wood).not.toBeNull()
      expect(wood!.count).toBeGreaterThan(0)
      expect(wood!.label).toContain('tree')
      expect(['rich', 'fair']).toContain(wood!.rating)

      const quarry = evaluatePlacementYield(session, 1, 'stonecutter', { x: 29, y: 24 })
      expect(quarry).not.toBeNull()
      expect(quarry!.count).toBeGreaterThan(0)
      expect(quarry!.label).toContain('stone')

      const barren = evaluatePlacementYield(session, 1, 'stonecutter', { x: 4, y: 4 })
      expect(barren).not.toBeNull()
      expect(barren!.rating).toBe('scarce')

      const nonHarvester = evaluatePlacementYield(session, 1, 'sawmill', { x: 24, y: 24 })
      expect(nonHarvester).toBeNull()

      const hint = buildPlacementHint(session, 1, 'woodcutter', { x: 19, y: 24 }, 'en')
      expect(hint).not.toBeNull()
      expect(hint!.yieldSummary).toBe(wood!.label)
      expect(hint!.yieldRating).toBe(wood!.rating)
    }
    finally {
      session.dispose()
    }
  })

  test('buildSelectedUnitCard summarizes marked field soldiers accurately', () => {
    const map = describeMap(ROMAN_ENGINEERING, { width: 40, height: 40, base: 'grass', seed: 9, features: [] })
    const session = createSession({
      rules: ROMAN_ENGINEERING,
      map,
      seed: 9,
      players: [{ name: 'Rome', civilization: 'roman', start: { x: 20, y: 20 }, settlers: { carrier: 12, swordsman: 3 } }],
    })
    try {
      const soldiers = [...session.state.settlers.values()].filter(s => s.owner === 1 && s.soldier && !s.inside)
      expect(soldiers.length).toBeGreaterThan(0)
      const card = buildSelectedUnitCard(session, 1, soldiers.map(s => s.id), null, true)
      expect(card).not.toBeNull()
      expect(card!.count).toBe(soldiers.length)
      expect(card!.profession).toBe('swordsman')
      expect(card!.maxHealth).toBeGreaterThan(0)
      expect(card!.stance).toBe('aggressive')
      expect(buildSelectedUnitCard(session, 1, [], null, false)).toBeNull()
    }
    finally {
      session.dispose()
    }
  })

  test('findRedundantInteriorFort only salvages deep enclosed guard towers when >= 4 forts exist', () => {
    const map = describeMap(ROMAN_ENGINEERING, { width: 40, height: 40, base: 'grass', seed: 3, features: [] })
    const session = createSession({
      rules: ROMAN_ENGINEERING,
      map,
      seed: 3,
      players: [{ name: 'Rome', civilization: 'roman', start: { x: 20, y: 20 } }],
    })
    try {
      const obs = observe(session, 1)
      // Default start only has 1 castle -> should never demolish
      expect(findRedundantInteriorFort(obs)).toBeNull()

      // Synthesize an observation with 4 forts where one guard-tower is completely enclosed by owned tiles
      const allOwned = new Uint8Array(obs.width * obs.height).fill(1)
      const synthetic = {
        ...obs,
        view: {
          ...obs.view,
          owner: allOwned,
          buildings: [
            { id: 1, type: 'castle', owner: 1, x: 20, y: 20, phase: 'active' as const, progress: 1 },
            { id: 2, type: 'small-tower', owner: 1, x: 22, y: 22, phase: 'active' as const, progress: 1 },
            { id: 3, type: 'small-tower', owner: 1, x: 10, y: 20, phase: 'active' as const, progress: 1 },
            { id: 4, type: 'small-tower', owner: 1, x: 30, y: 20, phase: 'active' as const, progress: 1 },
          ],
        },
      }
      expect(findRedundantInteriorFort(synthetic as unknown as typeof obs)?.id).toBe(2)
    }
    finally {
      session.dispose()
    }
  })

  test('computeDailyStreak tracks consecutive wins, best streak, and resets on gaps', () => {
    const consecutive = computeDailyStreak(['2026-12-25', '2026-12-26', '2026-12-27'], '2026-12-27')
    expect(consecutive.currentStreak).toBe(3)
    expect(consecutive.bestStreak).toBe(3)

    const gap = computeDailyStreak(['2026-12-20', '2026-12-21', '2026-12-22', '2026-12-27'], '2026-12-27')
    expect(gap.currentStreak).toBe(1)
    expect(gap.bestStreak).toBe(3)

    const yesterdayOnly = computeDailyStreak(['2026-12-25', '2026-12-26'], '2026-12-27')
    expect(yesterdayOnly.currentStreak).toBe(2)
    expect(yesterdayOnly.bestStreak).toBe(2)

    const stale = computeDailyStreak(['2026-12-20', '2026-12-21'], '2026-12-27')
    expect(stale.currentStreak).toBe(0)
    expect(stale.bestStreak).toBe(2)
  })

  test('encodeBracketParam and decodeBracketParam round-trip Community Cup brackets safely', () => {
    let bracket = createBracket(['Marcus', 'Imhotep', 'Shen', 'Lyra'], 'Gold Winter Cup')
    bracket = advanceBracketMatch(bracket, 'R1M1', 'Marcus')
    const encoded = encodeBracketParam(bracket)
    expect(encoded.length).toBeGreaterThan(20)
    expect(encoded).not.toMatch(/[+/=]/)
    const decoded = decodeBracketParam(encoded)
    expect(decoded).not.toBeNull()
    expect(decoded!.title).toBe('Gold Winter Cup')
    expect(decoded!.matches.length).toBe(bracket.matches.length)
    expect(decoded!.matches.find(m => m.id === 'R1M1')?.winner).toBe('Marcus')
    expect(decodeBracketParam('!!!invalid!!!')).toBeNull()
    expect(decodeBracketParam('')).toBeNull()
  })

  test('podiumLaurelDataUrl and factionEnvoySealDataUrl emit valid SVG data URLs', () => {
    for (const rank of [1, 2, 3] as const) {
      const uri = podiumLaurelDataUrl(rank)
      expect(uri.startsWith('data:image/svg+xml')).toBe(true)
      expect(decodeURIComponent(uri)).toContain(`#${rank}`)
    }
    for (const civ of ['roman', 'egyptian', 'asian', 'amazon']) {
      const uri = factionEnvoySealDataUrl(civ)
      expect(uri.startsWith('data:image/svg+xml')).toBe(true)
    }
  })

  test('copyNativeClipboardImage and copyImageBlobToClipboard delegate cleanly to craft.clipboard.writeImage', async () => {
    const g = globalThis as unknown as { craft?: { clipboard?: { writeImage?: (b64: string) => boolean } } }
    const prev = g.craft
    let received = ''
    try {
      g.craft = { clipboard: { writeImage: (b64: string) => { received = b64; return true } } }
      expect(await copyNativeClipboardImage('iVBORw0KGgo=')).toBe(true)
      expect(received).toBe('iVBORw0KGgo=')

      const blob = new Blob([new Uint8Array([137, 80, 78, 71])], { type: 'image/png' })
      expect(await copyImageBlobToClipboard(blob)).toBe(true)
      expect(received).toBe(Buffer.from([137, 80, 78, 71]).toString('base64'))
    }
    finally {
      if (prev === undefined) delete g.craft
      else g.craft = prev
    }
  })

  test('buildCommandPaletteItems and resolvePlayHotkey stay pure and deterministic', () => {
    let built = ''
    const items = buildCommandPaletteItems(
      [{ id: 'woodcutter', name: 'Woodcutter\'s hut', cost: '2 planks' }],
      'wood',
      {
        label: (_k, en) => en ?? '',
        chooseBuilding: (id) => { built = id },
        draftSpecialists: () => {},
        toggleStatusOverlay: () => {},
        jumpAlert: () => {},
        setRallyPoint: () => {},
        startPatrolTool: () => {},
        toggleAutoHealWounded: () => {},
        demolishDepletedMines: () => {},
        openCodex: () => {},
        applyDoctrine: () => {},
      },
    )
    expect(items.length).toBe(1)
    items[0]!.run()
    expect(built).toBe('woodcutter')

    const baseCtx = { ready: true, aiming: false, online: false, hasTeamChat: false, selectedType: 'sawmill', keybinds: DEFAULT_KEYBINDS }
    const baseEv = { ctrlKey: false, metaKey: false, altKey: false, shiftKey: false, repeat: false }
    expect(resolvePlayHotkey({ ...baseEv, key: 'F9' }, baseCtx)).toEqual({ kind: 'share' })
    expect(resolvePlayHotkey({ ...baseEv, key: 'd' }, baseCtx)).toEqual({ kind: 'build-same', buildingType: 'sawmill' })
    expect(resolvePlayHotkey({ ...baseEv, key: 'F2', ctrlKey: true }, baseCtx)).toEqual({ kind: 'bookmark', slot: 2, save: true })
    expect(resolvePlayHotkey({ ...baseEv, key: 'Escape' }, { ...baseCtx, aiming: true })).toEqual({ kind: 'cancel-order' })
    expect(resolvePlayHotkey({ ...baseEv, key: '.' }, baseCtx)).toEqual({ kind: 'idle-unit' })
    expect(resolvePlayHotkey({ ...baseEv, key: 'w' }, baseCtx)).toEqual({ kind: 'idle-unit' })
    expect(resolvePlayHotkey({ ...baseEv, key: 's', metaKey: true }, baseCtx)).toEqual({ kind: 'quick-save' })
    expect(resolvePlayHotkey({ ...baseEv, key: 's', metaKey: true }, { ...baseCtx, online: true })).toBeNull()
    expect(resolvePlayHotkey({ ...baseEv, key: '0', ctrlKey: true }, baseCtx)).toEqual({ kind: 'zoom-reset' })
    expect(resolvePlayHotkey({ ...baseEv, key: ',', metaKey: true }, baseCtx)).toEqual({ kind: 'open-guide' })

    const spots = [
      { x: 14, y: 10, tile: 14, dist: 4 },
      { x: 12, y: 11, tile: 12, dist: 2 },
      { x: 11, y: 10, tile: 11, dist: 1 },
    ]
    expect(nearestPlacementSnapSpot(spots, { x: 10, y: 10 }, 3)?.tile).toBe(11)
    expect(nearestPlacementSnapSpot([{ x: 14, y: 10, tile: 14, dist: 4 }], { x: 10, y: 10 }, 3)).toBeNull()
  })

  test('Wave 12 native screens, audio monument fanfare, and play.stx modularization invariants hold', () => {
    const audioWeb = readFileSync(join(ROOT, 'resources/game/audio-web.ts'), 'utf8')
    const audioSched = readFileSync(join(ROOT, 'resources/game/audio-scheduler.ts'), 'utf8')
    expect(audioWeb).toContain('sfx.monument-fanfare')
    expect(audioSched).toContain('monument-fanfare')

    const workshopNative = readFileSync(join(ROOT, 'resources/native/Workshop.stx'), 'utf8')
    const highscoresNative = readFileSync(join(ROOT, 'resources/native/Highscores.stx'), 'utf8')
    expect(workshopNative).toContain('native-workshop-screen')
    expect(highscoresNative).toContain('native-highscores-screen')

    const playStx = readFileSync(join(ROOT, 'resources/views/play.stx'), 'utf8')
    const lines = playStx.split('\n').length
    expect(lines).toBeLessThan(3100)
    expect(playStx).toContain('buildCommandPaletteItems')
    expect(playStx).toContain('resolvePlayHotkey')
    expect(playStx).toContain('recordDailyCompletion')
  })
})
