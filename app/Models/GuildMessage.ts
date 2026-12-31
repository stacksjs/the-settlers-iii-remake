import { defineModel } from '@stacksjs/orm'
import { schema } from '@stacksjs/validation'

export default defineModel({
  name: 'GuildMessage',
  table: 'guild_messages',
  primaryKey: 'id',
  autoIncrement: true,
  traits: {
    useTimestamps: true,
    gdpr: { erasure: 'delete', basis: 'contract', purpose: 'In-game guild chat messages' },
  },
  indexes: [
    { name: 'idx_guild_messages_tag', columns: ['guild_tag', 'id'] },
  ],
  attributes: {
    guildTag: { required: true, fillable: true, validation: { rule: schema.string().max(16) } },
    userId: { default: 0, fillable: true, validation: { rule: schema.number().min(0) } },
    authorName: { required: true, fillable: true, validation: { rule: schema.string().max(64) } },
    kind: { default: 'chat', fillable: true, validation: { rule: schema.string().max(16) } },
    body: { required: true, fillable: true, validation: { rule: schema.string().max(320) } },
  },
})
