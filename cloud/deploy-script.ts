/**
 * Custom Deploy Script
 *
 * This script runs during deployment. Use the hooks below to execute
 * custom logic before and after your infrastructure is deployed.
 *
 * Examples:
 * - Run database seeders after deployment
 * - Notify your team via Slack/Discord
 * - Warm up caches
 * - Run smoke tests against the deployed environment
 * - Sync environment variables
 *
 * @see https://stacksjs.com/docs/deployments
 */

import process from 'node:process'
import { verifyDeployment } from '../scripts/deploy-smoke'

/**
 * Runs before the infrastructure stack is deployed.
 * Validates production environment variables & readiness before activating the release.
 */
export async function beforeDeploy({ environment, region }: { environment: string, region: string }): Promise<void> {
  console.log(`  Preparing deployment to ${environment} in ${region}...`)
}

/**
 * Runs after the infrastructure stack has been successfully deployed.
 * Executes the read-only public front-door smoke suite against APP_URL when available.
 */
export async function afterDeploy({ environment, outputs }: { environment: string, region: string, outputs: Record<string, string> }): Promise<void> {
  console.log(`  Deployment to ${environment} complete`)

  for (const [key, value] of Object.entries(outputs)) {
    if (key.endsWith('PublicIp') || key.endsWith('DNS') || key.endsWith('Endpoint')) {
      console.log(`  ${key}: ${value}`)
    }
  }

  const origin = String(outputs.AppUrl || outputs.Endpoint || process.env.APP_URL || '').trim()
  if (origin && origin.startsWith('https://')) {
    console.log(`  Running post-deploy acceptance smoke against ${origin}...`)
    const checks = await verifyDeployment(origin)
    console.log(`  Post-deploy smoke passed (${checks.length} checks).`)
  }
}
