import { defineModel } from '@stacksjs/orm'
import { schema } from '@stacksjs/validation'

export default defineModel({
  name: 'DailySpotlight',
  table: 'daily_spotlights',
  primaryKey: 'id',
  autoIncrement: true,

  traits: {
    useTimestamps: true,
  },

  indexes: [
    { name: 'idx_daily_spotlights_date', columns: ['date_key'], unique: true },
  ],

  attributes: {
    dateKey: {
      required: true,
      fillable: true,
      unique: true,
      validation: { rule: schema.string().max(16) },
      factory: () => '2026-12-30',
    },
    workshopMapId: {
      required: true,
      fillable: true,
      validation: { rule: schema.number().integer().min(1) },
      factory: () => 1,
    },
    mapTitle: {
      required: true,
      fillable: true,
      validation: { rule: schema.string().max(120) },
      factory: () => 'Frontier Island',
    },
    authorUserId: {
      required: true,
      fillable: true,
      validation: { rule: schema.number().integer().min(1) },
      factory: () => 1,
    },
    authorName: {
      required: true,
      fillable: true,
      validation: { rule: schema.string().max(64) },
      factory: () => 'Cartographer',
    },
    playsDuringSpotlight: {
      required: true,
      fillable: true,
      default: 0,
      validation: { rule: schema.number().integer().min(0) },
      factory: () => 0,
    },
  },
} as const)
