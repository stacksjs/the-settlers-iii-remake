-- Declarative SQL migration for Wave T Eternal Empire Endgame tables (T1, T2, T6).
CREATE TABLE IF NOT EXISTS "world_bosses" (
  "id" INTEGER PRIMARY KEY AUTOINCREMENT,
  "boss_key" TEXT NOT NULL UNIQUE,
  "name" TEXT NOT NULL,
  "max_hp" INTEGER NOT NULL,
  "current_hp" INTEGER NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'active',
  "milestones_paid_json" TEXT NOT NULL DEFAULT '[]',
  "spawned_at" TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "ends_at" TEXT NOT NULL,
  "defeated_at" TEXT NOT NULL DEFAULT ''
);

CREATE TABLE IF NOT EXISTS "world_boss_contributions" (
  "id" INTEGER PRIMARY KEY AUTOINCREMENT,
  "boss_id" INTEGER NOT NULL,
  "user_id" INTEGER NOT NULL,
  "player_name" TEXT NOT NULL DEFAULT 'Commander',
  "guild_tag" TEXT NOT NULL DEFAULT '',
  "damage_dealt" INTEGER NOT NULL DEFAULT 0,
  "strikes_count" INTEGER NOT NULL DEFAULT 0,
  "last_strike_at" TEXT NOT NULL DEFAULT '',
  UNIQUE("boss_id", "user_id")
);
CREATE INDEX IF NOT EXISTS "idx_wb_contrib_boss_dmg" ON "world_boss_contributions" ("boss_id", "damage_dealt" DESC);

CREATE TABLE IF NOT EXISTS "standing_trade_routes" (
  "id" INTEGER PRIMARY KEY AUTOINCREMENT,
  "user_id" INTEGER NOT NULL,
  "source_kingdom_id" INTEGER NOT NULL,
  "target_kingdom_id" INTEGER NOT NULL,
  "good" TEXT NOT NULL,
  "amount" INTEGER NOT NULL DEFAULT 50,
  "min_reserve" INTEGER NOT NULL DEFAULT 100,
  "interval_minutes" INTEGER NOT NULL DEFAULT 60,
  "active" INTEGER NOT NULL DEFAULT 1,
  "last_dispatched_at" TEXT NOT NULL DEFAULT '',
  "last_skip_reason" TEXT NOT NULL DEFAULT '',
  "created_at" TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS "idx_trade_routes_user_active" ON "standing_trade_routes" ("user_id", "active");

CREATE TABLE IF NOT EXISTS "rival_guild_wars" (
  "id" INTEGER PRIMARY KEY AUTOINCREMENT,
  "week_key" TEXT NOT NULL,
  "guild_a" TEXT NOT NULL,
  "guild_b" TEXT NOT NULL,
  "points_a" INTEGER NOT NULL DEFAULT 0,
  "points_b" INTEGER NOT NULL DEFAULT 0,
  "settled" INTEGER NOT NULL DEFAULT 0,
  "updated_at" TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE("week_key", "guild_a", "guild_b")
);
