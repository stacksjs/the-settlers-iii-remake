import { defineModel } from '@stacksjs/orm'
import { schema } from '@stacksjs/validation'

export default defineModel({
  name: 'WorldBossContribution',
  table: 'world_boss_contributions',
  primaryKey: 'id',
  autoIncrement: true,
  traits: {
    useTimestamps: true,
    gdpr: { erasure: 'delete', basis: 'contract', purpose: 'Cooperative World Boss damage contribution leaderboard' },
  },
  indexes: [
    { name: 'idx_wb_contrib_pair', columns: ['boss_id', 'user_id'], unique: true },
    { name: 'idx_wb_contrib_boss_dmg', columns: ['boss_id', 'damage_dealt'] },
  ],
  attributes: {
    bossId: { required: true, fillable: true, validation: { rule: schema.number().min(1) } },
    userId: { required: true, fillable: true, validation: { rule: schema.number().min(1) } },
    playerName: { default: 'Commander', fillable: true, validation: { rule: schema.string().max(80) } },
    guildTag: { default: '', fillable: true, validation: { rule: schema.string().max(16) } },
    damageDealt: { default: 0, fillable: true, validation: { rule: schema.number().min(0) } },
    strikesCount: { default: 0, fillable: true, validation: { rule: schema.number().min(0) } },
    lastStrikeAt: { default: '', fillable: true, validation: { rule: schema.string().max(64) } },
  },
})
