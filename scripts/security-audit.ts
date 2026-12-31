import { readdirSync, readFileSync, statSync } from 'node:fs'
import { extname, join, resolve } from 'node:path'
import { PUBLISHED_RULES, rulesIdentity, validateRules } from '@stacksjs/ts-game-engine/simulation'

export interface SecretFinding {
  file: string
  rule: string
  line: number
}

const TEXT_EXTENSIONS = new Set(['.ts', '.tsx', '.js', '.mjs', '.cjs', '.json', '.stx', '.md', '.yml', '.yaml', '.toml', '.env', '.txt', '.html', '.css', '.sh'])
const IGNORED_DIRS = new Set(['node_modules', '.git', 'storage', 'dist', 'build', '.cache'])

const SECRET_RULES: readonly { name: string, pattern: RegExp }[] = [
  { name: 'private-key-pem', pattern: /-----BEGIN (?:RSA |EC |OPENSSH |DSA )?PRIVATE KEY-----/ },
  { name: 'aws-access-key', pattern: /\bAKIA[0-9A-Z]{16}\b/ },
  { name: 'github-token', pattern: /\b(?:ghp_[A-Za-z0-9]{36}|github_pat_[A-Za-z0-9_]{22,})\b/ },
  { name: 'stripe-live-secret', pattern: /\bsk_live_[A-Za-z0-9]{20,}\b/ },
  { name: 'slack-token', pattern: /\bxox[baprs]-[A-Za-z0-9-]{10,}\b/ },
  { name: 'dotenv-private-key-value', pattern: /^\s*DOTENV_PRIVATE_KEY(?:_[A-Z]+)?\s*=\s*["']?[0-9a-f]{32,}/ },
]

/** Scans text line-by-line for leaked credentials or private keys. */
export function scanTextForSecrets(text: string, file = '<memory>'): SecretFinding[] {
  const findings: SecretFinding[] = []
  const lines = text.split(/\r?\n/)
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!
    for (const rule of SECRET_RULES) {
      if (rule.pattern.test(line)) {
        findings.push({ file, rule: rule.name, line: i + 1 })
      }
    }
  }
  return findings
}

/** Recursively scans a directory for leaked secrets in text/config/bundle files. */
export function scanDirectoryForSecrets(rootDir: string, options: { maxFileBytes?: number } = {}): { filesScanned: number, findings: SecretFinding[] } {
  const maxBytes = options.maxFileBytes ?? 2_000_000
  let filesScanned = 0
  const findings: SecretFinding[] = []

  const walk = (dir: string): void => {
    let entries: string[]
    try { entries = readdirSync(dir) }
    catch { return }
    for (const name of entries) {
      if (IGNORED_DIRS.has(name)) continue
      const full = join(dir, name)
      let st
      try { st = statSync(full) }
      catch { continue }
      if (st.isDirectory()) {
        walk(full)
        continue
      }
      if (!st.isFile() || st.size > maxBytes) continue
      const ext = extname(name).toLowerCase()
      if (!TEXT_EXTENSIONS.has(ext) && !name.startsWith('.env')) continue
      filesScanned++
      const text = readFileSync(full, 'utf8')
      findings.push(...scanTextForSecrets(text, full))
    }
  }

  walk(rootDir)
  return { filesScanned, findings }
}

/** Validates every published ruleset and verifies unique deterministic SHA-256 digests. */
export function auditPublishedRulesDigests(): { valid: boolean, count: number, errors: string[] } {
  const errors: string[] = []
  const seen = new Set<string>()
  for (const profile of PUBLISHED_RULES) {
    try {
      validateRules(profile)
      const id = rulesIdentity(profile)
      const key = `${id.id}@${id.version}`
      if (seen.has(key)) errors.push(`Duplicate rules version: ${key}`)
      seen.add(key)
      if (!/^[a-f0-9]{64}$/.test(id.digest)) errors.push(`Invalid digest for ${key}`)
    }
    catch (err) {
      errors.push(`Invalid profile ${profile.id}@${profile.version}: ${err instanceof Error ? err.message : String(err)}`)
    }
  }
  return { valid: errors.length === 0, count: PUBLISHED_RULES.length, errors }
}

if (import.meta.main) {
  const repoRoot = resolve(import.meta.dir, '..')
  const targets = ['app', 'resources', 'routes', 'config', 'scripts']
  let totalFiles = 0
  const allFindings: SecretFinding[] = []
  for (const sub of targets) {
    const res = scanDirectoryForSecrets(join(repoRoot, sub))
    totalFiles += res.filesScanned
    allFindings.push(...res.findings)
  }
  const rulesAudit = auditPublishedRulesDigests()
  if (allFindings.length > 0 || !rulesAudit.valid) {
    for (const f of allFindings) console.error(`[SECRET] ${f.rule} in ${f.file}:${f.line}`)
    for (const e of rulesAudit.errors) console.error(`[RULES] ${e}`)
    process.exit(1)
  }
  console.log(`Security audit passed: scanned ${totalFiles} files (0 secret findings) and verified ${rulesAudit.count} published rule profiles.`)
}
