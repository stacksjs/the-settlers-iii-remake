import { defineModel } from '@stacksjs/orm'
import { schema } from '@stacksjs/validation'

export default defineModel({
  name: 'WorkshopMapVote',
  table: 'workshop_map_votes',
  primaryKey: 'id',
  autoIncrement: true,
  traits: {
    useTimestamps: true,
    gdpr: { erasure: 'delete', basis: 'contract', purpose: 'Community Workshop map upvotes' },
  },
  indexes: [
    { name: 'idx_workshop_map_votes_pair', columns: ['map_id', 'user_id'], unique: true },
  ],
  attributes: {
    mapId: { required: true, fillable: true, validation: { rule: schema.number().min(1) } },
    userId: { required: true, fillable: true, validation: { rule: schema.number().min(1) } },
  },
})
