import { defineModel } from '@stacksjs/orm'
import { schema } from '@stacksjs/validation'

export default defineModel({
  name: 'WorkshopCollection',
  table: 'workshop_collections',
  primaryKey: 'id',
  autoIncrement: true,
  traits: {
    useTimestamps: true,
  },
  attributes: {
    slug: {
      fillable: true,
      validation: { rule: schema.string().min(2).max(64) },
    },
    title: {
      fillable: true,
      validation: { rule: schema.string().min(2).max(120) },
    },
    description: {
      fillable: true,
      validation: { rule: schema.string().max(400) },
    },
    filterTag: {
      default: '',
      fillable: true,
      validation: { rule: schema.string().max(40) },
    },
    filterPlayers: {
      default: 0,
      fillable: true,
      validation: { rule: schema.number().min(0).max(8) },
    },
    sortOrder: {
      default: 0,
      fillable: true,
      validation: { rule: schema.number().min(0) },
    },
  },
})
