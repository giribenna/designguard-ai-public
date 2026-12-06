import { ClipboardCheck, Plus } from 'lucide-react';
import { Link } from 'react-router-dom';
import { Badge, Card, EmptyState, LinkButton, PageHeader, verifyMeta } from '../components/ui';
import { Thumb } from '../components/media';
import { useStore } from '../lib/store';
import type { Audit, Verification } from '../lib/types';
import { fmtRel } from '../lib/util';

export function AuditStatusBadge({ status }: { status: Audit['status'] }) {
  const m = { draft: ['Draft', ''], running: ['Running', 'bg-blue-100 text-blue-800 ring-blue-300 dark:bg-blue-950 dark:text-blue-200 dark:ring-blue-800'], completed: ['Completed', 'bg-green-100 text-green-800 ring-green-300 dark:bg-green-950 dark:text-green-200 dark:ring-green-800'], partial: ['Partial results', 'bg-amber-100 text-amber-900 ring-amber-300 dark:bg-amber-950 dark:text-amber-200 dark:ring-amber-800'], failed: ['Failed', 'bg-red-100 text-red-800 ring-red-300 dark:bg-red-950 dark:text-red-200 dark:ring-red-800'] }[status];
  return <Badge className={m[1] || undefined}>{m[0]}</Badge>;
}

export default function AuditHome() {
  const audits = useStore((s) => s.audits);
  const drafts = audits.filter((a) => a.status === 'draft');
  const recent = audits.filter((a) => a.status !== 'draft').slice(0, 6);
  return (
    <>
      <PageHeader eyebrow="Workspace" title="Design Audit" description="Is my design following the required guidelines? Audit screens against generic UX and accessibility standards and your organisation's rules."
        actions={<LinkButton to="/audit/new"><Plus className="size-4" aria-hidden />New audit</LinkButton>} />
      {drafts.length > 0 && (
        <Card title="Unfinished audits" className="mb-6">
          <ul className="divide-y divide-slate-200 dark:divide-slate-800">
            {drafts.map((a) => <li key={a.id} className="flex items-center justify-between py-2 text-sm"><Link className="font-medium text-blue-700 hover:underline dark:text-blue-400" to={`/audit/new?draft=${a.id}`}>{a.name || 'Untitled audit'}</Link><span className="muted text-xs">Step {a.step + 1} of 5 · saved {fmtRel(a.updatedAt)}</span></li>)}
          </ul>
        </Card>
      )}
      {recent.length === 0 ? (
        <EmptyState icon={<ClipboardCheck className="size-8" />} title="Run your first design audit" body="Upload PNG, JPG, SVG or PDF screens, choose generic and/or organisation guidelines, and get findings with clear evidence and recommendations." action={<LinkButton to="/audit/new">Start Design Audit</LinkButton>} />
      ) : (
        <>
          <h2 className="mb-3 text-sm font-semibold">Recent audits</h2>
          <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
            {recent.map((a) => (
              <li key={a.id} className="card overflow-hidden">
                <Link to={`/audit/${a.id}`} className="block hover:bg-slate-50 dark:hover:bg-slate-800/40">
                  {a.screens[0] && <Thumb fileId={a.screens[0].fileId} alt="" className="h-32 border-b border-slate-200 dark:border-slate-800" />}
                  <div className="p-3"><div className="flex items-center justify-between gap-2"><span className="truncate font-medium">{a.name}</span><AuditStatusBadge status={a.status} /></div>
                    <div className="muted mt-1 text-xs">{a.findings.length} findings · {a.findings.filter((f) => f.severity === 'critical' || f.severity === 'high').length} critical/high · {fmtRel(a.updatedAt)}</div></div>
                </Link>
              </li>
            ))}
          </ul>
        </>
      )}
      <Card title="How DesignGuard verifies findings" className="mt-8">
        <ul className="grid gap-3 text-sm sm:grid-cols-2">
          {(Object.keys(verifyMeta) as Verification[]).map((v) => <li key={v} className="flex gap-2"><Badge className={verifyMeta[v].cls}>{verifyMeta[v].label}</Badge><span className="muted">{verifyMeta[v].help}</span></li>)}
        </ul>
      </Card>
    </>
  );
}
