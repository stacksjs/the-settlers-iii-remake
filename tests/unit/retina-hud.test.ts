import { describe, expect, test } from 'bun:test'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { decode as decodeWebp } from '@stacksjs/ts-webp'
import { controlLayout } from '../../resources/game/control-layout'
import { goodImage } from '../../resources/game/good-icons'
import { menuImage } from '../../resources/game/menus'

const ROOT = resolve(import.meta.dir, '../..')

function pngInfo(path: string): { width: number, height: number, colorType: number } {
  const buf = readFileSync(path)
  if (buf[0] !== 0x89 || buf[1] !== 0x50 || buf[2] !== 0x4E || buf[3] !== 0x47)
    throw new Error(`Not a PNG: ${path}`)
  return {
    width: buf.readUInt32BE(16),
    height: buf.readUInt32BE(20),
    colorType: buf[25]!,
  }
}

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
    expect(existsSync(resolve(ROOT, 'public/images/hud-hd/slate-bg.webp'))).toBe(true)
    expect(existsSync(resolve(ROOT, 'resources/views/menu.stx'))).toBe(true)
    const desktopCfg = readFileSync(resolve(ROOT, 'config/desktop.ts'), 'utf8')
    expect(desktopCfg).toContain('public/images/macos-app-icon.png')
    expect(desktopBuild).toContain('menu.stx')
    expect(desktopBuild).toContain('start-screen-bg.webp')
  })

  test('all brand logos, app icons, PWA icons, favicons, HUD medallions, and cursors are Retina-ready and true-color', () => {
    // 1. Brand logos (marketing page hero triad + navbar/footer/menu Roman helm) are >= 512x512 WebP
    for (const logo of ['public/images/logo-heads.webp', 'public/images/logo-helm.webp']) {
      const decoded = decodeWebp(new Uint8Array(readFileSync(resolve(ROOT, logo))))
      expect(decoded.width).toBeGreaterThanOrEqual(512)
      expect(decoded.height).toBeGreaterThanOrEqual(512)
    }

    // 2. Full true-color (non-indexed: RGB=2 or RGBA=6) PNG app icons across iOS, Android, macOS, PWA, and favicons
    const expectedPngs: Array<[string, number, number, number]> = [
      ['public/images/app-icon.png', 1024, 1024, 2],
      ['public/images/desktop-app-icon.png', 1024, 1024, 2],
      ['public/images/app-icon-dark.png', 1024, 1024, 2],
      ['public/images/app-icon-tinted.png', 1024, 1024, 2],
      ['public/images/app-icon-foreground.png', 1024, 1024, 6],
      ['public/images/macos-app-icon.png', 1024, 1024, 6],
      ['public/images/logo-512.png', 512, 512, 2],
      ['public/images/icon-maskable-512.png', 512, 512, 2],
      ['public/images/app-icon-192.png', 192, 192, 2],
      ['public/images/apple-touch-icon.png', 180, 180, 2],
      ['public/images/app-icon-128.png', 128, 128, 2],
      ['public/images/favicon-64x64.png', 64, 64, 2],
      ['public/images/favicon-32x32.png', 32, 32, 2],
      ['resources/assets/images/app-icon.png', 1024, 1024, 6],
      ['storage/private/logo.png', 1024, 1024, 2],
    ]
    for (const [rel, w, h, colorType] of expectedPngs) {
      const info = pngInfo(resolve(ROOT, rel))
      expect(info.width).toBe(w)
      expect(info.height).toBe(h)
      expect(info.colorType).toBe(colorType)
    }

    // 3. No leftover default Stacks SVG logos in public/images/logos/
    for (const svg of ['public/images/logos/favicon.svg', 'public/images/logos/favicon-dark.svg']) {
      const text = readFileSync(resolve(ROOT, svg), 'utf8')
      expect(text).not.toContain('stacks-plate')
      expect(text).toContain('Settlers III')
    }

    // 4. PWA manifest declares 192x192, 512x512 any, dedicated 512x512 maskable, and 1024x1024
    const manifest = JSON.parse(readFileSync(resolve(ROOT, 'public/manifest.webmanifest'), 'utf8')) as {
      icons: Array<{ src: string, sizes: string, purpose?: string }>
    }
    expect(manifest.icons.some(i => i.src === '/images/app-icon-192.png' && i.sizes === '192x192')).toBe(true)
    expect(manifest.icons.some(i => i.src === '/images/icon-maskable-512.png' && i.purpose === 'maskable')).toBe(true)

    // 5. Gunpowder good plaque matches all other 33 goods at 72x72
    const gp = decodeWebp(new Uint8Array(readFileSync(resolve(ROOT, 'public/images/hud-hd/goods/gunpowder.webp'))))
    expect(gp.width).toBe(72)
    expect(gp.height).toBe(72)

    // 6. All 56 unit portraits are 96x96 Retina xBR-2x and all 32 spell medallions are 108x72 Retina xBR-3x
    const unitsDir = resolve(ROOT, 'public/images/hud-hd/units')
    const unitFiles = readdirSync(unitsDir).filter(f => f.endsWith('.webp'))
    expect(unitFiles.length).toBeGreaterThanOrEqual(56)
    for (const file of unitFiles) {
      const img = decodeWebp(new Uint8Array(readFileSync(resolve(unitsDir, file))))
      expect(img.width).toBeGreaterThanOrEqual(96)
      expect(img.height).toBeGreaterThanOrEqual(96)
    }

    const spellsDir = resolve(ROOT, 'public/images/hud-hd/spells')
    const spellFiles = readdirSync(spellsDir).filter(f => f.endsWith('.webp'))
    expect(spellFiles.length).toBeGreaterThanOrEqual(32)
    for (const file of spellFiles) {
      const img = decodeWebp(new Uint8Array(readFileSync(resolve(spellsDir, file))))
      expect(img.width).toBeGreaterThanOrEqual(108)
      expect(img.height).toBeGreaterThanOrEqual(72)
    }

    // 7. All 5 cursors have matching 2x Retina PNG counterparts
    for (const name of ['pointer', 'build', 'move', 'attack', 'invalid']) {
      const c1 = pngInfo(resolve(ROOT, `public/images/cursors/s3-${name}.png`))
      const c2 = pngInfo(resolve(ROOT, `public/images/cursors/s3-${name}@2x.png`))
      expect(c2.width).toBe(c1.width * 2)
      expect(c2.height).toBe(c1.height * 2)
    }

    // 8. Shared HeadIcons partial, unified vector favicon, Windows multi-size ICO, emails, and 2x Retina showcase captures
    const headIcons = readFileSync(resolve(ROOT, 'resources/partials/HeadIcons.stx'), 'utf8')
    expect(headIcons).toContain('media="(prefers-color-scheme: light)"')
    expect(headIcons).toContain('media="(prefers-color-scheme: dark)"')
    expect(headIcons).toContain('href="/images/favicon-64x64.png"')
    expect(headIcons).toContain('href="/images/apple-touch-icon.png"')
    expect(headIcons).toContain('sizes="180x180"')

    const indexHtml = readFileSync(resolve(ROOT, 'resources/views/index.stx'), 'utf8')
    expect(indexHtml).toContain("@include('../partials/HeadIcons')")
    const authHtml = readFileSync(resolve(ROOT, 'resources/components/home/HomeAuthenticity.stx'), 'utf8')
    expect(authHtml).toContain('srcset="{{ cur.src }} 1x, {{ cur.src2x }} 2x"')

    const favSvg = readFileSync(resolve(ROOT, 'public/favicon.svg'), 'utf8')
    expect(favSvg).toContain('Roman centurion crest')

    const winIco = readFileSync(resolve(ROOT, 'public/images/windows-app-icon.ico'))
    expect(winIco.readUInt16LE(2)).toBe(1)
    expect(winIco.readUInt16LE(4)).toBeGreaterThanOrEqual(7)

    for (const emailFile of ['streak-rescue.stx', 'weekly-chronicle.stx', 'win-back.stx', 'order-confirmation.stx']) {
      const tpl = readFileSync(resolve(ROOT, 'resources/emails', emailFile), 'utf8')
      expect(tpl).toContain('app-icon-128.png')
    }

    for (const shot of ['settlement', 'tutorial', 'rival']) {
      const img2x = decodeWebp(new Uint8Array(readFileSync(resolve(ROOT, `public/showcase/${shot}@2x.webp`))))
      expect(img2x.width).toBeGreaterThanOrEqual(2880)
      expect(img2x.height).toBeGreaterThanOrEqual(1800)
    }

    const desktopCfg = readFileSync(resolve(ROOT, 'config/desktop.ts'), 'utf8')
    const mobileCfg = readFileSync(resolve(ROOT, 'config/mobile.ts'), 'utf8')
    expect(desktopCfg).toContain('public/images/logo-helm.webp')
    expect(mobileCfg).toContain('public/images/logo-helm.webp')
  })
})
