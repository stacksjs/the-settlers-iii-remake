import { defineModel } from '@stacksjs/orm'
import { schema } from '@stacksjs/validation'

export default defineModel({
  name: 'CloudSaveSlot',
  table: 'cloud_save_slots',
  primaryKey: 'id',
  autoIncrement: true,
  traits: {
    useTimestamps: true,
    gdpr: { erasure: 'delete', basis: 'contract', purpose: 'Player cloud-synced settlement save slots' },
  },
  indexes: [
    { name: 'idx_cloud_save_slots_user_slot', columns: ['user_id', 'slot'], unique: true },
    { name: 'idx_cloud_save_slots_user', columns: ['user_id'] },
  ],
  attributes: {
    userId: { required: true, fillable: true, validation: { rule: schema.number().min(1) } },
    slot: { required: true, fillable: true, validation: { rule: schema.number().min(1).max(8) } },
    label: { default: 'Settlement', fillable: true, validation: { rule: schema.string().max(120) } },
    mapName: { default: '', fillable: true, validation: { rule: schema.string().max(120) } },
    civilization: { default: 'roman', fillable: true, validation: { rule: schema.string().max(32) } },
    tick: { default: 0, fillable: true, validation: { rule: schema.number().min(0) } },
    payload: { default: '', fillable: true, validation: { rule: schema.string() } },
  },
})
