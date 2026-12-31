import { defineModel } from '@stacksjs/orm'
import { schema } from '@stacksjs/validation'

export default defineModel({
  name: 'UserSanction',
  table: 'user_sanctions',
  primaryKey: 'id',
  autoIncrement: true,
  traits: {
    useTimestamps: true,
    gdpr: { erasure: 'delete', basis: 'legitimate_interests', purpose: 'Moderation enforcement and account suspension records' },
  },
  indexes: [
    { name: 'idx_user_sanctions_user', columns: ['user_id', 'kind'] },
  ],
  attributes: {
    userId: { required: true, fillable: true, validation: { rule: schema.number().min(1) } },
    kind: { required: true, fillable: true, validation: { rule: schema.string().max(16) } },
    reason: { default: '', fillable: true, validation: { rule: schema.string().max(400) } },
    expiresAt: { fillable: true, validation: { rule: schema.string().max(64).optional() } },
    createdBy: { default: 0, fillable: true, validation: { rule: schema.number().min(0) } },
  },
})
