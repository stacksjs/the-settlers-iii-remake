import { defineModel } from '@stacksjs/orm'
import { schema } from '@stacksjs/validation'

export default defineModel({
  name: 'Highscore',
  table: 'highscores',
  primaryKey: 'id',
  autoIncrement: true,

  traits: {
    useTimestamps: true,
  },

  attributes: {
    userId: {
      fillable: true,
      validation: { rule: schema.number().min(1) },
    },
    playerName: {
      fillable: true,
      validation: { rule: schema.string().min(1).max(64) },
    },
    civilization: {
      fillable: true,
      validation: { rule: schema.string().min(3).max(16) },
    },
    mode: {
      fillable: true,
      validation: { rule: schema.string().min(3).max(24) },
    },
    mapName: {
      fillable: true,
      validation: { rule: schema.string().min(1).max(120) },
    },
    outcome: {
      fillable: true,
      validation: { rule: schema.string().min(3).max(16) },
    },
    score: {
      fillable: true,
      validation: { rule: schema.number().min(1).max(999999) },
    },
    settlers: {
      fillable: true,
      validation: { rule: schema.number().min(0).max(50000) },
    },
    buildings: {
      fillable: true,
      validation: { rule: schema.number().min(0).max(5000) },
    },
    territory: {
      fillable: true,
      validation: { rule: schema.number().min(0).max(1048576) },
    },
    goldBars: {
      fillable: true,
      validation: { rule: schema.number().min(0).max(50000) },
    },
    durationSeconds: {
      fillable: true,
      validation: { rule: schema.number().min(0).max(864000) },
    },
    checksum: {
      fillable: true,
      validation: { rule: schema.string().max(64) },
    },
  },
})
