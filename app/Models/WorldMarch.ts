import { defineModel } from '@stacksjs/orm'
import { schema } from '@stacksjs/validation'

export default defineModel({
  name: 'WorldMarch',
  table: 'world_marches',
  primaryKey: 'id',
  autoIncrement: true,

  traits: {
    useTimestamps: true,
  },

  belongsTo: [
    { model: 'User', foreignKey: 'user_id', relationName: 'user', onDelete: 'cascade' },
  ],

  indexes: [
    { name: 'idx_world_marches_status_arrives', columns: ['status', 'arrives_at'] },
    { name: 'idx_world_marches_target_kingdom', columns: ['target_kingdom_id', 'status'] },
    { name: 'idx_world_marches_source_status', columns: ['source_kingdom_id', 'status'] },
    { name: 'idx_world_marches_status_updated', columns: ['status', 'updated_at'] },
    { name: 'idx_world_marches_user_status', columns: ['user_id', 'status'] },
    { name: 'idx_world_marches_rally', columns: ['rally_id'] },
  ],

  attributes: {
    sourceKingdomId: {
      required: true,
      fillable: true,
      validation: { rule: schema.number().integer().min(1) },
      factory: () => 1,
    },
    targetKingdomId: {
      required: false,
      fillable: true,
      default: 0,
      validation: { rule: schema.number().integer().min(0) },
      factory: () => 0,
    },
    targetLandmarkId: {
      required: false,
      fillable: true,
      default: 0,
      validation: { rule: schema.number().integer().min(0) },
      factory: () => 0,
    },
    targetX: {
      required: true,
      fillable: true,
      validation: { rule: schema.number().integer() },
      factory: () => 4,
    },
    targetY: {
      required: true,
      fillable: true,
      validation: { rule: schema.number().integer() },
      factory: () => 4,
    },
    kind: {
      required: true,
      fillable: true,
      validation: {
        rule: schema.enum([
          'scout',
          'raid',
          'revenge_raid',
          'reinforce',
          'rally_attack',
          'trade_caravan',
          'naval_expedition',
          'naval_transfer',
          'colonize',
          'landmark_capture',
          'return',
        ]),
      },
      factory: () => 'scout',
    },
    routeId: {
      required: false,
      fillable: true,
      default: '',
      validation: { rule: schema.string().max(48) },
      factory: () => '',
    },
    unitsJson: {
      required: true,
      fillable: true,
      default: '{}',
      validation: { rule: schema.string().max(8192) },
      factory: () => '{}',
    },
    cargoJson: {
      required: true,
      fillable: true,
      default: '{}',
      validation: { rule: schema.string().max(8192) },
      factory: () => '{}',
    },
    blessingId: {
      required: false,
      fillable: true,
      default: 'none',
      validation: { rule: schema.string().max(32) },
      factory: () => 'none',
    },
    rallyId: {
      required: false,
      fillable: true,
      default: '',
      validation: { rule: schema.string().max(48) },
      factory: () => '',
    },
    departsAt: {
      required: true,
      fillable: true,
      validation: { rule: schema.string().max(64) },
      factory: () => new Date().toISOString(),
    },
    arrivesAt: {
      required: true,
      fillable: true,
      validation: { rule: schema.string().max(64) },
      factory: () => new Date().toISOString(),
    },
    status: {
      required: true,
      fillable: true,
      default: 'marching',
      validation: { rule: schema.enum(['rallying', 'marching', 'stationed', 'returning', 'resolved', 'cancelled']) },
      factory: () => 'marching',
    },
    revengeForReportId: {
      required: false,
      fillable: true,
      default: 0,
      validation: { rule: schema.number().integer().min(0) },
      factory: () => 0,
    },
    liveActivityToken: {
      required: false,
      fillable: true,
      hidden: true,
      encrypted: true,
      default: '',
      validation: { rule: schema.string().max(512) },
      factory: () => '',
    },
    rallyContributionsJson: {
      required: false,
      fillable: true,
      default: '[]',
      validation: { rule: schema.string().max(16384) },
      factory: () => '[]',
    },
    rallyClosesAt: {
      required: false,
      fillable: true,
      default: '',
      validation: { rule: schema.string().max(64) },
      factory: () => '',
    },
    stance: {
      required: false,
      fillable: true,
      default: 'balanced',
      validation: { rule: schema.enum(['balanced', 'phalanx', 'volley-screen', 'siege-breach']) },
      factory: () => 'balanced',
    },
  },
} as const)
