import { defineModel } from '@stacksjs/orm'
import { schema } from '@stacksjs/validation'

export default defineModel({
  name: 'MpDailyBotCrate',
  table: 'mp_daily_bot_crates',
  primaryKey: 'id',
  autoIncrement: true,
  traits: { useTimestamps: true },
  attributes: {
    userId: { fillable: true, validation: { rule: schema.number().min(1) } },
    dateKey: { fillable: true, validation: { rule: schema.string().max(16) } },
    count: { default: 0, fillable: true, validation: { rule: schema.number().min(0) } },
  },
})
