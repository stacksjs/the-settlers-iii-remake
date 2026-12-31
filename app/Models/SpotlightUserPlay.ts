import { defineModel } from '@stacksjs/orm'
import { schema } from '@stacksjs/validation'

export default defineModel({
  name: 'SpotlightUserPlay',
  table: 'spotlight_user_plays',
  primaryKey: 'id',
  autoIncrement: true,
  traits: {
    useTimestamps: true,
    gdpr: { erasure: 'delete', basis: 'contract', purpose: 'Daily Workshop Spotlight participation tracking' },
  },
  indexes: [
    { name: 'idx_spotlight_user_plays_pair', columns: ['user_id', 'workshop_map_id'], unique: true },
  ],
  attributes: {
    userId: { required: true, fillable: true, validation: { rule: schema.number().min(1) } },
    workshopMapId: { required: true, fillable: true, validation: { rule: schema.number().min(1) } },
    playedAt: { required: true, fillable: true, validation: { rule: schema.string().max(64) } },
  },
})
