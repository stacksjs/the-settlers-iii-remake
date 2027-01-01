import { describe, expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describeRestartLandscape, formatCheckpointLoadError, formatCheckpointSaveResult } from '../../resources/game/controller-saves'

const ROOT = join(import.meta.dir, '../..')

describe('Gold Wave 15 — Replay hotkeys, Royal Deeds UI, Minimap march, Construction ticker, Workshop links & Spectator OG', () => {
  test('controller-saves formats checkpoint save/error messages and landscape dispatches cleanly', () => {
    expect(formatCheckpointSaveResult({ ok: true }, 'en')).toContain('saved')
    expect(formatCheckpointSaveResult({ ok: false, message: 'Quota exceeded.' }, 'en')).toContain('Save failed. Quota exceeded.')
    expect(formatCheckpointLoadError(new Error('Corrupt file'))).toContain('Corrupt file')
    expect(describeRestartLandscape('egyptians')).toContain('Horus')
    expect(describeRestartLandscape('asians')).toContain("Ch'ih-Yu")
    expect(describeRestartLandscape('tutorial')).toContain('tutorial')
    expect(describeRestartLandscape('generated')).toContain('new landscape')
  })

  test('Replay Theater wires full keyboard controls (Space, H, [, ], 1-4, +/-)', () => {
    const replays = readFileSync(join(ROOT, 'resources/views/replays.stx'), 'utf8')
    expect(replays).toContain("useEventListener('keydown'")
    expect(replays).toContain("event.code === 'Space'")
    expect(replays).toContain("viewer.jumpOrder('previous')")
    expect(replays).toContain("viewer.jumpOrder('next')")
    expect(replays).toContain("viewer.home()")
    expect(replays).toContain("'4': 8")
  })

  test('Spectator page exposes OpenGraph tags, Post on X, and Caster Mode HUD toggle', () => {
    const watch = readFileSync(join(ROOT, 'resources/views/watch.stx'), 'utf8')
    expect(watch).toContain('og:image')
    expect(watch).toContain('/images/banners/spectator-gallery.webp')
    expect(watch).toContain('casterMinimal')
    expect(watch).toContain('Caster Mode')
    expect(watch).toContain('twitter.com/intent/tweet')
  })

  test('Royal Deeds Trophy UI is exposed across Grand Codex, Hall of Fame web, and Native Highscores', () => {
    const codex = readFileSync(join(ROOT, 'resources/components/game/GrandCodexDialog.stx'), 'utf8')
    expect(codex).toContain("codexTab() === 'deeds'")
    expect(codex).toContain("label('codex.deeds')")

    const highscores = readFileSync(join(ROOT, 'resources/views/highscores.stx'), 'utf8')
    expect(highscores).toContain('Royal Deeds Trophy Shelf')
    expect(highscores).toContain('ROYAL_DEEDS')

    const nativeHof = readFileSync(join(ROOT, 'resources/native/Highscores.stx'), 'utf8')
    expect(nativeHof).toContain('native-deeds-shelf')
    expect(nativeHof).toContain('ROYAL_DEEDS')
  })

  test('Minimap right-click march, desktop Construction Ticker, and Workshop direct map links are wired cleanly', () => {
    const controller = readFileSync(join(ROOT, 'resources/game/controller.ts'), 'utf8')
    expect(controller).toContain("overview?.addEventListener('contextmenu'")
    expect(controller).toContain('command(tile, modifiers(event))')
    expect(controller).toContain('packageLocalSaveCopy')

    const play = readFileSync(join(ROOT, 'resources/views/play.stx'), 'utf8')
    expect(play).toContain("@include('../components/game/ConstructionTicker')")
    const ticker = readFileSync(join(ROOT, 'resources/components/game/ConstructionTicker.stx'), 'utf8')
    expect(ticker).toContain('construction-ticker')
    expect(ticker).toContain('hidden lg:flex')

    const workshop = readFileSync(join(ROOT, 'resources/views/workshop.stx'), 'utf8')
    expect(workshop).toContain('highlightedMapId')
    expect(workshop).toContain('/workshop?map=')
    expect(workshop).toContain('/multiplayer?workshopMap=')
    expect(workshop).not.toContain('—')
  })
})
