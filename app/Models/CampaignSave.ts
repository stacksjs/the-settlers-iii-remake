import { defineModel } from '@stacksjs/orm'
import { schema } from '@stacksjs/validation'

export default defineModel({
  name: 'CampaignSave',
  table: 'campaign_saves',
  primaryKey: 'id',
  autoIncrement: true,

  traits: {
    useTimestamps: true,
  },

  belongsTo: [
    { model: 'User', onDelete: 'cascade' },
  ],

  indexes: [
    { name: 'idx_campaign_saves_user', columns: ['user_id'], unique: true },
  ],

  attributes: {
    completedJson: {
      required: true,
      fillable: true,
      default: '[]',
      validation: { rule: schema.string().max(4000) },
      factory: () => '[]',
    },
    lastGroup: {
      required: false,
      fillable: true,
      default: '',
      validation: { rule: schema.string().max(40) },
      factory: () => 'roman',
    },
    totalWins: {
      required: true,
      fillable: true,
      default: 0,
      validation: { rule: schema.number().integer().min(0).max(500) },
      factory: () => 0,
    },
  },
} as const)
