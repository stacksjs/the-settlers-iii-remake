import { env } from '@stacksjs/env'

const appUrl = String(env.APP_URL || 'https://settlers-remake.app').replace(/\/+$/, '')

export default {
  enabled: true,
  origin: [
    appUrl,
    'https://settlers-remake.app',
    'https://www.settlers-remake.app',
    'http://localhost:3000',
    'http://127.0.0.1:3000',
    'http://localhost:3471',
    'http://127.0.0.1:3471',
  ],
  methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization', 'X-CSRF-Token', 'X-Requested-With', 'Accept'],
  credentials: true,
  maxAge: 3600,
}
