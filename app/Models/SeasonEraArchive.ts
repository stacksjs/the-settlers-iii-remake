import { defineModel } from '@stacksjs/orm'
import { schema } from '@stacksjs/validation'

export default defineModel({
  name: 'SeasonEraArchive',
  table: 'season_era_archives',
  primaryKey: 'id',
  autoIncrement: true,

  indexes: [
    { name: 'idx_season_era_archives_user_season', columns: ['user_id', 'season_id'], unique: true },
  ],

  attributes: {
    userId: {
      required: true,
      fillable: true,
      validation: { rule: schema.number().integer().min(1) },
      factory: () => 1,
    },
    seasonId: {
      required: true,
      fillable: true,
      validation: { rule: schema.string().max(64) },
      factory: () => 's1-awakening',
    },
    seasonName: {
      required: true,
      fillable: true,
      validation: { rule: schema.string().max(96) },
      factory: () => 'Season I: The Emerald Awakening',
    },
    finalTier: {
      required: true,
      fillable: true,
      default: 0,
      validation: { rule: schema.number().integer().min(0).max(20) },
      factory: () => 0,
    },
    finalRenown: {
      required: true,
      fillable: true,
      default: 0,
      validation: { rule: schema.number().integer().min(0) },
      factory: () => 0,
    },
    peakStreak: {
      required: true,
      fillable: true,
      default: 0,
      validation: { rule: schema.number().integer().min(0) },
      factory: () => 0,
    },
    trophyLabel: {
      required: false,
      fillable: true,
      default: '',
      validation: { rule: schema.string().max(96) },
      factory: () => '',
    },
    archivedAt: {
      required: true,
      fillable: true,
      validation: { rule: schema.string().max(64) },
      factory: () => new Date().toISOString(),
    },
  },
} as const)
