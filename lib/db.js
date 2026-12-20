import pg from 'pg';
import { attachDatabasePool } from '@vercel/functions';

const { Pool } = pg;

let sharedPool = null;

function buildSslConfig(connectionString) {
  if (process.env.DATABASE_SSL === 'false') {
    return undefined;
  }

  // When sslmode= is already specified in the Neon URL (e.g. sslmode=verify-full or sslmode=require),
  // let pg-connection-string handle TLS verification without weakening rejectUnauthorized.
  if (/[?&]sslmode=/i.test(connectionString)) {
    return undefined;
  }

  const isLocal = /localhost|127\.0\.0\.1/i.test(connectionString);
  if (isLocal && process.env.DATABASE_SSL !== 'true') {
    return undefined;
  }

  return { rejectUnauthorized: true };
}

/**
 * Reuses a small Neon PostgreSQL connection pool across warm Vercel serverless invocations.
 * Uses query_timeout (not startup statement_timeout) for Neon PgBouncer (-pooler) compatibility.
 * @param {string} databaseUrl
 */
export function getPool(databaseUrl) {
  if (!sharedPool) {
    const ssl = buildSslConfig(databaseUrl);
    sharedPool = new Pool({
      connectionString: databaseUrl,
      max: 3,
      idleTimeoutMillis: 10000,
      connectionTimeoutMillis: 10000,
      query_timeout: 5000,
      ...(ssl !== undefined ? { ssl } : {}),
    });

    try {
      attachDatabasePool(sharedPool);
    } catch {
      // Safe no-op outside Vercel serverless runtime
    }
  }
  return sharedPool;
}

function mapGuildRow(row) {
  return {
    guildId: String(row.guild_id),
    guildName: String(row.guild_name || ''),
    environment: String(row.environment || 'production'),
    isEnabled: Boolean(row.is_enabled),
    roleLegendId: row.role_legend_id ? String(row.role_legend_id) : null,
    roleEliteId: row.role_elite_id ? String(row.role_elite_id) : null,
    roleVipId: row.role_vip_id ? String(row.role_vip_id) : null,
    minLegend: Number(row.min_legend),
    maxLegend: Number(row.max_legend),
    minElite: Number(row.min_elite),
    maxElite: Number(row.max_elite),
    minVip: Number(row.min_vip),
    maxVip: Number(row.max_vip),
    minDefault: Number(row.min_default),
    maxDefault: Number(row.max_default),
    currencySymbol: String(row.currency_symbol || 'pts'),
    cooldownHours: Number(row.cooldown_hours || 24),
  };
}

/**
 * Fetches server-specific configuration from Neon PostgreSQL.
 * @param {string} databaseUrl
 * @param {string} guildId
 */
export async function getGuildConfig(databaseUrl, guildId) {
  const pool = getPool(databaseUrl);
  const result = await pool.query(
    `
    SELECT
      guild_id,
      guild_name,
      environment,
      is_enabled,
      role_legend_id,
      role_elite_id,
      role_vip_id,
      min_legend,
      max_legend,
      min_elite,
      max_elite,
      min_vip,
      max_vip,
      min_default,
      max_default,
      currency_symbol,
      cooldown_hours
    FROM guild_configs
    WHERE guild_id = $1
    LIMIT 1
    `,
    [guildId]
  );

  if (result.rowCount === 0) {
    return null;
  }

  return mapGuildRow(result.rows[0]);
}

/**
 * Atomically enforces an isolated per-server, per-member 24-hour cooldown, resolves the
 * member's highest qualifying role tier, rolls a random whole-number reward within that
 * tier's configured [min, max] bounds, and commits the new cooldown + fun points total
 * inside a single ACID PostgreSQL transaction.
 *
 * @param {object} params
 * @param {string} params.databaseUrl
 * @param {string} params.guildId
 * @param {string} params.userId
 * @param {(guildConfig: ReturnType<typeof mapGuildRow>) => object} params.resolveTier
 * @param {(minAmount: number, maxAmount: number, tier: object, guildConfig: object) => number} params.rollReward
 * @param {object} [params.pool] Optional Pool instance for offline tests
 */
export async function executeDailyClaim({
  databaseUrl,
  guildId,
  userId,
  resolveTier,
  rollReward,
  pool: poolOverride,
}) {
  const pool = poolOverride || getPool(databaseUrl);
  const client = await pool.connect();

  try {
    await client.query('BEGIN');

    const guildResult = await client.query(
      `
      SELECT
        guild_id,
        guild_name,
        environment,
        is_enabled,
        role_legend_id,
        role_elite_id,
        role_vip_id,
        min_legend,
        max_legend,
        min_elite,
        max_elite,
        min_vip,
        max_vip,
        min_default,
        max_default,
        currency_symbol,
        cooldown_hours
      FROM guild_configs
      WHERE guild_id = $1
      FOR SHARE
      `,
      [guildId]
    );

    if (guildResult.rowCount === 0) {
      await client.query('ROLLBACK');
      return { status: 'guild_not_configured' };
    }

    const guildConfig = mapGuildRow(guildResult.rows[0]);
    if (!guildConfig.isEnabled) {
      await client.query('ROLLBACK');
      return { status: 'guild_disabled', guildConfig };
    }

    const tier = resolveTier(guildConfig);

    await client.query(
      `
      INSERT INTO daily_claims (
        guild_id, user_id, last_claimed_at, next_claim_at,
        prev_next_claim_at, last_claim_status, total_claims, total_points, last_tier, last_amount
      )
      VALUES ($1, $2, to_timestamp(0), to_timestamp(0), NULL, 'COMPLETED', 0, 0, 'NONE', 0)
      ON CONFLICT (guild_id, user_id) DO NOTHING
      `,
      [guildId, userId]
    );

    const lockResult = await client.query(
      `
      SELECT
        last_claimed_at,
        next_claim_at,
        total_claims,
        total_points,
        (next_claim_at > NOW()) AS on_cooldown
      FROM daily_claims
      WHERE guild_id = $1 AND user_id = $2
      FOR UPDATE
      `,
      [guildId, userId]
    );

    const row = lockResult.rows[0];
    if (row.on_cooldown) {
      await client.query('ROLLBACK');
      return {
        status: 'cooldown',
        guildConfig,
        tier,
        nextClaimAt: new Date(row.next_claim_at),
        lastClaimedAt: new Date(row.last_claimed_at),
        totalClaims: Number(row.total_claims),
        totalPoints: Number(row.total_points || 0),
      };
    }

    const amount = rollReward(tier.minAmount, tier.maxAmount, tier, guildConfig);

    const updateResult = await client.query(
      `
      UPDATE daily_claims
      SET
        prev_next_claim_at = next_claim_at,
        last_claimed_at = NOW(),
        next_claim_at = NOW() + make_interval(hours => $3),
        last_claim_status = 'COMPLETED',
        total_claims = total_claims + 1,
        total_points = total_points + $5,
        last_tier = $4,
        last_amount = $5,
        updated_at = NOW()
      WHERE guild_id = $1 AND user_id = $2
      RETURNING last_claimed_at, next_claim_at, total_claims, total_points
      `,
      [guildId, userId, guildConfig.cooldownHours, tier.key, amount]
    );

    await client.query('COMMIT');

    const updated = updateResult.rows[0];
    return {
      status: 'claimed',
      guildConfig,
      tier,
      amount,
      lastClaimedAt: new Date(updated.last_claimed_at),
      nextClaimAt: new Date(updated.next_claim_at),
      totalClaims: Number(updated.total_claims),
      totalPoints: Number(updated.total_points),
    };
  } catch (error) {
    try {
      await client.query('ROLLBACK');
    } catch {
      // Ignore rollback errors on broken connections
    }
    throw error;
  } finally {
    client.release();
  }
}
