import { defineModel } from '@stacksjs/orm'
import { schema } from '@stacksjs/validation'

export default defineModel({
  name: 'LiveSiegeSession',
  table: 'live_siege_sessions',
  primaryKey: 'id',
  autoIncrement: true,
  traits: {
    useTimestamps: true,
    gdpr: { erasure: 'delete', basis: 'contract', purpose: 'Active Eternal Empire Live Siege verification tokens' },
  },
  indexes: [
    { name: 'idx_live_siege_sessions_user', columns: ['user_id', 'consumed_at'] },
    { name: 'idx_live_siege_sessions_expires', columns: ['expires_at'] },
  ],
  attributes: {
    token: { required: true, unique: true, fillable: true, validation: { rule: schema.string().max(128) } },
    userId: { required: true, fillable: true, validation: { rule: schema.number().min(1) } },
    kingdomId: { required: true, fillable: true, validation: { rule: schema.number().min(1) } },
    targetType: { required: true, fillable: true, validation: { rule: schema.string().max(32) } },
    targetId: { required: true, fillable: true, validation: { rule: schema.number().min(1) } },
    seed: { required: true, fillable: true, validation: { rule: schema.number().min(0) } },
    startedAt: { required: true, fillable: true, validation: { rule: schema.string().max(64) } },
    expiresAt: { required: true, fillable: true, validation: { rule: schema.string().max(64) } },
    consumedAt: { default: '', fillable: true, validation: { rule: schema.string().max(64) } },
  },
})
