import { existsSync, statSync } from 'node:fs'
import { resolve } from 'node:path'
import process from 'node:process'
import { config } from '@stacksjs/config'
import { db } from '@stacksjs/database'

let tuned = false

function isSqliteDriver(): boolean {
  const driver = String(config.database?.default || process.env.DB_CONNECTION || 'sqlite').toLowerCase()
  return driver === 'sqlite' || driver === 'sqlite3' || driver === ''
}

/**
 * Applies production SQLite concurrency PRAGMAs once per process:
 * WAL journal mode, 5000ms busy_timeout, synchronous=NORMAL, memory temp_store.
 * Safe no-op on non-SQLite drivers (Postgres/MySQL).
 */
/** Synchronous boot-time SQLite WAL + busy_timeout tuning invoked by every store's first table check. */
export function ensureSqliteTunedSync(): boolean {
  if (tuned || !isSqliteDriver()) return tuned
  try {
    db.unsafe('PRAGMA journal_mode = WAL').execute()
    db.unsafe('PRAGMA busy_timeout = 5000').execute()
    db.unsafe('PRAGMA synchronous = NORMAL').execute()
    db.unsafe('PRAGMA temp_store = MEMORY').execute()
    db.unsafe('PRAGMA foreign_keys = ON').execute()
    tuned = true
    return true
  }
  catch {
    return false
  }
}

export async function ensureSqliteTuned(): Promise<boolean> {
  if (tuned || !isSqliteDriver()) return tuned
  try {
    await db.unsafe('PRAGMA journal_mode = WAL').execute()
    await db.unsafe('PRAGMA busy_timeout = 5000').execute()
    await db.unsafe('PRAGMA synchronous = NORMAL').execute()
    await db.unsafe('PRAGMA temp_store = MEMORY').execute()
    await db.unsafe('PRAGMA foreign_keys = ON').execute()
    tuned = true
    return true
  }
  catch {
    return false
  }
}

export interface SqliteHealthMetrics {
  driver: string
  journalMode: string
  busyTimeoutMs: number
  dbSizeBytes: number
  walSizeBytes: number
}

export async function readSqliteMetrics(): Promise<SqliteHealthMetrics> {
  const driver = String(config.database?.default || process.env.DB_CONNECTION || 'sqlite').toLowerCase()
  if (!isSqliteDriver()) {
    return { driver, journalMode: 'n/a', busyTimeoutMs: 0, dbSizeBytes: 0, walSizeBytes: 0 }
  }
  let journalMode = 'unknown'
  let busyTimeoutMs = 0
  try {
    const jm = await db.unsafe('PRAGMA journal_mode').execute() as unknown as Record<string, unknown>[]
    if (jm?.[0]) journalMode = String(Object.values(jm[0])[0] ?? 'unknown')
    const bt = await db.unsafe('PRAGMA busy_timeout').execute() as unknown as Record<string, unknown>[]
    if (bt?.[0]) busyTimeoutMs = Number(Object.values(bt[0])[0] ?? 0)
  }
  catch { /* ignore */ }

  let dbSizeBytes = 0
  let walSizeBytes = 0
  try {
    const dbPath = String(
      (config.database as { connections?: { sqlite?: { database?: string } } })?.connections?.sqlite?.database
      || process.env.DB_DATABASE
      || 'database/stacks.sqlite',
    )
    if (dbPath && dbPath !== ':memory:') {
      const abs = resolve(process.cwd(), dbPath)
      if (existsSync(abs)) dbSizeBytes = statSync(abs).size
      const wal = `${abs}-wal`
      if (existsSync(wal)) walSizeBytes = statSync(wal).size
    }
  }
  catch { /* ignore */ }

  return { driver, journalMode, busyTimeoutMs, dbSizeBytes, walSizeBytes }
}
