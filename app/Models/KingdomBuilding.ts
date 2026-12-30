import { defineModel } from '@stacksjs/orm'
import { schema } from '@stacksjs/validation'

export default defineModel({
  name: 'KingdomBuilding',
  table: 'kingdom_buildings',
  primaryKey: 'id',
  autoIncrement: true,

  traits: {
    useTimestamps: true,
  },

  belongsTo: [
    { model: 'User', foreignKey: 'user_id', relationName: 'user', onDelete: 'cascade' },
  ],

  indexes: [
    { name: 'idx_kingdom_buildings_plot', columns: ['kingdom_id', 'grid_x', 'grid_y'], unique: true },
    { name: 'idx_kingdom_buildings_status', columns: ['status', 'completes_at'] },
  ],

  attributes: {
    kingdomId: {
      required: true,
      fillable: true,
      validation: { rule: schema.number().integer().min(1) },
      factory: () => 1,
    },
    buildingType: {
      required: true,
      fillable: true,
      validation: { rule: schema.string().max(40) },
      factory: () => 'woodcutter',
    },
    level: {
      required: true,
      fillable: true,
      default: 1,
      validation: { rule: schema.number().integer().min(1).max(99) },
      factory: () => 1,
    },
    gridX: {
      required: true,
      fillable: true,
      validation: { rule: schema.number().integer().min(0).max(31) },
      factory: () => 1,
    },
    gridY: {
      required: true,
      fillable: true,
      validation: { rule: schema.number().integer().min(0).max(31) },
      factory: () => 1,
    },
    status: {
      required: true,
      fillable: true,
      default: 'active',
      validation: { rule: schema.enum(['active', 'constructing', 'upgrading']) },
      factory: () => 'active',
    },
    startedAt: {
      required: true,
      fillable: true,
      validation: { rule: schema.string().max(64) },
      factory: () => new Date().toISOString(),
    },
    completesAt: {
      required: true,
      fillable: true,
      validation: { rule: schema.string().max(64) },
      factory: () => new Date().toISOString(),
    },
    damagedUntil: {
      required: false,
      fillable: true,
      default: '',
      validation: { rule: schema.string().max(64) },
      factory: () => '',
    },
    liveActivityToken: {
      required: false,
      fillable: true,
      hidden: true,
      encrypted: true,
      default: '',
      validation: { rule: schema.string().max(512) },
      factory: () => '',
    },
  },
} as const)
