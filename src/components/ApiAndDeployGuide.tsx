import { useState } from 'react';
import { Check, Copy } from 'lucide-react';

interface CommandSnippet {
  id: string;
  label: string;
  command: string;
}

const SNIPPETS: CommandSnippet[] = [
  {
    id: 'schema',
    label: '1. Apply multi-server Neon PostgreSQL schema (guild_configs + daily_claims)',
    command: 'psql "$DATABASE_URL" -f sql/schema.sql',
  },
  {
    id: 'test-guild',
    label: '2. Configure server roles & min/max random ranges (or --list to view servers)',
    command:
      'npm run configure:guild -- --guild-id=TEST_GUILD_ID --name="Private Testing" --env=testing --legend-role=ROLE_1 --elite-role=ROLE_2 --vip-role=ROLE_3 --legend-min=2000 --legend-max=3000 --elite-min=1200 --elite-max=1800 --vip-min=600 --vip-max=900 --default-min=200 --default-max=400',
  },
  {
    id: 'register',
    label: '3. Register /daily on testing server, or --global for all servers',
    command: 'node scripts/register-commands.js --global',
  },
  {
    id: 'verify',
    label: '4. Run offline verification tests before deploying to Vercel',
    command: 'npm test',
  },
];

export function ApiAndDeployGuide() {
  const [copiedId, setCopiedId] = useState<string | null>(null);

  async function copyCommand(id: string, text: string) {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      setTimeout(() => setCopiedId((prev) => (prev === id ? null : prev)), 1800);
    } catch {
      // Ignore clipboard errors in restricted frames
    }
  }

  return (
    <div className="space-y-14">
      <section id="api-schema" className="scroll-mt-20">
        <div className="mb-6">
          <p className="text-xs font-medium text-slate-500 mb-1">
            Per-Role Min/Max Ranges · Multi-Guild Isolation
          </p>
          <h2 className="text-2xl font-bold tracking-tight text-slate-900">
            Reward Rules &amp; Multi-Server Architecture
          </h2>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
            <div>
              <h3 className="text-base font-semibold text-slate-900">
                Role Priority &amp; Random Range Resolution
              </h3>
              <p className="text-xs text-slate-500 mt-1">
                Every member qualifies via their highest matching server role or the DEFAULT range.
              </p>
            </div>

            <div className="border-t border-slate-200 pt-4 overflow-x-auto">
              <table className="w-full text-left text-xs">
                <tbody className="divide-y divide-slate-100">
                  <tr>
                    <th className="py-2.5 pr-4 font-medium text-slate-500 whitespace-nowrap">Priority Order</th>
                    <td className="py-2.5 font-mono text-slate-900">
                      LEGEND &gt; ELITE &gt; VIP &gt; DEFAULT
                    </td>
                  </tr>
                  <tr>
                    <th className="py-2.5 pr-4 font-medium text-slate-500 whitespace-nowrap">Roll Generator</th>
                    <td className="py-2.5 font-mono text-slate-900">
                      crypto.randomInt(min, max + 1) (inclusive whole integer)
                    </td>
                  </tr>
                  <tr>
                    <th className="py-2.5 pr-4 font-medium text-slate-500 whitespace-nowrap">Points Storage</th>
                    <td className="py-2.5 font-mono text-slate-900">
                      Neon PostgreSQL daily_claims (total_points, last_amount)
                    </td>
                  </tr>
                  <tr>
                    <th className="py-2.5 pr-4 font-medium text-slate-500 whitespace-nowrap">Cooldown Key</th>
                    <td className="py-2.5 font-mono text-slate-900">
                      PRIMARY KEY (guild_id, user_id) · 24h independent window
                    </td>
                  </tr>
                  <tr>
                    <th className="py-2.5 pr-4 font-medium text-slate-500 whitespace-nowrap">Discord Flow</th>
                    <td className="py-2.5 font-mono text-slate-700">
                      Immediate type: 5 defer -&gt; waitUntil() -&gt; webhook follow-up
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
            <div>
              <h3 className="text-base font-semibold text-slate-900">
                Multi-Server Isolation &amp; Security Guarantees
              </h3>
              <p className="text-xs text-slate-500 mt-1">
                Testing-server and main-community-server configurations, point totals, and cooldowns stay isolated.
              </p>
            </div>

            <div className="border-t border-slate-200 pt-4 space-y-3 text-sm text-slate-700 leading-relaxed">
              <div>
                <span className="font-semibold text-slate-900">1. Per-Server Role Ranges: </span>
                Each guild configures its own <span className="font-mono text-xs">min_*</span> and{' '}
                <span className="font-mono text-xs">max_*</span> integers in{' '}
                <span className="font-mono text-xs bg-slate-100 px-1.5 py-0.5 rounded text-slate-800">
                  guild_configs
                </span>
                , letting every server customize rewards without touching code.
              </div>
              <div>
                <span className="font-semibold text-slate-900">2. Atomic Transaction Lock: </span>
                <span className="font-mono text-xs bg-slate-100 px-1.5 py-0.5 rounded text-slate-800">
                  SELECT ... FOR UPDATE
                </span>{' '}
                checks cooldown eligibility, rolls the random reward, and commits points inside a single PostgreSQL
                transaction.
              </div>
              <div>
                <span className="font-semibold text-slate-900">3. Ed25519 Signature Guard: </span>
                <span className="font-mono text-xs bg-slate-100 px-1.5 py-0.5 rounded text-slate-800">
                  verifyKey()
                </span>{' '}
                validates raw bytes against <span className="font-mono text-xs">X-Signature-Ed25519</span> and
                rejects unauthorized callers with HTTP <span className="font-mono text-xs">401</span>.
              </div>
            </div>
          </div>
        </div>
      </section>

      <section id="deployment" className="scroll-mt-20">
        <div className="mb-6">
          <p className="text-xs font-medium text-slate-500 mb-1">
            Private Testing Server -&gt; Main Community Server · Vercel + Neon PostgreSQL
          </p>
          <h2 className="text-2xl font-bold tracking-tight text-slate-900">
            Multi-Server Onboarding &amp; Transfer Guide
          </h2>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-6">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            {SNIPPETS.map((item) => (
              <div key={item.id} className="space-y-2">
                <div className="text-xs font-semibold text-slate-700">{item.label}</div>
                <div className="flex items-center justify-between gap-2 bg-slate-950 text-slate-100 px-3.5 py-2.5 rounded-lg">
                  <code className="text-xs font-mono truncate">{item.command}</code>
                  <button
                    type="button"
                    onClick={() => copyCommand(item.id, item.command)}
                    className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-slate-300 hover:text-white bg-slate-800 rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    {copiedId === item.id ? (
                      <>
                        <Check className="w-3 h-3 text-emerald-400" />
                        Copied
                      </>
                    ) : (
                      <>
                        <Copy className="w-3 h-3" />
                        Copy
                      </>
                    )}
                  </button>
                </div>
              </div>
            ))}
          </div>

          <div className="border-t border-slate-200 pt-5 grid grid-cols-1 md:grid-cols-3 gap-6 text-xs text-slate-600 leading-relaxed">
            <div>
              <h4 className="text-sm font-semibold text-slate-900 mb-1.5">
                Same Bot &amp; Same Vercel Endpoint
              </h4>
              <p>
                Deploy once to Vercel and keep one{' '}
                <span className="font-mono text-slate-800">/api/interactions</span> URL in the Discord
                Developer Portal. Invite the same application to any new server with the{' '}
                <span className="font-mono">applications.commands</span> scope.
              </p>
            </div>
            <div>
              <h4 className="text-sm font-semibold text-slate-900 mb-1.5">
                Transferring From Test to Main
              </h4>
              <p>
                Run <span className="font-mono text-slate-800">npm run configure:guild</span> with your main
                server&#39;s Guild ID, Role IDs, and min/max ranges. Test-server rows in{' '}
                <span className="font-mono">daily_claims</span> remain isolated from your main server.
              </p>
            </div>
            <div>
              <h4 className="text-sm font-semibold text-slate-900 mb-1.5">
                Retiring the Testing Server
              </h4>
              <p>
                Disable testing anytime with{' '}
                <span className="font-mono text-slate-800">--enabled=false</span>, or delete only the testing
                guild row in SQL (<span className="font-mono">ON DELETE CASCADE</span> cleans up test claims
                automatically).
              </p>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
