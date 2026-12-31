import { defineModel } from '@stacksjs/orm'
import { schema } from '@stacksjs/validation'

export default defineModel({
  name: 'WorkshopComment',
  table: 'workshop_comments',
  primaryKey: 'id',
  autoIncrement: true,
  traits: { useTimestamps: true },
  attributes: {
    mapId: { fillable: true, validation: { rule: schema.number().min(1) } },
    userId: { fillable: true, validation: { rule: schema.number().min(1) } },
    authorName: { fillable: true, validation: { rule: schema.string().max(64) } },
    body: { fillable: true, validation: { rule: schema.string().max(400) } },
  },
})
