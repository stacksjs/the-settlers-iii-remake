import { defineModel } from '@stacksjs/orm'
import { schema } from '@stacksjs/validation'

export default defineModel({
  name: 'MatchSettlement',
  table: 'match_settlements',
  primaryKey: 'id',
  autoIncrement: true,
  traits: { useTimestamps: true },
  attributes: {
    matchId: { unique: true, fillable: true, validation: { rule: schema.string().max(120) } },
    code: { fillable: true, validation: { rule: schema.string().max(16) } },
    settledAt: { fillable: true, validation: { rule: schema.string().max(64) } },
  },
})
