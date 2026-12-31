import { defineModel } from '@stacksjs/orm'
import { schema } from '@stacksjs/validation'

export default defineModel({
  name: 'WorkshopCreatorMilestone',
  table: 'workshop_creator_milestones',
  primaryKey: 'id',
  autoIncrement: true,
  traits: { useTimestamps: true },
  attributes: {
    userId: { fillable: true, validation: { rule: schema.number().min(1) } },
    milestoneKey: { fillable: true, validation: { rule: schema.string().max(48) } },
    renownAwarded: { default: 0, fillable: true, validation: { rule: schema.number().min(0) } },
    claimedAt: { fillable: true, validation: { rule: schema.string().max(64) } },
  },
})
