import { defineModel } from '@stacksjs/orm'
import { schema } from '@stacksjs/validation'

export default defineModel({
  name: 'WorkshopMap',
  table: 'workshop_maps',
  primaryKey: 'id',
  autoIncrement: true,

  traits: {
    useTimestamps: true,
  },

  belongsTo: [
    { model: 'User', onDelete: 'cascade' },
  ],

  indexes: [
    { name: 'idx_workshop_maps_upvotes', columns: ['upvotes', 'plays'] },
    { name: 'idx_workshop_maps_players', columns: ['player_count', 'upvotes'] },
    { name: 'idx_workshop_maps_created', columns: ['created_at'] },
  ],

  attributes: {
    authorName: {
      required: true,
      fillable: true,
      validation: { rule: schema.string().min(1).max(64) },
      factory: faker => faker.person.firstName(),
    },
    title: {
      required: true,
      fillable: true,
      validation: { rule: schema.string().min(2).max(120) },
      factory: () => 'Alpine Valley',
    },
    description: {
      required: false,
      fillable: true,
      default: '',
      validation: { rule: schema.string().max(600) },
      factory: () => '',
    },
    width: {
      required: true,
      fillable: true,
      default: 48,
      validation: { rule: schema.number().integer().min(16).max(512) },
      factory: () => 48,
    },
    height: {
      required: true,
      fillable: true,
      default: 48,
      validation: { rule: schema.number().integer().min(16).max(512) },
      factory: () => 48,
    },
    playerCount: {
      required: true,
      fillable: true,
      default: 2,
      validation: { rule: schema.number().integer().min(1).max(8) },
      factory: () => 2,
    },
    goalCount: {
      required: true,
      fillable: true,
      default: 0,
      validation: { rule: schema.number().integer().min(0).max(64) },
      factory: () => 0,
    },
    tags: {
      required: false,
      fillable: true,
      default: '',
      validation: { rule: schema.string().max(180) },
      factory: () => '',
    },
    scenarioJson: {
      required: true,
      fillable: true,
      validation: { rule: schema.string().min(2) },
      factory: () => '{}',
    },
    upvotes: {
      required: true,
      fillable: true,
      default: 0,
      validation: { rule: schema.number().integer().min(0).max(10000000) },
      factory: () => 0,
    },
    plays: {
      required: true,
      fillable: true,
      default: 0,
      validation: { rule: schema.number().integer().min(0).max(10000000) },
      factory: () => 0,
    },
  },
} as const)
