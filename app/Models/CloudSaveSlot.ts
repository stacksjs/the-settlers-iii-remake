import { defineModel } from '@stacksjs/orm'
import { schema } from '@stacksjs/validation'

export default defineModel({
  name: 'CloudSaveSlot',
  table: 'cloud_save_slots',
  primaryKey: 'id',
  autoIncrement: true,
  traits: { useTimestamps: true },
  attributes: {
    userId: { fillable: true, validation: { rule: schema.number().min(1) } },
    slot: { fillable: true, validation: { rule: schema.number().min(1).max(8) } },
    label: { default: 'Settlement', fillable: true, validation: { rule: schema.string().max(120) } },
    civilization: { default: 'roman', fillable: true, validation: { rule: schema.string().max(32) } },
    mapName: { default: '', fillable: true, validation: { rule: schema.string().max(120) } },
    saveJson: { fillable: true, validation: { rule: schema.string() } },
  },
})
