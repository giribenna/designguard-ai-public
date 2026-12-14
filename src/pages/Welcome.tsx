import { ArrowRight, ClipboardCheck, Gauge, GitCompareArrows, ShieldCheck, WifiOff } from 'lucide-react';
import { Link, useNavigate } from 'react-router-dom';
import { ConnectivityIndicator } from '../components/Shell';
import { updateSettings, useStore } from '../lib/store';

export default function Welcome() {
  const nav = useNavigate();
  const onboarded = useStore((s) => s.settings.onboarded);
  const go = async (ws: 'audit' | 'compare' | 'usability') => { await updateSettings({ onboarded: true, lastWorkspace: ws }); nav(`/${ws}`); };
  return (
    <div className="min-h-full bg-gradient-to-b from-slate-50 to-white dark:from-slate-950 dark:to-slate-900">
      <header className="mx-auto flex max-w-5xl items-center justify-between px-6 py-5">
        <div className="flex items-center gap-2">
          <span className="flex size-9 items-center justify-center rounded-lg bg-blue-700 text-white"><ShieldCheck className="size-5" aria-hidden /></span>
          <span className="text-lg font-semibold tracking-tight">DesignGuard</span>
        </div>
        <div className="flex items-center gap-3">
          <ConnectivityIndicator />
          {onboarded && <Link to="/dashboard" className="text-sm font-medium text-blue-700 hover:underline dark:text-blue-400">Go to dashboard</Link>}
        </div>
      </header>
      <main className="mx-auto max-w-6xl px-6 pt-8 pb-16">
        <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">What would you like to work on today?</h1>
        <p className="muted mt-3 max-w-2xl text-lg">Choose a workspace to get started. Evaluate your designs, check them for usability risks, or compare design iterations to make better design decisions.</p>

        <div className="mt-10 grid gap-6 md:grid-cols-2 xl:grid-cols-3">
          <article className="card flex flex-col border-t-4 border-t-blue-700 p-6">
            <span className="flex size-12 items-center justify-center rounded-xl bg-blue-100 text-blue-800 dark:bg-blue-950 dark:text-blue-300"><ClipboardCheck className="size-6" aria-hidden /></span>
            <h2 className="mt-4 text-xl font-semibold">Design Audit</h2>
            <p className="muted mt-1 text-xs font-medium">“Is my design following the required guidelines?”</p>
            <p className="mt-3 flex-1 text-slate-700 dark:text-slate-300">Evaluate your designs against accessibility, usability, UX best practices and your organisation's design guidelines.</p>
            <button type="button" onClick={() => go('audit')} className="mt-6 inline-flex items-center justify-center gap-2 rounded-md bg-blue-700 px-4 py-2.5 font-medium text-white hover:bg-blue-800">Start Design Audit <ArrowRight className="size-4" aria-hidden /></button>
          </article>
          <article className="card flex flex-col border-t-4 border-t-violet-700 p-6">
            <span className="flex size-12 items-center justify-center rounded-xl bg-violet-100 text-violet-800 dark:bg-violet-950 dark:text-violet-300"><GitCompareArrows className="size-6" aria-hidden /></span>
            <h2 className="mt-4 text-xl font-semibold">Design Comparison Studio</h2>
            <p className="muted mt-1 text-xs font-medium">“What changed between my designs, and what impact might it have?”</p>
            <p className="mt-3 flex-1 text-slate-700 dark:text-slate-300">Compare your original and updated designs to identify improvements, visual differences and potential regressions.</p>
            <button type="button" onClick={() => go('compare')} className="mt-6 inline-flex items-center justify-center gap-2 rounded-md bg-violet-700 px-4 py-2.5 font-medium text-white hover:bg-violet-800">Start Design Comparison <ArrowRight className="size-4" aria-hidden /></button>
          </article>
          <article className="card flex flex-col border-t-4 border-t-teal-700 p-6">
            <span className="flex size-12 items-center justify-center rounded-xl bg-teal-100 text-teal-800 dark:bg-teal-950 dark:text-teal-300"><Gauge className="size-6" aria-hidden /></span>
            <h2 className="mt-4 text-xl font-semibold">Usability Check</h2>
            <p className="muted mt-1 text-xs font-medium">“Will people find their way through this design?”</p>
            <p className="mt-3 flex-1 text-slate-700 dark:text-slate-300">Catch usability risks automatically, then walk through Nielsen's heuristics, your organisation's rules, the task flow and a 5-second test.</p>
            <button type="button" onClick={() => go('usability')} className="mt-6 inline-flex items-center justify-center gap-2 rounded-md bg-teal-700 px-4 py-2.5 font-medium text-white hover:bg-teal-800">Start Usability Check <ArrowRight className="size-4" aria-hidden /></button>
          </article>
        </div>

        <section aria-labelledby="conn-h" className="mt-10 flex gap-4 rounded-lg border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
          <WifiOff className="mt-0.5 size-5 shrink-0 text-slate-500" aria-hidden />
          <div>
            <h2 id="conn-h" className="font-semibold">Works fully offline — your designs never leave this device</h2>
            <p className="muted mt-1 text-sm">DesignGuard runs entirely in your browser. There is no account, no server and no AI service: uploads, checks, comparisons and reports all happen on this device, with or without an internet connection. Install it from your browser’s address bar to use it like a desktop app.</p>
            <Link to="/help#connectivity" onClick={() => updateSettings({ onboarded: true })} className="mt-2 inline-block text-sm font-medium text-blue-700 hover:underline dark:text-blue-400">How your data is stored</Link>
          </div>
        </section>
      </main>
    </div>
  );
}
