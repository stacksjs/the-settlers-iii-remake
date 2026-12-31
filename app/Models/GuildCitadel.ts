import { defineModel } from '@stacksjs/orm'
import { schema } from '@stacksjs/validation'

export default defineModel({
  name: 'GuildCitadel',
  table: 'guild_citadels',
  primaryKey: 'id',
  autoIncrement: true,

  traits: {
    useTimestamps: true,
  },

  indexes: [
    { name: 'idx_guild_citadels_tag', columns: ['guild_tag'], unique: true },
  ],

  attributes: {
    guildTag: {
      required: true,
      fillable: true,
      unique: true,
      validation: { rule: schema.string().min(2).max(12) },
      factory: () => 'ROMA',
    },
    regionId: {
      required: true,
      fillable: true,
      default: 1,
      validation: { rule: schema.number().integer().min(1) },
      factory: () => 1,
    },
    worldX: {
      required: true,
      fillable: true,
      default: 8,
      validation: { rule: schema.number().integer() },
      factory: () => 8,
    },
    worldY: {
      required: true,
      fillable: true,
      default: 8,
      validation: { rule: schema.number().integer() },
      factory: () => 8,
    },
    wonderName: {
      required: true,
      fillable: true,
      default: 'Colossus of the Alliance',
      validation: { rule: schema.string().max(80) },
      factory: () => 'Colossus of the Alliance',
    },
    wonderStage: {
      required: true,
      fillable: true,
      default: 1,
      validation: { rule: schema.number().integer().min(1).max(99) },
      factory: () => 1,
    },
    progressJson: {
      required: true,
      fillable: true,
      default: '{}',
      validation: { rule: schema.string().max(8192) },
      factory: () => '{}',
    },
    festivalEndsAt: {
      required: false,
      fillable: true,
      default: '',
      validation: { rule: schema.string().max(64) },
      factory: () => '',
    },
    weeklyCampaignPoints: {
      required: true,
      fillable: true,
      default: 0,
      validation: { rule: schema.number().integer().min(0) },
      factory: () => 0,
    },
    weeklyCampaignWeekKey: {
      required: false,
      fillable: true,
      default: '',
      validation: { rule: schema.string().max(16) },
      factory: () => '',
    },
    contributorsJson: {
      required: true,
      fillable: true,
      default: '{}',
      validation: { rule: schema.string().max(16384) },
      factory: () => '{}',
    },
    motd: {
      required: false,
      fillable: true,
      default: '',
      validation: { rule: schema.string().max(240) },
      factory: () => '',
    },
    dailyDonationLogJson: {
      required: false,
      fillable: true,
      default: '{}',
      validation: { rule: schema.string().max(16384) },
      factory: () => '{}',
    },
    lastMonumentTickAt: {
      required: false,
      fillable: true,
      default: '',
      validation: { rule: schema.string().max(64) },
      factory: () => '',
    },
  },
} as const)
