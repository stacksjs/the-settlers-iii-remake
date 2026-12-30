import { defineModel } from '@stacksjs/orm'
import { schema } from '@stacksjs/validation'

export default defineModel({
  name: 'DailyTrialRun',
  table: 'daily_trial_runs',
  primaryKey: 'id',
  autoIncrement: true,

  traits: {
    useTimestamps: true,
  },

  belongsTo: [
    { model: 'User', foreignKey: 'user_id', relationName: 'user', onDelete: 'cascade' },
  ],

  indexes: [
    { name: 'idx_daily_trial_user_date', columns: ['user_id', 'date_key'], unique: true },
    { name: 'idx_daily_trial_date_score', columns: ['date_key', 'score', 'duration_seconds'] },
  ],

  attributes: {
    dateKey: {
      required: true,
      fillable: true,
      validation: { rule: schema.string().max(16) },
      factory: () => '2026-12-30',
    },
    playerName: {
      required: true,
      fillable: true,
      validation: { rule: schema.string().min(1).max(64) },
      factory: () => 'Commander',
    },
    seed: {
      required: true,
      fillable: true,
      validation: { rule: schema.number().integer().min(1) },
      factory: () => 123456,
    },
    civilization: {
      required: true,
      fillable: true,
      validation: { rule: schema.enum(['roman', 'egyptian', 'asian', 'amazon']) },
      factory: () => 'roman',
    },
    edict: {
      required: true,
      fillable: true,
      default: 'standard',
      validation: { rule: schema.string().max(32) },
      factory: () => 'standard',
    },
    format: {
      required: true,
      fillable: true,
      default: 'blitz',
      validation: { rule: schema.enum(['blitz', 'grand']) },
      factory: () => 'blitz',
    },
    outcome: {
      required: true,
      fillable: true,
      default: 'won',
      validation: { rule: schema.enum(['won', 'attempted']) },
      factory: () => 'won',
    },
    score: {
      required: true,
      fillable: true,
      validation: { rule: schema.number().integer().min(0).max(999999) },
      factory: () => 6500,
    },
    durationSeconds: {
      required: true,
      fillable: true,
      default: 0,
      validation: { rule: schema.number().integer().min(0).max(864000) },
      factory: () => 520,
    },
    medal: {
      required: true,
      fillable: true,
      default: 'bronze',
      validation: { rule: schema.enum(['gold', 'silver', 'bronze', 'none']) },
      factory: () => 'silver',
    },
    settlers: {
      required: true,
      fillable: true,
      default: 0,
      validation: { rule: schema.number().integer().min(0).max(50000) },
      factory: () => 75,
    },
    buildings: {
      required: true,
      fillable: true,
      default: 0,
      validation: { rule: schema.number().integer().min(0).max(5000) },
      factory: () => 18,
    },
    goldBars: {
      required: true,
      fillable: true,
      default: 0,
      validation: { rule: schema.number().integer().min(0).max(50000) },
      factory: () => 10,
    },
    splitsJson: {
      required: false,
      fillable: true,
      default: '[]',
      validation: { rule: schema.string().max(4096) },
      factory: () => '[]',
    },
    checksum: {
      required: true,
      fillable: true,
      default: '',
      validation: { rule: schema.string().max(64) },
      factory: () => '',
    },
    highscoreId: {
      required: false,
      fillable: true,
      default: 0,
      validation: { rule: schema.number().integer().min(0) },
      factory: () => 0,
    },
  },
} as const)
