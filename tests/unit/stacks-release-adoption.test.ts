import type { AndroidPlayDeliveryReceipt } from '@stacksjs/buddy/android-play-delivery'
import type { IosAppStoreDeliveryReceipt } from '@stacksjs/buddy/ios-appstore-delivery'
import { describe, expect, test } from 'bun:test'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import {
  adaptAndroidDeliveryReceipt,
  adaptDesktopDeliveryReceipt,
  adaptIosDeliveryReceipt,
  executeDesktopDistribution,
  orchestrateUnifiedRelease,
  readUnifiedReleaseReceipt,
  verifyDesktopDistributionReceipt,
  verifyUnifiedReleaseReceipt,
} from '@stacksjs/buddy'
import {
  androidReleaseArtifacts,
  computeAndroidDeliveryReceiptHash,
  PLAY_RELEASE_NOTES_MAX_CHARS,
  verifyAndroidDeliveryReceipt,
} from '@stacksjs/buddy/android-play-delivery'
import { inspectProvisioningProfilePlist } from '@stacksjs/buddy/apple-provisioning'
import {
  computeIosDeliveryReceiptHash,
  verifyIosDeliveryReceipt,
} from '@stacksjs/buddy/ios-appstore-delivery'
import { desktopSupportMatrix } from '@stacksjs/desktop-build'
import desktopConfig from '../../config/desktop'
import mobileConfig from '../../config/mobile'
import pkg from '../../package.json'

const root = resolve(import.meta.dir, '../..')
const sampleCommit = '0123456789abcdef0123456789abcdef01234567'

function semverGte(actual: string, minimum: string): boolean {
  const a = actual.split('.').map(Number)
  const b = minimum.split('.').map(Number)
  for (let i = 0; i < 3; i++) {
    if ((a[i] ?? 0) !== (b[i] ?? 0)) return (a[i] ?? 0) > (b[i] ?? 0)
  }
  return true
}

describe('Stacks release, signing, and packaging adoption', () => {
  test('installs aligned published Stacks packages (>= 0.76.27) across manifests and node_modules', () => {
    const expected = pkg.dependencies.stacks
    expect(semverGte(expected, '0.76.27')).toBe(true)
    expect(pkg.dependencies['@stacksjs/actions']).toBe(expected)
    expect(pkg.dependencies['@stacksjs/env']).toBe(expected)

    const buddyPkg = JSON.parse(readFileSync(join(root, 'node_modules/@stacksjs/buddy/package.json'), 'utf8')) as { version: string }
    const actionsPkg = JSON.parse(readFileSync(join(root, 'node_modules/@stacksjs/actions/package.json'), 'utf8')) as { version: string }
    const desktopPkg = JSON.parse(readFileSync(join(root, 'node_modules/@stacksjs/desktop-build/package.json'), 'utf8')) as { version: string }

    expect(buddyPkg.version).toBe(expected)
    expect(actionsPkg.version).toBe(expected)
    expect(desktopPkg.version).toBe(expected)
  })

  test('adopts native packaging, desktop matrix, Apple/iOS/Android receipts, and unified orchestration', async () => {
    // S3-020 (#2957) + S3-101 (#2059): native config + desktop matrix + desktop receipt
    expect(desktopConfig.macos?.standalone).toBe(true)
    expect(desktopConfig.macos?.bundleId).toBe('org.stacksjs.the-settlers-iii-remake')
    expect(mobileConfig.ios?.renderer).toBe('native')
    expect(mobileConfig.android?.renderer).toBe('native')
    expect(Object.keys(desktopConfig.macos?.nativeScreens ?? {})).toContain('/')
    expect(desktopSupportMatrix.some(row => row.platform === 'darwin' && row.architecture === 'arm64')).toBe(true)

    const desktopReceipt = await executeDesktopDistribution({
      mode: 'plan',
      app: {
        name: desktopConfig.macos?.appName ?? 'The Settlers III Remake',
        bundleId: desktopConfig.macos?.bundleId ?? 'org.stacksjs.the-settlers-iii-remake',
        version: pkg.version,
        buildNumber: desktopConfig.macos?.buildNumber ?? '1',
        teamId: desktopConfig.macos?.teamId ?? '3JJRNQW6B7',
      },
      source: {
        commitSha: sampleCommit,
        tag: `v${pkg.version}`,
        branch: 'main',
      },
    })
    expect(desktopReceipt.status).toBe('planned')
    expect(verifyDesktopDistributionReceipt(desktopReceipt).valid).toBe(true)

    // S3-098 (#2960): Apple provisioning profile inspection
    const bundleId = mobileConfig.ios?.bundleId ?? 'org.stacksjs.the-settlers-iii-remake'
    const teamId = mobileConfig.ios?.teamId ?? '3JJRNQW6B7'
    const plist = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>UUID</key><string>11111111-2222-3333-4444-555555555555</string>
  <key>Name</key><string>Settlers App Store</string>
  <key>ExpirationDate</key><date>2028-01-01T00:00:00Z</date>
  <key>TeamIdentifier</key><array><string>${teamId}</string></array>
  <key>Entitlements</key><dict>
    <key>application-identifier</key><string>${teamId}.${bundleId}</string>
  </dict>
</dict></plist>`

    const inspection = inspectProvisioningProfilePlist(plist, { bundleId, teamId }, { now: Date.parse('2026-12-28T00:00:00Z') })
    expect(inspection.valid).toBe(true)
    expect(inspection.applicationIdentifier).toBe(`${teamId}.${bundleId}`)
    expect(inspection.teamIds).toContain(teamId)
    expect(inspection.errors).toEqual([])

    // S3-099 (#2961): iOS App Store delivery receipt contract
    const iosBody: Omit<IosAppStoreDeliveryReceipt, 'receiptSha256'> = {
      schemaVersion: '1.0.0',
      generatedAt: '2026-12-28T00:00:00.000Z',
      mode: 'plan',
      status: 'planned',
      source: { commitSha: sampleCommit, tag: `v${pkg.version}`, branch: 'main' },
      packages: [{ name: pkg.name, version: pkg.version }],
      tests: null,
      app: {
        bundleId,
        appId: null,
        teamId,
        version: pkg.version,
        buildNumber: Number(mobileConfig.ios?.buildNumber ?? '1'),
      },
      signing: { archiveValidation: null, ipaValidation: null },
      upload: { status: 'planned', ipaSha256: null, ipaBytes: null, uploadedAt: null, attemptCount: 0 },
      processing: null,
      appStoreVersion: null,
      errors: [],
      warnings: [],
    }
    const iosReceipt: IosAppStoreDeliveryReceipt = {
      ...iosBody,
      receiptSha256: computeIosDeliveryReceiptHash(iosBody),
    }
    expect(verifyIosDeliveryReceipt(iosReceipt)).toBe(true)

    // S3-100 (#2962): Android AAB artifact naming + Google Play delivery receipt contract
    const packageName = mobileConfig.android?.packageName ?? 'org.stacksjs.the_settlers_iii_remake'
    const versionCode = mobileConfig.android?.versionCode ?? 1
    expect(PLAY_RELEASE_NOTES_MAX_CHARS).toBe(500)

    const releaseTag = `v${pkg.version}-build.${versionCode}`
    const artifacts = androidReleaseArtifacts(join(root, 'storage/framework/mobile/android'), releaseTag)
    expect(artifacts.aab).toContain(releaseTag)
    expect(artifacts.receipt).toContain(releaseTag)

    const androidBody: Omit<AndroidPlayDeliveryReceipt, 'receiptSha256'> = {
      schemaVersion: '1.0.0',
      generatedAt: '2026-12-28T00:00:00.000Z',
      mode: 'plan',
      status: 'planned',
      source: { commitSha: sampleCommit, tag: `v${pkg.version}`, branch: 'main' },
      packages: [{ name: pkg.name, version: pkg.version }],
      tests: null,
      app: {
        packageName,
        versionName: pkg.version,
        versionCode,
        track: 'internal',
        releaseStatus: 'completed',
      },
      signing: { aabValidation: null, mappingPath: null, mappingSha256: null },
      upload: { status: 'planned', aabSha256: null, aabBytes: null, uploadedVersionCode: null, attemptCount: 0 },
      trackEdit: {
        editId: null,
        validated: false,
        committed: false,
        trackAction: 'would-update',
        currentTrackVersionCodes: [],
        nextSuggestedVersionCode: versionCode,
        changesNotSentForReview: false,
      },
      bootstrapDiagnostics: [],
      errors: [],
      warnings: [],
    }
    const androidReceipt: AndroidPlayDeliveryReceipt = {
      ...androidBody,
      receiptSha256: computeAndroidDeliveryReceiptHash(androidBody),
    }
    expect(verifyAndroidDeliveryReceipt(androidReceipt)).toBe(true)

    // S3-103 (#2963): Unified multi-platform release orchestration + receipt verification
    const dir = mkdtempSync(join(tmpdir(), 'settlers-unified-release-'))
    const receiptPath = join(dir, 'unified-release-receipt.json')
    try {
      const unified = await orchestrateUnifiedRelease({
        mode: 'plan',
        version: pkg.version,
        tag: `v${pkg.version}`,
        source: { commit: sampleCommit, branch: 'main', dirty: false },
        packages: [{ name: pkg.name, version: pkg.version }],
        platforms: ['web', 'desktop', 'ios', 'android'],
        runners: {
          web: async () => ({ outcome: 'planned', artifacts: [], store: { store: 'web', state: 'planned', detail: 'Web build planned' } }),
          desktop: async (ctx) => {
            const adapted = adaptDesktopDeliveryReceipt(desktopReceipt, ctx.identity)
            return { outcome: adapted.outcome === 'reused' ? 'succeeded' : adapted.outcome, artifacts: adapted.artifacts, store: adapted.store }
          },
          ios: async (ctx) => {
            const adapted = adaptIosDeliveryReceipt(iosReceipt, ctx.identity)
            return { outcome: adapted.outcome === 'reused' ? 'succeeded' : adapted.outcome, artifacts: adapted.artifacts, store: adapted.store }
          },
          android: async (ctx) => {
            const adapted = adaptAndroidDeliveryReceipt(androidReceipt, ctx.identity)
            return { outcome: adapted.outcome === 'reused' ? 'succeeded' : adapted.outcome, artifacts: adapted.artifacts, store: adapted.store }
          },
        },
        receiptPath,
      })

      expect(unified.status).toBe('planned')
      expect(unified.platforms.map(p => p.platform)).toEqual(['web', 'desktop', 'ios', 'android'])

      const loaded = readUnifiedReleaseReceipt(receiptPath)
      expect(loaded).not.toBeNull()
      const verification = verifyUnifiedReleaseReceipt(loaded!, {
        expectedCommit: sampleCommit,
        expectedVersion: pkg.version,
      })
      expect(verification.valid).toBe(true)
      expect(verification.checkedPlatforms).toBe(4)
    }
    finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })
})
