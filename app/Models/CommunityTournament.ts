import { defineModel } from '@stacksjs/orm'
import { schema } from '@stacksjs/validation'

export default defineModel({
  name: 'CommunityTournament',
  table: 'community_tournaments',
  primaryKey: 'id',
  autoIncrement: true,

  traits: {
    useTimestamps: true,
  },

  indexes: [
    { name: 'idx_community_tournaments_code', columns: ['code'], unique: true },
  ],

  attributes: {
    code: {
      required: true,
      fillable: true,
      unique: true,
      validation: { rule: schema.string().min(4).max(32) },
      factory: () => 'CUP-001',
    },
    name: {
      required: true,
      fillable: true,
      validation: { rule: schema.string().min(2).max(96) },
      factory: () => 'Imperial Cup',
    },
    organizerUserId: {
      required: true,
      fillable: true,
      validation: { rule: schema.number().integer().min(1) },
      factory: () => 1,
    },
    status: {
      required: true,
      fillable: true,
      default: 'open',
      validation: { rule: schema.enum(['open', 'active', 'completed']) },
      factory: () => 'open',
    },
    bracketJson: {
      required: true,
      fillable: true,
      default: '{}',
      validation: { rule: schema.string().max(65535) },
      factory: () => '{}',
    },
  },
} as const)
