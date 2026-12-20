-- Daily Rewards Multi-Server PostgreSQL Schema (Randomized Role Ranges & Fun Daily Points)
-- Compatible with Neon PostgreSQL, Vercel Postgres, Supabase, and standard PostgreSQL 14+

-- 1. Per-server configuration (role IDs, min/max roll bounds per role, unit label, cooldown window)
--    Allows onboarding or transferring servers without changing code or redeploying.
CREATE TABLE IF NOT EXISTS guild_configs (
  guild_id VARCHAR(32) PRIMARY KEY,
  guild_name VARCHAR(100) NOT NULL DEFAULT '',
  environment VARCHAR(32) NOT NULL DEFAULT 'production',
  is_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  role_legend_id VARCHAR(32),
  role_elite_id VARCHAR(32),
  role_vip_id VARCHAR(32),
  min_legend INTEGER NOT NULL DEFAULT 2000 CHECK (min_legend >= 0),
  max_legend INTEGER NOT NULL DEFAULT 3000 CHECK (max_legend >= min_legend),
  min_elite INTEGER NOT NULL DEFAULT 1200 CHECK (min_elite >= 0),
  max_elite INTEGER NOT NULL DEFAULT 1800 CHECK (max_elite >= min_elite),
  min_vip INTEGER NOT NULL DEFAULT 600 CHECK (min_vip >= 0),
  max_vip INTEGER NOT NULL DEFAULT 900 CHECK (max_vip >= min_vip),
  min_default INTEGER NOT NULL DEFAULT 200 CHECK (min_default >= 0),
  max_default INTEGER NOT NULL DEFAULT 400 CHECK (max_default >= min_default),
  currency_symbol VARCHAR(24) NOT NULL DEFAULT 'pts',
  cooldown_hours INTEGER NOT NULL DEFAULT 24 CHECK (cooldown_hours >= 1 AND cooldown_hours <= 168),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Safe idempotent migration for existing Neon guild_configs tables
ALTER TABLE guild_configs ADD COLUMN IF NOT EXISTS min_legend INTEGER NOT NULL DEFAULT 2000;
ALTER TABLE guild_configs ADD COLUMN IF NOT EXISTS max_legend INTEGER NOT NULL DEFAULT 3000;
ALTER TABLE guild_configs ADD COLUMN IF NOT EXISTS min_elite INTEGER NOT NULL DEFAULT 1200;
ALTER TABLE guild_configs ADD COLUMN IF NOT EXISTS max_elite INTEGER NOT NULL DEFAULT 1800;
ALTER TABLE guild_configs ADD COLUMN IF NOT EXISTS min_vip INTEGER NOT NULL DEFAULT 600;
ALTER TABLE guild_configs ADD COLUMN IF NOT EXISTS max_vip INTEGER NOT NULL DEFAULT 900;
ALTER TABLE guild_configs ADD COLUMN IF NOT EXISTS min_default INTEGER NOT NULL DEFAULT 200;
ALTER TABLE guild_configs ADD COLUMN IF NOT EXISTS max_default INTEGER NOT NULL DEFAULT 400;
ALTER TABLE guild_configs ALTER COLUMN currency_symbol TYPE VARCHAR(24);
ALTER TABLE guild_configs ALTER COLUMN currency_symbol SET DEFAULT 'pts';

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_guild_configs_legend_range') THEN
    ALTER TABLE guild_configs ADD CONSTRAINT chk_guild_configs_legend_range CHECK (min_legend >= 0 AND max_legend >= min_legend);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_guild_configs_elite_range') THEN
    ALTER TABLE guild_configs ADD CONSTRAINT chk_guild_configs_elite_range CHECK (min_elite >= 0 AND max_elite >= min_elite);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_guild_configs_vip_range') THEN
    ALTER TABLE guild_configs ADD CONSTRAINT chk_guild_configs_vip_range CHECK (min_vip >= 0 AND max_vip >= min_vip);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_guild_configs_default_range') THEN
    ALTER TABLE guild_configs ADD CONSTRAINT chk_guild_configs_default_range CHECK (min_default >= 0 AND max_default >= min_default);
  END IF;
END $$;

-- 2. Isolated per-server, per-member cooldown & daily points tracking
--    Claims in a testing server never affect cooldowns or point totals in a main server.
CREATE TABLE IF NOT EXISTS daily_claims (
  guild_id VARCHAR(32) NOT NULL REFERENCES guild_configs(guild_id) ON DELETE CASCADE,
  user_id VARCHAR(32) NOT NULL,
  last_claimed_at TIMESTAMPTZ NOT NULL,
  next_claim_at TIMESTAMPTZ NOT NULL,
  prev_next_claim_at TIMESTAMPTZ,
  last_claim_status VARCHAR(24) NOT NULL DEFAULT 'COMPLETED',
  total_claims INTEGER NOT NULL DEFAULT 0 CHECK (total_claims >= 0),
  total_points BIGINT NOT NULL DEFAULT 0 CHECK (total_points >= 0),
  last_tier VARCHAR(16) NOT NULL DEFAULT 'NONE',
  last_amount INTEGER NOT NULL DEFAULT 0 CHECK (last_amount >= 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (guild_id, user_id)
);

-- Safe idempotent migration for existing Neon daily_claims tables
ALTER TABLE daily_claims ADD COLUMN IF NOT EXISTS prev_next_claim_at TIMESTAMPTZ;
ALTER TABLE daily_claims ADD COLUMN IF NOT EXISTS last_claim_status VARCHAR(24) NOT NULL DEFAULT 'COMPLETED';
ALTER TABLE daily_claims ADD COLUMN IF NOT EXISTS total_points BIGINT NOT NULL DEFAULT 0;

CREATE INDEX IF NOT EXISTS idx_daily_claims_next_claim_at
  ON daily_claims (guild_id, next_claim_at);
