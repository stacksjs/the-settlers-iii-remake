import { defineModel } from '@stacksjs/orm'
import { schema } from '@stacksjs/validation'

export default defineModel({
  name: 'GuildWarSettlement',
  table: 'guild_war_settlements',
  primaryKey: 'id',
  autoIncrement: true,
  traits: {
    useTimestamps: true,
    gdpr: { erasure: 'delete', basis: 'contract', purpose: 'Weekly Guild War bracket reward settlement idempotency' },
  },
  indexes: [
    { name: 'idx_guild_war_settlements_pair', columns: ['week_key', 'user_id'], unique: true },
  ],
  attributes: {
    weekKey: { required: true, fillable: true, validation: { rule: schema.string().max(16) } },
    guildTag: { required: true, fillable: true, validation: { rule: schema.string().max(16) } },
    userId: { required: true, fillable: true, validation: { rule: schema.number().min(1) } },
    rank: { default: 0, fillable: true, validation: { rule: schema.number().min(0) } },
    settledAt: { required: true, fillable: true, validation: { rule: schema.string().max(64) } },
  },
})
