import { defineModel } from '@stacksjs/orm'
import { schema } from '@stacksjs/validation'

export default defineModel({
  name: 'SeasonProgress',
  table: 'season_progresses',
  primaryKey: 'id',
  autoIncrement: true,

  traits: {
    useTimestamps: true,
  },

  belongsTo: [
    { model: 'User', foreignKey: 'user_id', relationName: 'user', onDelete: 'cascade' },
  ],

  indexes: [
    { name: 'idx_season_user_key', columns: ['user_id', 'season_key'], unique: true },
    { name: 'idx_season_guild_weekly', columns: ['season_key', 'guild_tag_snapshot', 'weekly_guild_renown'] },
  ],

  attributes: {
    seasonKey: {
      required: true,
      fillable: true,
      validation: { rule: schema.string().max(48) },
      factory: () => 'era-1-golden-tide',
    },
    renown: {
      required: true,
      fillable: true,
      default: 0,
      validation: { rule: schema.number().integer().min(0).max(1000000) },
      factory: () => 0,
    },
    tier: {
      required: true,
      fillable: true,
      default: 0,
      validation: { rule: schema.number().integer().min(0).max(50) },
      factory: () => 0,
    },
    claimedTiersJson: {
      required: true,
      fillable: true,
      default: '[]',
      validation: { rule: schema.string().max(2048) },
      factory: () => '[]',
    },
    unlockedCosmeticsJson: {
      required: true,
      fillable: true,
      default: '[]',
      validation: { rule: schema.string().max(8192) },
      factory: () => '[]',
    },
    guildTagSnapshot: {
      required: false,
      fillable: true,
      default: '',
      validation: { rule: schema.string().max(12) },
      factory: () => '',
    },
    weeklyGuildRenown: {
      required: true,
      fillable: true,
      default: 0,
      validation: { rule: schema.number().integer().min(0).max(1000000) },
      factory: () => 0,
    },
    weeklyGuildWeekKey: {
      required: false,
      fillable: true,
      default: '',
      validation: { rule: schema.string().max(16) },
      factory: () => '',
    },
  },
} as const)
