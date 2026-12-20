import assert from 'node:assert/strict';
import { generateKeyPairSync, sign } from 'node:crypto';
import test from 'node:test';
import { InteractionResponseFlags, InteractionResponseType, InteractionType } from 'discord-interactions';
import {
  createPostHandler,
  GET as handleGet,
  processDailyInteraction,
} from '../api/interactions.js';
import {
  ConfigurationError,
  resolveMemberRewardTier,
  rollRewardAmount,
} from '../lib/config.js';
import { executeDailyClaim } from '../lib/db.js';
import {
  buildDeferredResponse,
  editOriginalInteractionResponse,
  sendEphemeralFollowupOrEdit,
} from '../lib/discord.js';
import { buildDailyCommandPayload } from './register-commands.js';

const GUILD_A = '1182940581726354912';
const GUILD_B = '984120394817263541';
const USER_1 = '261674810914897931';
const USER_2 = '489120384712039481';
const APP_ID = '1583421346480791685';

function createEphemeralEd25519Pair() {
  const { publicKey, privateKey } = generateKeyPairSync('ed25519');
  const spki = publicKey.export({ format: 'der', type: 'spki' });
  const publicKeyHex = spki.subarray(12).toString('hex');
  return {
    publicKeyHex,
    signPayload(rawBody, timestamp) {
      const message = Buffer.concat([Buffer.from(timestamp, 'utf8'), Buffer.from(rawBody, 'utf8')]);
      return sign(null, message, privateKey).toString('hex');
    },
  };
}

function createSignedRequest(bodyObj, keyPair, timestamp = String(Math.floor(Date.now() / 1000))) {
  const rawBody = JSON.stringify(bodyObj);
  const signature = keyPair.signPayload(rawBody, timestamp);
  return new Request('https://example.vercel.app/api/interactions', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-signature-ed25519': signature,
      'x-signature-timestamp': timestamp,
    },
    body: rawBody,
  });
}

function createSimulatedPool(initialGuilds = [], options = {}) {
  let nowMs = options.initialNowMs ?? Date.UTC(2026, 11, 18, 12, 0, 0);
  const guilds = new Map(initialGuilds.map((g) => [g.guild_id, { ...g }]));
  const claims = new Map();

  function cloneClaimsMap(source) {
    const copy = new Map();
    for (const [k, v] of source.entries()) {
      copy.set(k, { ...v });
    }
    return copy;
  }

  function runQuery(store, sql, params = []) {
    if (sql.includes('FROM guild_configs')) {
      const row = guilds.get(params[0]);
      return row ? { rowCount: 1, rows: [{ ...row }] } : { rowCount: 0, rows: [] };
    }

    if (sql.includes('INSERT INTO daily_claims')) {
      const key = `${params[0]}:${params[1]}`;
      if (!store.has(key)) {
        store.set(key, {
          guild_id: params[0],
          user_id: params[1],
          last_claimed_at: new Date(0),
          next_claim_at: new Date(0),
          prev_next_claim_at: null,
          last_claim_status: 'COMPLETED',
          total_claims: 0,
          total_points: 0,
          last_tier: 'NONE',
          last_amount: 0,
        });
      }
      return { rowCount: 1, rows: [] };
    }

    if (sql.includes('FROM daily_claims') && sql.includes('on_cooldown')) {
      const key = `${params[0]}:${params[1]}`;
      const row = store.get(key);
      return {
        rowCount: 1,
        rows: [
          {
            last_claimed_at: row.last_claimed_at,
            next_claim_at: row.next_claim_at,
            total_claims: row.total_claims,
            total_points: row.total_points,
            on_cooldown: row.next_claim_at.getTime() > nowMs,
          },
        ],
      };
    }

    if (sql.includes('UPDATE daily_claims') && sql.includes('total_points = total_points +')) {
      const key = `${params[0]}:${params[1]}`;
      const row = store.get(key);
      const cooldownHours = Number(params[2]);
      const tierKey = params[3];
      const rolledAmount = Number(params[4]);
      row.prev_next_claim_at = row.next_claim_at;
      row.last_claimed_at = new Date(nowMs);
      row.next_claim_at = new Date(nowMs + cooldownHours * 3600 * 1000);
      row.last_claim_status = 'COMPLETED';
      row.total_claims += 1;
      row.total_points += rolledAmount;
      row.last_tier = tierKey;
      row.last_amount = rolledAmount;
      return {
        rowCount: 1,
        rows: [
          {
            last_claimed_at: row.last_claimed_at,
            next_claim_at: row.next_claim_at,
            total_claims: row.total_claims,
            total_points: row.total_points,
          },
        ],
      };
    }

    throw new Error(`Unexpected SQL in simulated pool: ${sql}`);
  }

  return {
    advanceHours(hours) {
      nowMs += hours * 3600 * 1000;
    },
    getClaim(guildId, userId) {
      return claims.get(`${guildId}:${userId}`) || null;
    },
    async query(sql, params) {
      return runQuery(claims, sql, params);
    },
    async connect() {
      let inTx = false;
      let txStore = null;

      return {
        async query(sql, params) {
          const trimmed = sql.trim().toUpperCase();
          if (trimmed === 'BEGIN') {
            inTx = true;
            txStore = cloneClaimsMap(claims);
            return { rowCount: 0, rows: [] };
          }
          if (trimmed === 'COMMIT') {
            if (inTx && txStore) {
              claims.clear();
              for (const [k, v] of txStore.entries()) {
                claims.set(k, v);
              }
            }
            inTx = false;
            txStore = null;
            return { rowCount: 0, rows: [] };
          }
          if (trimmed === 'ROLLBACK') {
            inTx = false;
            txStore = null;
            return { rowCount: 0, rows: [] };
          }
          return runQuery(inTx && txStore ? txStore : claims, sql, params);
        },
        release() {},
      };
    },
  };
}

test('HTTP handler enforces Ed25519 signature verification, HTTP methods, and payload limits', async () => {
  const getRes = await handleGet();
  assert.equal(getRes.status, 405);
  assert.equal(getRes.headers.get('Allow'), 'POST');

  const keys = createEphemeralEd25519Pair();
  const post = createPostHandler({
    getAppConfig: () => ({
      discordPublicKey: keys.publicKeyHex,
      databaseUrl: 'postgresql://local/test',
    }),
  });

  const missingHeaderRes = await post(
    new Request('https://example.vercel.app/api/interactions', {
      method: 'POST',
      body: JSON.stringify({ type: InteractionType.PING }),
    })
  );
  assert.equal(missingHeaderRes.status, 401);

  const badSigRes = await post(
    new Request('https://example.vercel.app/api/interactions', {
      method: 'POST',
      headers: {
        'x-signature-ed25519': '00'.repeat(64),
        'x-signature-timestamp': '1700000000',
      },
      body: JSON.stringify({ type: InteractionType.PING }),
    })
  );
  assert.equal(badSigRes.status, 401);

  const rawOriginal = JSON.stringify({ type: InteractionType.PING });
  const ts = String(Math.floor(Date.now() / 1000));
  const sig = keys.signPayload(rawOriginal, ts);
  const tamperedRes = await post(
    new Request('https://example.vercel.app/api/interactions', {
      method: 'POST',
      headers: {
        'x-signature-ed25519': sig,
        'x-signature-timestamp': ts,
      },
      body: JSON.stringify({ type: InteractionType.PING, extra: 1 }),
    })
  );
  assert.equal(tamperedRes.status, 401);

  const oversizedRes = await post(
    new Request('https://example.vercel.app/api/interactions', {
      method: 'POST',
      headers: {
        'x-signature-ed25519': sig,
        'x-signature-timestamp': ts,
        'content-length': String(2 * 1024 * 1024),
      },
      body: rawOriginal,
    })
  );
  assert.equal(oversizedRes.status, 413);
});

test('Randomized reward generator respects configurable minimums, maximums, whole numbers, and validation', () => {
  const smallMin = 10;
  const smallMax = 12;
  const seen = new Set();

  for (let i = 0; i < 200; i += 1) {
    const val = rollRewardAmount(smallMin, smallMax);
    assert.equal(Number.isInteger(val), true);
    assert.ok(val >= smallMin && val <= smallMax);
    seen.add(val);
  }
  assert.deepEqual([...seen].sort((a, b) => a - b), [10, 11, 12]);

  // Equal min and max returns exact fixed value cleanly
  assert.equal(rollRewardAmount(500, 500), 500);
  assert.equal(rollRewardAmount(0, 0), 0);

  // Rejects invalid bounds
  assert.throws(() => rollRewardAmount(-1, 100), ConfigurationError);
  assert.throws(() => rollRewardAmount(300, 200), ConfigurationError);
  assert.throws(() => rollRewardAmount(10.5, 20), ConfigurationError);
  assert.throws(() => rollRewardAmount(10, 20.5), ConfigurationError);
});

test('Role priority enforces LEGEND > ELITE > VIP > DEFAULT and includes members without special roles', () => {
  const guildConfig = {
    roleLegendId: '100000000000000001',
    roleEliteId: '100000000000000002',
    roleVipId: '100000000000000003',
    minLegend: 2000,
    maxLegend: 3000,
    minElite: 1200,
    maxElite: 1800,
    minVip: 600,
    maxVip: 900,
    minDefault: 200,
    maxDefault: 400,
  };

  // Member with all three roles gets LEGEND
  const legendTier = resolveMemberRewardTier(
    ['100000000000000003', '100000000000000002', '100000000000000001'],
    guildConfig
  );
  assert.equal(legendTier.key, 'LEGEND');
  assert.equal(legendTier.minAmount, 2000);
  assert.equal(legendTier.maxAmount, 3000);

  // Member with ELITE + VIP gets ELITE
  const eliteTier = resolveMemberRewardTier(
    ['100000000000000003', '100000000000000002'],
    guildConfig
  );
  assert.equal(eliteTier.key, 'ELITE');
  assert.equal(eliteTier.minAmount, 1200);
  assert.equal(eliteTier.maxAmount, 1800);

  // Member with VIP only gets VIP
  const vipTier = resolveMemberRewardTier(['100000000000000003'], guildConfig);
  assert.equal(vipTier.key, 'VIP');
  assert.equal(vipTier.minAmount, 600);
  assert.equal(vipTier.maxAmount, 900);

  // Member with unrelated roles or no roles gets DEFAULT
  const regularMemberTier = resolveMemberRewardTier(['999999999999999999'], guildConfig);
  assert.equal(regularMemberTier.key, 'DEFAULT');
  assert.equal(regularMemberTier.label, 'Member');
  assert.equal(regularMemberTier.minAmount, 200);
  assert.equal(regularMemberTier.maxAmount, 400);

  const noRolesTier = resolveMemberRewardTier([], guildConfig);
  assert.equal(noRolesTier.key, 'DEFAULT');
});

test('24-hour cooldown and per-guild isolation work across servers and member roles', async () => {
  const pool = createSimulatedPool([
    {
      guild_id: GUILD_A,
      guild_name: 'Testing Server',
      environment: 'testing',
      is_enabled: true,
      role_legend_id: '100000000000000001',
      role_elite_id: '100000000000000002',
      role_vip_id: '100000000000000003',
      min_legend: 2000,
      max_legend: 3000,
      min_elite: 1200,
      max_elite: 1800,
      min_vip: 600,
      max_vip: 900,
      min_default: 200,
      max_default: 400,
      currency_symbol: 'pts',
      cooldown_hours: 24,
    },
    {
      guild_id: GUILD_B,
      guild_name: 'Main Community Server',
      environment: 'production',
      is_enabled: true,
      role_legend_id: '200000000000000001',
      role_elite_id: '200000000000000002',
      role_vip_id: '200000000000000003',
      min_legend: 5000,
      max_legend: 7500,
      min_elite: 2500,
      max_elite: 4000,
      min_vip: 1000,
      max_vip: 2000,
      min_default: 300,
      max_default: 600,
      currency_symbol: 'stars',
      cooldown_hours: 24,
    },
  ]);

  // 1. Member without any VIP/ELITE/LEGEND roles claims DEFAULT in GUILD_A
  const defaultClaimA = await executeDailyClaim({
    databaseUrl: 'unused',
    guildId: GUILD_A,
    userId: USER_1,
    pool,
    resolveTier: (cfg) => resolveMemberRewardTier([], cfg),
    rollReward: (min, max) => rollRewardAmount(min, max),
  });
  assert.equal(defaultClaimA.status, 'claimed');
  assert.equal(defaultClaimA.tier.key, 'DEFAULT');
  assert.equal(Number.isInteger(defaultClaimA.amount), true);
  assert.ok(defaultClaimA.amount >= 200 && defaultClaimA.amount <= 400);
  assert.equal(defaultClaimA.totalClaims, 1);
  assert.equal(defaultClaimA.totalPoints, defaultClaimA.amount);

  // 2. Same user immediately blocked by 24h cooldown in GUILD_A
  const blockedA = await executeDailyClaim({
    databaseUrl: 'unused',
    guildId: GUILD_A,
    userId: USER_1,
    pool,
    resolveTier: (cfg) => resolveMemberRewardTier([], cfg),
    rollReward: (min, max) => rollRewardAmount(min, max),
  });
  assert.equal(blockedA.status, 'cooldown');
  assert.equal(blockedA.totalPoints, defaultClaimA.amount);
  assert.equal(blockedA.totalClaims, 1);

  // 3. Same user in GUILD_B (server isolation) can claim immediately with LEGEND role
  const legendClaimB = await executeDailyClaim({
    databaseUrl: 'unused',
    guildId: GUILD_B,
    userId: USER_1,
    pool,
    resolveTier: (cfg) => resolveMemberRewardTier(['200000000000000001'], cfg),
    rollReward: (min, max) => rollRewardAmount(min, max),
  });
  assert.equal(legendClaimB.status, 'claimed');
  assert.equal(legendClaimB.tier.key, 'LEGEND');
  assert.ok(legendClaimB.amount >= 5000 && legendClaimB.amount <= 7500);
  assert.equal(legendClaimB.totalPoints, legendClaimB.amount);
  assert.equal(pool.getClaim(GUILD_A, USER_1)?.total_points, defaultClaimA.amount);

  // 4. Another user (USER_2) in GUILD_A is independent and has no cooldown from USER_1
  const vipClaimUser2A = await executeDailyClaim({
    databaseUrl: 'unused',
    guildId: GUILD_A,
    userId: USER_2,
    pool,
    resolveTier: (cfg) => resolveMemberRewardTier(['100000000000000003'], cfg),
    rollReward: (min, max) => rollRewardAmount(min, max),
  });
  assert.equal(vipClaimUser2A.status, 'claimed');
  assert.equal(vipClaimUser2A.tier.key, 'VIP');
  assert.ok(vipClaimUser2A.amount >= 600 && vipClaimUser2A.amount <= 900);

  // 5. Advance 23h -> still on cooldown; advance +1h -> unlocked and points accumulate
  pool.advanceHours(23);
  const stillLocked = await executeDailyClaim({
    databaseUrl: 'unused',
    guildId: GUILD_A,
    userId: USER_1,
    pool,
    resolveTier: (cfg) => resolveMemberRewardTier([], cfg),
    rollReward: (min, max) => rollRewardAmount(min, max),
  });
  assert.equal(stillLocked.status, 'cooldown');

  pool.advanceHours(1);
  const secondClaimA = await executeDailyClaim({
    databaseUrl: 'unused',
    guildId: GUILD_A,
    userId: USER_1,
    pool,
    resolveTier: (cfg) => resolveMemberRewardTier([], cfg),
    rollReward: (min, max) => rollRewardAmount(min, max),
  });
  assert.equal(secondClaimA.status, 'claimed');
  assert.equal(secondClaimA.totalClaims, 2);
  assert.equal(secondClaimA.totalPoints, defaultClaimA.amount + secondClaimA.amount);
});

test('HTTP handler defers /daily, displays randomized reward in Discord embed, and routes cooldown/errors ephemerally', async () => {
  const keys = createEphemeralEd25519Pair();
  const scheduled = [];
  let editedPayload = null;
  let ephemeralPayload = null;

  const guildConfig = {
    guildId: GUILD_A,
    guildName: 'Testing Server',
    isEnabled: true,
    roleLegendId: '111111111111111111',
    roleEliteId: '222222222222222222',
    roleVipId: '333333333333333333',
    minLegend: 2000,
    maxLegend: 3000,
    minElite: 1200,
    maxElite: 1800,
    minVip: 600,
    maxVip: 900,
    minDefault: 200,
    maxDefault: 400,
    currencySymbol: 'pts',
    cooldownHours: 24,
  };

  let claimedOnce = false;
  const post = createPostHandler({
    getAppConfig: () => ({
      discordPublicKey: keys.publicKeyHex,
      databaseUrl: 'postgresql://local/test',
    }),
    waitUntil: (promise) => {
      scheduled.push(promise);
    },
    executeDailyClaim: async ({ resolveTier, rollReward }) => {
      const tier = resolveTier(guildConfig);
      if (claimedOnce) {
        return {
          status: 'cooldown',
          guildConfig,
          tier,
          nextClaimAt: new Date(Date.UTC(2026, 11, 19, 12, 0, 0)),
          totalClaims: 1,
          totalPoints: 2742,
        };
      }
      claimedOnce = true;
      const amount = rollReward(tier.minAmount, tier.maxAmount);
      return {
        status: 'claimed',
        guildConfig,
        tier,
        amount,
        nextClaimAt: new Date(Date.UTC(2026, 11, 19, 12, 0, 0)),
        totalClaims: 1,
        totalPoints: amount,
      };
    },
    rollRewardAmount: () => 2742,
    editOriginalInteractionResponse: async ({ payload }) => {
      editedPayload = payload;
    },
    sendEphemeralFollowupOrEdit: async ({ payload }) => {
      ephemeralPayload = payload;
    },
  });

  // 1. PING verification
  const pingRes = await post(createSignedRequest({ type: InteractionType.PING }, keys));
  assert.equal(pingRes.status, 200);
  assert.deepEqual(await pingRes.json(), { type: InteractionResponseType.PONG });

  // 2. Bot and DM rejections never defer
  const dmRes = await post(
    createSignedRequest(
      {
        type: InteractionType.APPLICATION_COMMAND,
        application_id: APP_ID,
        token: 'tok-dm',
        data: { name: 'daily' },
      },
      keys
    )
  );
  const dmJson = await dmRes.json();
  assert.equal(dmJson.data.flags, InteractionResponseFlags.EPHEMERAL);
  assert.equal(scheduled.length, 0);

  // 3. Successful /daily claim returns immediate defer (type: 5) and renders random roll in Discord embed
  const dailyRes = await post(
    createSignedRequest(
      {
        type: InteractionType.APPLICATION_COMMAND,
        application_id: APP_ID,
        token: 'tok-daily-1',
        guild_id: GUILD_A,
        member: {
          roles: ['111111111111111111', '333333333333333333'],
          user: { id: USER_1, username: 'alex_k' },
        },
        data: { name: 'daily' },
      },
      keys
    )
  );
  assert.equal(dailyRes.status, 200);
  assert.deepEqual(await dailyRes.json(), buildDeferredResponse());
  assert.equal(scheduled.length, 1);

  await scheduled[0];
  assert.ok(editedPayload);
  assert.deepEqual(editedPayload.allowed_mentions, { parse: [] });
  assert.equal(editedPayload.embeds[0].title, 'Daily Points Claimed');
  assert.match(editedPayload.embeds[0].description, /\+2,742 pts/);
  assert.match(editedPayload.embeds[0].fields[1].value, /LEGEND \(2,000 – 3,000 pts\)/);
  assert.equal(editedPayload.embeds[0].fields[2].value, '+2,742 pts');
  assert.equal(editedPayload.embeds[0].fields[3].value, '2,742 pts');

  // 4. Cooldown attempt sends ephemeral notice
  const cooldownRes = await post(
    createSignedRequest(
      {
        type: InteractionType.APPLICATION_COMMAND,
        application_id: APP_ID,
        token: 'tok-daily-2',
        guild_id: GUILD_A,
        member: {
          roles: ['111111111111111111'],
          user: { id: USER_1, username: 'alex_k' },
        },
        data: { name: 'daily' },
      },
      keys
    )
  );
  assert.equal(cooldownRes.status, 200);
  await scheduled[1];
  assert.ok(ephemeralPayload);
  assert.equal(ephemeralPayload.flags, InteractionResponseFlags.EPHEMERAL);
  assert.equal(ephemeralPayload.embeds[0].title, 'Daily Reward Cooldown Active');

  // 5. Webhook helpers use DELETE + POST for ephemeral notices and PATCH for @original
  const webhookCalls = [];
  const mockFetch = async (url, init) => {
    webhookCalls.push({ url, method: init.method, body: init.body ? JSON.parse(init.body) : null });
    return new Response('{}', { status: 200 });
  };
  await editOriginalInteractionResponse({
    applicationId: APP_ID,
    interactionToken: 't1',
    payload: { embeds: [{ title: 'Rolled' }] },
    fetchImpl: mockFetch,
  });
  await sendEphemeralFollowupOrEdit({
    applicationId: APP_ID,
    interactionToken: 't2',
    payload: { embeds: [{ title: 'Cooldown' }] },
    fetchImpl: mockFetch,
  });
  assert.equal(webhookCalls[0].method, 'PATCH');
  assert.equal(webhookCalls[1].method, 'DELETE');
  assert.equal(webhookCalls[2].method, 'POST');
  assert.equal(webhookCalls[2].body.flags, InteractionResponseFlags.EPHEMERAL);

  // 6. Unconfigured server yields ephemeral config notice
  let missingServerPayload = null;
  await processDailyInteraction(
    {
      application_id: APP_ID,
      token: 'tok-unconf',
      guild_id: GUILD_A,
      member: { roles: [], user: { id: USER_1 } },
    },
    { discordPublicKey: keys.publicKeyHex, databaseUrl: 'pg://local' },
    {
      executeDailyClaim: async () => ({ status: 'guild_not_configured' }),
      sendEphemeralFollowupOrEdit: async ({ payload }) => {
        missingServerPayload = payload;
      },
    }
  );
  assert.equal(missingServerPayload.embeds[0].title, 'Server Not Configured');
});

test('Slash command registration payload omits global-only fields for guild-scoped endpoints', () => {
  const [guildCmd] = buildDailyCommandPayload('guild');
  assert.equal(guildCmd.name, 'daily');
  assert.equal(guildCmd.type, 1);
  assert.equal('contexts' in guildCmd, false);
  assert.equal('integration_types' in guildCmd, false);
  assert.equal('dm_permission' in guildCmd, false);

  const [globalCmd] = buildDailyCommandPayload('global');
  assert.equal(globalCmd.name, 'daily');
  assert.deepEqual(globalCmd.contexts, [0]);
  assert.deepEqual(globalCmd.integration_types, [0]);
  assert.equal('dm_permission' in globalCmd, false);
});

