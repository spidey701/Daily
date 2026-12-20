import 'dotenv/config';
import { pathToFileURL } from 'node:url';

const SNOWFLAKE_REGEX = /^\d{17,20}$/;

/**
 * Builds the /daily slash command payload for either global or guild-scoped registration.
 * Discord rejects global-only fields (`contexts`, `integration_types`, `dm_permission`)
 * with HTTP 400 (50035: Invalid Form Body) when sent to guild-scoped command endpoints.
 *
 * @param {'global' | 'guild'} scope
 */
export function buildDailyCommandPayload(scope) {
  const base = {
    name: 'daily',
    description: 'Roll a random daily points reward based on your highest server role.',
    type: 1,
  };

  if (scope === 'global') {
    return [
      {
        ...base,
        contexts: [0],
        integration_types: [0],
      },
    ];
  }

  return [base];
}

function parseGuildTargets(argv) {
  const forceGlobal = argv.includes('--global');
  const guildFlag = argv.find((arg) => arg.startsWith('--guild='));

  if (forceGlobal) {
    return [];
  }
  if (guildFlag) {
    const id = guildFlag.slice('--guild='.length).trim();
    if (!SNOWFLAKE_REGEX.test(id)) {
      throw new Error(`Invalid snowflake passed to --guild: ${id}`);
    }
    return [id];
  }

  const rawList = process.env.DISCORD_GUILD_IDS || process.env.DISCORD_GUILD_ID || '';
  const ids = rawList
    .split(',')
    .map((entry) => entry.trim())
    .filter(Boolean);

  for (const id of ids) {
    if (!SNOWFLAKE_REGEX.test(id)) {
      throw new Error(`Invalid guild snowflake in DISCORD_GUILD_IDS: ${id}`);
    }
  }
  return [...new Set(ids)];
}

async function putCommands(endpoint, payload, scopeLabel, botToken) {
  console.log(`Registering /daily slash command (${scopeLabel})...`);

  const response = await fetch(endpoint, {
    method: 'PUT',
    headers: {
      Authorization: `Bot ${botToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(payload),
  });

  if (!response.ok) {
    let detail = '';
    try {
      const errBody = await response.json();
      if (errBody?.code || errBody?.message) {
        detail = ` — ${errBody.code ? `code ${errBody.code}: ` : ''}${errBody.message || ''}`;
      }
    } catch {
      // Ignore non-JSON error responses
    }
    throw new Error(
      `Discord API rejected registration for ${scopeLabel} (HTTP ${response.status})${detail}`
    );
  }

  const registered = await response.json();
  console.log(
    `Registered ${registered.length} command(s) for ${scopeLabel}: ${registered.map((c) => `/${c.name}`).join(', ')}`
  );
}

async function main() {
  const applicationId = process.env.DISCORD_APPLICATION_ID?.trim();
  const botToken = process.env.DISCORD_BOT_TOKEN?.trim();

  if (!applicationId || !SNOWFLAKE_REGEX.test(applicationId)) {
    console.error('Error: DISCORD_APPLICATION_ID must be set to a valid Discord snowflake ID.');
    process.exit(1);
  }

  if (!botToken) {
    console.error('Error: DISCORD_BOT_TOKEN environment variable is required.');
    process.exit(1);
  }

  const targetGuilds = parseGuildTargets(process.argv.slice(2));

  if (targetGuilds.length === 0) {
    const globalEndpoint = `https://discord.com/api/v10/applications/${encodeURIComponent(applicationId)}/commands`;
    await putCommands(globalEndpoint, buildDailyCommandPayload('global'), 'global (all servers)', botToken);
    return;
  }

  for (const guildId of targetGuilds) {
    const guildEndpoint = `https://discord.com/api/v10/applications/${encodeURIComponent(applicationId)}/guilds/${encodeURIComponent(guildId)}/commands`;
    await putCommands(guildEndpoint, buildDailyCommandPayload('guild'), `guild ${guildId}`, botToken);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error) => {
    console.error('Slash-command registration failed:', error?.message || 'Unknown error');
    process.exit(1);
  });
}
