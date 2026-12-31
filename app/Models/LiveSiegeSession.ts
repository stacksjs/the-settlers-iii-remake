import { defineModel } from '@stacksjs/orm'
import { schema } from '@stacksjs/validation'

export default defineModel({
  name: 'LiveSiegeSession',
  table: 'live_siege_sessions',
  primaryKey: 'id',
  autoIncrement: true,

  indexes: [
    { name: 'idx_live_siege_sessions_token', columns: ['token'], unique: true },
    { name: 'idx_live_siege_sessions_user', columns: ['user_id', 'status'] },
  ],

  attributes: {
    token: {
      required: true,
      fillable: true,
      unique: true,
      validation: { rule: schema.string().max(96) },
      factory: () => 'siege-token',
    },
    userId: {
      required: true,
      fillable: true,
      validation: { rule: schema.number().integer().min(1) },
      factory: () => 1,
    },
    attackerKingdomId: {
      required: true,
      fillable: true,
      validation: { rule: schema.number().integer().min(1) },
      factory: () => 1,
    },
    defenderKingdomId: {
      required: false,
      fillable: true,
      default: 0,
      validation: { rule: schema.number().integer().min(0) },
      factory: () => 0,
    },
    targetLandmarkId: {
      required: false,
      fillable: true,
      default: 0,
      validation: { rule: schema.number().integer().min(0) },
      factory: () => 0,
    },
    seed: {
      required: true,
      fillable: true,
      default: 1,
      validation: { rule: schema.number().integer().min(0) },
      factory: () => 1,
    },
    status: {
      required: true,
      fillable: true,
      default: 'active',
      validation: { rule: schema.enum(['active', 'completed', 'expired']) },
      factory: () => 'active',
    },
    expiresAt: {
      required: true,
      fillable: true,
      validation: { rule: schema.string().max(64) },
      factory: () => new Date().toISOString(),
    },
  },
} as const)
