import { defineModel } from '@stacksjs/orm'
import { schema } from '@stacksjs/validation'

export default defineModel({
  name: 'RoomInvite',
  table: 'room_invites',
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
    { name: 'idx_room_invites_recipient', columns: ['recipient_id', 'dismissed', 'id'] },
  ],

  attributes: {
    roomCode: {
      required: true,
      fillable: true,
      validation: { rule: schema.string().min(5).max(12) },
      factory: () => 'AB23C',
    },
    note: {
      required: true,
      fillable: true,
      default: '',
      validation: { rule: schema.string().max(100) },
      factory: () => '2v2 Continent match',
    },
    dismissed: {
      required: true,
      fillable: true,
      default: false,
      validation: { rule: schema.boolean() },
      factory: () => false,
    },
  },
} as const)
