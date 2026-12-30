import { defineModel } from '@stacksjs/orm'
import { schema } from '@stacksjs/validation'

export default defineModel({
  name: 'WorldLandmark',
  table: 'world_landmarks',
  primaryKey: 'id',
  autoIncrement: true,

  traits: {
    useTimestamps: true,
  },

  indexes: [
    { name: 'idx_world_landmarks_xy', columns: ['world_x', 'world_y'], unique: true },
    { name: 'idx_world_landmarks_region', columns: ['region_id', 'kind'] },
  ],

  attributes: {
    regionId: {
      required: true,
      fillable: true,
      validation: { rule: schema.number().integer().min(1) },
      factory: () => 1,
    },
    worldX: {
      required: true,
      fillable: true,
      validation: { rule: schema.number().integer() },
      factory: () => 6,
    },
    worldY: {
      required: true,
      fillable: true,
      validation: { rule: schema.number().integer() },
      factory: () => 6,
    },
    kind: {
      required: true,
      fillable: true,
      validation: { rule: schema.enum(['oasis', 'barbarian_camp', 'ancient_tower', 'regional_monument', 'world_wonder']) },
      factory: () => 'oasis',
    },
    tier: {
      required: true,
      fillable: true,
      default: 1,
      validation: { rule: schema.number().integer().min(1).max(20) },
      factory: () => 1,
    },
    name: {
      required: true,
      fillable: true,
      validation: { rule: schema.string().max(80) },
      factory: () => 'Golden Oasis',
    },
    seed: {
      required: true,
      fillable: true,
      validation: { rule: schema.number().integer().min(1) },
      factory: () => 101,
    },
    ownerUserId: {
      required: false,
      fillable: true,
      default: 0,
      validation: { rule: schema.number().integer().min(0) },
      factory: () => 0,
    },
    ownerKingdomId: {
      required: false,
      fillable: true,
      default: 0,
      validation: { rule: schema.number().integer().min(0) },
      factory: () => 0,
    },
    ownerGuildTag: {
      required: false,
      fillable: true,
      default: '',
      validation: { rule: schema.string().max(12) },
      factory: () => '',
    },
    garrisonJson: {
      required: true,
      fillable: true,
      default: '{}',
      validation: { rule: schema.string().max(4096) },
      factory: () => '{}',
    },
    yieldGood: {
      required: true,
      fillable: true,
      default: 'goldOre',
      validation: { rule: schema.string().max(32) },
      factory: () => 'goldOre',
    },
    yieldPerHour: {
      required: true,
      fillable: true,
      default: 20,
      validation: { rule: schema.number().integer().min(0) },
      factory: () => 20,
    },
    shieldUntil: {
      required: false,
      fillable: true,
      default: '',
      validation: { rule: schema.string().max(64) },
      factory: () => '',
    },
    respawnsAt: {
      required: false,
      fillable: true,
      default: '',
      validation: { rule: schema.string().max(64) },
      factory: () => '',
    },
  },
} as const)
