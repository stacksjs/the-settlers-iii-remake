import { defineModel } from '@stacksjs/orm'
import { schema } from '@stacksjs/validation'

export default defineModel({
  name: 'CommunityGoal',
  table: 'community_goals',
  primaryKey: 'id',
  autoIncrement: true,

  traits: {
    useTimestamps: true,
  },

  indexes: [
    { name: 'idx_community_goals_week', columns: ['week_key'], unique: true },
  ],

  attributes: {
    weekKey: {
      required: true,
      fillable: true,
      unique: true,
      validation: { rule: schema.string().max(16) },
      factory: () => '2026-W53',
    },
    goalId: {
      required: true,
      fillable: true,
      validation: { rule: schema.string().max(64) },
      factory: () => 'comm-trials',
    },
    title: {
      required: true,
      fillable: true,
      validation: { rule: schema.string().max(120) },
      factory: () => 'The Grand Trial Mobilization',
    },
    metric: {
      required: true,
      fillable: true,
      validation: { rule: schema.string().max(32) },
      factory: () => 'daily_wins',
    },
    currentValue: {
      required: true,
      fillable: true,
      default: 0,
      validation: { rule: schema.number().integer().min(0) },
      factory: () => 0,
    },
    targetValue: {
      required: true,
      fillable: true,
      default: 250,
      validation: { rule: schema.number().integer().min(1) },
      factory: () => 250,
    },
    completedAt: {
      required: false,
      fillable: true,
      default: '',
      validation: { rule: schema.string().max(64) },
      factory: () => '',
    },
    participantsCount: {
      required: true,
      fillable: true,
      default: 0,
      validation: { rule: schema.number().integer().min(0) },
      factory: () => 0,
    },
  },
} as const)
