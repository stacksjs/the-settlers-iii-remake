import { defineModel } from '@stacksjs/orm'
import { schema } from '@stacksjs/validation'

export default defineModel({
  name: 'PlayerProfile',
  table: 'player_profiles',
  primaryKey: 'id',
  autoIncrement: true,

  traits: {
    useTimestamps: true,
  },

  belongsTo: [
    { model: 'User', foreignKey: 'user_id', relationName: 'user', onDelete: 'cascade' },
  ],

  indexes: [
    { name: 'idx_profiles_user_id', columns: ['user_id'], unique: true },
    { name: 'idx_profiles_handle', columns: ['handle'], unique: true },
    { name: 'idx_profiles_public_seen', columns: ['is_public', 'last_seen_at'] },
    { name: 'idx_profiles_public_elo', columns: ['is_public', 'elo_rating'] },
  ],

  attributes: {
    handle: {
      required: true,
      unique: true,
      fillable: true,
      validation: { rule: schema.string().min(2).max(28) },
      factory: faker => faker.internet.username().toLowerCase().replace(/[^a-z0-9-]/g, '-').slice(0, 24),
    },
    displayName: {
      required: true,
      fillable: true,
      validation: { rule: schema.string().min(1).max(64) },
      factory: faker => faker.person.firstName(),
    },
    favoriteCiv: {
      required: true,
      fillable: true,
      default: 'roman',
      validation: { rule: schema.enum(['roman', 'egyptian', 'asian', 'amazon']) },
      factory: faker => faker.helpers.arrayElement(['roman', 'egyptian', 'asian', 'amazon']),
    },
    motto: {
      required: true,
      fillable: true,
      default: '',
      validation: { rule: schema.string().max(120) },
      factory: () => 'Build wisely, defend the frontier.',
    },
    bio: {
      required: true,
      fillable: true,
      default: '',
      validation: { rule: schema.string().max(400) },
      factory: () => '',
    },
    bannerStyle: {
      required: true,
      fillable: true,
      default: 'imperial',
      validation: { rule: schema.enum(['imperial', 'nile', 'jade', 'amazon', 'olympus', 'pharaoh', 'celestial', 'grove', 'obsidian']) },
      factory: faker => faker.helpers.arrayElement(['imperial', 'nile', 'jade', 'amazon']),
    },
    equippedTitle: {
      required: false,
      fillable: true,
      default: '',
      validation: { rule: schema.string().max(48) },
      factory: () => '',
    },
    equippedFrame: {
      required: false,
      fillable: true,
      default: '',
      validation: { rule: schema.string().max(32) },
      factory: () => '',
    },
    guildTag: {
      required: false,
      fillable: true,
      default: '',
      validation: { rule: schema.string().max(8) },
      factory: () => '',
    },
    guildTagChangedAt: {
      required: false,
      fillable: true,
      default: '',
      validation: { rule: schema.string().max(64) },
      factory: () => '',
    },
    eloRating: {
      required: false,
      fillable: true,
      default: 1200,
      validation: { rule: schema.number().integer().min(600).max(3000) },
      factory: () => 1200,
    },
    rankedWins: {
      required: false,
      fillable: true,
      default: 0,
      validation: { rule: schema.number().integer().min(0).max(100000) },
      factory: () => 0,
    },
    rankedLosses: {
      required: false,
      fillable: true,
      default: 0,
      validation: { rule: schema.number().integer().min(0).max(100000) },
      factory: () => 0,
    },
    isPublic: {
      required: true,
      fillable: true,
      default: true,
      validation: { rule: schema.boolean() },
      factory: () => true,
    },
    allowFriendRequests: {
      required: true,
      fillable: true,
      default: true,
      validation: { rule: schema.boolean() },
      factory: () => true,
    },
    statusMessage: {
      required: true,
      fillable: true,
      default: '',
      validation: { rule: schema.string().max(80) },
      factory: () => '',
    },
    lastSeenAt: {
      required: true,
      fillable: true,
      validation: { rule: schema.string().max(64) },
      factory: () => new Date().toISOString(),
    },
  },
} as const)
