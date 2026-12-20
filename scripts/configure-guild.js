import 'dotenv/config';
import { getPool } from '../lib/db.js';
import { isValidSnowflake } from '../lib/config.js';

function parseArgs(argv) {
  const args = {};
  for (const token of argv) {
    if (!token.startsWith('--')) continue;
    const eqIndex = token.indexOf('=');
    if (eqIndex === -1) {
      args[token.slice(2)] = 'true';
    } else {
      args[token.slice(2, eqIndex)] = token.slice(eqIndex + 1);
    }
  }
  return args;
}

function parseOptionalSnowflake(value, flagName) {
  if (value === undefined || value === '' || value === 'null') {
    return null;
  }
  if (!isValidSnowflake(value)) {
    throw new Error(`Invalid Discord snowflake for --${flagName}`);
  }
  return value;
}

function parseNonNegativeInt(value, fallback, flagName) {
  if (value === undefined || value === '') return fallback;
  const num = Number(value);
  if (!Number.isSafeInteger(num) || num < 0) {
    throw new Error(`--${flagName} must be a non-negative integer`);
  }
  return num;
}

function parseRangePair(args, keyPrefix, defaultMin, defaultMax) {
  const minVal = parseNonNegativeInt(args[`${keyPrefix}-min`], defaultMin, `${keyPrefix}-min`);
  const maxVal = parseNonNegativeInt(args[`${keyPrefix}-max`], defaultMax, `${keyPrefix}-max`);
  if (maxVal < minVal) {
    throw new Error(`--${keyPrefix}-max (${maxVal}) must be greater than or equal to --${keyPrefix}-min (${minVal})`);
  }
  return [minVal, maxVal];
}

async function run() {
  const databaseUrl = process.env.DATABASE_URL?.trim();
  if (!databaseUrl) {
    console.error('Error: DATABASE_URL environment variable is required.');
    process.exit(1);
  }

  const args = parseArgs(process.argv.slice(2));

  if (args.list === 'true') {
    const pool = getPool(databaseUrl);
    try {
      const result = await pool.query(
        `
        SELECT
          guild_id,
          guild_name,
          environment,
          is_enabled,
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
        ORDER BY created_at ASC
        `
      );
      if (result.rowCount === 0) {
        console.log('No guilds configured yet in guild_configs.');
      } else {
        console.table(result.rows);
      }
      return;
    } finally {
      await pool.end();
    }
  }

  const guildId = args['guild-id']?.trim();

  if (!isValidSnowflake(guildId)) {
    console.error(
      'Usage:\n' +
        '  node scripts/configure-guild.js --list\n' +
        '  node scripts/configure-guild.js --guild-id=<SNOWFLAKE> --name="Server Name" --env=testing|production --legend-role=<ID> --elite-role=<ID> --vip-role=<ID> --legend-min=2000 --legend-max=3000 --elite-min=1200 --elite-max=1800 --vip-min=600 --vip-max=900 --default-min=200 --default-max=400 --currency="pts" --enabled=true'
    );
    process.exit(1);
  }

  const guildName = (args.name || '').trim().slice(0, 100);
  const environment = (args.env || 'production').trim().slice(0, 32);
  const isEnabled = args.enabled !== 'false';
  const roleLegendId = parseOptionalSnowflake(args['legend-role'], 'legend-role');
  const roleEliteId = parseOptionalSnowflake(args['elite-role'], 'elite-role');
  const roleVipId = parseOptionalSnowflake(args['vip-role'], 'vip-role');

  const [minLegend, maxLegend] = parseRangePair(args, 'legend', 2000, 3000);
  const [minElite, maxElite] = parseRangePair(args, 'elite', 1200, 1800);
  const [minVip, maxVip] = parseRangePair(args, 'vip', 600, 900);
  const [minDefault, maxDefault] = parseRangePair(args, 'default', 200, 400);

  const currencySymbol = (args.currency || 'pts').trim().slice(0, 24) || 'pts';
  const cooldownHours = parseNonNegativeInt(args['cooldown-hours'], 24, 'cooldown-hours');

  if (cooldownHours < 1 || cooldownHours > 168) {
    throw new Error('--cooldown-hours must be between 1 and 168');
  }

  const pool = getPool(databaseUrl);

  try {
    const result = await pool.query(
      `
      INSERT INTO guild_configs (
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
      )
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17)
      ON CONFLICT (guild_id) DO UPDATE SET
        guild_name = EXCLUDED.guild_name,
        environment = EXCLUDED.environment,
        is_enabled = EXCLUDED.is_enabled,
        role_legend_id = EXCLUDED.role_legend_id,
        role_elite_id = EXCLUDED.role_elite_id,
        role_vip_id = EXCLUDED.role_vip_id,
        min_legend = EXCLUDED.min_legend,
        max_legend = EXCLUDED.max_legend,
        min_elite = EXCLUDED.min_elite,
        max_elite = EXCLUDED.max_elite,
        min_vip = EXCLUDED.min_vip,
        max_vip = EXCLUDED.max_vip,
        min_default = EXCLUDED.min_default,
        max_default = EXCLUDED.max_default,
        currency_symbol = EXCLUDED.currency_symbol,
        cooldown_hours = EXCLUDED.cooldown_hours,
        updated_at = NOW()
      RETURNING guild_id, guild_name, environment, is_enabled
      `,
      [
        guildId,
        guildName,
        environment,
        isEnabled,
        roleLegendId,
        roleEliteId,
        roleVipId,
        minLegend,
        maxLegend,
        minElite,
        maxElite,
        minVip,
        maxVip,
        minDefault,
        maxDefault,
        currencySymbol,
        cooldownHours,
      ]
    );

    const saved = result.rows[0];
    console.log(
      `Saved configuration for guild ${saved.guild_id} (${saved.guild_name || 'unnamed'}) [env=${saved.environment}, enabled=${saved.is_enabled}].`
    );
  } finally {
    await pool.end();
  }
}

run().catch((error) => {
  if (error?.code === '42P01') {
    console.error('Database tables do not exist yet. Apply the schema first: psql "$DATABASE_URL" -f sql/schema.sql');
    process.exit(1);
  }
  console.error('Failed to configure guild:', error.message);
  process.exit(1);
});
