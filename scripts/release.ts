#!/usr/bin/env bun
/**
 * Release wrapper for The Settlers III Remake.
 *
 * Runs the game's release verification gates (security audit, original asset
 * provenance, full TypeScript + STX typecheck, and GitHub release publication
 * checks) and then delegates the entire release lifecycle — version bump,
 * CHANGELOG.md generation, conventional release commit, tag creation, atomic
 * push, and GitHub release — directly to Stacks (`./buddy release`).
 *
 * Usage:
 *   bun run release                    # Interactive bump via Stacks
 *   bun run release:patch              # Preflight + ./buddy release --bump patch
 *   bun run release:minor              # Preflight + ./buddy release --bump minor
 *   bun run release:major              # Preflight + ./buddy release --bump major
 *   bun run release:calendar           # Preflight + ./buddy release --bump calendar
 *   bun run release:dry-run --bump patch
 *   bun run release:preflight          # Run game preflight gates only
 */
import process from 'node:process'

export interface ReleaseCommandStep {
  label: string
  command: string[]
}

export interface ParsedReleaseArgs {
  dryRun: boolean
  preflightOnly: boolean
  skipChecks: boolean
  githubRelease: boolean
  help: boolean
  buddyArgs: string[]
}

export const RELEASE_PREFLIGHT_STEPS: readonly ReleaseCommandStep[] = [
  { label: 'Security & rules provenance audit', command: ['bun', 'run', 'security:check'] },
  { label: 'Original asset & WAV provenance verification', command: ['bun', 'run', 'assets:verify'] },
  { label: 'App, tools & STX view typecheck', command: ['bun', 'run', 'typecheck'] },
  { label: 'GitHub release publication check', command: ['bun', 'run', 'publication:check', '--channel', 'github-release'] },
] as const

const BUDDY_VALUE_FLAGS = new Set(['--bump', '--preid', '--project', '-p', '--env'])
const BUDDY_BOOLEAN_FLAGS = new Set([
  '--dry-run',
  '--skip-github-release',
  '--verbose',
  '-v',
  '--quiet',
  '-q',
  '--debug',
  '--no-interaction',
  '--no-emoji',
  '--no-cache',
])

export function parseReleaseArgs(argv: readonly string[]): ParsedReleaseArgs {
  let dryRun = false
  let preflightOnly = false
  let skipChecks = false
  let githubRelease = false
  let help = false
  const buddyArgs: string[] = []

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]!
    if (arg === '--') continue
    if (arg === '--help' || arg === '-h') {
      help = true
      continue
    }
    if (arg === '--preflight-only') {
      preflightOnly = true
      continue
    }
    if (arg === '--skip-checks') {
      skipChecks = true
      continue
    }
    if (arg === '--github-release') {
      githubRelease = true
      continue
    }
    if (arg === '--dry-run') {
      dryRun = true
      buddyArgs.push(arg)
      continue
    }
    if (BUDDY_VALUE_FLAGS.has(arg)) {
      const next = argv[i + 1]
      if (next !== undefined && !next.startsWith('-')) {
        buddyArgs.push(arg, next)
        i++
      }
      else {
        buddyArgs.push(arg)
      }
      continue
    }
    if (BUDDY_BOOLEAN_FLAGS.has(arg) || arg.startsWith('--bump=') || arg.startsWith('--preid=') || arg.startsWith('--project=') || arg.startsWith('--env=')) {
      buddyArgs.push(arg)
      continue
    }
    buddyArgs.push(arg)
  }

  return {
    dryRun,
    preflightOnly,
    skipChecks,
    githubRelease,
    help,
    buddyArgs,
  }
}

export function buildReleasePlan(parsed: ParsedReleaseArgs): ReleaseCommandStep[] {
  const steps: ReleaseCommandStep[] = []
  if (!parsed.skipChecks) {
    steps.push(...RELEASE_PREFLIGHT_STEPS)
  }
  if (parsed.preflightOnly) return steps

  steps.push({
    label: parsed.dryRun
      ? 'Stacks release dry run (version bump + CHANGELOG preview)'
      : 'Stacks release (bump, CHANGELOG, commit, tag, atomic push & GH release)',
    command: ['./buddy', 'release', ...parsed.buddyArgs],
  })

  const skipGithub = parsed.buddyArgs.includes('--skip-github-release')
  if (parsed.githubRelease && !skipGithub) {
    const ghArgs = ['./buddy', 'release:github']
    if (parsed.dryRun) ghArgs.push('--dry-run')
    steps.push({
      label: parsed.dryRun ? 'GitHub release preview' : 'Create GitHub release via Stacks',
      command: ghArgs,
    })
  }

  return steps
}

export function formatReleaseUsage(): string {
  return [
    'Usage: bun run release[:patch|:minor|:major|:calendar|:prerelease|:dry-run|:preflight] [options]',
    '',
    'Wraps Stacks (`./buddy release`) so every release runs game verification gates',
    'before Stacks handles version bumping, CHANGELOG.md generation, conventional',
    'commit, tag creation, atomic push, and GitHub Release publication.',
    '',
    'Wrapper options:',
    '  --preflight-only         Run game verification gates only and exit',
    '  --skip-checks            Skip game preflight gates and invoke ./buddy release directly',
    '  --github-release         Also run ./buddy release:github after pushing the tag',
    '  -h, --help               Show this help message',
    '',
    'Forwarded Stacks `./buddy release` options:',
    '  --bump <type>            patch | minor | major | prepatch | preminor | premajor | prerelease | calendar | x.y.z',
    '  --preid <identifier>     Prerelease identifier (e.g. beta, rc)',
    '  --dry-run                Preview version bump and changelog without committing, tagging, or pushing',
    '  --skip-github-release    Push the tag without creating its GitHub release',
    '  --verbose                Enable verbose Stacks output',
  ].join('\n')
}

async function runStep(step: ReleaseCommandStep, cwd: string): Promise<number> {
  process.stdout.write(`\n[release] ${step.label}\n  $ ${step.command.join(' ')}\n`)
  const proc = Bun.spawn(step.command, {
    cwd,
    stdin: 'inherit',
    stdout: 'inherit',
    stderr: 'inherit',
    detached: process.platform !== 'win32',
  })

  const killGroup = (): void => {
    try {
      if (process.platform !== 'win32') process.kill(-proc.pid, 'SIGTERM')
      else proc.kill('SIGTERM')
    }
    catch {}
  }

  const onSignal = (): void => {
    killGroup()
    process.exit(130)
  }
  process.on('SIGINT', onSignal)
  process.on('SIGTERM', onSignal)

  try {
    return await proc.exited
  }
  finally {
    process.off('SIGINT', onSignal)
    process.off('SIGTERM', onSignal)
  }
}

export async function runReleaseCli(argv: readonly string[], cwd = process.cwd()): Promise<number> {
  const parsed = parseReleaseArgs(argv)
  if (parsed.help) {
    process.stdout.write(`${formatReleaseUsage()}\n`)
    return 0
  }

  const steps = buildReleasePlan(parsed)
  for (const step of steps) {
    const code = await runStep(step, cwd)
    if (code !== 0) {
      process.stderr.write(`\n[release] Failed during "${step.label}" (exit ${code}). Release aborted.\n`)
      return code
    }
  }
  return 0
}

if (import.meta.main) {
  const exitCode = await runReleaseCli(process.argv.slice(2))
  process.exit(exitCode)
}
