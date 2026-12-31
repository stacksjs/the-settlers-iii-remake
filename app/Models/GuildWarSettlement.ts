import { defineModel } from '@stacksjs/orm'
import { schema } from '@stacksjs/validation'

export default defineModel({
  name: 'GuildWarSettlement',
  table: 'guild_war_settlements',
  primaryKey: 'id',
  autoIncrement: true,
  traits: { useTimestamps: true },
  attributes: {
    weekKey: { unique: true, fillable: true, validation: { rule: schema.string().max(16) } },
    settledAt: { fillable: true, validation: { rule: schema.string().max(64) } },
    guildsRewarded: { default: 0, fillable: true, validation: { rule: schema.number().min(0) } },
  },
})
