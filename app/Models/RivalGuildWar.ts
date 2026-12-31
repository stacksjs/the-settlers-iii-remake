import { defineModel } from '@stacksjs/orm'
import { schema } from '@stacksjs/validation'

export default defineModel({
  name: 'RivalGuildWar',
  table: 'rival_guild_wars',
  primaryKey: 'id',
  autoIncrement: true,
  traits: { useTimestamps: true },
  attributes: {
    weekKey: { fillable: true, validation: { rule: schema.string().max(16) } },
    guildA: { fillable: true, validation: { rule: schema.string().max(16) } },
    guildB: { fillable: true, validation: { rule: schema.string().max(16) } },
    pointsA: { default: 0, fillable: true, validation: { rule: schema.number().min(0) } },
    pointsB: { default: 0, fillable: true, validation: { rule: schema.number().min(0) } },
    settled: { default: 0, fillable: true, validation: { rule: schema.number().min(0).max(1) } },
  },
})
