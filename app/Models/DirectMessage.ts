import { defineModel } from '@stacksjs/orm'
import { schema } from '@stacksjs/validation'

export default defineModel({
  name: 'DirectMessage',
  table: 'direct_messages',
  primaryKey: 'id',
  autoIncrement: true,

  traits: {
    useTimestamps: true,
  },

  belongsTo: [
    { model: 'User', foreignKey: 'sender_id', relationName: 'sender', onDelete: 'cascade' },
    { model: 'User', foreignKey: 'recipient_id', relationName: 'recipient', onDelete: 'cascade' },
  ],

  indexes: [
    { name: 'idx_dm_pair', columns: ['sender_id', 'recipient_id', 'id'] },
    { name: 'idx_dm_pair_rev', columns: ['recipient_id', 'sender_id', 'id'] },
    { name: 'idx_dm_unread', columns: ['recipient_id', 'read_at'] },
  ],

  attributes: {
    body: {
      required: true,
      fillable: true,
      validation: { rule: schema.string().min(1).max(320) },
      factory: () => 'Ready for a 2v2 skirmish?',
    },
    roomCode: {
      required: true,
      fillable: true,
      default: '',
      validation: { rule: schema.string().max(12) },
      factory: () => '',
    },
    readAt: {
      nullable: true,
      fillable: true,
      validation: { rule: schema.string().max(64) },
      factory: () => null,
    },
  },
} as const)
