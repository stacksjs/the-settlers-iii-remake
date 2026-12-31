import { defineModel } from '@stacksjs/orm'
import { schema } from '@stacksjs/validation'

export default defineModel({
  name: 'GuildMessage',
  table: 'guild_messages',
  primaryKey: 'id',
  autoIncrement: true,

  indexes: [
    { name: 'idx_guild_messages_tag', columns: ['guild_tag', 'id'] },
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
      default: 0,
      validation: { rule: schema.number().integer().min(0) },
      factory: () => 1,
    },
    authorName: {
      required: true,
      fillable: true,
      validation: { rule: schema.string().max(64) },
      factory: () => 'Commander',
    },
    kind: {
      required: true,
      fillable: true,
      default: 'chat',
      validation: { rule: schema.enum(['chat', 'banner']) },
      factory: () => 'chat',
    },
    body: {
      required: true,
      fillable: true,
      validation: { rule: schema.string().min(1).max(320) },
      factory: () => 'Rally formed!',
    },
  },
} as const)
