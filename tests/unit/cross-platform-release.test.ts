import { describe, expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import desktopConfig from '../../config/desktop'
import mobileConfig from '../../config/mobile'

const root = resolve(import.meta.dir, '../..')

describe('Cross-platform 5-target game configuration and Pantry release pipeline', () => {
  test('configures macOS, iOS, Android, Windows, and Linux game targets cleanly', () => {
    // macOS native AppKit + RenderSurface target
    expect(desktopConfig.macos?.standalone).toBe(true)
    expect(desktopConfig.macos?.nativeScreens['/']).toBe('Game')
    expect(desktopConfig.macos?.urlSchemes).toContain('settlers3')

    // Windows & Linux desktop webview targets
    expect(desktopConfig.webview?.urlSchemes).toContain('settlers3')
    expect(desktopConfig.webview?.windows?.msi).toBe(true)
    expect(desktopConfig.webview?.windows?.zip).toBe(true)
    expect(desktopConfig.webview?.linux?.packageName).toBe('the-settlers-iii-remake')
    expect(desktopConfig.webview?.linux?.appImage).toBe(true)
    expect(desktopConfig.webview?.linux?.deb).toBe(true)
    expect(desktopConfig.webview?.linux?.rpm).toBe(true)
    expect(desktopConfig.webview?.linux?.categories).toContain('Game')

    // iOS & Android native targets
    expect(mobileConfig.ios?.renderer).toBe('native')
    expect(mobileConfig.android?.renderer).toBe('native')
    expect(mobileConfig.android?.tintColor).toBe('#d97706')
    expect(mobileConfig.android?.urlSchemes).toContain('settlers3')
    if (process.env.ANDROID_PUSH_ENABLED !== 'true') {
      expect(mobileConfig.android?.capabilities?.pushNotifications).toBe(false)
    }
  })

  test('release.yml builds all 5 platforms and attaches changelog via Pantry v0.11.240', () => {
    const workflow = readFileSync(join(root, '.github/workflows/release.yml'), 'utf8')
    expect(workflow).toContain('pantry-pm/pantry/packages/action@e9b3c9baf80a75c2650f0bb5dbf509158d874811')
    expect(workflow).toContain('needs: [meta, verify, macos, ios, android, windows, linux]')
    expect(workflow).toContain('name: release-macos')
    expect(workflow).toContain('name: release-ios')
    expect(workflow).toContain('name: release-android')
    expect(workflow).toContain('name: release-windows')
    expect(workflow).toContain('name: release-linux')
    expect(workflow).toContain("release-checksums: 'sha256'")
    expect(workflow).toContain('release-changelog: auto')
    expect(workflow).toContain("release-attach-changelog: 'both'")
    expect(workflow).toContain("release-updater-manifest: 'auto'")
  })
})
