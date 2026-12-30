import type { AnalyticsConfig } from '@stacksjs/types'
import services from './services'

const analyticsUrl = services.analyticshq.url.replace(/\/+$/, '')

/**
 * AnalyticsHQ is Stacks' first-party analytics driver. Connected via
 * `./buddy hq:connect analyticshq --env production`, which writes
 * `ANALYTICSHQ_SITE_ID` and `ANALYTICSHQ_READ_KEY`. An empty site id emits no
 * tracking tags.
 */
export default {
  driver: 'analyticshq',
  environments: ['production', 'staging'],
  injectHead: true,
  capturePageviews: true,

  drivers: {
    analyticshq: {
      siteId: services.analyticshq.project || '',
      ...(analyticsUrl !== 'https://analyticshq.org' ? { scriptUrl: `${analyticsUrl}/script.js` } : {}),
    },
  },
} satisfies AnalyticsConfig
