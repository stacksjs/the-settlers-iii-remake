import { defineModel } from '@stacksjs/orm'
import { schema } from '@stacksjs/validation'

export default defineModel({
  name: 'RankedMatchHistory',
  table: 'ranked_match_history',
  primaryKey: 'id',
  autoIncrement: true,
  traits: { useTimestamps: true },
  attributes: {
    userId: { fillable: true, validation: { rule: schema.number().min(1) } },
    opponentUserId: { default: 0, fillable: true, validation: { rule: schema.number().min(0) } },
    opponentName: { default: 'Rival', fillable: true, validation: { rule: schema.string().max(80) } },
    result: { fillable: true, validation: { rule: schema.string().max(16) } },
    eloBefore: { fillable: true, validation: { rule: schema.number() } },
    eloAfter: { fillable: true, validation: { rule: schema.number() } },
    delta: { fillable: true, validation: { rule: schema.number() } },
    mapName: { default: 'Ranked Match', fillable: true, validation: { rule: schema.string().max(80) } },
  },
})
