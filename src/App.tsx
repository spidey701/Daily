import { useState } from 'react';
import { Check, Copy } from 'lucide-react';
import { ApiAndDeployGuide } from './components/ApiAndDeployGuide';
import { ProjectExplorer } from './components/ProjectExplorer';
import { SimulatorWorkbench } from './components/SimulatorWorkbench';
import { envExample } from './data/projectFiles';

export default function App() {
  const [copiedEnv, setCopiedEnv] = useState(false);

  async function handleCopyEnv() {
    try {
      await navigator.clipboard.writeText(envExample);
      setCopiedEnv(true);
      setTimeout(() => setCopiedEnv(false), 1800);
    } catch {
      // Ignore clipboard failures in restricted environments
    }
  }

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 flex flex-col">
      {/* Three-Zone Top Bar Contract */}
      <header className="sticky top-0 z-30 bg-white/95 backdrop-blur border-b border-slate-200">
        <div className="max-w-7xl mx-auto px-6 py-3.5 flex items-center justify-between gap-8">
          <a
            href="#top"
            className="text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0"
          >
            Daily Rewards
          </a>

          <nav className="hidden md:flex items-center gap-6 text-sm font-medium text-slate-600">
            <a
              href="#simulator"
              className="hover:text-slate-900 transition-colors whitespace-nowrap shrink-0"
            >
              Simulator
            </a>
            <a
              href="#files"
              className="hover:text-slate-900 transition-colors whitespace-nowrap shrink-0"
            >
              Source Files
            </a>
            <a
              href="#api-schema"
              className="hover:text-slate-900 transition-colors whitespace-nowrap shrink-0"
            >
              Schema &amp; Rules
            </a>
            <a
              href="#deployment"
              className="hover:text-slate-900 transition-colors whitespace-nowrap shrink-0"
            >
              Deployment
            </a>
          </nav>

          <div className="flex items-center shrink-0">
            <button
              type="button"
              onClick={handleCopyEnv}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              {copiedEnv ? (
                <>
                  <Check className="w-3.5 h-3.5 text-emerald-400" />
                  Copied .env
                </>
              ) : (
                <>
                  <Copy className="w-3.5 h-3.5" />
                  Copy .env Template
                </>
              )}
            </button>
          </div>
        </div>
      </header>

      <main id="top" className="flex-1 max-w-7xl w-full mx-auto px-6 py-10 space-y-14">
        {/* Hero Overview */}
        <section className="border-b border-slate-200 pb-10">
          <p className="text-xs font-medium text-slate-500 mb-2">
            Multi-Server Discord HTTP Interactions · Randomized Role Ranges · Neon PostgreSQL · Vercel Serverless
          </p>
          <h1 className="text-3xl sm:text-4xl font-extrabold tracking-tight text-slate-900 max-w-3xl [text-wrap:balance]">
            Multi-server daily points with randomized role ranges and isolated 24-hour cooldowns.
          </h1>
          <p className="text-base text-slate-600 max-w-3xl mt-3 leading-relaxed">
            Deploy once to Vercel at <span className="font-mono text-sm text-slate-800">/api/interactions</span> and run
            the same bot across any number of Discord servers. Every{' '}
            <span className="font-mono text-sm text-slate-800">/daily</span> claim verifies Discord&#39;s Ed25519
            signature, loads that server&#39;s role min/max ranges from Neon PostgreSQL{' '}
            <span className="font-mono text-sm text-slate-800">guild_configs</span>, locks{' '}
            <span className="font-mono text-sm text-slate-800">(guild_id, user_id)</span>, and rolls a random whole
            number in the member&#39;s highest qualifying tier.
          </p>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-6 mt-8 pt-6 border-t border-slate-200">
            <div>
              <div className="text-xs text-slate-500">Multi-Guild Config</div>
              <div className="text-base font-semibold font-mono text-slate-900 mt-1">
                Zero Hardcoded IDs
              </div>
            </div>
            <div>
              <div className="text-xs text-slate-500">Role Priority</div>
              <div className="text-base font-semibold font-mono text-slate-900 mt-1">
                LEGEND &gt; ELITE &gt; VIP &gt; DEFAULT
              </div>
            </div>
            <div>
              <div className="text-xs text-slate-500">Cooldown Isolation</div>
              <div className="text-base font-semibold font-mono tabular-nums text-slate-900 mt-1">
                24h / Guild / Member
              </div>
            </div>
            <div>
              <div className="text-xs text-slate-500">Signature Guard</div>
              <div className="text-base font-semibold font-mono text-slate-900 mt-1">
                Ed25519 Raw Body
              </div>
            </div>
          </div>
        </section>

        <SimulatorWorkbench />
        <ProjectExplorer />
        <ApiAndDeployGuide />
      </main>

      <footer className="border-t border-slate-200 bg-white">
        <div className="max-w-7xl mx-auto px-6 py-5 flex flex-col sm:flex-row items-center justify-between gap-2 text-xs text-slate-500">
          <span>Daily Rewards · Node.js Discord HTTP Interactions Bot (Vercel + Neon PostgreSQL)</span>
          <span>All secrets stored strictly in environment variables</span>
        </div>
      </footer>
    </div>
  );
}
