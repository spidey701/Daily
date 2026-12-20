# Daily Rewards (Multi-Server Edition)

Production-ready multi-server Discord `/daily` slash-command bot built with Node.js (ESM), JavaScript, Discord's HTTP Interactions API, and **Neon PostgreSQL** — designed for zero-idle **Vercel Serverless** deployment.

Every server member (including members without VIP roles) can use `/daily` once every 24 hours per server to roll a random whole-number points reward within their highest qualifying role's configurable minimum and maximum range (`LEGEND > ELITE > VIP > DEFAULT`). All points and cooldowns are tracked directly in Neon PostgreSQL per server with zero external economy dependencies.

## Project Structure

```text
├── api/
│   └── interactions.js          # Vercel Web Handler: Ed25519 verify, type: 5 defer, waitUntil() worker
├── lib/
│   ├── config.js                # App credentials, role priority resolver & crypto.randomInt() roller
│   ├── db.js                    # Neon PostgreSQL pool & atomic per-guild (guild_id, user_id) claim lock
│   └── discord.js               # Deferred response, webhook follow-up & randomized roll Embed builders
├── scripts/
│   ├── configure-guild.js       # Upserts/lists per-server roles & min/max ranges in Neon PostgreSQL (--list)
│   ├── register-commands.js     # Registers /daily globally or across multiple guild IDs
│   └── verify-local.js          # Offline verification suite (npm test)
├── sql/
│   └── schema.sql               # PostgreSQL tables: guild_configs & daily_claims
├── .env.example                 # Application secrets template (no server/role IDs hardcoded)
├── package.json
└── vercel.json
```

## Multi-Server Isolation & Reliability Design

1. **Zero Hardcoded IDs**: No Discord server IDs or role IDs exist in code. All per-server configuration (`guild_id`, `role_legend_id`, `role_elite_id`, `role_vip_id`, `min_*`, `max_*`, `currency_symbol`, `cooldown_hours`, `is_enabled`) is stored in Neon PostgreSQL's `guild_configs` table.
2. **Configurable Randomized Role Tiers**: Each server configures its own inclusive `[min, max]` whole-number bounds for `LEGEND`, `ELITE`, `VIP`, and `DEFAULT` (all members without special roles). Claims resolve strictly as `LEGEND > ELITE > VIP > DEFAULT` and roll with `crypto.randomInt(min, max + 1)`.
3. **Strict Per-Server Isolation**: Every cooldown and fun points total in `daily_claims` uses the composite primary key `(guild_id, user_id)` locked via `SELECT ... FOR UPDATE`. Claiming `/daily` in one server never triggers a cooldown or alters points totals in another server.
4. **3-Second Deadline Protection**: `POST /api/interactions` verifies Discord's Ed25519 signature over raw bytes, immediately responds with `{ type: 5 }` (`DEFERRED_CHANNEL_MESSAGE_WITH_SOURCE`), and completes the database transaction + Discord webhook follow-up via `@vercel/functions` `waitUntil()`.

## Setup & Deployment (Vercel + Neon PostgreSQL)

### 0. Run Local Verification Suite
```bash
npm test
```

### 1. Apply the Neon PostgreSQL Schema
```bash
psql "$DATABASE_URL" -f sql/schema.sql
```

### 2. Deploy Once to Vercel
1. Push this repository to Git and import it into Vercel.
2. Add the environment variables from `.env.example` under **Vercel Project -> Settings -> Environment Variables** (`DISCORD_PUBLIC_KEY`, `DATABASE_URL`, `DATABASE_SSL`).
3. Deploy and set **Discord Developer Portal -> General Information -> Interactions Endpoint URL** to `https://<your-project>.vercel.app/api/interactions`.

### 3. Phase A — Configure & Test on Your Private Testing Server
1. Invite the Discord bot application (`applications.commands` scope) to your private testing server.
2. Register `/daily` instantly on your testing server:
   ```bash
   node scripts/register-commands.js --guild=YOUR_TEST_GUILD_ID
   ```
3. Store your testing server's Role IDs and min/max point ranges in Neon PostgreSQL:
   ```bash
   npm run configure:guild -- \
     --guild-id=YOUR_TEST_GUILD_ID \
     --name="Private Testing Server" \
     --env=testing \
     --legend-role=TEST_LEGEND_ROLE_ID \
     --elite-role=TEST_ELITE_ROLE_ID \
     --vip-role=TEST_VIP_ROLE_ID \
     --legend-min=2000 --legend-max=3000 \
     --elite-min=1200 --elite-max=1800 \
     --vip-min=600 --vip-max=900 \
     --default-min=200 --default-max=400 \
     --currency="pts"
   ```

### 4. Phase B — Add Your Main Community Server (Same Bot & Vercel Deployment)
When testing passes, keep the exact same Discord application and Vercel deployment:
1. Invite the same Discord bot (`applications.commands` scope) to your main community server.
2. Register `/daily` for your main server (or `--global` for all servers the bot joins):
   ```bash
   node scripts/register-commands.js --guild=YOUR_MAIN_GUILD_ID
   # Or register globally across every server:
   node scripts/register-commands.js --global
   ```
3. Insert your main community server's own Role IDs and min/max ranges into Neon PostgreSQL:
   ```bash
   npm run configure:guild -- \
     --guild-id=YOUR_MAIN_GUILD_ID \
     --name="Main Community Server" \
     --env=production \
     --legend-role=MAIN_LEGEND_ROLE_ID \
     --elite-role=MAIN_ELITE_ROLE_ID \
     --vip-role=MAIN_VIP_ROLE_ID \
     --legend-min=5000 --legend-max=7500 \
     --elite-min=2500 --elite-max=4000 \
     --vip-min=1000 --vip-max=2000 \
     --default-min=300 --default-max=600 \
     --currency="pts"
   ```
4. Inspect configured servers anytime:
   ```bash
   npm run configure:guild -- --list
   ```
