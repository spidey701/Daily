import { randomInt } from 'node:crypto';

/**
 * Multi-guild runtime configuration loader, role-tier resolver, and randomized
 * whole-number reward generator for Daily Rewards (fun daily points system).
 * Application secrets live strictly in environment variables.
 * Per-server role IDs and min/max reward ranges live in Neon PostgreSQL (`guild_configs`).
 */

const SNOWFLAKE_REGEX = /^\d{17,20}$/;

export class ConfigurationError extends Error {
  /**
   * @param {string} message Safe diagnostic message (never contains secret values)
   * @param {string} publicMessage Safe user-facing message
   */
  constructor(
    message,
    publicMessage = 'Bot configuration is incomplete. Please contact a server administrator.'
  ) {
    super(message);
    this.name = 'ConfigurationError';
    this.publicMessage = publicMessage;
  }
}

export function isValidSnowflake(value) {
  return typeof value === 'string' && SNOWFLAKE_REGEX.test(value);
}

/**
 * Loads application-wide credentials required by the Vercel HTTP endpoint.
 * No server IDs or role IDs are hardcoded here.
 */
export function getAppConfig() {
  const discordPublicKey = process.env.DISCORD_PUBLIC_KEY?.trim() || '';
  const databaseUrl = process.env.DATABASE_URL?.trim() || '';

  if (!discordPublicKey || !/^[0-9a-fA-F]{64}$/.test(discordPublicKey)) {
    throw new ConfigurationError('Missing or malformed DISCORD_PUBLIC_KEY environment variable.');
  }
  if (!databaseUrl) {
    throw new ConfigurationError('Missing DATABASE_URL environment variable.');
  }

  return {
    discordPublicKey,
    databaseUrl,
  };
}

/**
 * Resolves the highest applicable reward tier and min/max range for a member inside a server.
 * Priority order: LEGEND > ELITE > VIP > DEFAULT.
 * Every server member qualifies (members without VIP/ELITE/LEGEND roles receive DEFAULT).
 *
 * @param {string[]} memberRoleIds
 * @param {object} guildConfig Per-server configuration loaded from Neon PostgreSQL
 */
export function resolveMemberRewardTier(memberRoleIds, guildConfig) {
  const roleSet = new Set(Array.isArray(memberRoleIds) ? memberRoleIds : []);

  const orderedTiers = [
    {
      key: 'LEGEND',
      label: 'LEGEND',
      roleId: guildConfig.roleLegendId,
      minAmount: guildConfig.minLegend,
      maxAmount: guildConfig.maxLegend,
      color: 0xf59e0b,
    },
    {
      key: 'ELITE',
      label: 'ELITE',
      roleId: guildConfig.roleEliteId,
      minAmount: guildConfig.minElite,
      maxAmount: guildConfig.maxElite,
      color: 0x0ea5e9,
    },
    {
      key: 'VIP',
      label: 'VIP',
      roleId: guildConfig.roleVipId,
      minAmount: guildConfig.minVip,
      maxAmount: guildConfig.maxVip,
      color: 0x10b981,
    },
  ];

  for (const tier of orderedTiers) {
    if (tier.roleId && roleSet.has(tier.roleId)) {
      return tier;
    }
  }

  return {
    key: 'DEFAULT',
    label: 'Member',
    roleId: null,
    minAmount: guildConfig.minDefault,
    maxAmount: guildConfig.maxDefault,
    color: 0x64748b,
  };
}

/**
 * Generates a cryptographically uniform random whole number in [minAmount, maxAmount] (inclusive).
 *
 * @param {number} minAmount
 * @param {number} maxAmount
 * @param {(min: number, maxExclusive: number) => number} [randomIntImpl]
 * @returns {number}
 */
export function rollRewardAmount(minAmount, maxAmount, randomIntImpl = randomInt) {
  if (
    !Number.isSafeInteger(minAmount) ||
    !Number.isSafeInteger(maxAmount) ||
    minAmount < 0 ||
    maxAmount < minAmount
  ) {
    throw new ConfigurationError(
      'Invalid reward min/max range configuration.',
      'This server has an invalid reward range configured. Ask an administrator to fix it.'
    );
  }

  if (minAmount === maxAmount) {
    return minAmount;
  }

  // crypto.randomInt(min, max) has exclusive upper bound, so maxAmount + 1 is inclusive.
  const rolled = randomIntImpl(minAmount, maxAmount + 1);
  if (!Number.isSafeInteger(rolled) || rolled < minAmount || rolled > maxAmount) {
    throw new Error('Random reward generator produced an out-of-range value.');
  }
  return rolled;
}
