import { defineModel } from '@stacksjs/orm'
import { schema } from '@stacksjs/validation'

export default defineModel({
  name: 'KingdomResearch',
  table: 'kingdom_researches',
  primaryKey: 'id',
  autoIncrement: true,

  traits: {
    useTimestamps: true,
  },

  belongsTo: [
    { model: 'User', foreignKey: 'user_id', relationName: 'user', onDelete: 'cascade' },
  ],

  indexes: [
    { name: 'idx_kingdom_researches_user_tech', columns: ['user_id', 'tech_id'], unique: true },
    { name: 'idx_kingdom_researches_status', columns: ['status', 'completes_at'] },
  ],

  attributes: {
    techId: {
      required: true,
      fillable: true,
      validation: { rule: schema.string().max(48) },
      factory: () => 'vault-masonry',
    },
    level: {
      required: true,
      fillable: true,
      default: 0,
      validation: { rule: schema.number().integer().min(0).max(999) },
      factory: () => 0,
    },
    status: {
      required: true,
      fillable: true,
      default: 'idle',
      validation: { rule: schema.enum(['idle', 'researching']) },
      factory: () => 'idle',
    },
    startedAt: {
      required: false,
      fillable: true,
      default: '',
      validation: { rule: schema.string().max(64) },
      factory: () => '',
    },
    completesAt: {
      required: false,
      fillable: true,
      default: '',
      validation: { rule: schema.string().max(64) },
      factory: () => '',
    },
  },
} as const)
