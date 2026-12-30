import { defineModel } from '@stacksjs/orm'
import { schema } from '@stacksjs/validation'

export default defineModel({
  name: 'PushDevice',
  table: 'push_devices',
  primaryKey: 'id',
  autoIncrement: true,

  traits: {
    useTimestamps: true,
    gdpr: { erasure: 'delete', basis: 'consent', purpose: 'Opt-in push notification device tokens' },
  },

  belongsTo: [
    { model: 'User', foreignKey: 'user_id', relationName: 'user', onDelete: 'cascade' },
  ],

  indexes: [
    { name: 'idx_push_devices_user_hash', columns: ['user_id', 'token_hash'], unique: true },
  ],

  attributes: {
    platform: {
      required: true,
      fillable: true,
      validation: { rule: schema.enum(['web', 'ios', 'android', 'macos']) },
      factory: () => 'web',
    },
    driver: {
      required: true,
      fillable: true,
      validation: { rule: schema.enum(['web-push', 'apns', 'fcm', 'expo']) },
      factory: () => 'web-push',
    },
    tokenHash: {
      required: true,
      fillable: true,
      validation: { rule: schema.string().max(128) },
      factory: () => 'hash-placeholder',
    },
    endpointOrToken: {
      required: true,
      fillable: true,
      hidden: true,
      encrypted: true,
      validation: { rule: schema.string().max(2048) },
      factory: () => 'https://push.example/endpoint',
    },
    p256dh: {
      required: false,
      fillable: true,
      hidden: true,
      encrypted: true,
      default: '',
      validation: { rule: schema.string().max(512) },
      factory: () => '',
    },
    authSecret: {
      required: false,
      fillable: true,
      hidden: true,
      encrypted: true,
      default: '',
      validation: { rule: schema.string().max(256) },
      factory: () => '',
    },
    userAgent: {
      required: false,
      fillable: true,
      default: '',
      validation: { rule: schema.string().max(255) },
      factory: () => '',
    },
    lastDeliveredAt: {
      required: false,
      fillable: true,
      default: '',
      validation: { rule: schema.string().max(64) },
      factory: () => '',
    },
    failedCount: {
      required: true,
      fillable: true,
      default: 0,
      validation: { rule: schema.number().integer().min(0).max(50) },
      factory: () => 0,
    },
  },
} as const)
