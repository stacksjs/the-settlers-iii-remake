import { describe, expect, test } from 'bun:test'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { controlLayout } from '../../resources/game/control-layout'
import { menuImage } from '../../resources/game/menus'

const ROOT = resolve(import.meta.dir, '../..')

describe('Retina Classic Settlers III HUD, Upscaled Art & Sidebar Usability', () => {
  test('all 52 original UI frames and menu icons have xBR Retina HD counterparts in public/images/hud-hd', () => {
    const srcFiles = readdirSync(resolve(ROOT, 'public/assets/settlers-original/ui')).filter(f => f.endsWith('.png'))
    expect(srcFiles.length).toBeGreaterThanOrEqual(52)
    for (const file of srcFiles) {
      expect(existsSync(resolve(ROOT, 'public/images/hud-hd', file))).toBe(true)
    }
    expect(controlLayout(768).style).toContain('/images/hud-hd/panel-768.png')
    expect(controlLayout(768).style).toContain('/images/hud-hd/minimap-768.png')
    expect(menuImage('buildings', null, true)).toBe('/images/hud-hd/build-active.png')
    expect(menuImage('buildings', 'food', true)).toBe('/images/hud-hd/build-food-active.png')
  })

  test('PlayShellStyles disables accidental text selection, fixes WebKit sidebar scrolling, uses Retina smooth rendering, and slims top chrome', () => {
    const css = readFileSync(resolve(ROOT, 'resources/components/game/PlayShellStyles.stx'), 'utf8')
    expect(css).toContain('user-select:none')
    expect(css).toContain('-webkit-user-select:none')
    expect(css).toContain('-webkit-user-drag:none')
    expect(css).toContain('grid-template-rows:40px 34px minmax(0,1fr)')
    expect(css).toContain('calc((100dvh - 74px) / var(--hud-profile))')
    expect(css).toContain('.hud-scroll-inner { container-type:inline-size;')
    expect(css).toContain('-webkit-overflow-scrolling:touch')
    expect(css).toContain('.inventory-list { display:grid; grid-template-columns:repeat(3,minmax(0,1fr))')
    expect(css).not.toContain('.original-panel { position:absolute; left:0; top:calc(var(--mini-height) * var(--hud-unit)); width:calc(var(--panel-width) * var(--hud-unit)); height:calc(var(--panel-height) * var(--hud-unit)); background-image:var(--panel-image); background-size:100% 100%; image-rendering:pixelated;')
  })

  test('AdvisorBar History button uses inline SVG icon (no broken i-hugeicons-clock-01), play.stx isolates sidebar wheel events & Retina minimap, and Desktop app bundles hud-hd', () => {
    const advisor = readFileSync(resolve(ROOT, 'resources/components/game/AdvisorBar.stx'), 'utf8')
    expect(advisor).not.toContain('i-hugeicons-clock-01')
    expect(advisor).toContain('class="history-glyph"')

    const play = readFileSync(resolve(ROOT, 'resources/views/play.stx'), 'utf8')
    expect(play.split('\n').length).toBeLessThan(2950)
    expect(play).toContain('width="576" height="384"')
    expect(play).toContain('@wheel.stop')
    expect(play).toContain('class="hud-scroll-inner"')
    expect(play).toContain('open-places open-places-pill')

    const desktopBuild = readFileSync(resolve(ROOT, 'app/Desktop/build-views.ts'), 'utf8')
    expect(desktopBuild).toContain("'hud-hd'")
  })
})
