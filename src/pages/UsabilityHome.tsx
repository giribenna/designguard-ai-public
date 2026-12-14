import { Gauge, Plus } from 'lucide-react';
import { Link } from 'react-router-dom';
import { Thumb } from '../components/media';
import { Badge, Card, EmptyState, LinkButton, PageHeader } from '../components/ui';
import { useStore } from '../lib/store';
import type { UsabilityReview } from '../lib/types';
import { BAND, bandFor, overallScore } from '../lib/usabilityScore';
import { HEURISTIC_CITATION, USABILITY_CHECKS } from '../lib/usabilityRules';
import { cx, fmtRel } from '../lib/util';

export function UsabilityStatusBadge({ status }: { status: UsabilityReview['status'] }) {
  const m = { draft: ['Draft', ''], running: ['Running', 'bg-teal-100 text-teal-800 ring-teal-300 dark:bg-teal-950 dark:text-teal-200 dark:ring-teal-800'], completed: ['Ready to review', 'bg-green-100 text-green-800 ring-green-300 dark:bg-green-950 dark:text-green-200 dark:ring-green-800'], partial: ['Partial results', 'bg-amber-100 text-amber-900 ring-amber-300 dark:bg-amber-950 dark:text-amber-200 dark:ring-amber-800'], failed: ['Failed', 'bg-red-100 text-red-800 ring-red-300 dark:bg-red-950 dark:text-red-200 dark:ring-red-800'] }[status];
  return <Badge className={m[1] || undefined}>{m[0]}</Badge>;
}

export default function UsabilityHome() {
  const list = useStore((s) => s.usability);
  const drafts = list.filter((a) => a.status === 'draft');
  const recent = list.filter((a) => a.status !== 'draft');
  return (
    <>
      <PageHeader eyebrow="Workspace" title="Usability Check" description="Will people find their way through this design? Catch usability risks automatically, then walk through Nielsen's heuristics and your organisation's rules screen by screen."
        actions={<LinkButton to="/usability/new" variant="teal"><Plus className="size-4" aria-hidden />New usability check</LinkButton>} />
      {drafts.length > 0 && (
        <Card title="Unfinished checks" className="mb-6">
          <ul className="divide-y divide-slate-200 dark:divide-slate-800">
            {drafts.map((a) => <li key={a.id} className="flex items-center justify-between py-2 text-sm"><Link className="font-medium text-teal-700 hover:underline dark:text-teal-400" to={`/usability/new?draft=${a.id}`}>{a.name || 'Untitled usability check'}</Link><span className="muted text-xs">Step {a.step + 1} of 4 · saved {fmtRel(a.updatedAt)}</span></li>)}
          </ul>
        </Card>
      )}
      {recent.length === 0 ? (
        <EmptyState icon={<Gauge className="size-8" />} title="Run your first usability check" body="Upload screens in the order people use them. DesignGuard flags usability risks it can measure, and guides you through a heuristic walkthrough, a task-flow check and a 5-second test." action={<LinkButton to="/usability/new" variant="teal">Start Usability Check</LinkButton>} />
      ) : (
        <>
          <h2 className="mb-3 text-sm font-semibold">Usability checks</h2>
          <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
            {recent.map((a) => {
              const sc = overallScore(a); const band = sc == null ? null : BAND[bandFor(sc)];
              return (
                <li key={a.id} className="card overflow-hidden">
                  <Link to={`/usability/${a.id}`} className="block hover:bg-slate-50 dark:hover:bg-slate-800/40">
                    {a.screens[0] && <Thumb fileId={a.screens[0].fileId} alt="" className="h-32 border-b border-slate-200 dark:border-slate-800" />}
                    <div className="p-3"><div className="flex items-center justify-between gap-2"><span className="truncate font-medium">{a.name}</span><UsabilityStatusBadge status={a.status} /></div>
                      <div className="muted mt-1 flex items-center gap-2 text-xs">{sc != null && band && <span className={cx('font-semibold', band.cls)}>{sc}/100 · {band.label}</span>}<span>{a.issues.filter((i) => i.status === 'open').length} open issues · {a.screens.length} screen(s) · {fmtRel(a.updatedAt)}</span></div></div>
                  </Link>
                </li>
              );
            })}
          </ul>
        </>
      )}
      <Card title="What the Usability Check does" className="mt-8">
        <div className="grid gap-6 text-sm md:grid-cols-3">
          <div><h3 className="font-semibold">Automatic, no AI</h3><ul className="muted mt-1 list-disc space-y-0.5 pl-5">{USABILITY_CHECKS.map((c) => <li key={c.id}>{c.name}</li>)}</ul></div>
          <div><h3 className="font-semibold">Guided by you</h3><ul className="muted mt-1 list-disc space-y-0.5 pl-5"><li>Heuristic walkthrough per screen, rated 0–4 ({HEURISTIC_CITATION})</li><li>Issues pinned on the screen</li><li>Task-flow check: each step clear or confusing</li><li>5-second test with a colleague</li></ul></div>
          <div><h3 className="font-semibold">Your organisation's rules</h3><p className="muted mt-1">Add rules by typing, pasting, or importing TXT, MD, JSON, CSV, PDF or DOCX files from your design system and documentation. Name each file so findings cite it, e.g. “WSA DS – Buttons”. Rules with values (sizes, colours, spacing) are checked automatically; the rest become checklist items.</p></div>
        </div>
        <p className="muted mt-4 text-xs">The usability score summarises risks found in the design. It does not predict whether real people will succeed: only testing with users can tell you that.</p>
      </Card>
    </>
  );
}
