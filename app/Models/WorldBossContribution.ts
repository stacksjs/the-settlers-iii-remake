import { defineModel } from '@stacksjs/orm'
import { schema } from '@stacksjs/validation'

export default defineModel({
  name: 'WorldBossContribution',
  table: 'world_boss_contributions',
  primaryKey: 'id',
  autoIncrement: true,
  traits: { useTimestamps: false },
  attributes: {
    bossId: { validation: { rule: schema.number() } },
    userId: { validation: { rule: schema.number() } },
    playerName: { default: 'Commander', validation: { rule: schema.string().max(64) } },
    guildTag: { default: '', validation: { rule: schema.string().max(8) } },
    damageDealt: { default: 0, validation: { rule: schema.number() } },
    strikesCount: { default: 0, validation: { rule: schema.number() } },
    lastStrikeAt: { default: '', validation: { rule: schema.string() } },
  },
})
