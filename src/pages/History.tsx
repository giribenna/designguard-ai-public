import { Columns2, History } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Thumb } from '../components/media';
import { EmptyState, LinkButton, PageHeader } from '../components/ui';
import { useStore } from '../lib/store';
import { fmtDate } from '../lib/util';
import { AuditStatusBadge } from './AuditHome';

function Filters({ q, setQ, proj, setProj, status, setStatus }: { q: string; setQ: (s: string) => void; proj: string; setProj: (s: string) => void; status: string; setStatus: (s: string) => void }) {
  const projects = useStore((s) => s.projects);
  return (
    <div className="mb-4 flex flex-wrap gap-3">
      <div className="w-64"><label htmlFor="hq" className="sr-only">Search</label><input id="hq" type="search" className="input" placeholder="Search by name…" value={q} onChange={(e) => setQ(e.target.value)} /></div>
      <div><label htmlFor="hp" className="sr-only">Project</label><select id="hp" className="input" value={proj} onChange={(e) => setProj(e.target.value)}><option value="">All projects</option><option value="none">No project</option>{projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></div>
      <div><label htmlFor="hs" className="sr-only">Status</label><select id="hs" className="input" value={status} onChange={(e) => setStatus(e.target.value)}><option value="">All statuses</option><option value="completed">Completed</option><option value="partial">Partial</option><option value="draft">Draft</option></select></div>
    </div>
  );
}
const th = 'py-2 pr-4 font-medium';

export function AuditHistory() {
  const { audits, projects } = useStore((s) => s);
  const [q, setQ] = useState(''); const [proj, setProj] = useState(''); const [status, setStatus] = useState('');
  const list = audits.filter((a) => (!q || a.name.toLowerCase().includes(q.toLowerCase())) && (!proj || (proj === 'none' ? !a.projectId : a.projectId === proj)) && (!status || a.status === status));
  return (
    <>
      <PageHeader title="Audit History" description="All design audits on this device. Comparison history is kept separately." />
      {audits.length === 0 ? <EmptyState icon={<History className="size-8" />} title="No audits yet" action={<LinkButton to="/audit/new">Start Design Audit</LinkButton>} /> : (
        <div className="card p-4">
          <Filters {...{ q, setQ, proj, setProj, status, setStatus }} />
          <div className="overflow-x-auto"><table className="w-full text-left text-sm">
            <thead className="muted border-b border-slate-200 text-xs dark:border-slate-800"><tr><th className={th}>Audit</th><th className={th}>Project</th><th className={th}>Screens</th><th className={th}>Findings</th><th className={th}>Critical/High</th><th className={th}>Status</th><th className={th}>Date</th></tr></thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {list.map((a) => (
                <tr key={a.id}>
                  <td className="py-2.5 pr-4"><Link className="font-medium hover:underline" to={a.status === 'draft' ? `/audit/new?draft=${a.id}` : `/audit/${a.id}`}>{a.name || 'Untitled audit'}</Link></td>
                  <td className="py-2.5 pr-4">{projects.find((p) => p.id === a.projectId)?.name ?? '—'}</td>
                  <td className="py-2.5 pr-4">{a.screens.length}</td><td className="py-2.5 pr-4">{a.findings.length}</td>
                  <td className="py-2.5 pr-4">{a.findings.filter((f) => f.severity === 'critical' || f.severity === 'high').length}</td>
                  <td className="py-2.5 pr-4"><AuditStatusBadge status={a.status} /></td><td className="muted py-2.5 pr-4 text-xs whitespace-nowrap">{fmtDate(a.createdAt)}</td>
                </tr>
              ))}
              {!list.length && <tr><td colSpan={7} className="muted py-6 text-center">No audits match these filters.</td></tr>}
            </tbody>
          </table></div>
        </div>
      )}
    </>
  );
}

export function ComparisonHistory() {
  const { comparisons, projects } = useStore((s) => s);
  const [q, setQ] = useState(''); const [proj, setProj] = useState(''); const [status, setStatus] = useState('');
  const list = comparisons.filter((c) => (!q || c.name.toLowerCase().includes(q.toLowerCase())) && (!proj || (proj === 'none' ? !c.projectId : c.projectId === proj)) && (!status || c.status === status));
  return (
    <>
      <PageHeader title="Comparison History" description="All design comparisons on this device. Reopen any comparison to continue reviewing it." />
      {comparisons.length === 0 ? <EmptyState icon={<Columns2 className="size-8" />} title="No comparisons yet" action={<LinkButton to="/compare/new" variant="violet">Start Design Comparison</LinkButton>} /> : (
        <div className="card p-4">
          <Filters {...{ q, setQ, proj, setProj, status, setStatus }} />
          <div className="overflow-x-auto"><table className="w-full text-left text-sm">
            <thead className="muted border-b border-slate-200 text-xs dark:border-slate-800"><tr><th className={th}>Comparison</th><th className={th}>Project</th><th className={th}>Original</th><th className={th}>Updated</th><th className={th}>Changes</th><th className={th}>Status</th><th className={th}>Date created</th></tr></thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {list.map((c) => (
                <tr key={c.id}>
                  <td className="py-2.5 pr-4"><Link className="font-medium hover:underline" to={c.status === 'draft' ? `/compare/new?draft=${c.id}` : `/compare/${c.id}`}>{c.name || 'Untitled comparison'}</Link></td>
                  <td className="py-2.5 pr-4">{projects.find((p) => p.id === c.projectId)?.name ?? '—'}</td>
                  <td className="py-2.5 pr-4">{c.before[0] ? <div className="flex items-center gap-2"><Thumb fileId={c.before[0].fileId} alt="" className="h-8 w-12 rounded" /><span className="max-w-32 truncate text-xs">{c.before[0].name}{c.before.length > 1 ? ` +${c.before.length - 1}` : ''}</span></div> : '—'}</td>
                  <td className="py-2.5 pr-4">{c.after[0] ? <div className="flex items-center gap-2"><Thumb fileId={c.after[0].fileId} alt="" className="h-8 w-12 rounded" /><span className="max-w-32 truncate text-xs">{c.after[0].name}{c.after.length > 1 ? ` +${c.after.length - 1}` : ''}</span></div> : '—'}</td>
                  <td className="py-2.5 pr-4">{c.findings.filter((f) => f.origin === 'ai').length}</td>
                  <td className="py-2.5 pr-4"><AuditStatusBadge status={c.status} /></td><td className="muted py-2.5 pr-4 text-xs whitespace-nowrap">{fmtDate(c.createdAt)}</td>
                </tr>
              ))}
              {!list.length && <tr><td colSpan={7} className="muted py-6 text-center">No comparisons match these filters.</td></tr>}
            </tbody>
          </table></div>
        </div>
      )}
    </>
  );
}
