import { defineModel } from '@stacksjs/orm'
import { schema } from '@stacksjs/validation'

export default defineModel({
  name: 'MpDailyBotCrate',
  table: 'mp_daily_bot_crates',
  primaryKey: 'id',
  autoIncrement: true,
  traits: {
    useTimestamps: true,
    gdpr: { erasure: 'delete', basis: 'contract', purpose: 'Daily multiplayer Supply Crate rate-cap tracking' },
  },
  indexes: [
    { name: 'idx_mp_daily_bot_crates_pair', columns: ['user_id', 'date_key'], unique: true },
  ],
  attributes: {
    userId: { required: true, fillable: true, validation: { rule: schema.number().min(1) } },
    dateKey: { required: true, fillable: true, validation: { rule: schema.string().max(16) } },
    count: { default: 0, fillable: true, validation: { rule: schema.number().min(0) } },
  },
})
