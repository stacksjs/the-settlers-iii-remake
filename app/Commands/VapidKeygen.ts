import { Buffer } from 'node:buffer'
import { generateKeyPairSync } from 'node:crypto'
import { defineCommand } from '@stacksjs/cli'

export interface VapidKeyPair {
  publicKey: string
  privateKey: string
  subject: string
}

/**
 * Generates an RFC 8292 P-256 ECDSA Web Push VAPID keypair using Node's native WebCrypto/JWK
 * export (uncompressed 65-byte SEC1 public key and 32-byte raw private scalar, base64url encoded).
 */
export function generateVapidKeyPair(subject = 'mailto:hello@settlers-remake.app'): VapidKeyPair {
  const { publicKey, privateKey } = generateKeyPairSync('ec', { namedCurve: 'prime256v1' })
  const pubJwk = publicKey.export({ format: 'jwk' }) as { x?: string, y?: string }
  const privJwk = privateKey.export({ format: 'jwk' }) as { d?: string }
  if (!pubJwk.x || !pubJwk.y || !privJwk.d) {
    throw new Error('Failed to export P-256 JWK coordinates for VAPID keypair.')
  }
  const x = Buffer.from(pubJwk.x, 'base64url')
  const y = Buffer.from(pubJwk.y, 'base64url')
  const d = Buffer.from(privJwk.d, 'base64url')
  const uncompressedPub = Buffer.concat([Buffer.from([0x04]), x, y])
  return {
    publicKey: uncompressedPub.toString('base64url'),
    privateKey: d.toString('base64url'),
    subject,
  }
}

export default defineCommand({
  name: 'push:vapid',
  description: 'Generate RFC 8292 Web Push VAPID keys and print encrypted buddy env:set commands for production',
  options: {
    '--subject, -s <subject>': { description: 'VAPID contact URI (mailto:... or https://...)', default: 'mailto:hello@settlers-remake.app' },
  },
  handle(options) {
    const subject = typeof options.subject === 'string' && options.subject.trim()
      ? options.subject.trim()
      : 'mailto:hello@settlers-remake.app'
    const keys = generateVapidKeyPair(subject)
    console.log('\nGenerated RFC 8292 Web Push VAPID keypair (P-256):\n')
    console.log(`VAPID_PUBLIC_KEY=${keys.publicKey}`)
    console.log(`VAPID_PRIVATE_KEY=${keys.privateKey}`)
    console.log(`VAPID_SUBJECT=${keys.subject}`)
    console.log('\nEncrypt into .env.production with:\n')
    console.log(`  ./buddy env:set --production VAPID_PUBLIC_KEY=${keys.publicKey}`)
    console.log(`  ./buddy env:set --production VAPID_PRIVATE_KEY=${keys.privateKey}`)
    console.log(`  ./buddy env:set --production VAPID_SUBJECT=${keys.subject}\n`)
  },
})
