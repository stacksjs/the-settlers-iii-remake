import { defineModel } from '@stacksjs/orm'
import { schema } from '@stacksjs/validation'

export default defineModel({
  name: 'RetentionFunnelEvent',
  table: 'retention_funnel_events',
  primaryKey: 'id',
  autoIncrement: true,
  traits: { useTimestamps: true },
  attributes: {
    userId: { fillable: true, validation: { rule: schema.number().min(1) } },
    milestone: { fillable: true, validation: { rule: schema.string().max(64) } },
    metaJson: { default: '{}', fillable: true, validation: { rule: schema.string() } },
    occurredAt: { fillable: true, validation: { rule: schema.string().max(64) } },
  },
})
