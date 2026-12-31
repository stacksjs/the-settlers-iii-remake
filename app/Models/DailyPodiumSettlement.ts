import { defineModel } from '@stacksjs/orm'
import { schema } from '@stacksjs/validation'

export default defineModel({
  name: 'DailyPodiumSettlement',
  table: 'daily_podium_settlements',
  primaryKey: 'id',
  autoIncrement: true,
  traits: {
    useTimestamps: true,
    gdpr: { erasure: 'delete', basis: 'contract', purpose: 'Daily Trial podium reward settlement idempotency' },
  },
  indexes: [
    { name: 'idx_daily_podium_settlements_unique', columns: ['date_key', 'user_id'], unique: true },
  ],
  attributes: {
    dateKey: { required: true, fillable: true, validation: { rule: schema.string().max(16) } },
    userId: { required: true, fillable: true, validation: { rule: schema.number().min(1) } },
    rank: { required: true, default: 1, fillable: true, validation: { rule: schema.number().min(1) } },
    renownAwarded: { required: true, default: 0, fillable: true, validation: { rule: schema.number().min(0) } },
    settledAt: { required: true, fillable: true, validation: { rule: schema.string().max(64) } },
  },
})
