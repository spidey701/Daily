import { InteractionResponseFlags, InteractionResponseType } from 'discord-interactions';

const DISCORD_API_BASE = 'https://discord.com/api/v10';

function formatPoints(amount, unitLabel) {
  const formatted = new Intl.NumberFormat('en-US').format(amount);
  const label = (unitLabel || 'pts').trim();
  if (!label) return formatted;
  // Prefix single-character symbols like $, otherwise suffix words like "pts" or "Points"
  if (label.length === 1 && !/[a-zA-Z0-9]/.test(label)) {
    return `${label}${formatted}`;
  }
  return `${formatted} ${label}`;
}

function formatRange(minAmount, maxAmount, unitLabel) {
  const minFormatted = new Intl.NumberFormat('en-US').format(minAmount);
  const maxFormatted = new Intl.NumberFormat('en-US').format(maxAmount);
  const label = (unitLabel || 'pts').trim();
  if (minAmount === maxAmount) {
    return formatPoints(minAmount, label);
  }
  if (label.length === 1 && !/[a-zA-Z0-9]/.test(label)) {
    return `${label}${minFormatted} – ${label}${maxFormatted}`;
  }
  return `${minFormatted} – ${maxFormatted} ${label}`;
}

function toDiscordUnix(date) {
  return Math.floor(date.getTime() / 1000);
}

function getMemberAvatarUrl(interaction) {
  const user = interaction.member?.user || interaction.user;
  if (!user?.id) {
    return undefined;
  }
  if (interaction.member?.avatar && interaction.guild_id) {
    return `https://cdn.discordapp.com/guilds/${interaction.guild_id}/users/${user.id}/avatars/${interaction.member.avatar}.png`;
  }
  if (user.avatar) {
    return `https://cdn.discordapp.com/avatars/${user.id}/${user.avatar}.png`;
  }
  return undefined;
}

/**
 * Immediate acknowledgment returned within milliseconds to satisfy Discord's 3-second deadline.
 */
export function buildDeferredResponse() {
  return {
    type: InteractionResponseType.DEFERRED_CHANNEL_MESSAGE_WITH_SOURCE,
  };
}

/**
 * Builds the public Discord embed payload displaying the randomly generated daily reward.
 */
export function buildClaimSuccessMessage({
  interaction,
  guildName,
  tier,
  amount,
  currencySymbol,
  nextClaimAt,
  totalPoints,
  totalClaims,
}) {
  const userId = interaction.member?.user?.id || interaction.user?.id;
  const displayName =
    interaction.member?.nick ||
    interaction.member?.user?.global_name ||
    interaction.member?.user?.username ||
    'Member';
  const avatarUrl = getMemberAvatarUrl(interaction);
  const nextUnix = toDiscordUnix(nextClaimAt);
  const footerPrefix = guildName ? `${guildName} · ` : '';

  return {
    allowed_mentions: { parse: [] },
    embeds: [
      {
        title: 'Daily Points Claimed',
        description: `<@${userId}> rolled **+${formatPoints(amount, currencySymbol)}** from their **${tier.label}** daily reward!`,
        color: tier.color,
        author: {
          name: displayName,
          icon_url: avatarUrl,
        },
        fields: [
          {
            name: 'Member',
            value: `<@${userId}>`,
            inline: true,
          },
          {
            name: 'Reward Tier',
            value: `${tier.label} (${formatRange(tier.minAmount, tier.maxAmount, currencySymbol)})`,
            inline: true,
          },
          {
            name: 'Random Roll Earned',
            value: `+${formatPoints(amount, currencySymbol)}`,
            inline: true,
          },
          {
            name: 'Server Points Total',
            value: formatPoints(totalPoints, currencySymbol),
            inline: true,
          },
          {
            name: 'Next Claim Available',
            value: `<t:${nextUnix}:F> (<t:${nextUnix}:R>)`,
            inline: false,
          },
        ],
        footer: {
          text: `${footerPrefix}Daily Rewards · Claim #${totalClaims}`,
        },
        timestamp: new Date().toISOString(),
      },
    ],
  };
}

/**
 * Builds the cooldown notice embed payload.
 */
export function buildCooldownMessage({
  interaction,
  guildName,
  tier,
  currencySymbol,
  nextClaimAt,
  totalPoints,
  cooldownHours,
}) {
  const userId = interaction.member?.user?.id || interaction.user?.id;
  const nextUnix = toDiscordUnix(nextClaimAt);
  const footerPrefix = guildName ? `${guildName} · ` : '';

  return {
    flags: InteractionResponseFlags.EPHEMERAL,
    allowed_mentions: { parse: [] },
    embeds: [
      {
        title: 'Daily Reward Cooldown Active',
        description: `<@${userId}>, you have already claimed your daily reward in this server for the current ${cooldownHours}-hour window.`,
        color: 0xd97706,
        fields: [
          {
            name: 'Member',
            value: `<@${userId}>`,
            inline: true,
          },
          {
            name: 'Current Tier',
            value: `${tier.label} (${formatRange(tier.minAmount, tier.maxAmount, currencySymbol)})`,
            inline: true,
          },
          {
            name: 'Server Points Total',
            value: formatPoints(totalPoints, currencySymbol),
            inline: true,
          },
          {
            name: 'Next Claim Available',
            value: `<t:${nextUnix}:F> (<t:${nextUnix}:R>)`,
            inline: false,
          },
        ],
        footer: {
          text: `${footerPrefix}Daily Rewards · ${cooldownHours}-Hour Cooldown`,
        },
        timestamp: new Date().toISOString(),
      },
    ],
  };
}

/**
 * Builds an error embed payload without exposing secrets or internal diagnostics.
 */
export function buildErrorMessage(title, message) {
  return {
    flags: InteractionResponseFlags.EPHEMERAL,
    allowed_mentions: { parse: [] },
    embeds: [
      {
        title,
        description: message,
        color: 0xdc2626,
        footer: {
          text: 'Daily Rewards',
        },
        timestamp: new Date().toISOString(),
      },
    ],
  };
}

export function buildErrorResponse(title, message) {
  return {
    type: InteractionResponseType.CHANNEL_MESSAGE_WITH_SOURCE,
    data: buildErrorMessage(title, message),
  };
}

/**
 * Edits the deferred @original interaction response with the final public embed.
 */
export async function editOriginalInteractionResponse({
  applicationId,
  interactionToken,
  payload,
  fetchImpl = fetch,
}) {
  const url = `${DISCORD_API_BASE}/webhooks/${encodeURIComponent(applicationId)}/${encodeURIComponent(interactionToken)}/messages/@original`;
  const response = await fetchImpl(url, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });

  if (!response.ok) {
    throw new Error(`Discord webhook PATCH failed (HTTP ${response.status}).`);
  }
}

/**
 * For ephemeral outcomes (cooldown or errors) after a public defer:
 * deletes the public @original "thinking..." placeholder and sends an ephemeral followup,
 * falling back to editing @original if deletion fails.
 */
export async function sendEphemeralFollowupOrEdit({
  applicationId,
  interactionToken,
  payload,
  fetchImpl = fetch,
}) {
  const base = `${DISCORD_API_BASE}/webhooks/${encodeURIComponent(applicationId)}/${encodeURIComponent(interactionToken)}`;

  try {
    const delRes = await fetchImpl(`${base}/messages/@original`, { method: 'DELETE' });
    if (delRes.ok) {
      const postRes = await fetchImpl(base, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...payload, flags: InteractionResponseFlags.EPHEMERAL }),
      });
      if (postRes.ok) {
        return;
      }
    }
  } catch {
    // Fallback to editing @original below
  }

  const { flags: _ignored, ...editablePayload } = payload;
  await editOriginalInteractionResponse({
    applicationId,
    interactionToken,
    payload: editablePayload,
    fetchImpl,
  });
}
