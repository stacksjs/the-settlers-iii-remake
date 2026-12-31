import { defineModel } from '@stacksjs/orm'
import { schema } from '@stacksjs/validation'

export default defineModel({
  name: 'DailyPuzzleRun',
  table: 'daily_puzzle_runs',
  primaryKey: 'id',
  autoIncrement: true,
  traits: {
    useTimestamps: true,
  },
  attributes: {
    dateKey: {
      fillable: true,
      validation: { rule: schema.string().min(10).max(10) },
    },
    userId: {
      fillable: true,
      validation: { rule: schema.number().min(1) },
    },
    playerName: {
      fillable: true,
      validation: { rule: schema.string().min(1).max(80) },
    },
    archetype: {
      fillable: true,
      validation: { rule: schema.string().min(1).max(40) },
    },
    seed: {
      fillable: true,
      validation: { rule: schema.number().min(0) },
    },
    durationSeconds: {
      fillable: true,
      validation: { rule: schema.number().min(1) },
    },
    score: {
      fillable: true,
      validation: { rule: schema.number().min(0) },
    },
    medal: {
      fillable: true,
      validation: { rule: schema.string().min(1).max(16) },
    },
    rewardClaimed: {
      default: 0,
      fillable: true,
      validation: { rule: schema.number().min(0).max(1) },
    },
  },
})
