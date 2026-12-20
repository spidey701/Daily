import { waitUntil as vercelWaitUntil } from '@vercel/functions';
import { InteractionResponseType, InteractionType, verifyKey } from 'discord-interactions';
import {
  ConfigurationError,
  getAppConfig,
  isValidSnowflake,
  resolveMemberRewardTier,
  rollRewardAmount,
} from '../lib/config.js';
import { executeDailyClaim } from '../lib/db.js';
import {
  buildClaimSuccessMessage,
  buildCooldownMessage,
  buildDeferredResponse,
  buildErrorMessage,
  buildErrorResponse,
  editOriginalInteractionResponse,
  sendEphemeralFollowupOrEdit,
} from '../lib/discord.js';

const MAX_BODY_BYTES = 1024 * 1024; // 1 MB guard

function jsonResponse(status, payload, extraHeaders = {}) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      ...extraHeaders,
    },
  });
}

function methodNotAllowed() {
  return jsonResponse(405, { error: 'Method Not Allowed' }, { Allow: 'POST' });
}

/**
 * Executes the per-server, per-member cooldown check, rolls a random whole-number
 * reward within the member's highest qualifying role's [min, max] range, saves
 * the points in PostgreSQL, and sends the Discord webhook follow-up.
 */
export async function processDailyInteraction(interaction, appConfig, deps = {}) {
  const claimFn = deps.executeDailyClaim || executeDailyClaim;
  const rollFn = deps.rollRewardAmount || rollRewardAmount;
  const editOriginalFn = deps.editOriginalInteractionResponse || editOriginalInteractionResponse;
  const sendEphemeralFn = deps.sendEphemeralFollowupOrEdit || sendEphemeralFollowupOrEdit;

  const guildId = interaction.guild_id;
  const member = interaction.member;
  const userId = member?.user?.id;
  const applicationId = interaction.application_id || process.env.DISCORD_APPLICATION_ID?.trim() || '';
  const interactionToken = interaction.token || '';

  async function replyEphemeralError(title, message) {
    if (!applicationId || !interactionToken) return;
    await sendEphemeralFn({
      applicationId,
      interactionToken,
      payload: buildErrorMessage(title, message),
    });
  }

  try {
    const outcome = await claimFn({
      databaseUrl: appConfig.databaseUrl,
      guildId,
      userId,
      resolveTier: (guildConfig) => resolveMemberRewardTier(member.roles, guildConfig),
      rollReward: (minAmount, maxAmount) => rollFn(minAmount, maxAmount),
    });

    if (outcome.status === 'guild_not_configured') {
      await replyEphemeralError(
        'Server Not Configured',
        'Daily Rewards is not currently configured for this server. Ask an administrator to add this server configuration.'
      );
      return;
    }

    if (outcome.status === 'guild_disabled') {
      await replyEphemeralError(
        'Server Disabled',
        'Daily Rewards is currently disabled in this server. Ask an administrator to enable it.'
      );
      return;
    }

    if (outcome.status === 'cooldown') {
      await sendEphemeralFn({
        applicationId,
        interactionToken,
        payload: buildCooldownMessage({
          interaction,
          guildName: outcome.guildConfig.guildName,
          tier: outcome.tier,
          currencySymbol: outcome.guildConfig.currencySymbol,
          nextClaimAt: outcome.nextClaimAt,
          totalPoints: outcome.totalPoints,
          cooldownHours: outcome.guildConfig.cooldownHours,
        }),
      });
      return;
    }

    await editOriginalFn({
      applicationId,
      interactionToken,
      payload: buildClaimSuccessMessage({
        interaction,
        guildName: outcome.guildConfig.guildName,
        tier: outcome.tier,
        amount: outcome.amount,
        currencySymbol: outcome.guildConfig.currencySymbol,
        nextClaimAt: outcome.nextClaimAt,
        totalPoints: outcome.totalPoints,
        totalClaims: outcome.totalClaims,
      }),
    });
  } catch (error) {
    if (error instanceof ConfigurationError) {
      console.error('Server reward configuration error:', error.message);
      await replyEphemeralError('Invalid Server Configuration', error.publicMessage);
      return;
    }

    if (error?.code === '42P01') {
      console.error('Database schema missing (PostgreSQL 42P01). Run sql/schema.sql.');
      await replyEphemeralError(
        'Database Not Initialized',
        'Daily Rewards database tables are not initialized yet. Please contact a server administrator.'
      );
      return;
    }

    console.error('Daily reward claim error:', error?.code || error?.name || 'INTERNAL_ERROR');
    await replyEphemeralError(
      'Temporarily Unavailable',
      'We could not process your daily reward right now. Your cooldown was not consumed—please try again shortly.'
    );
  }
}

/**
 * Factory for the Vercel Web Standard POST handler (enables deterministic offline unit testing).
 */
export function createPostHandler(deps = {}) {
  const loadConfig = deps.getAppConfig || getAppConfig;
  const verifySignature = deps.verifyKey || verifyKey;
  const scheduleBackground = deps.waitUntil || vercelWaitUntil;

  return async function handlePost(request) {
    let appConfig;
    try {
      appConfig = loadConfig();
    } catch (error) {
      console.error('Configuration validation failed:', error?.message || 'CONFIG_ERROR');
      return jsonResponse(500, { error: 'Service misconfigured' });
    }

    const signature = request.headers.get('x-signature-ed25519');
    const timestamp = request.headers.get('x-signature-timestamp');

    if (!signature || !timestamp) {
      return jsonResponse(401, { error: 'Missing request signature headers' });
    }

    const contentLengthHeader = request.headers.get('content-length');
    if (contentLengthHeader) {
      const declaredLength = Number.parseInt(contentLengthHeader, 10);
      if (Number.isFinite(declaredLength) && declaredLength > MAX_BODY_BYTES) {
        return jsonResponse(413, { error: 'Payload too large' });
      }
    }

    let rawBody;
    try {
      const arrayBuffer = await request.arrayBuffer();
      if (arrayBuffer.byteLength > MAX_BODY_BYTES) {
        return jsonResponse(413, { error: 'Payload too large' });
      }
      rawBody = Buffer.from(arrayBuffer);
    } catch {
      return jsonResponse(400, { error: 'Unable to read request body' });
    }

    let isValidSignature = false;
    try {
      isValidSignature = await verifySignature(
        rawBody,
        signature,
        timestamp,
        appConfig.discordPublicKey
      );
    } catch {
      isValidSignature = false;
    }

    if (!isValidSignature) {
      return jsonResponse(401, { error: 'Invalid request signature' });
    }

    let interaction;
    try {
      interaction = JSON.parse(rawBody.toString('utf8'));
    } catch {
      return jsonResponse(400, { error: 'Malformed JSON body' });
    }

    if (!interaction || typeof interaction !== 'object') {
      return jsonResponse(400, { error: 'Malformed interaction payload' });
    }

    // 1. Handle Discord Endpoint Verification PING
    if (interaction.type === InteractionType.PING) {
      return jsonResponse(200, { type: InteractionResponseType.PONG });
    }

    // 2. Handle Slash Commands
    if (interaction.type === InteractionType.APPLICATION_COMMAND) {
      const commandName = interaction.data?.name;

      if (commandName !== 'daily') {
        return jsonResponse(
          200,
          buildErrorResponse('Unknown Command', 'This command is not supported by Daily Rewards.')
        );
      }

      const guildId = interaction.guild_id;
      const member = interaction.member;
      const userId = member?.user?.id;

      // Enforce server-only execution and reject direct messages or malformed payloads
      if (!guildId || !member || !isValidSnowflake(guildId) || !isValidSnowflake(userId)) {
        return jsonResponse(
          200,
          buildErrorResponse(
            'Server Required',
            'The `/daily` command can only be used inside a configured Discord server.'
          )
        );
      }

      // Block bot accounts from claiming daily rewards
      if (member.user?.bot) {
        return jsonResponse(
          200,
          buildErrorResponse('Unauthorized Account', 'Bot accounts are not eligible for daily rewards.')
        );
      }

      if (!interaction.token || !(interaction.application_id || process.env.DISCORD_APPLICATION_ID)) {
        return jsonResponse(
          200,
          buildErrorResponse('Invalid Interaction', 'Missing interaction token or application identifier.')
        );
      }

      // Acknowledge immediately within Discord's 3-second deadline and finish via waitUntil.
      scheduleBackground(
        processDailyInteraction(interaction, appConfig, deps).catch((error) => {
          console.error('Unhandled background interaction error:', error?.code || error?.name || 'INTERNAL_ERROR');
        })
      );

      return jsonResponse(200, buildDeferredResponse());
    }

    return jsonResponse(400, { error: 'Unsupported interaction type' });
  };
}

export const POST = createPostHandler();
export const GET = methodNotAllowed;
export const PUT = methodNotAllowed;
export const PATCH = methodNotAllowed;
export const DELETE = methodNotAllowed;
export const HEAD = methodNotAllowed;
export const OPTIONS = methodNotAllowed;
