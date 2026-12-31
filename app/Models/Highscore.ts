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

  belongsTo: [
    { model: 'User', onDelete: 'cascade' },
  ],

  indexes: [
    { name: 'idx_highscores_mode_score', columns: ['mode', 'score'] },
    { name: 'idx_highscores_civ_score', columns: ['civilization', 'score'] },
    { name: 'idx_highscores_user_score', columns: ['user_id', 'score'] },
    { name: 'idx_highscores_user_checksum', columns: ['user_id', 'checksum', 'mode'] },
    { name: 'idx_highscores_campaign_speedrun', columns: ['campaign_slot', 'outcome', 'duration_seconds'] },
  ],

  attributes: {
    playerName: {
      required: true,
      fillable: true,
      validation: { rule: schema.string().min(1).max(64) },
      factory: faker => faker.person.firstName(),
    },
    civilization: {
      required: true,
      fillable: true,
      validation: { rule: schema.enum(['roman', 'egyptian', 'asian', 'amazon']) },
      factory: faker => faker.helpers.arrayElement(['roman', 'egyptian', 'asian', 'amazon']),
    },
    mode: {
      required: true,
      fillable: true,
      validation: { rule: schema.enum(['campaign', 'skirmish', 'multiplayer', 'original', 'sandbox']) },
      factory: faker => faker.helpers.arrayElement(['campaign', 'skirmish', 'multiplayer', 'original', 'sandbox']),
    },
    mapName: {
      required: true,
      fillable: true,
      validation: { rule: schema.string().min(1).max(120) },
      factory: () => 'Continent',
    },
    outcome: {
      required: true,
      fillable: true,
      default: 'won',
      validation: { rule: schema.enum(['won', 'milestone']) },
      factory: () => 'won',
    },
    score: {
      required: true,
      fillable: true,
      validation: { rule: schema.number().integer().min(1).max(999999) },
      factory: faker => faker.number.int({ min: 1500, max: 14000 }),
    },
    settlers: {
      required: true,
      fillable: true,
      default: 0,
      validation: { rule: schema.number().integer().min(0).max(50000) },
      factory: faker => faker.number.int({ min: 20, max: 200 }),
    },
    buildings: {
      required: true,
      fillable: true,
      default: 0,
      validation: { rule: schema.number().integer().min(0).max(5000) },
      factory: faker => faker.number.int({ min: 4, max: 45 }),
    },
    territory: {
      required: true,
      fillable: true,
      default: 0,
      validation: { rule: schema.number().integer().min(0).max(1048576) },
      factory: faker => faker.number.int({ min: 100, max: 1500 }),
    },
    goldBars: {
      required: true,
      fillable: true,
      default: 0,
      validation: { rule: schema.number().integer().min(0).max(50000) },
      factory: faker => faker.number.int({ min: 0, max: 25 }),
    },
    durationSeconds: {
      required: true,
      fillable: true,
      default: 0,
      validation: { rule: schema.number().integer().min(0).max(864000) },
      factory: faker => faker.number.int({ min: 300, max: 3600 }),
    },
    checksum: {
      required: true,
      fillable: true,
      default: '',
      validation: { rule: schema.string().max(64) },
      factory: () => '',
    },
    campaignSlot: {
      required: false,
      fillable: true,
      default: '',
      validation: { rule: schema.string().max(48) },
      factory: () => '',
    },
    replayJson: {
      required: false,
      fillable: true,
      default: '',
      validation: { rule: schema.string().max(524288) },
      factory: () => '',
    },
  },
} as const)
