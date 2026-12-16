import { describe, expect, test } from 'bun:test'
import { join, resolve } from 'node:path'
import { auditPublishedRulesDigests, scanDirectoryForSecrets, scanTextForSecrets } from '../../scripts/security-audit'

describe('release artifact secret scanning and rules provenance verification (S3-106)', () => {
  test('detects synthetic leaked private keys, cloud tokens, and plaintext dotenv private keys', () => {
    const pemHeader = ['-----BEGIN', 'RSA PRIVATE KEY-----'].join(' ')
    const awsKey = ['AKIA', '1234567890ABCDEF'].join('')
    const ghToken = ['ghp_', 'a'.repeat(36)].join('')
    const stripeKey = ['sk_live_', 'b'.repeat(24)].join('')
    const dotenvKey = `DOTENV_PRIVATE_KEY_PRODUCTION=${'c'.repeat(64)}`

    expect(scanTextForSecrets(pemHeader).map(f => f.rule)).toEqual(['private-key-pem'])
    expect(scanTextForSecrets(`const k = "${awsKey}"`).map(f => f.rule)).toEqual(['aws-access-key'])
    expect(scanTextForSecrets(`token=${ghToken}`).map(f => f.rule)).toEqual(['github-token'])
    expect(scanTextForSecrets(`stripe=${stripeKey}`).map(f => f.rule)).toEqual(['stripe-live-secret'])
    expect(scanTextForSecrets(dotenvKey).map(f => f.rule)).toEqual(['dotenv-private-key-value'])
    expect(scanTextForSecrets('normal game configuration text')).toEqual([])
  })

  test('repository source trees contain zero leaked secrets and every published ruleset has a valid digest', () => {
    const root = resolve(import.meta.dir, '../..')
    for (const sub of ['app', 'resources', 'routes', 'config', 'scripts']) {
      const res = scanDirectoryForSecrets(join(root, sub))
      expect(res.filesScanned).toBeGreaterThan(0)
      expect(res.findings).toEqual([])
    }
    const rules = auditPublishedRulesDigests()
    expect(rules.valid).toBe(true)
    expect(rules.errors).toEqual([])
    expect(rules.count).toBeGreaterThanOrEqual(10)
  })
})
