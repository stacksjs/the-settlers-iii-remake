import { defineModel } from '@stacksjs/orm'
import { schema } from '@stacksjs/validation'

export default defineModel({
  name: 'DailyContractProgress',
  table: 'daily_contract_progresses',
  primaryKey: 'id',
  autoIncrement: true,

  traits: {
    useTimestamps: true,
  },

  belongsTo: [
    { model: 'User', foreignKey: 'user_id', relationName: 'user', onDelete: 'cascade' },
  ],

  indexes: [
    { name: 'idx_contract_user_period_slot', columns: ['user_id', 'period_key', 'slot_key'], unique: true },
  ],

  attributes: {
    periodType: {
      required: true,
      fillable: true,
      default: 'daily',
      validation: { rule: schema.enum(['daily', 'weekly']) },
      factory: () => 'daily',
    },
    periodKey: {
      required: true,
      fillable: true,
      validation: { rule: schema.string().max(24) },
      factory: () => '2026-12-30',
    },
    slotKey: {
      required: true,
      fillable: true,
      validation: { rule: schema.string().max(32) },
      factory: () => 'daily:0',
    },
    contractId: {
      required: true,
      fillable: true,
      validation: { rule: schema.string().max(64) },
      factory: () => 'econ-gold-6',
    },
    rerollVersion: {
      required: true,
      fillable: true,
      default: 0,
      validation: { rule: schema.number().integer().min(0).max(10) },
      factory: () => 0,
    },
    progress: {
      required: true,
      fillable: true,
      default: 0,
      validation: { rule: schema.number().integer().min(0).max(1000000) },
      factory: () => 0,
    },
    target: {
      required: true,
      fillable: true,
      default: 1,
      validation: { rule: schema.number().integer().min(1).max(1000000) },
      factory: () => 1,
    },
    completedAt: {
      required: false,
      fillable: true,
      default: '',
      validation: { rule: schema.string().max(64) },
      factory: () => '',
    },
    claimedAt: {
      required: false,
      fillable: true,
      default: '',
      validation: { rule: schema.string().max(64) },
      factory: () => '',
    },
    rewardRenown: {
      required: true,
      fillable: true,
      default: 60,
      validation: { rule: schema.number().integer().min(0).max(5000) },
      factory: () => 60,
    },
  },
} as const)
