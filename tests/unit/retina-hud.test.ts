import { describe, expect, test } from 'bun:test'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { controlLayout } from '../../resources/game/control-layout'
import { goodImage } from '../../resources/game/good-icons'
import { menuImage } from '../../resources/game/menus'

const ROOT = resolve(import.meta.dir, '../..')

describe('Retina Classic Settlers III HUD, Upscaled Art & Sidebar Usability', () => {
  test('all 52 original UI frames/menu icons and all 33 original goods plaques have xBR Retina HD counterparts in public/images/hud-hd', () => {
    const srcFiles = readdirSync(resolve(ROOT, 'public/assets/settlers-original/ui')).filter(f => f.endsWith('.png'))
    expect(srcFiles.length).toBeGreaterThanOrEqual(52)
    for (const file of srcFiles) {
      expect(existsSync(resolve(ROOT, 'public/images/hud-hd', file.replace(/\.png$/, '.webp')))).toBe(true)
    }
    const goodsFiles = readdirSync(resolve(ROOT, 'public/images/hud-hd/goods')).filter(f => f.endsWith('.webp'))
    expect(goodsFiles.length).toBeGreaterThanOrEqual(33)
    for (const good of ['hammer', 'shovel', 'axe', 'saw', 'pickaxe', 'scythe', 'fishingrod', 'sword', 'spear', 'bow', 'log', 'plank', 'stone', 'bread', 'wine', 'mead', 'honey', 'gems', 'keg', 'rice', 'sulfur', 'liquor']) {
      expect(existsSync(resolve(ROOT, 'public/images/hud-hd/goods', `${good}.webp`))).toBe(true)
      expect(goodImage(good)).toBe(`/images/hud-hd/goods/${good}.webp`)
    }
    expect(controlLayout(768).style).toContain('/images/hud-hd/panel-768.webp')
    expect(controlLayout(768).style).toContain('/images/hud-hd/minimap-768.webp')
    expect(menuImage('buildings', null, true)).toBe('/images/hud-hd/build-active.webp')
    expect(menuImage('buildings', 'food', true)).toBe('/images/hud-hd/build-food-active.webp')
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
    expect(css).toContain('.stock-tile .stock-icon-img { width:28px; height:28px; }')
    expect(css).not.toContain('.original-panel { position:absolute; left:0; top:calc(var(--mini-height) * var(--hud-unit)); width:calc(var(--panel-width) * var(--hud-unit)); height:calc(var(--panel-height) * var(--hud-unit)); background-image:var(--panel-image); background-size:100% 100%; image-rendering:pixelated;')
  })

  test('AdvisorBar History button uses inline SVG icon, HUD components render original goods images, and macOS desktop config uses Apple HIG Dock icon', () => {
    const advisor = readFileSync(resolve(ROOT, 'resources/components/game/AdvisorBar.stx'), 'utf8')
    expect(advisor).not.toContain('i-hugeicons-clock-01')
    expect(advisor).toContain('class="history-glyph"')

    const econ = readFileSync(resolve(ROOT, 'resources/components/game/SidebarEconomy.stx'), 'utf8')
    expect(econ).toContain('goodImage(item.key)')
    expect(econ).not.toContain('goodIcon(')

    const topBar = readFileSync(resolve(ROOT, 'resources/components/game/TopCommandBar.stx'), 'utf8')
    expect(topBar).toContain('goodImage(item.key)')
    expect(topBar).not.toContain('goodIcon(')

    const play = readFileSync(resolve(ROOT, 'resources/views/play.stx'), 'utf8')
    expect(play.split('\n').length).toBeLessThan(2950)
    expect(play).toContain('width="576" height="384"')
    expect(play).toContain('@wheel.stop')
    expect(play).toContain('class="hud-scroll-inner"')
    expect(play).toContain('open-places open-places-pill')

    const desktopBuild = readFileSync(resolve(ROOT, 'app/Desktop/build-views.ts'), 'utf8')
    expect(desktopBuild).toContain("'hud-hd'")

    expect(existsSync(resolve(ROOT, 'public/images/macos-app-icon.png'))).toBe(true)
    expect(existsSync(resolve(ROOT, 'public/images/start-screen-bg.webp'))).toBe(true)
    expect(existsSync(resolve(ROOT, 'public/images/hud-hd/slate-bg.jpg'))).toBe(true)
    expect(existsSync(resolve(ROOT, 'resources/views/menu.stx'))).toBe(true)
    const desktopCfg = readFileSync(resolve(ROOT, 'config/desktop.ts'), 'utf8')
    expect(desktopCfg).toContain('public/images/macos-app-icon.png')
    expect(desktopBuild).toContain('menu.stx')
    expect(desktopBuild).toContain('start-screen-bg.webp')
  })
})
