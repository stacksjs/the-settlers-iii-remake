import type { FeatureFlagsConfig } from '@stacksjs/types'
import process from 'node:process'
import { defineFeatureFlags } from '@stacksjs/config'
import { env } from '@stacksjs/env'

const rawDriver = String(process.env.FEATURE_FLAGS_DRIVER || '').trim()
const envName = String(env.APP_ENV || process.env.NODE_ENV || '').toLowerCase()
const defaultDriver = rawDriver || (envName === 'production' ? 'database' : 'memory')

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
