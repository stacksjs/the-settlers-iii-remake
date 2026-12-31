import { defineModel } from '@stacksjs/orm'
import { schema } from '@stacksjs/validation'

export default defineModel({
  name: 'GuildMembership',
  table: 'guild_memberships',
  primaryKey: 'id',
  autoIncrement: true,

  indexes: [
    { name: 'idx_guild_memberships_tag_user', columns: ['guild_tag', 'user_id'], unique: true },
  ],

  attributes: {
    guildTag: {
      required: true,
      fillable: true,
      validation: { rule: schema.string().min(2).max(12) },
      factory: () => 'ROMA',
    },
    userId: {
      required: true,
      fillable: true,
      validation: { rule: schema.number().integer().min(1) },
      factory: () => 1,
    },
    role: {
      required: true,
      fillable: true,
      default: 'member',
      validation: { rule: schema.enum(['founder', 'officer', 'member']) },
      factory: () => 'member',
    },
    joinedAt: {
      required: true,
      fillable: true,
      validation: { rule: schema.string().max(64) },
      factory: () => new Date().toISOString(),
    },
  },
} as const)
