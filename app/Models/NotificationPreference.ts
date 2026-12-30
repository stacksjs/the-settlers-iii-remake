import { defineModel } from '@stacksjs/orm'
import { schema } from '@stacksjs/validation'

export default defineModel({
  name: 'NotificationPreference',
  table: 'notification_preferences',
  primaryKey: 'id',
  autoIncrement: true,

  traits: {
    useTimestamps: true,
    gdpr: { erasure: 'delete', basis: 'consent', purpose: 'Notification channel preferences' },
  },

  belongsTo: [
    { model: 'User', foreignKey: 'user_id', relationName: 'user', onDelete: 'cascade' },
  ],

  indexes: [
    { name: 'idx_notification_preferences_unique', columns: ['user_id', 'channel', 'category'], unique: true },
    { name: 'idx_notification_preferences_user', columns: ['user_id'] },
  ],

  attributes: {
    channel: {
      required: true,
      fillable: true,
      validation: { rule: schema.enum(['email', 'sms', 'chat', 'database', 'push', 'broadcast']) },
      factory: () => 'database',
    },
    enabled: {
      required: true,
      fillable: true,
      default: true,
      validation: { rule: schema.boolean() },
      factory: () => true,
    },
    category: {
      required: false,
      fillable: true,
      default: 'global',
      validation: { rule: schema.string().max(64) },
      factory: () => 'global',
    },
  },
} as const)
