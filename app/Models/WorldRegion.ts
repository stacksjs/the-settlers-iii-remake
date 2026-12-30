import { defineModel } from '@stacksjs/orm'
import { schema } from '@stacksjs/validation'

export default defineModel({
  name: 'WorldRegion',
  table: 'world_regions',
  primaryKey: 'id',
  autoIncrement: true,

  traits: {
    useTimestamps: true,
  },

  indexes: [
    { name: 'idx_world_regions_spiral', columns: ['spiral_index'], unique: true },
    { name: 'idx_world_regions_coords', columns: ['rx', 'ry'], unique: true },
    { name: 'idx_world_regions_ring', columns: ['ring', 'settlement_count'] },
  ],

  attributes: {
    spiralIndex: {
      required: true,
      fillable: true,
      unique: true,
      validation: { rule: schema.number().integer().min(0) },
      factory: () => 0,
    },
    rx: {
      required: true,
      fillable: true,
      validation: { rule: schema.number().integer() },
      factory: () => 0,
    },
    ry: {
      required: true,
      fillable: true,
      validation: { rule: schema.number().integer() },
      factory: () => 0,
    },
    ring: {
      required: true,
      fillable: true,
      default: 0,
      validation: { rule: schema.number().integer().min(0) },
      factory: () => 0,
    },
    name: {
      required: true,
      fillable: true,
      validation: { rule: schema.string().max(80) },
      factory: () => 'The Imperial Sanctuary',
    },
    biome: {
      required: true,
      fillable: true,
      default: 'heartland',
      validation: { rule: schema.string().max(32) },
      factory: () => 'heartland',
    },
    seed: {
      required: true,
      fillable: true,
      validation: { rule: schema.number().integer().min(1) },
      factory: () => 10001,
    },
    settlementCount: {
      required: true,
      fillable: true,
      default: 0,
      validation: { rule: schema.number().integer().min(0) },
      factory: () => 0,
    },
    maxSettlements: {
      required: true,
      fillable: true,
      default: 24,
      validation: { rule: schema.number().integer().min(4).max(128) },
      factory: () => 24,
    },
    monumentOwnerGuildTag: {
      required: false,
      fillable: true,
      default: '',
      validation: { rule: schema.string().max(12) },
      factory: () => '',
    },
    monumentCapturedAt: {
      required: false,
      fillable: true,
      default: '',
      validation: { rule: schema.string().max(64) },
      factory: () => '',
    },
  },
} as const)
