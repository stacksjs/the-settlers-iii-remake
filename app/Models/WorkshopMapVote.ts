import { defineModel } from '@stacksjs/orm'
import { schema } from '@stacksjs/validation'

export default defineModel({
  name: 'WorkshopMapVote',
  table: 'workshop_map_votes',
  primaryKey: 'id',
  autoIncrement: true,
  traits: { useTimestamps: true },
  attributes: {
    mapId: { fillable: true, validation: { rule: schema.number().min(1) } },
    userId: { fillable: true, validation: { rule: schema.number().min(1) } },
  },
})
