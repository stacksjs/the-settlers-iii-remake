import { defineModel } from '@stacksjs/orm'
import { schema } from '@stacksjs/validation'

export default defineModel({
  name: 'WorldBoss',
  table: 'world_bosses',
  primaryKey: 'id',
  autoIncrement: true,
  traits: { useTimestamps: false },
  attributes: {
    bossKey: { unique: true, validation: { rule: schema.string().max(64) } },
    name: { validation: { rule: schema.string().max(120) } },
    maxHp: { default: 250000, validation: { rule: schema.number() } },
    currentHp: { default: 250000, validation: { rule: schema.number() } },
    status: { default: 'active', validation: { rule: schema.string().max(24) } },
    milestonesPaidJson: { default: '[]', validation: { rule: schema.string() } },
    spawnedAt: { validation: { rule: schema.string() } },
    endsAt: { validation: { rule: schema.string() } },
    defeatedAt: { default: '', validation: { rule: schema.string() } },
  },
})
