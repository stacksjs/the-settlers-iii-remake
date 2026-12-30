import { defineModel } from '@stacksjs/orm'
import { schema } from '@stacksjs/validation'

export default defineModel({
  name: 'PlayerDeed',
  table: 'player_deeds',
  primaryKey: 'id',
  autoIncrement: true,

  traits: {
    useTimestamps: true,
  },

  belongsTo: [
    { model: 'User', foreignKey: 'user_id', relationName: 'user', onDelete: 'cascade' },
  ],

  indexes: [
    { name: 'idx_player_deeds_user_deed', columns: ['user_id', 'deed_id'], unique: true },
  ],

  attributes: {
    deedId: {
      required: true,
      fillable: true,
      validation: { rule: schema.string().max(64) },
      factory: () => 'first-timber',
    },
    unlockedAt: {
      required: true,
      fillable: true,
      validation: { rule: schema.string().max(64) },
      factory: () => new Date().toISOString(),
    },
    points: {
      required: true,
      fillable: true,
      default: 10,
      validation: { rule: schema.number().integer().min(0).max(500) },
      factory: () => 10,
    },
    sourceMode: {
      required: false,
      fillable: true,
      default: 'skirmish',
      validation: { rule: schema.string().max(32) },
      factory: () => 'skirmish',
    },
  },
} as const)
