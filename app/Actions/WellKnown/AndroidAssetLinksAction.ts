import process from 'node:process'
import { Action } from '@stacksjs/actions'

const SHA256_FINGERPRINT_RE = /^(?:[0-9A-F]{2}:){31}[0-9A-F]{2}$/

export function buildAndroidAssetLinks(env: Record<string, string | undefined> = process.env): {
  configured: boolean
  packageName: string
  fingerprints: string[]
  statements: Array<{
    relation: string[]
    target: {
      namespace: 'android_app'
      package_name: string
      sha256_cert_fingerprints: string[]
    }
  }>
} {
  const packageName = String(env.ANDROID_PACKAGE_NAME || 'org.stacksjs.the_settlers_iii_remake').trim() || 'org.stacksjs.the_settlers_iii_remake'
  const raw = String(env.ANDROID_APP_LINK_SHA256 || '').trim()
  const fingerprints = Array.from(new Set(
    raw
      .split(/[\s,;]+/)
      .map(fp => fp.trim().toUpperCase())
      .filter(fp => SHA256_FINGERPRINT_RE.test(fp)),
  ))

  if (fingerprints.length === 0) {
    return { configured: false, packageName, fingerprints: [], statements: [] }
  }

  return {
    configured: true,
    packageName,
    fingerprints,
    statements: [
      {
        relation: ['delegate_permission/common.handle_all_urls'],
        target: {
          namespace: 'android_app',
          package_name: packageName,
          sha256_cert_fingerprints: fingerprints,
        },
      },
    ],
  }
}

export function androidAssetLinksResponse(env: Record<string, string | undefined> = process.env): Response {
  const result = buildAndroidAssetLinks(env)
  return new Response(`${JSON.stringify(result.statements, null, 2)}\n`, {
    status: 200,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'public, max-age=300',
      'X-Android-App-Links': result.configured ? 'configured' : 'unconfigured',
    },
  })
}

export default new Action({
  name: 'Android Digital Asset Links',
  description: 'Serves /.well-known/assetlinks.json for Android App Links driven by ANDROID_APP_LINK_SHA256',
  method: 'GET',
  handle() {
    return androidAssetLinksResponse()
  },
})
