import { defineModel } from '@stacksjs/orm'
import { schema } from '@stacksjs/validation'

export default defineModel({
  name: 'Friendship',
  table: 'friendships',
  primaryKey: 'id',
  autoIncrement: true,

  traits: {
    useTimestamps: true,
  },

  belongsTo: [
    { model: 'User', foreignKey: 'requester_id', relationName: 'requester', onDelete: 'cascade' },
    { model: 'User', foreignKey: 'addressee_id', relationName: 'addressee', onDelete: 'cascade' },
  ],

  indexes: [
    { name: 'idx_friendships_pair', columns: ['requester_id', 'addressee_id'], unique: true },
    { name: 'idx_friendships_addressee', columns: ['addressee_id', 'status'] },
    { name: 'idx_friendships_requester', columns: ['requester_id', 'status'] },
  ],

  attributes: {
    status: {
      required: true,
      fillable: true,
      default: 'pending',
      validation: { rule: schema.enum(['pending', 'accepted', 'blocked']) },
      factory: () => 'pending',
    },
  },
} as const)
