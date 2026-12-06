import { GitCompareArrows, Plus } from 'lucide-react';
import { Link } from 'react-router-dom';
import { Thumb } from '../components/media';
import { Card, EmptyState, LinkButton, PageHeader } from '../components/ui';
import { useStore } from '../lib/store';
import { fmtRel } from '../lib/util';
import { AuditStatusBadge } from './AuditHome';

export default function CompareHome() {
  const comps = useStore((s) => s.comparisons);
  const drafts = comps.filter((c) => c.status === 'draft');
  const recent = comps.filter((c) => c.status !== 'draft').slice(0, 6);
  return (
    <>
      <PageHeader eyebrow="Workspace" title="Design Comparison Studio" description="What has changed between my original and updated designs, and what impact might those changes have? Comparisons are independent of audits."
        actions={<LinkButton to="/compare/new" variant="violet"><Plus className="size-4" aria-hidden />New comparison</LinkButton>} />
      {drafts.length > 0 && (
        <Card title="Unfinished comparisons" className="mb-6">
          <ul className="divide-y divide-slate-200 dark:divide-slate-800">{drafts.map((c) => <li key={c.id} className="flex items-center justify-between py-2 text-sm"><Link className="font-medium text-violet-700 hover:underline dark:text-violet-400" to={`/compare/new?draft=${c.id}`}>{c.name || 'Untitled comparison'}</Link><span className="muted text-xs">Step {c.step + 1} of 5 · saved {fmtRel(c.updatedAt)}</span></li>)}</ul>
        </Card>
      )}
      {recent.length === 0 ? <EmptyState icon={<GitCompareArrows className="size-8" />} title="Compare two versions of a design" body="Upload the original and updated screens, match them, and review changes side by side, with a slider, an overlay or a pixel-difference view." action={<LinkButton to="/compare/new" variant="violet">Start Design Comparison</LinkButton>} /> : (
        <>
          <h2 className="mb-3 text-sm font-semibold">Recent comparisons</h2>
          <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
            {recent.map((c) => (
              <li key={c.id} className="card overflow-hidden">
                <Link to={`/compare/${c.id}`} className="block hover:bg-slate-50 dark:hover:bg-slate-800/40">
                  {c.pairs[0] && <div className="grid grid-cols-2 border-b border-slate-200 dark:border-slate-800"><Thumb fileId={c.pairs[0].beforeFileId} alt="" className="h-28 border-r border-slate-200 dark:border-slate-800" /><Thumb fileId={c.pairs[0].afterFileId} alt="" className="h-28" /></div>}
                  <div className="p-3"><div className="flex items-center justify-between gap-2"><span className="truncate font-medium">{c.name}</span><AuditStatusBadge status={c.status} /></div>
                    <div className="muted mt-1 text-xs">{c.findings.filter((f) => f.origin === 'ai').length} changes · {c.findings.filter((f) => f.classification === 'potential-regression').length} potential regressions · {fmtRel(c.updatedAt)}</div></div>
                </Link>
              </li>
            ))}
          </ul>
        </>
      )}
    </>
  );
}
