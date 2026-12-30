import { defineModel } from '@stacksjs/orm'
import { schema } from '@stacksjs/validation'

export default defineModel({
  name: 'PlayerEngagement',
  table: 'player_engagements',
  primaryKey: 'id',
  autoIncrement: true,

  traits: {
    useTimestamps: true,
    gdpr: { erasure: 'delete', basis: 'contract', purpose: 'Player daily streak and reminder settings' },
  },

  belongsTo: [
    { model: 'User', foreignKey: 'user_id', relationName: 'user', onDelete: 'cascade' },
  ],

  indexes: [
    { name: 'idx_player_engagements_user', columns: ['user_id'], unique: true },
    { name: 'idx_player_engagements_streak', columns: ['current_streak', 'last_completed_date'] },
  ],

  attributes: {
    currentStreak: {
      required: true,
      fillable: true,
      default: 0,
      validation: { rule: schema.number().integer().min(0).max(10000) },
      factory: () => 0,
    },
    bestStreak: {
      required: true,
      fillable: true,
      default: 0,
      validation: { rule: schema.number().integer().min(0).max(10000) },
      factory: () => 0,
    },
    activityStreak: {
      required: true,
      fillable: true,
      default: 0,
      validation: { rule: schema.number().integer().min(0).max(10000) },
      factory: () => 0,
    },
    bestActivityStreak: {
      required: true,
      fillable: true,
      default: 0,
      validation: { rule: schema.number().integer().min(0).max(10000) },
      factory: () => 0,
    },
    streakShields: {
      required: true,
      fillable: true,
      default: 1,
      validation: { rule: schema.number().integer().min(0).max(2) },
      factory: () => 1,
    },
    completedDatesJson: {
      required: true,
      fillable: true,
      default: '[]',
      validation: { rule: schema.string().max(65536) },
      factory: () => '[]',
    },
    shieldedDatesJson: {
      required: true,
      fillable: true,
      default: '[]',
      validation: { rule: schema.string().max(16384) },
      factory: () => '[]',
    },
    lastCompletedDate: {
      required: false,
      fillable: true,
      default: '',
      validation: { rule: schema.string().max(16) },
      factory: () => '',
    },
    lastCheckInDate: {
      required: false,
      fillable: true,
      default: '',
      validation: { rule: schema.string().max(16) },
      factory: () => '',
    },
    totalDailyWins: {
      required: true,
      fillable: true,
      default: 0,
      validation: { rule: schema.number().integer().min(0).max(100000) },
      factory: () => 0,
    },
    totalContractsClaimed: {
      required: true,
      fillable: true,
      default: 0,
      validation: { rule: schema.number().integer().min(0).max(100000) },
      factory: () => 0,
    },
    dailyRerollDate: {
      required: false,
      fillable: true,
      default: '',
      validation: { rule: schema.string().max(16) },
      factory: () => '',
    },
    dailyRerollCount: {
      required: true,
      fillable: true,
      default: 0,
      validation: { rule: schema.number().integer().min(0).max(10) },
      factory: () => 0,
    },
    timezone: {
      required: true,
      fillable: true,
      default: 'UTC',
      validation: { rule: schema.string().max(64) },
      factory: () => 'UTC',
    },
    locale: {
      required: true,
      fillable: true,
      default: 'en',
      validation: { rule: schema.enum(['en', 'de']) },
      factory: () => 'en',
    },
    quietHoursStart: {
      required: true,
      fillable: true,
      default: '22:00',
      validation: { rule: schema.string().max(8) },
      factory: () => '22:00',
    },
    quietHoursEnd: {
      required: true,
      fillable: true,
      default: '08:00',
      validation: { rule: schema.string().max(8) },
      factory: () => '08:00',
    },
    urgentRaidBypassQuiet: {
      required: true,
      fillable: true,
      default: false,
      validation: { rule: schema.boolean() },
      factory: () => false,
    },
    winBackStage: {
      required: true,
      fillable: true,
      default: 0,
      validation: { rule: schema.number().integer().min(0).max(5) },
      factory: () => 0,
    },
    winBackNextAt: {
      required: false,
      fillable: true,
      default: '',
      validation: { rule: schema.string().max(64) },
      factory: () => '',
    },
    lastActiveAt: {
      required: true,
      fillable: true,
      default: '',
      validation: { rule: schema.string().max(64) },
      factory: () => new Date().toISOString(),
    },
  },
} as const)
