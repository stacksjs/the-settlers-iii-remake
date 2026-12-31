import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { extname, join, resolve } from 'node:path'
import { gunzipSync, gzipSync } from 'node:zlib'
import process from 'node:process'

/**
 * Builds the self-contained view bundle embedded inside the installed desktop app.
 *
 * Strips the web auth page-gate from `play.stx` for the local loopback window
 * (which is already protected by the desktop agent's Host check and HttpOnly
 * session cookie), compiles `index` (= Play), `play`, `editor`, `credits`, and
 * `multiplayer` with stx, and copies runtime sprites, UI artwork, sounds, and
 * maps while excluding build-only verification manifests.
 */
const root = process.cwd()
const outDir = resolve(process.env.DESKTOP_VIEWS_OUT ?? join(root, 'storage/framework/desktop/webview/.build/views'))
// Stage as a direct child of `resources/` so relative imports (`../game/...`)
// inside `play.stx`, `editor.stx`, and `credits.stx` resolve identically.
const stagedPages = join(root, 'resources/.desktop-pages')
// Pass an empty public directory to stx so it skips copying marketing media and
// running image-variant generation over unused public/ assets.
const emptyPublic = join(root, 'storage/framework/desktop/webview/.build/empty-public')

const EXCLUDED_ASSETS = new Set(['manifest.json', 'provenance.json', 'ui-manifest.json'])
const EXCLUDED_STORY_IMAGES = new Set([
  '404-lost-island.webp',
  // Kingdom-only web chronicle & seasonal era plates (not rendered by offline desktop screens).
  'ashen-armada.webp',
  'era-golden-tide.webp',
  'era-jade-tempest.webp',
  'era-emerald-awakening.webp',
  'era-ashen-eclipse.webp',
  'infinite-wager-prologue.webp',
])
const DESKTOP_BANNERS = new Set(['cartography-desk.webp', 'replay-theater.webp', 'hall-of-fame.webp', 'credits-chronicle.webp', 'daily-challenge.webp', 'grand-codex.webp'])
const DESKTOP_COSMETICS = new Set(['imperial-crate.webp', 'streak-shield.webp'])
const COMPRESSIBLE_DESKTOP_EXTENSIONS = new Set(['.html', '.js', '.css', '.json', '.svg'])

/**
 * Compresses compressible text assets (> 4 KB) in-place to `.gz` and removes
 * the uncompressed counterpart so Craft's static server never serves stale
 * `.gz` files alongside newly written uncompressed files.
 */
function gzipDesktopTextAssets(rootDir: string): void {
  const walk = (dir: string): void => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const full = join(dir, entry.name)
      if (entry.isDirectory()) {
        walk(full)
        continue
      }
      if (!entry.isFile()) continue
      if (entry.name.endsWith('.gz')) continue
      const ext = extname(entry.name).toLowerCase()
      if (!COMPRESSIBLE_DESKTOP_EXTENSIONS.has(ext)) continue
      const raw = readFileSync(full)
      if (raw.byteLength <= 4096) {
        rmSync(`${full}.gz`, { force: true })
        continue
      }
      const gz = gzipSync(raw, { level: 9 })
      if (gz.byteLength + 128 < raw.byteLength) {
        writeFileSync(`${full}.gz`, gz)
        rmSync(full, { force: true })
      }
      else {
        rmSync(`${full}.gz`, { force: true })
      }
    }
  }
  walk(rootDir)
}

/** Verifies no duplicate `<file>` + `<file>.gz` pairs remain in the output bundle. */
function assertNoDuplicateGzipPairs(rootDir: string): void {
  const walk = (dir: string): void => {
    const names = new Set(readdirSync(dir))
    for (const name of names) {
      const full = join(dir, name)
      if (statSync(full).isDirectory()) {
        walk(full)
        continue
      }
      if (!name.endsWith('.gz') && names.has(`${name}.gz`)) {
        throw new Error(`Desktop view integrity error: duplicate compressed/uncompressed pair for ${full}`)
      }
    }
  }
  walk(rootDir)
}

/**
 * Losslessly/palette-optimizes copied desktop building icon PNGs in place
 * (original 256-color Settlers III art shrinks ~55-60% without touching
 * `public/assets/settlers-original/`). Falls back silently if ffmpeg is absent.
 */
function optimizeDesktopBuildingPngs(dir: string): void {
  if (!Bun.which('ffmpeg')) return
  const dirs = [dir, join(dir, 'amazon')]
  for (const d of dirs) {
    if (!existsSync(d)) continue
    for (const name of readdirSync(d)) {
      if (!name.endsWith('.png') || name.startsWith('sprites.')) continue
      const full = join(d, name)
      const tmp = `${full}.opt.png`
      const before = statSync(full).size
      const res = Bun.spawnSync(
        ['ffmpeg', '-y', '-v', 'error', '-i', full, '-filter_complex', '[0:v]split[a][b];[a]palettegen=reserve_transparent=1:stats_mode=single[p];[b][p]paletteuse=dither=none', '-compression_level', '9', tmp],
        { stdout: 'ignore', stderr: 'ignore' },
      )
      if (res.exitCode === 0 && existsSync(tmp)) {
        if (statSync(tmp).size < before) renameSync(tmp, full)
        else rmSync(tmp, { force: true })
      }
      else {
        rmSync(tmp, { force: true })
      }
    }
  }
}

/**
 * Downscales copied desktop WebP artwork in place to crisp display dimensions
 * without modifying source files under `public/images/`. Falls back silently
 * if cwebp is absent.
 */
function optimizeDesktopWebp(file: string, width: number, height: number, quality: number): void {
  if (!Bun.which('cwebp') || !existsSync(file) || !file.endsWith('.webp')) return
  const tmp = `${file}.opt.webp`
  const before = statSync(file).size
  const res = Bun.spawnSync(
    ['cwebp', '-quiet', '-resize', String(width), String(height), '-q', String(quality), '-m', '6', file, '-o', tmp],
    { stdout: 'ignore', stderr: 'ignore' },
  )
  if (res.exitCode === 0 && existsSync(tmp)) {
    if (statSync(tmp).size < before) renameSync(tmp, file)
    else rmSync(tmp, { force: true })
  }
  else {
    rmSync(tmp, { force: true })
  }
}

function optimizeDesktopIllustrations(specs: { dir: string, width: number, height: number, quality: number }[]): void {
  for (const { dir, width, height, quality } of specs) {
    if (!existsSync(dir)) continue
    for (const name of readdirSync(dir)) {
      if (!name.endsWith('.webp')) continue
      optimizeDesktopWebp(join(dir, name), width, height, quality)
    }
  }
}

function optimizeDesktopWebpInPlace(dir: string, quality: number): void {
  if (!Bun.which('cwebp') || !existsSync(dir)) return
  for (const name of readdirSync(dir)) {
    if (!name.endsWith('.webp')) continue
    const file = join(dir, name)
    const tmp = `${file}.opt.webp`
    const before = statSync(file).size
    const res = Bun.spawnSync(
      ['cwebp', '-quiet', '-q', String(quality), '-alpha_q', '95', '-m', '6', file, '-o', tmp],
      { stdout: 'ignore', stderr: 'ignore' },
    )
    if (res.exitCode === 0 && existsSync(tmp)) {
      if (statSync(tmp).size < before) renameSync(tmp, file)
      else rmSync(tmp, { force: true })
    }
    else {
      rmSync(tmp, { force: true })
    }
  }
}

/**
 * Re-encodes copied desktop herald speech MP3s in place at crisp 32 kbps mono
 * 22 kHz voice bitrate (saving ~500-700 KB in the .app without touching `public/`).
 */
function optimizeDesktopAudioMp3s(dir: string, bitrate: string): void {
  if (!Bun.which('ffmpeg') || !existsSync(dir)) return
  for (const name of readdirSync(dir)) {
    if (!name.endsWith('.mp3')) continue
    const full = join(dir, name)
    const tmp = `${full}.opt.mp3`
    const before = statSync(full).size
    const res = Bun.spawnSync(
      ['ffmpeg', '-y', '-v', 'error', '-i', full, '-ac', '1', '-ar', '22050', '-b:a', bitrate, tmp],
      { stdout: 'ignore', stderr: 'ignore' },
    )
    if (res.exitCode === 0 && existsSync(tmp)) {
      if (statSync(tmp).size < before) renameSync(tmp, full)
      else rmSync(tmp, { force: true })
    }
    else {
      rmSync(tmp, { force: true })
    }
  }
}

function stripServerAuthGate(source: string): string {
  return source.replace(/<script\s+server>[\s\S]*?<\/script>\s*/u, '')
}

rmSync(stagedPages, { recursive: true, force: true })
rmSync(emptyPublic, { recursive: true, force: true })
rmSync(outDir, { recursive: true, force: true })
mkdirSync(stagedPages, { recursive: true })
mkdirSync(emptyPublic, { recursive: true })
mkdirSync(outDir, { recursive: true })

try {
  const playSource = stripServerAuthGate(readFileSync(join(root, 'resources/views/play.stx'), 'utf8'))
  const menuSource = readFileSync(join(root, 'resources/views/menu.stx'), 'utf8')
  writeFileSync(join(stagedPages, 'index.stx'), menuSource)
  writeFileSync(join(stagedPages, 'menu.stx'), menuSource)
  writeFileSync(join(stagedPages, 'play.stx'), playSource)
  writeFileSync(join(stagedPages, 'editor.stx'), readFileSync(join(root, 'resources/views/editor.stx'), 'utf8'))
  writeFileSync(join(stagedPages, 'highscores.stx'), readFileSync(join(root, 'resources/views/highscores.stx'), 'utf8'))
  writeFileSync(join(stagedPages, 'replays.stx'), readFileSync(join(root, 'resources/views/replays.stx'), 'utf8'))
  writeFileSync(join(stagedPages, 'credits.stx'), readFileSync(join(root, 'resources/views/credits.stx'), 'utf8'))
  writeFileSync(join(stagedPages, 'multiplayer.stx'), readFileSync(join(root, 'resources/desktop/multiplayer.stx'), 'utf8'))

  const built = Bun.spawnSync(
    ['bunx', '--bun', '@stacksjs/stx', 'build', '--pages', 'resources/.desktop-pages', '--out', outDir, '--public', emptyPublic, '--no-sitemap'],
    { cwd: root, stdio: ['ignore', 'inherit', 'inherit'] },
  )
  if (built.exitCode !== 0) {
    throw new Error(`Desktop view build failed with exit code ${built.exitCode ?? 1}`)
  }

  // Copy runtime game assets (building icons, sounds.json, maps), skipping the
  // 23 MB of build-only manifests, unused legacy `ui/` PNGs (desktop uses Retina
  // `images/hud-hd/*.webp`), the 13 MB PNG atlas when lossless WebP is present,
  // legacy verbose `atlas-index.json` when `atlas-index.packed.json` is present,
  // and raw PCM `.wav`s when compact `public/audio/sfx/*.mp3` copies are present.
  const sourceWebpAtlasDir = join(root, 'public/images/atlas')
  const hasWebpAtlas = existsSync(sourceWebpAtlasDir)
  const hasPackedAtlasIndex = existsSync(join(sourceWebpAtlasDir, 'atlas-index.packed.json'))
  const sourceSfxAudio = join(root, 'public/audio/sfx')
  const hasCompressedSfx = existsSync(sourceSfxAudio)
  const sourceAssets = join(root, 'public/assets/settlers-original')
  const targetAssets = join(outDir, 'assets/settlers-original')
  if (existsSync(sourceAssets)) {
    mkdirSync(targetAssets, { recursive: true })
    cpSync(realpathSync(sourceAssets), targetAssets, {
      recursive: true,
      filter: (src) => {
        const normalized = src.replace(/\\/g, '/')
        const name = normalized.slice(normalized.lastIndexOf('/') + 1)
        if (EXCLUDED_ASSETS.has(name)) return false
        if (normalized.endsWith('/ui') || normalized.includes('/assets/settlers-original/ui/')) return false
        if (hasWebpAtlas && /^sprites\.[a-f0-9]{64}\.png$/u.test(name)) return false
        if (hasPackedAtlasIndex && name === 'atlas-index.json') return false
        if (hasCompressedSfx && name.endsWith('.wav')) return false
        return true
      },
    })
    optimizeDesktopBuildingPngs(targetAssets)
  }
  for (const name of ['favicon.ico', 'favicon.svg']) {
    const file = join(root, 'public', name)
    if (existsSync(file)) cpSync(file, join(outDir, name))
  }
  const targetImages = join(outDir, 'images')
  mkdirSync(targetImages, { recursive: true })
  for (const name of ['favicon-32x32.png', 'favicon-64x64.png', 'app-icon-128.png', 'apple-touch-icon.png', 'app-icon-192.png', 'logo-512.png', 'icon-maskable-512.png', 'logo-helm.webp', 'logo-heads.webp', 'start-screen-bg.webp']) {
    const file = join(root, 'public/images', name)
    if (existsSync(file)) cpSync(file, join(targetImages, name))
  }
  for (const dir of ['atlas', 'buildings', 'advisors', 'factions', 'story', 'hud-hd', 'cursors', 'cosmetics']) {
    const srcDir = join(root, 'public/images', dir)
    if (existsSync(srcDir)) {
      cpSync(srcDir, join(targetImages, dir), {
        recursive: true,
        filter: dir === 'story'
          ? (src) => {
              const normalized = src.replace(/\\/g, '/')
              return !EXCLUDED_STORY_IMAGES.has(normalized.slice(normalized.lastIndexOf('/') + 1))
            }
          : dir === 'cosmetics'
            ? (src) => {
                const normalized = src.replace(/\\/g, '/')
                return src === srcDir || DESKTOP_COSMETICS.has(normalized.slice(normalized.lastIndexOf('/') + 1))
              }
            : undefined,
      })
    }
  }
  const srcBanners = join(root, 'public/images/banners')
  if (existsSync(srcBanners)) {
    const dstBanners = join(targetImages, 'banners')
    mkdirSync(dstBanners, { recursive: true })
    for (const banner of DESKTOP_BANNERS) {
      const file = join(srcBanners, banner)
      if (existsSync(file)) cpSync(file, join(dstBanners, banner))
    }
  }
  optimizeDesktopWebp(join(targetImages, 'start-screen-bg.webp'), 1280, 720, 74)
  optimizeDesktopIllustrations([
    { dir: join(targetImages, 'story'), width: 768, height: 432, quality: 70 },
    { dir: join(targetImages, 'banners'), width: 768, height: 432, quality: 70 },
    { dir: join(targetImages, 'advisors'), width: 256, height: 256, quality: 76 },
    { dir: join(targetImages, 'factions'), width: 320, height: 320, quality: 76 },
    { dir: join(targetImages, 'cosmetics'), width: 128, height: 128, quality: 80 },
  ])
  optimizeDesktopWebpInPlace(join(targetImages, 'hud-hd'), 82)
  optimizeDesktopWebpInPlace(join(targetImages, 'hud-hd/goods'), 82)
  optimizeDesktopWebpInPlace(join(targetImages, 'hud-hd/units'), 82)
  optimizeDesktopWebpInPlace(join(targetImages, 'hud-hd/spells'), 84)
  optimizeDesktopWebpInPlace(join(targetImages, 'buildings/egyptian'), 84)
  optimizeDesktopWebpInPlace(join(targetImages, 'buildings/asian'), 84)
  optimizeDesktopWebpInPlace(join(targetImages, 'buildings/amazon'), 84)
  const sourceHeraldAudio = join(root, 'public/audio/herald')
  if (existsSync(sourceHeraldAudio)) {
    const targetHeraldAudio = join(outDir, 'audio/herald')
    mkdirSync(targetHeraldAudio, { recursive: true })
    cpSync(sourceHeraldAudio, targetHeraldAudio, {
      recursive: true,
      // Exclude web-marketing-only council scene from the offline desktop bundle (~108 KB saved).
      filter: (src) => !src.replace(/\\/g, '/').includes('scene.trial-of-the-gods.'),
    })
    optimizeDesktopAudioMp3s(targetHeraldAudio, '32k')
  }
  if (hasCompressedSfx) {
    const targetSfxAudio = join(outDir, 'audio/sfx')
    mkdirSync(targetSfxAudio, { recursive: true })
    cpSync(sourceSfxAudio, targetSfxAudio, { recursive: true })
    // 1998 Siedler3_00.dat SFX are mono 22 kHz PCM; 32 kbps mono MP3 saves ~850 KB in the desktop .app cleanly.
    optimizeDesktopAudioMp3s(targetSfxAudio, '32k')
  }
  const sourceMusicAudio = join(root, 'public/audio/music')
  if (existsSync(sourceMusicAudio)) {
    const targetMusicAudio = join(outDir, 'audio/music')
    mkdirSync(targetMusicAudio, { recursive: true })
    // Ship one authentic 1998 orchestral theme per civilization + title theme offline in the desktop .app
    // (~2.8 MB total at 32k), while the web app streams all 13 full CD-Audio tracks on demand.
    for (const track of ['roman-1.mp3', 'egyptian-1.mp3', 'asian-1.mp3', 'amazon-1.mp3', 'title-1.mp3']) {
      const file = join(sourceMusicAudio, track)
      if (existsSync(file)) cpSync(file, join(targetMusicAudio, track))
    }
    optimizeDesktopAudioMp3s(targetMusicAudio, '32k')
  }
  const sourceBriefings = join(root, 'public/audio/briefings')
  if (existsSync(sourceBriefings)) {
    const targetBriefings = join(outDir, 'audio/briefings')
    mkdirSync(targetBriefings, { recursive: true })
    for (const slot of ['base-roman-01', 'base-egyptian-01', 'base-asian-01', 'amazons-01', 'three-gods-01']) {
      const file = join(sourceBriefings, `${slot}.mp3`)
      if (existsSync(file)) cpSync(file, join(targetBriefings, `${slot}.mp3`))
    }
    optimizeDesktopAudioMp3s(targetBriefings, '28k')
  }
  // Ship compact starter set of authentic 1998 campaign openers + classic skirmish maps offline in desktop .app (~1.5 MB)
  const sourceCampaignMaps = join(root, 'public/maps/campaign')
  if (existsSync(sourceCampaignMaps)) {
    const targetCampaignMaps = join(outDir, 'maps/campaign')
    mkdirSync(targetCampaignMaps, { recursive: true })
    for (const slot of ['tutorial', 'base-roman-01', 'base-egyptian-01', 'base-asian-01', 'amazons-01', 'three-gods-01']) {
      const file = join(sourceCampaignMaps, `${slot}.map.gz`)
      if (existsSync(file)) cpSync(file, join(targetCampaignMaps, `${slot}.map.gz`))
    }
  }
  const sourceData = join(root, 'public/data')
  if (existsSync(sourceData)) {
    const targetData = join(outDir, 'data')
    mkdirSync(targetData, { recursive: true })
    cpSync(sourceData, targetData, { recursive: true })
  }
  const sourceClassicMaps = join(root, 'public/maps/classic')
  if (existsSync(sourceClassicMaps)) {
    const targetClassicMaps = join(outDir, 'maps/classic')
    mkdirSync(targetClassicMaps, { recursive: true })
    for (const slug of ['quick-256', 'lakes-384', 'beginner-1']) {
      const file = join(sourceClassicMaps, `${slug}.map.gz`)
      if (existsSync(file)) cpSync(file, join(targetClassicMaps, `${slug}.map.gz`))
    }
  }
  for (const generated of ['sitemap.xml', 'robots.txt', '_stx/images', 'assets/images']) {
    rmSync(join(outDir, generated), { recursive: true, force: true })
  }
  // Verify every /_stx/* asset referenced by built desktop HTML exists and prune any orphaned stale _stx chunks.
  const stxDir = join(outDir, '_stx')
  if (existsSync(stxDir)) {
    const referenced = new Set<string>()
    for (const entry of readdirSync(outDir)) {
      if (!entry.endsWith('.html') && !entry.endsWith('.html.gz')) continue
      const full = join(outDir, entry)
      const html = entry.endsWith('.gz') ? gunzipSync(readFileSync(full)).toString('utf8') : readFileSync(full, 'utf8')
      for (const match of html.matchAll(/\/_stx\/([A-Za-z0-9._-]+)/gu)) {
        referenced.add(match[1]!)
      }
    }
    for (const file of referenced) {
      if (!existsSync(join(stxDir, file)) && !existsSync(join(stxDir, `${file}.gz`))) {
        throw new Error(`Desktop view integrity error: missing referenced /_stx/${file}`)
      }
    }
    for (const existing of readdirSync(stxDir)) {
      const base = existing.endsWith('.gz') ? existing.slice(0, -3) : existing
      if (!referenced.has(existing) && !referenced.has(base)) {
        rmSync(join(stxDir, existing), { recursive: true, force: true })
      }
    }
  }
  const normalizedOut = outDir.replace(/\\/g, '/')
  const shouldGzip = process.env.DESKTOP_VIEWS_GZIP === '1' || normalizedOut.endsWith('.app/Contents/Resources/views')
  if (shouldGzip) gzipDesktopTextAssets(outDir)
  assertNoDuplicateGzipPairs(outDir)
}
finally {
  rmSync(stagedPages, { recursive: true, force: true })
  rmSync(emptyPublic, { recursive: true, force: true })
}
