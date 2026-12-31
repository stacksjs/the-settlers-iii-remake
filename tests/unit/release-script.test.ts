import { describe, expect, test } from 'bun:test'
import pkg from '../../package.json'
import { buildReleasePlan, formatReleaseUsage, parseReleaseArgs, RELEASE_PREFLIGHT_STEPS } from '../../scripts/release'

describe('Stacks release wrapper scripts', () => {
  test('package.json wires all bun run release:* scripts onto the Stacks release pipeline', () => {
    expect(pkg.scripts.release).toBe('bun scripts/release.ts')
    expect(pkg.scripts['release:patch']).toBe('bun scripts/release.ts --bump patch')
    expect(pkg.scripts['release:minor']).toBe('bun scripts/release.ts --bump minor')
    expect(pkg.scripts['release:major']).toBe('bun scripts/release.ts --bump major')
    expect(pkg.scripts['release:calendar']).toBe('bun scripts/release.ts --bump calendar')
    expect(pkg.scripts['release:prerelease']).toBe('bun scripts/release.ts --bump prerelease')
    expect(pkg.scripts['release:dry-run']).toBe('bun scripts/release.ts --dry-run')
    expect(pkg.scripts['release:preflight']).toBe('bun scripts/release.ts --preflight-only')
    expect(pkg.scripts['release:github']).toBe('./buddy release:github')
    expect(pkg.scripts['release:desktop']).toBe('./buddy release:desktop')
    expect(pkg.scripts['release:ios']).toBe('./buddy release:ios')
    expect(pkg.scripts['release:android']).toBe('./buddy release:android')
    expect(pkg.scripts['release:notes']).toBe('./buddy release:notes')
    expect(pkg.scripts['release:plan']).toBe('./buddy release:orchestrate --plan --allow-dirty')
    expect(pkg.scripts['release:orchestrate']).toBe('./buddy release:orchestrate')
    expect(pkg.scripts.changelog).toBe('./buddy changelog')
    expect(pkg.scripts['changelog:dry-run']).toBe('./buddy changelog --dry-run')
  })

  test('forwards Stacks release options and prepends game verification preflight steps', () => {
    const parsed = parseReleaseArgs(['--bump', 'minor', '--preid', 'rc', '--verbose'])
    expect(parsed.dryRun).toBe(false)
    expect(parsed.skipChecks).toBe(false)
    expect(parsed.preflightOnly).toBe(false)
    expect(parsed.buddyArgs).toEqual(['--bump', 'minor', '--preid', 'rc', '--verbose'])

    const plan = buildReleasePlan(parsed)
    expect(plan.slice(0, RELEASE_PREFLIGHT_STEPS.length)).toEqual([...RELEASE_PREFLIGHT_STEPS])
    expect(plan[plan.length - 1]?.command).toEqual(['./buddy', 'release', '--bump', 'minor', '--preid', 'rc', '--verbose'])
  })

  test('supports --dry-run, --skip-checks, --preflight-only, and --github-release', () => {
    const dryPlan = buildReleasePlan(parseReleaseArgs(['--dry-run', '--bump', 'patch', '--skip-checks', '--github-release']))
    expect(dryPlan.map(step => step.command)).toEqual([
      ['./buddy', 'release', '--dry-run', '--bump', 'patch'],
      ['./buddy', 'release:github', '--dry-run'],
    ])

    const preflightPlan = buildReleasePlan(parseReleaseArgs(['--preflight-only']))
    expect(preflightPlan).toEqual([...RELEASE_PREFLIGHT_STEPS])

    const skipGhPlan = buildReleasePlan(parseReleaseArgs(['--skip-checks', '--github-release', '--skip-github-release']))
    expect(skipGhPlan.map(step => step.command)).toEqual([
      ['./buddy', 'release', '--skip-github-release'],
    ])

    expect(formatReleaseUsage()).toContain('./buddy release')
  })
})
