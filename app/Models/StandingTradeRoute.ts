import { defineModel } from '@stacksjs/orm'
import { schema } from '@stacksjs/validation'

export default defineModel({
  name: 'StandingTradeRoute',
  table: 'standing_trade_routes',
  primaryKey: 'id',
  autoIncrement: true,
  traits: {
    useTimestamps: true,
    gdpr: { erasure: 'delete', basis: 'contract', purpose: 'Automated inter-colony sea trade routes' },
  },
  indexes: [
    { name: 'idx_standing_trade_routes_due', columns: ['active', 'last_dispatched_at'] },
  ],
  attributes: {
    userId: { validation: { rule: schema.number() } },
    sourceKingdomId: { validation: { rule: schema.number() } },
    targetKingdomId: { validation: { rule: schema.number() } },
    good: { validation: { rule: schema.string().max(32) } },
    amount: { default: 50, validation: { rule: schema.number() } },
    minReserve: { default: 100, validation: { rule: schema.number() } },
    intervalMinutes: { default: 60, validation: { rule: schema.number() } },
    active: { default: 1, validation: { rule: schema.number() } },
    lastDispatchedAt: { default: '', validation: { rule: schema.string() } },
    lastSkipReason: { default: '', validation: { rule: schema.string().max(120) } },
  },
})
