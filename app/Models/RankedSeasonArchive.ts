import { defineModel } from '@stacksjs/orm'
import { schema } from '@stacksjs/validation'

export default defineModel({
  name: 'RankedSeasonArchive',
  table: 'ranked_season_archives',
  primaryKey: 'id',
  autoIncrement: true,
  traits: {
    useTimestamps: true,
  },
  attributes: {
    seasonKey: {
      fillable: true,
      validation: { rule: schema.string().min(1).max(40) },
    },
    seasonName: {
      fillable: true,
      validation: { rule: schema.string().min(1).max(120) },
    },
    userId: {
      fillable: true,
      validation: { rule: schema.number().min(1) },
    },
    finalElo: {
      fillable: true,
      validation: { rule: schema.number().min(0) },
    },
    divisionLabel: {
      fillable: true,
      validation: { rule: schema.string().min(1).max(48) },
    },
    wins: {
      default: 0,
      fillable: true,
      validation: { rule: schema.number().min(0) },
    },
    losses: {
      default: 0,
      fillable: true,
      validation: { rule: schema.number().min(0) },
    },
    archivedAt: {
      fillable: true,
      validation: { rule: schema.string().min(1).max(64) },
    },
  },
})
