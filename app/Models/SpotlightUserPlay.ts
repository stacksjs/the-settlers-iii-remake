import { defineModel } from '@stacksjs/orm'
import { schema } from '@stacksjs/validation'

export default defineModel({
  name: 'SpotlightUserPlay',
  table: 'spotlight_user_plays',
  primaryKey: 'id',
  autoIncrement: true,
  traits: { useTimestamps: true },
  attributes: {
    dateKey: { fillable: true, validation: { rule: schema.string().max(16) } },
    userId: { fillable: true, validation: { rule: schema.number().min(1) } },
    workshopMapId: { fillable: true, validation: { rule: schema.number().min(1) } },
  },
})
