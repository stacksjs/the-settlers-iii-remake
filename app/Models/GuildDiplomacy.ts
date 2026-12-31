import { defineModel } from '@stacksjs/orm'
import { schema } from '@stacksjs/validation'

export default defineModel({
  name: 'GuildDiplomacy',
  table: 'guild_diplomacies',
  primaryKey: 'id',
  autoIncrement: true,

  indexes: [
    { name: 'idx_guild_diplomacies_pair', columns: ['guild_a', 'guild_b'], unique: true },
  ],

  attributes: {
    guildA: {
      required: true,
      fillable: true,
      validation: { rule: schema.string().min(2).max(12) },
      factory: () => 'ROMA',
    },
    guildB: {
      required: true,
      fillable: true,
      validation: { rule: schema.string().min(2).max(12) },
      factory: () => 'NILE',
    },
    stance: {
      required: true,
      fillable: true,
      default: 'neutral',
      validation: { rule: schema.enum(['neutral', 'allied', 'rival']) },
      factory: () => 'neutral',
    },
    updatedByUserId: {
      required: true,
      fillable: true,
      default: 0,
      validation: { rule: schema.number().integer().min(0) },
      factory: () => 0,
    },
    pendingFromGuild: {
      required: false,
      fillable: true,
      default: '',
      validation: { rule: schema.string().max(12) },
      factory: () => '',
    },
    acceptedAt: {
      required: false,
      fillable: true,
      default: '',
      validation: { rule: schema.string().max(64) },
      factory: () => '',
    },
  },
} as const)
