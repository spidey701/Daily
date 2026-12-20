import interactionsCode from '../../api/interactions.js?raw';
import configCode from '../../lib/config.js?raw';
import dbCode from '../../lib/db.js?raw';
import discordCode from '../../lib/discord.js?raw';
import configureGuildCode from '../../scripts/configure-guild.js?raw';
import registerCommandsCode from '../../scripts/register-commands.js?raw';
import verifyLocalCode from '../../scripts/verify-local.js?raw';
import schemaSql from '../../sql/schema.sql?raw';
import vercelJson from '../../vercel.json?raw';
import envExample from '../../.env.example?raw';
import readmeMd from '../../README.md?raw';

export interface ProjectFileEntry {
  path: string;
  language: string;
  summary: string;
  content: string;
}

export const PROJECT_FILES: ProjectFileEntry[] = [
  {
    path: 'api/interactions.js',
    language: 'javascript',
    summary: 'Vercel Web Handler verifying Ed25519 raw bytes, returning immediate type: 5 defer, and scheduling waitUntil().',
    content: interactionsCode,
  },
  {
    path: 'lib/config.js',
    language: 'javascript',
    summary: 'App credentials, LEGEND > ELITE > VIP > DEFAULT priority resolver, and crypto.randomInt() roller.',
    content: configCode,
  },
  {
    path: 'lib/db.js',
    language: 'javascript',
    summary: 'Neon PostgreSQL pool and atomic (guild_id, user_id) cooldown & daily points ledger.',
    content: dbCode,
  },
  {
    path: 'lib/discord.js',
    language: 'javascript',
    summary: 'Deferred response, webhook follow-up editors, and randomized reward embed builders.',
    content: discordCode,
  },
  {
    path: 'scripts/configure-guild.js',
    language: 'javascript',
    summary: 'Parameterized CLI to list, add, update, or configure per-role min/max ranges in Neon PostgreSQL.',
    content: configureGuildCode,
  },
  {
    path: 'scripts/register-commands.js',
    language: 'javascript',
    summary: 'Registers /daily (guild-only contexts) globally or for specific guild IDs.',
    content: registerCommandsCode,
  },
  {
    path: 'scripts/verify-local.js',
    language: 'javascript',
    summary: 'Offline Node verification suite covering min/max rolls, role priority, cooldowns, and server isolation.',
    content: verifyLocalCode,
  },
  {
    path: 'sql/schema.sql',
    language: 'sql',
    summary: 'Neon PostgreSQL schema with per-role min/max configs and guild-isolated daily_claims points.',
    content: schemaSql,
  },
  {
    path: 'vercel.json',
    language: 'json',
    summary: 'Vercel serverless configuration setting maxDuration and /api-safe SPA rewrites.',
    content: vercelJson,
  },
  {
    path: '.env.example',
    language: 'dotenv',
    summary: 'Application environment template with Discord Public Key and Neon PostgreSQL DATABASE_URL.',
    content: envExample,
  },
  {
    path: 'README.md',
    language: 'markdown',
    summary: 'Multi-server onboarding, per-role min/max range setup, and Vercel + Neon deployment guide.',
    content: readmeMd,
  },
];

export { envExample };
