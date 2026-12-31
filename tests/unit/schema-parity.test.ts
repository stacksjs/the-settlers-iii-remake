import { describe, expect, it } from 'bun:test'
import { readdirSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'

function collectFiles(dir: string, ext: string): string[] {
  const out: string[] = []
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name)
    if (entry.isDirectory()) out.push(...collectFiles(full, ext))
    else if (entry.name.endsWith(ext)) out.push(full)
  }
  return out
}

describe('declarative SQL migration schema parity (Q16)', () => {
  it('every CREATE TABLE in app/ stores and jobs has a matching declarative SQL migration', () => {
    const appFiles = collectFiles(resolve('app'), '.ts')
    const storeTables = new Set<string>()
    const createRe = /CREATE\s+TABLE\s+IF\s+NOT\s+EXISTS\s+"([a-z0-9_]+)"/gi

    for (const file of appFiles) {
      const text = readFileSync(file, 'utf8')
      let m: RegExpExecArray | null
      while ((m = createRe.exec(text)) !== null) {
        if (m[1]) storeTables.add(m[1])
      }
    }

    const migrationFiles = collectFiles(resolve('database/migrations'), '.sql')
    const migrationTables = new Set<string>()
    const migRe = /CREATE\s+TABLE(?:\s+IF\s+NOT\s+EXISTS)?\s+"?([a-z0-9_]+)"?/gi
    for (const file of migrationFiles) {
      const text = readFileSync(file, 'utf8')
      let m: RegExpExecArray | null
      while ((m = migRe.exec(text)) !== null) {
        if (m[1]) migrationTables.add(m[1])
      }
    }

    const frameworkTables = new Set(['notifications'])
    const missing = [...storeTables].filter(t => !migrationTables.has(t) && !frameworkTables.has(t)).sort()
    expect(missing).toEqual([])
  })
})
