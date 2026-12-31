import type { FeatureFlagsConfig } from '@stacksjs/types'
import { defineFeatureFlags } from '@stacksjs/config'
import { env } from '@stacksjs/env'

const defaultDriver = env.FEATURE_FLAGS_DRIVER
  ? String(env.FEATURE_FLAGS_DRIVER)
  : (String(env.APP_ENV || env.NODE_ENV || '') === 'production' ? 'database' : 'memory')

export default defineFeatureFlags({
  default: defaultDriver as 'memory' | 'database',
  missing: 'false',
  drivers: {
    memory: {
      cloneValues: true,
    },
    database: {
      table: 'feature_flags',
      autoCreate: true,
    },
  },
}) satisfies FeatureFlagsConfig
