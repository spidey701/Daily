import { useEffect, useMemo, useState } from 'react';
import { Clock, Plus, RotateCcw, Send, ShieldAlert, UserCheck } from 'lucide-react';

type TierKey = 'LEGEND' | 'ELITE' | 'VIP' | 'DEFAULT';

interface RewardRange {
  min: number;
  max: number;
}

interface RangeDraft {
  min: string;
  max: string;
}

interface GuildConfigSim {
  guildId: string;
  guildName: string;
  environment: 'testing' | 'production';
  isEnabled: boolean;
  roleIds: {
    LEGEND: string;
    ELITE: string;
    VIP: string;
  };
  ranges: Record<TierKey, RewardRange>;
  unitLabel: string;
}

interface MemberProfile {
  userId: string;
  username: string;
}

interface MemberGuildState {
  roles: Array<'LEGEND' | 'ELITE' | 'VIP'>;
  totalPoints: number;
  lastClaimedMs: number | null;
  nextClaimMs: number | null;
  totalClaims: number;
}

interface SimOutcome {
  kind: 'claimed' | 'cooldown' | 'unauthorized' | 'unconfigured';
  httpStatus: number;
  title: string;
  description: string;
  guildName: string;
  guildId: string;
  username: string;
  unitLabel: string;
  tierLabel: string;
  rangeMin: number;
  rangeMax: number;
  amount: number;
  totalPoints: number;
  nextClaimMs: number | null;
  totalClaims: number;
  ephemeral: boolean;
  dbOperation: string;
}

const MAX_REWARD_LIMIT = 10_000_000;
const INITIAL_NOW_MS = Date.UTC(2026, 11, 18, 10, 0, 0);

const TIER_META: Array<{ key: TierKey; label: string; dotClass: string }> = [
  { key: 'LEGEND', label: 'LEGEND', dotClass: 'bg-amber-500' },
  { key: 'ELITE', label: 'ELITE', dotClass: 'bg-sky-500' },
  { key: 'VIP', label: 'VIP', dotClass: 'bg-emerald-500' },
  { key: 'DEFAULT', label: 'Default', dotClass: 'bg-slate-400' },
];

const INITIAL_GUILDS: GuildConfigSim[] = [
  {
    guildId: '1182940581726354912',
    guildName: 'Private Testing Server',
    environment: 'testing',
    isEnabled: true,
    roleIds: {
      LEGEND: '1182940600112233445',
      ELITE: '1182940600223344556',
      VIP: '1182940600334455667',
    },
    ranges: {
      LEGEND: { min: 2000, max: 3000 },
      ELITE: { min: 1200, max: 1800 },
      VIP: { min: 600, max: 900 },
      DEFAULT: { min: 200, max: 400 },
    },
    unitLabel: 'pts',
  },
  {
    guildId: '984120394817263541',
    guildName: 'Main Community Server',
    environment: 'production',
    isEnabled: true,
    roleIds: {
      LEGEND: '984120410099887766',
      ELITE: '984120410088776655',
      VIP: '984120410077665544',
    },
    ranges: {
      LEGEND: { min: 5000, max: 7500 },
      ELITE: { min: 2500, max: 4000 },
      VIP: { min: 1000, max: 2000 },
      DEFAULT: { min: 300, max: 600 },
    },
    unitLabel: 'pts',
  },
];

const MEMBERS: MemberProfile[] = [
  { userId: '261674810914897931', username: 'alex_k' },
  { userId: '489120384712039481', username: 'maya_dev' },
  { userId: '731904821349081234', username: 'liam_m' },
];

function rangesToDrafts(ranges: Record<TierKey, RewardRange>): Record<TierKey, RangeDraft> {
  return {
    LEGEND: { min: String(ranges.LEGEND.min), max: String(ranges.LEGEND.max) },
    ELITE: { min: String(ranges.ELITE.min), max: String(ranges.ELITE.max) },
    VIP: { min: String(ranges.VIP.min), max: String(ranges.VIP.max) },
    DEFAULT: { min: String(ranges.DEFAULT.min), max: String(ranges.DEFAULT.max) },
  };
}

function sanitizeDigits(raw: string): string {
  return raw.replace(/\D+/g, '').slice(0, 8);
}

function parseDraftError(draft: RangeDraft): string | null {
  if (draft.min === '' || draft.max === '') {
    return 'Enter both minimum and maximum whole numbers.';
  }
  const minVal = Number.parseInt(draft.min, 10);
  const maxVal = Number.parseInt(draft.max, 10);
  if (!Number.isSafeInteger(minVal) || !Number.isSafeInteger(maxVal)) {
    return 'Numbers must be valid whole integers.';
  }
  if (minVal > MAX_REWARD_LIMIT || maxVal > MAX_REWARD_LIMIT) {
    return `Maximum allowed value is ${MAX_REWARD_LIMIT.toLocaleString()}.`;
  }
  if (maxVal < minVal) {
    return 'Maximum must be greater than or equal to minimum.';
  }
  return null;
}

function createInitialLedger(): Record<string, MemberGuildState> {
  return {
    '1182940581726354912:261674810914897931': {
      roles: ['LEGEND', 'VIP'],
      totalPoints: 7420,
      lastClaimedMs: null,
      nextClaimMs: null,
      totalClaims: 3,
    },
    '1182940581726354912:489120384712039481': {
      roles: ['ELITE'],
      totalPoints: 1540,
      lastClaimedMs: null,
      nextClaimMs: null,
      totalClaims: 1,
    },
    '1182940581726354912:731904821349081234': {
      roles: [],
      totalPoints: 0,
      lastClaimedMs: null,
      nextClaimMs: null,
      totalClaims: 0,
    },
    '984120394817263541:261674810914897931': {
      roles: ['VIP'],
      totalPoints: 24800,
      lastClaimedMs: null,
      nextClaimMs: null,
      totalClaims: 18,
    },
    '984120394817263541:489120384712039481': {
      roles: ['LEGEND'],
      totalPoints: 61000,
      lastClaimedMs: null,
      nextClaimMs: null,
      totalClaims: 29,
    },
    '984120394817263541:731904821349081234': {
      roles: [],
      totalPoints: 1200,
      lastClaimedMs: null,
      nextClaimMs: null,
      totalClaims: 3,
    },
  };
}

function rollInclusiveInt(min: number, max: number): number {
  const safeMin = Math.max(0, Math.floor(min));
  const safeMax = Math.max(safeMin, Math.floor(max));
  return Math.floor(Math.random() * (safeMax - safeMin + 1)) + safeMin;
}

function formatDuration(ms: number): string {
  const clamped = Math.max(0, Math.floor(ms / 1000));
  const hours = Math.floor(clamped / 3600);
  const minutes = Math.floor((clamped % 3600) / 60);
  const seconds = clamped % 60;
  return `${String(hours).padStart(2, '0')}h ${String(minutes).padStart(2, '0')}m ${String(seconds).padStart(2, '0')}s`;
}

function formatUtcTimestamp(ms: number): string {
  return new Date(ms).toUTCString().replace('GMT', 'UTC');
}

export function SimulatorWorkbench() {
  const [guilds, setGuilds] = useState<GuildConfigSim[]>(INITIAL_GUILDS);
  const [selectedGuildId, setSelectedGuildId] = useState<string>(INITIAL_GUILDS[0].guildId);
  const [selectedUserId, setSelectedUserId] = useState<string>(MEMBERS[0].userId);
  const [ledger, setLedger] = useState<Record<string, MemberGuildState>>(createInitialLedger);
  const [simNowMs, setSimNowMs] = useState<number>(INITIAL_NOW_MS);
  const [lastOutcome, setLastOutcome] = useState<SimOutcome | null>(null);

  const activeGuild = useMemo(
    () => guilds.find((g) => g.guildId === selectedGuildId) ?? guilds[0],
    [guilds, selectedGuildId]
  );

  // Keep raw text drafts separate from committed numeric ranges so users can clear,
  // backspace, and type multi-digit numbers naturally without keystroke clamping.
  const [draftRanges, setDraftRanges] = useState<Record<TierKey, RangeDraft>>(() =>
    rangesToDrafts(INITIAL_GUILDS[0].ranges)
  );
  const [rangeErrors, setRangeErrors] = useState<Partial<Record<TierKey, string>>>({});

  useEffect(() => {
    setDraftRanges(rangesToDrafts(activeGuild.ranges));
    setRangeErrors({});
  }, [activeGuild.guildId]);

  const activeMember = useMemo(
    () => MEMBERS.find((m) => m.userId === selectedUserId) ?? MEMBERS[0],
    [selectedUserId]
  );

  const stateKey = `${activeGuild.guildId}:${activeMember.userId}`;
  const memberState: MemberGuildState = ledger[stateKey] ?? {
    roles: [],
    totalPoints: 0,
    lastClaimedMs: null,
    nextClaimMs: null,
    totalClaims: 0,
  };

  const resolvedTier = useMemo(() => {
    const roleSet = new Set(memberState.roles);
    if (roleSet.has('LEGEND')) {
      return {
        key: 'LEGEND' as TierKey,
        label: 'LEGEND',
        roleId: activeGuild.roleIds.LEGEND,
        min: activeGuild.ranges.LEGEND.min,
        max: activeGuild.ranges.LEGEND.max,
        barClass: 'bg-amber-500',
      };
    }
    if (roleSet.has('ELITE')) {
      return {
        key: 'ELITE' as TierKey,
        label: 'ELITE',
        roleId: activeGuild.roleIds.ELITE,
        min: activeGuild.ranges.ELITE.min,
        max: activeGuild.ranges.ELITE.max,
        barClass: 'bg-sky-500',
      };
    }
    if (roleSet.has('VIP')) {
      return {
        key: 'VIP' as TierKey,
        label: 'VIP',
        roleId: activeGuild.roleIds.VIP,
        min: activeGuild.ranges.VIP.min,
        max: activeGuild.ranges.VIP.max,
        barClass: 'bg-emerald-500',
      };
    }
    return {
      key: 'DEFAULT' as TierKey,
      label: 'Member',
      roleId: null,
      min: activeGuild.ranges.DEFAULT.min,
      max: activeGuild.ranges.DEFAULT.max,
      barClass: 'bg-slate-400',
    };
  }, [memberState.roles, activeGuild]);

  const remainingCooldownMs =
    memberState.nextClaimMs !== null ? Math.max(0, memberState.nextClaimMs - simNowMs) : 0;
  const isOnCooldown = remainingCooldownMs > 0;
  const hasRangeErrors = Object.values(rangeErrors).some(Boolean);

  function handleDraftChange(tier: TierKey, bound: 'min' | 'max', rawValue: string) {
    const cleaned = sanitizeDigits(rawValue);
    const nextDraft: RangeDraft = { ...draftRanges[tier], [bound]: cleaned };
    setDraftRanges((prev) => ({ ...prev, [tier]: nextDraft }));

    const validationError = parseDraftError(nextDraft);
    setRangeErrors((prev) => ({
      ...prev,
      [tier]: validationError ?? undefined,
    }));

    // Live-commit valid ranges immediately without touching the sibling input
    if (!validationError) {
      const minVal = Number.parseInt(nextDraft.min, 10);
      const maxVal = Number.parseInt(nextDraft.max, 10);
      setGuilds((prev) =>
        prev.map((g) =>
          g.guildId === activeGuild.guildId
            ? { ...g, ranges: { ...g.ranges, [tier]: { min: minVal, max: maxVal } } }
            : g
        )
      );
    }
  }

  function handleDraftBlur(tier: TierKey) {
    const draft = draftRanges[tier];
    const committed = activeGuild.ranges[tier];
    const error = parseDraftError(draft);
    if (!error) {
      const normalizedMin = Number.parseInt(draft.min, 10);
      const normalizedMax = Number.parseInt(draft.max, 10);
      setDraftRanges((prev) => ({
        ...prev,
        [tier]: { min: String(normalizedMin), max: String(normalizedMax) },
      }));
      setRangeErrors((prev) => ({ ...prev, [tier]: undefined }));
      setGuilds((prev) =>
        prev.map((g) =>
          g.guildId === activeGuild.guildId
            ? { ...g, ranges: { ...g.ranges, [tier]: { min: normalizedMin, max: normalizedMax } } }
            : g
        )
      );
      return;
    }

    // If the user left a field empty or > max limit, show the inline error and preserve what they typed
    // except if max > MAX_REWARD_LIMIT, restore only when leaving empty
    if (draft.min === '' && draft.max === '') {
      setDraftRanges((prev) => ({
        ...prev,
        [tier]: { min: String(committed.min), max: String(committed.max) },
      }));
      setRangeErrors((prev) => ({ ...prev, [tier]: undefined }));
    }
  }

  function toggleActiveGuildEnabled() {
    setGuilds((prev) =>
      prev.map((g) =>
        g.guildId === activeGuild.guildId ? { ...g, isEnabled: !g.isEnabled } : g
      )
    );
  }

  function addSimulatedServer() {
    const index = guilds.length + 1;
    const newGuildId = String(1300000000000000000n + BigInt(index * 111111111));
    const newGuild: GuildConfigSim = {
      guildId: newGuildId,
      guildName: `Partner Server ${index}`,
      environment: 'production',
      isEnabled: true,
      roleIds: {
        LEGEND: String(BigInt(newGuildId) + 1n),
        ELITE: String(BigInt(newGuildId) + 2n),
        VIP: String(BigInt(newGuildId) + 3n),
      },
      ranges: {
        LEGEND: { min: 3000, max: 4500 },
        ELITE: { min: 1500, max: 2500 },
        VIP: { min: 800, max: 1200 },
        DEFAULT: { min: 250, max: 500 },
      },
      unitLabel: 'pts',
    };
    setGuilds((prev) => [...prev, newGuild]);
    setSelectedGuildId(newGuildId);
  }

  function toggleMemberRole(role: 'LEGEND' | 'ELITE' | 'VIP') {
    setLedger((prev) => {
      const current = prev[stateKey] ?? {
        roles: [],
        totalPoints: 0,
        lastClaimedMs: null,
        nextClaimMs: null,
        totalClaims: 0,
      };
      const exists = current.roles.includes(role);
      return {
        ...prev,
        [stateKey]: {
          ...current,
          roles: exists ? current.roles.filter((r) => r !== role) : [...current.roles, role],
        },
      };
    });
  }

  function runDailyCommand() {
    // Check pending draft for the active tier before rolling
    const activeTierError = parseDraftError(draftRanges[resolvedTier.key]);
    if (activeTierError) {
      setRangeErrors((prev) => ({ ...prev, [resolvedTier.key]: activeTierError }));
      return;
    }

    const activeMin = Number.parseInt(draftRanges[resolvedTier.key].min, 10);
    const activeMax = Number.parseInt(draftRanges[resolvedTier.key].max, 10);

    if (!activeGuild.isEnabled) {
      setLastOutcome({
        kind: 'unconfigured',
        httpStatus: 200,
        title: 'Server Disabled',
        description:
          'Daily Rewards is currently disabled in this server. Ask an administrator to enable it.',
        guildName: activeGuild.guildName,
        guildId: activeGuild.guildId,
        username: activeMember.username,
        unitLabel: activeGuild.unitLabel,
        tierLabel: resolvedTier.label,
        rangeMin: activeMin,
        rangeMax: activeMax,
        amount: 0,
        totalPoints: memberState.totalPoints,
        nextClaimMs: memberState.nextClaimMs,
        totalClaims: memberState.totalClaims,
        ephemeral: true,
        dbOperation: `SELECT * FROM guild_configs WHERE guild_id = '${activeGuild.guildId}' -> is_enabled = FALSE`,
      });
      return;
    }

    if (memberState.nextClaimMs !== null && memberState.nextClaimMs > simNowMs) {
      setLastOutcome({
        kind: 'cooldown',
        httpStatus: 200,
        title: 'Daily Reward Cooldown Active',
        description: `@${activeMember.username}, you have already claimed your daily reward in this server for the current 24-hour window.`,
        guildName: activeGuild.guildName,
        guildId: activeGuild.guildId,
        username: activeMember.username,
        unitLabel: activeGuild.unitLabel,
        tierLabel: resolvedTier.label,
        rangeMin: activeMin,
        rangeMax: activeMax,
        amount: 0,
        totalPoints: memberState.totalPoints,
        nextClaimMs: memberState.nextClaimMs,
        totalClaims: memberState.totalClaims,
        ephemeral: true,
        dbOperation: `BEGIN -> SELECT ... WHERE guild_id='${activeGuild.guildId}' AND user_id='${activeMember.userId}' FOR UPDATE -> ROLLBACK`,
      });
      return;
    }

    const rolled = rollInclusiveInt(activeMin, activeMax);
    const nextClaimAt = simNowMs + 24 * 60 * 60 * 1000;
    const newTotalPoints = memberState.totalPoints + rolled;
    const newClaims = memberState.totalClaims + 1;

    setLedger((prev) => ({
      ...prev,
      [stateKey]: {
        ...memberState,
        totalPoints: newTotalPoints,
        lastClaimedMs: simNowMs,
        nextClaimMs: nextClaimAt,
        totalClaims: newClaims,
      },
    }));

    setLastOutcome({
      kind: 'claimed',
      httpStatus: 200,
      title: 'Daily Points Claimed',
      description: `@${activeMember.username} rolled +${rolled.toLocaleString()} ${activeGuild.unitLabel} from their ${resolvedTier.label} daily reward!`,
      guildName: activeGuild.guildName,
      guildId: activeGuild.guildId,
      username: activeMember.username,
      unitLabel: activeGuild.unitLabel,
      tierLabel: resolvedTier.label,
      rangeMin: activeMin,
      rangeMax: activeMax,
      amount: rolled,
      totalPoints: newTotalPoints,
      nextClaimMs: nextClaimAt,
      totalClaims: newClaims,
      ephemeral: false,
      dbOperation: `DEFER type:5 -> BEGIN FOR UPDATE -> randomInt(${activeMin}, ${activeMax + 1}) = ${rolled} -> COMMIT`,
    });
  }

  function simulateInvalidSignature() {
    setLastOutcome({
      kind: 'unauthorized',
      httpStatus: 401,
      title: 'Unauthorized Request Rejected',
      description:
        'Ed25519 signature check failed on X-Signature-Ed25519. Endpoint returned HTTP 401 before querying Neon PostgreSQL.',
      guildName: activeGuild.guildName,
      guildId: activeGuild.guildId,
      username: activeMember.username,
      unitLabel: activeGuild.unitLabel,
      tierLabel: resolvedTier.label,
      rangeMin: resolvedTier.min,
      rangeMax: resolvedTier.max,
      amount: 0,
      totalPoints: memberState.totalPoints,
      nextClaimMs: memberState.nextClaimMs,
      totalClaims: memberState.totalClaims,
      ephemeral: true,
      dbOperation: 'None — rejected at verifyKey() guard',
    });
  }

  function advanceHours(hours: number) {
    setSimNowMs((prev) => prev + hours * 60 * 60 * 1000);
  }

  function resetAll() {
    setSimNowMs(INITIAL_NOW_MS);
    setGuilds(INITIAL_GUILDS);
    setSelectedGuildId(INITIAL_GUILDS[0].guildId);
    setDraftRanges(rangesToDrafts(INITIAL_GUILDS[0].ranges));
    setRangeErrors({});
    setLedger(createInitialLedger());
    setLastOutcome(null);
  }

  const embedBarClass =
    lastOutcome?.kind === 'unauthorized' || lastOutcome?.kind === 'unconfigured'
      ? 'bg-red-600'
      : lastOutcome?.kind === 'cooldown'
        ? 'bg-amber-600'
        : resolvedTier.barClass;

  return (
    <section id="simulator" className="scroll-mt-20">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between mb-6">
        <div>
          <p className="text-xs font-medium text-slate-500 mb-1">
            Multi-Server Verification · Per-Role Min/Max Rolls &amp; Isolated 24h Cooldowns
          </p>
          <h2 className="text-2xl font-bold tracking-tight text-slate-900">
            Multi-Server Command &amp; Cooldown Simulator
          </h2>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs font-mono tabular-nums text-slate-600 mr-2">
            Clock: {formatUtcTimestamp(simNowMs)}
          </span>
          <button
            type="button"
            onClick={() => advanceHours(6)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Clock className="w-3.5 h-3.5" />
            +6h
          </button>
          <button
            type="button"
            onClick={() => advanceHours(24)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Clock className="w-3.5 h-3.5" />
            +24h
          </button>
          <button
            type="button"
            onClick={resetAll}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            Reset
          </button>
        </div>
      </div>

      {/* Guild Switcher Strip */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 mb-6 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs font-semibold text-slate-600 mr-1">Target Server:</span>
          {guilds.map((guild) => {
            const active = guild.guildId === activeGuild.guildId;
            return (
              <button
                key={guild.guildId}
                type="button"
                onClick={() => setSelectedGuildId(guild.guildId)}
                className={`px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  active
                    ? 'bg-slate-900 text-white border-slate-900'
                    : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                }`}
              >
                {guild.guildName} · {guild.environment}
              </button>
            );
          })}
          <button
            type="button"
            onClick={addSimulatedServer}
            className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-indigo-700 bg-indigo-50 border border-indigo-200 rounded-lg hover:bg-indigo-100 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            Add Server
          </button>
        </div>

        <div className="flex items-center gap-3 text-xs">
          <span className="font-mono text-slate-500">guild_id: {activeGuild.guildId}</span>
          <button
            type="button"
            onClick={toggleActiveGuildEnabled}
            className={`px-2.5 py-1 font-medium rounded-md border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              activeGuild.isEnabled
                ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                : 'bg-red-50 text-red-700 border-red-200'
            }`}
          >
            {activeGuild.isEnabled ? 'Enabled' : 'Disabled'}
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
        {/* Left: Server-Specific Min/Max Config & Member Isolation */}
        <div className="lg:col-span-6 bg-white border border-slate-200 rounded-xl p-6 flex flex-col justify-between gap-6">
          <div className="space-y-6">
            <div>
              <div className="flex items-center justify-between gap-2 mb-3">
                <h3 className="text-sm font-semibold text-slate-900">
                  {activeGuild.guildName} — Role Min / Max Point Ranges
                </h3>
                <span className="text-xs font-mono text-slate-500 whitespace-nowrap">
                  Neon PG guild_configs
                </span>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200 text-xs font-medium text-slate-500">
                      <th className="py-2 pr-3 font-medium">Role Tier</th>
                      <th className="py-2 px-2 font-medium">Minimum ({activeGuild.unitLabel})</th>
                      <th className="py-2 px-2 font-medium">Maximum ({activeGuild.unitLabel})</th>
                      <th className="py-2 pl-2 font-medium text-right whitespace-nowrap">Active Range</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {TIER_META.map(({ key, label }) => {
                      const draft = draftRanges[key];
                      const error = rangeErrors[key];
                      const committed = activeGuild.ranges[key];
                      return (
                        <tr key={key} className="align-top">
                          <td className="py-2.5 pr-3">
                            <div className="text-xs font-semibold text-slate-900 pt-2">
                              {label}
                            </div>
                          </td>
                          <td className="py-2.5 px-2">
                            <input
                              type="text"
                              inputMode="numeric"
                              autoComplete="off"
                              spellCheck={false}
                              aria-label={`${label} minimum points`}
                              aria-invalid={Boolean(error)}
                              placeholder="0"
                              value={draft.min}
                              onChange={(e) => handleDraftChange(key, 'min', e.target.value)}
                              onBlur={() => handleDraftBlur(key)}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') e.currentTarget.blur();
                              }}
                              className={`w-full min-w-[96px] px-3 py-2 text-sm font-mono tabular-nums text-slate-900 bg-slate-50 border rounded-lg focus:outline-none focus:ring-2 transition-colors ${
                                error
                                  ? 'border-red-400 focus:ring-red-200 bg-red-50/40'
                                  : 'border-slate-200 focus:border-indigo-500 focus:ring-indigo-100'
                              }`}
                            />
                          </td>
                          <td className="py-2.5 px-2">
                            <input
                              type="text"
                              inputMode="numeric"
                              autoComplete="off"
                              spellCheck={false}
                              aria-label={`${label} maximum points`}
                              aria-invalid={Boolean(error)}
                              placeholder="0"
                              value={draft.max}
                              onChange={(e) => handleDraftChange(key, 'max', e.target.value)}
                              onBlur={() => handleDraftBlur(key)}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') e.currentTarget.blur();
                              }}
                              className={`w-full min-w-[96px] px-3 py-2 text-sm font-mono tabular-nums text-slate-900 bg-slate-50 border rounded-lg focus:outline-none focus:ring-2 transition-colors ${
                                error
                                  ? 'border-red-400 focus:ring-red-200 bg-red-50/40'
                                  : 'border-slate-200 focus:border-indigo-500 focus:ring-indigo-100'
                              }`}
                            />
                            {error && (
                              <p className="text-[11px] text-red-600 mt-1 leading-snug">
                                {error}
                              </p>
                            )}
                          </td>
                          <td className="py-2.5 pl-2 text-right">
                            <div className="text-xs font-mono tabular-nums text-slate-500 pt-2.5 whitespace-nowrap">
                              {committed.min.toLocaleString()}–{committed.max.toLocaleString()}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              <div className="mt-3 grid grid-cols-1 sm:grid-cols-3 gap-2 text-[11px] font-mono text-slate-500">
                <span className="truncate">LEGEND ID: {activeGuild.roleIds.LEGEND}</span>
                <span className="truncate">ELITE ID: {activeGuild.roleIds.ELITE}</span>
                <span className="truncate">VIP ID: {activeGuild.roleIds.VIP}</span>
              </div>
            </div>

            <div className="border-t border-slate-200 pt-5">
              <div className="flex items-center justify-between mb-3">
                <h3 className="text-sm font-semibold text-slate-900">
                  Member Context in {activeGuild.guildName}
                </h3>
                <span className="text-xs font-mono text-slate-500">Isolated per server</span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 mb-4">
                {MEMBERS.map((member) => {
                  const key = `${activeGuild.guildId}:${member.userId}`;
                  const state = ledger[key] ?? {
                    roles: [],
                    totalPoints: 0,
                    nextClaimMs: null,
                  };
                  const active = member.userId === activeMember.userId;
                  const memberCooldown =
                    state.nextClaimMs !== null ? Math.max(0, state.nextClaimMs - simNowMs) : 0;
                  return (
                    <button
                      key={member.userId}
                      type="button"
                      onClick={() => setSelectedUserId(member.userId)}
                      className={`text-left px-3 py-2.5 rounded-lg border transition-colors cursor-pointer ${
                        active
                          ? 'bg-slate-900 text-white border-slate-900'
                          : 'bg-slate-50 text-slate-800 border-slate-200 hover:bg-slate-100'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-sm font-medium truncate">@{member.username}</span>
                        <span
                          className={`text-[11px] font-mono tabular-nums whitespace-nowrap shrink-0 ${
                            active ? 'text-slate-300' : 'text-slate-500'
                          }`}
                        >
                          {memberCooldown > 0 ? 'Cooldown' : 'Ready'}
                        </span>
                      </div>
                      <div
                        className={`text-xs font-mono tabular-nums mt-1 ${
                          active ? 'text-slate-300' : 'text-slate-500'
                        }`}
                      >
                        Points: {state.totalPoints.toLocaleString()} {activeGuild.unitLabel}
                      </div>
                    </button>
                  );
                })}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 py-3 border-y border-slate-200">
                <div className="flex items-center gap-2">
                  <span className="text-xs font-medium text-slate-600">Roles in this server:</span>
                  {(['LEGEND', 'ELITE', 'VIP'] as const).map((role) => {
                    const enabled = memberState.roles.includes(role);
                    return (
                      <button
                        key={role}
                        type="button"
                        onClick={() => toggleMemberRole(role)}
                        className={`px-2.5 py-1 text-xs font-medium rounded-md border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                          enabled
                            ? 'bg-indigo-600 text-white border-indigo-600'
                            : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                        }`}
                      >
                        {role}
                      </button>
                    );
                  })}
                </div>

                <div className="text-xs font-mono tabular-nums text-slate-600">
                  Resolved: <strong className="text-slate-900">{resolvedTier.label}</strong> (
                  {resolvedTier.min.toLocaleString()}–{resolvedTier.max.toLocaleString()}{' '}
                  {activeGuild.unitLabel})
                </div>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
            <div className="text-xs font-mono tabular-nums text-slate-600">
              {hasRangeErrors ? (
                <span className="text-red-700 font-medium">Fix invalid min/max range above</span>
              ) : !activeGuild.isEnabled ? (
                <span className="text-red-700 font-medium">Server disabled in guild_configs</span>
              ) : isOnCooldown ? (
                <span className="text-amber-700 font-medium">
                  Cooldown in {activeGuild.guildName}: {formatDuration(remainingCooldownMs)}
                </span>
              ) : (
                <span className="text-emerald-700 font-medium">
                  Ready in {activeGuild.guildName}
                </span>
              )}
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={simulateInvalidSignature}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-red-700 bg-red-50 border border-red-200 rounded-lg hover:bg-red-100 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <ShieldAlert className="w-3.5 h-3.5" />
                Test Bad Signature
              </button>
              <button
                type="button"
                onClick={runDailyCommand}
                disabled={Boolean(rangeErrors[resolvedTier.key])}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-indigo-600 rounded-lg hover:bg-indigo-700 disabled:opacity-50 disabled:cursor-not-allowed transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Send className="w-3.5 h-3.5" />
                Roll /daily
              </button>
            </div>
          </div>
        </div>

        {/* Right: Discord Embed & Wire Trace Preview */}
        <div className="lg:col-span-6 bg-white border border-slate-200 rounded-xl p-6 flex flex-col justify-between gap-5">
          <div>
            <div className="flex items-center justify-between mb-3">
              <h3 className="text-sm font-semibold text-slate-900">
                Discord Interaction Response Preview
              </h3>
              <span className="text-xs font-mono text-slate-500">
                {lastOutcome
                  ? `HTTP ${lastOutcome.httpStatus} · ${lastOutcome.ephemeral ? 'Ephemeral (flags: 64)' : 'Public Channel Embed'}`
                  : 'Run /daily to roll reward'}
              </span>
            </div>

            <div className="bg-[#313338] text-[#DBDEE1] rounded-lg p-4 font-sans">
              <div className="flex items-center gap-2 text-xs text-[#949BA4] mb-2">
                <UserCheck className="w-3.5 h-3.5 text-[#5865F2]" />
                <span>
                  <strong className="text-[#F2F3F5] font-medium">
                    @{lastOutcome ? lastOutcome.username : activeMember.username}
                  </strong>{' '}
                  used <span className="text-[#949BA4] font-mono">/daily</span> in{' '}
                  <strong className="text-[#F2F3F5] font-medium">
                    {lastOutcome ? lastOutcome.guildName : activeGuild.guildName}
                  </strong>
                </span>
              </div>

              <div className="flex items-start gap-3">
                <div className="w-9 h-9 rounded-lg bg-[#5865F2] text-white flex items-center justify-center text-xs font-bold shrink-0">
                  DR
                </div>
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2 mb-1.5">
                    <span className="text-sm font-semibold text-white">Daily Rewards</span>
                    <span className="text-[10px] font-semibold uppercase tracking-wide bg-[#5865F2] text-white px-1.5 py-0.5 rounded">
                      APP
                    </span>
                    <span className="text-[11px] text-[#949BA4] font-mono">Today at 10:00 UTC</span>
                  </div>

                  <div className="bg-[#2B2D31] rounded-md overflow-hidden flex">
                    <div className={`w-1 shrink-0 ${embedBarClass}`} />
                    <div className="p-3.5 flex-1 space-y-2.5">
                      <div className="text-sm font-semibold text-white">
                        {lastOutcome ? lastOutcome.title : 'Daily Points Claimed'}
                      </div>
                      <p className="text-xs text-[#DBDEE1] leading-relaxed">
                        {lastOutcome
                          ? lastOutcome.description
                          : `@${activeMember.username} will roll ${resolvedTier.min.toLocaleString()}–${resolvedTier.max.toLocaleString()} ${activeGuild.unitLabel} (${resolvedTier.label} tier) in ${activeGuild.guildName}.`}
                      </p>

                      {lastOutcome?.kind !== 'unauthorized' && lastOutcome?.kind !== 'unconfigured' && (
                        <div className="grid grid-cols-3 gap-3 pt-1">
                          <div>
                            <div className="text-[11px] font-semibold text-[#949BA4]">Reward Tier</div>
                            <div className="text-xs text-[#DBDEE1] font-mono tabular-nums truncate">
                              {lastOutcome
                                ? `${lastOutcome.tierLabel} (${lastOutcome.rangeMin.toLocaleString()}–${lastOutcome.rangeMax.toLocaleString()})`
                                : `${resolvedTier.label} (${resolvedTier.min.toLocaleString()}–${resolvedTier.max.toLocaleString()})`}
                            </div>
                          </div>
                          <div>
                            <div className="text-[11px] font-semibold text-[#949BA4]">
                              {lastOutcome?.kind === 'cooldown' ? 'Status' : 'Random Roll'}
                            </div>
                            <div className="text-xs text-white font-mono tabular-nums">
                              {lastOutcome?.kind === 'cooldown'
                                ? 'On Cooldown'
                                : lastOutcome
                                  ? `+${lastOutcome.amount.toLocaleString()} ${lastOutcome.unitLabel}`
                                  : `${resolvedTier.min.toLocaleString()}–${resolvedTier.max.toLocaleString()} ${activeGuild.unitLabel}`}
                            </div>
                          </div>
                          <div>
                            <div className="text-[11px] font-semibold text-[#949BA4]">Server Points</div>
                            <div className="text-xs text-white font-mono tabular-nums">
                              {(lastOutcome ? lastOutcome.totalPoints : memberState.totalPoints).toLocaleString()}{' '}
                              {lastOutcome ? lastOutcome.unitLabel : activeGuild.unitLabel}
                            </div>
                          </div>
                          <div className="col-span-3">
                            <div className="text-[11px] font-semibold text-[#949BA4]">
                              Next Claim Available
                            </div>
                            <div className="text-xs text-[#DBDEE1] font-mono tabular-nums">
                              {lastOutcome?.nextClaimMs
                                ? formatUtcTimestamp(lastOutcome.nextClaimMs)
                                : formatUtcTimestamp(simNowMs + 24 * 60 * 60 * 1000)}
                            </div>
                          </div>
                        </div>
                      )}

                      <div className="text-[11px] text-[#949BA4] pt-1 border-t border-[#3F4147]">
                        {lastOutcome ? lastOutcome.guildName : activeGuild.guildName} · Daily Rewards · Claim #
                        {lastOutcome ? lastOutcome.totalClaims : memberState.totalClaims}
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>

          <div className="border-t border-slate-200 pt-4 space-y-2">
            <div className="flex items-center justify-between text-xs gap-4">
              <span className="font-medium text-slate-600 whitespace-nowrap">Points Mode</span>
              <span className="font-mono text-slate-900 truncate">
                Standalone Fun Points (No external economy API calls)
              </span>
            </div>
            <div className="flex items-center justify-between text-xs gap-4">
              <span className="font-medium text-slate-600 whitespace-nowrap">Neon PostgreSQL Tx</span>
              <span className="font-mono text-slate-700 truncate">
                {lastOutcome ? lastOutcome.dbOperation : 'Awaiting interaction'}
              </span>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
