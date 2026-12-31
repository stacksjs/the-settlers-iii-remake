import { defineModel } from '@stacksjs/orm'
import { schema } from '@stacksjs/validation'

export default defineModel({
  name: 'GuildDiplomacy',
  table: 'guild_diplomacies',
  primaryKey: 'id',
  autoIncrement: true,
  traits: {
    useTimestamps: true,
  },
  indexes: [
    { name: 'idx_guild_diplomacy_pair', columns: ['guild_a', 'guild_b'], unique: true },
  ],
  attributes: {
    guildA: { required: true, fillable: true, validation: { rule: schema.string().max(16) } },
    guildB: { required: true, fillable: true, validation: { rule: schema.string().max(16) } },
    stance: { default: 'neutral', fillable: true, validation: { rule: schema.string().max(24) } },
    updatedByUserId: { default: 0, fillable: true, validation: { rule: schema.number().min(0) } },
  },
})
