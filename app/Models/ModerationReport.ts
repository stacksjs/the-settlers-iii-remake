import { defineModel } from '@stacksjs/orm'
import { schema } from '@stacksjs/validation'

export default defineModel({
  name: 'ModerationReport',
  table: 'moderation_reports',
  primaryKey: 'id',
  autoIncrement: true,
  traits: {
    useTimestamps: true,
    gdpr: { erasure: 'delete', basis: 'legitimate_interests', purpose: 'Community safety and abuse moderation reports' },
  },
  indexes: [
    { name: 'idx_moderation_reports_status', columns: ['status', 'id'] },
    { name: 'idx_moderation_reports_reporter', columns: ['reporter_user_id', 'target_type', 'target_id'] },
  ],
  attributes: {
    reporterUserId: { required: true, fillable: true, validation: { rule: schema.number().min(1) } },
    targetType: { required: true, fillable: true, validation: { rule: schema.string().max(32) } },
    targetId: { required: true, fillable: true, validation: { rule: schema.string().max(64) } },
    targetUserId: { default: 0, fillable: true, validation: { rule: schema.number().min(0) } },
    reason: { required: true, fillable: true, validation: { rule: schema.string().max(32) } },
    details: { default: '', fillable: true, validation: { rule: schema.string().max(500) } },
    status: { default: 'open', fillable: true, validation: { rule: schema.string().max(24) } },
  },
})
