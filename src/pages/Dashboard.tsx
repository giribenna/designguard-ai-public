import { BookOpen, ClipboardCheck, FileText, GitCompareArrows, Plus } from 'lucide-react';
import { Link } from 'react-router-dom';
import { Card, EmptyState, LinkButton, PageHeader, sevDot, sevLabel, Stat } from '../components/ui';
import { useStore } from '../lib/store';
import { SEVERITIES } from '../lib/types';
import { cx, fmtRel } from '../lib/util';
import { AuditStatusBadge } from './AuditHome';

export default function Dashboard() {
  const s = useStore((x) => x);
  const done = s.audits.filter((a) => a.status === 'completed' || a.status === 'partial');
  const comps = s.comparisons.filter((c) => c.status === 'completed' || c.status === 'partial');
  const findings = done.flatMap((a) => a.findings);
  const issues = findings.filter((f) => f.severity !== 'info');
  const critical = issues.filter((f) => f.severity === 'critical' && f.status === 'open');
  const resolved = findings.filter((f) => f.status === 'resolved');
  const dist = SEVERITIES.map((sv) => ({ sv, n: findings.filter((f) => f.severity === sv && f.status === 'open').length }));
  const totalOpen = dist.reduce((a, b) => a + b.n, 0);
  const drafts = [...s.audits.filter((a) => a.status === 'draft').map((a) => ({ kind: 'Audit', name: a.name || 'Untitled audit', to: `/audit/new?draft=${a.id}`, at: a.updatedAt })), ...s.comparisons.filter((c) => c.status === 'draft').map((c) => ({ kind: 'Comparison', name: c.name || 'Untitled comparison', to: `/compare/new?draft=${c.id}`, at: c.updatedAt })), ...s.usability.filter((c) => c.status === 'draft').map((c) => ({ kind: 'Usability check', name: c.name || 'Untitled usability check', to: `/usability/new?draft=${c.id}`, at: c.updatedAt }))].sort((a, b) => b.at - a.at);
  const projName = (id: string) => s.projects.find((p) => p.id === id)?.name ?? 'No project';

  return (
    <>
      <PageHeader title={`Welcome back, ${s.settings.displayName}`} description="An overview of your design audits, comparisons, usability checks and reports." />
      <div className="mb-6 flex flex-wrap gap-2">
        <LinkButton to="/audit/new"><Plus className="size-4" aria-hidden />Start New Audit</LinkButton>
        <LinkButton to="/compare/new" variant="violet"><Plus className="size-4" aria-hidden />Start New Comparison</LinkButton>
        <LinkButton to="/usability/new" variant="teal"><Plus className="size-4" aria-hidden />Start Usability Check</LinkButton>
        <LinkButton to="/guidelines" variant="secondary"><BookOpen className="size-4" aria-hidden />Manage Guidelines</LinkButton>
        <LinkButton to="/reports" variant="secondary"><FileText className="size-4" aria-hidden />View Reports</LinkButton>
      </div>

      {drafts.length > 0 && (
        <Card title="Continue where you left off" className="mb-6">
          <ul className="divide-y divide-slate-200 dark:divide-slate-800">
            {drafts.slice(0, 4).map((d) => <li key={d.to} className="flex items-center justify-between py-2 text-sm"><Link to={d.to} className="font-medium text-blue-700 hover:underline dark:text-blue-400">{d.name}</Link><span className="muted text-xs">{d.kind} draft · {fmtRel(d.at)}</span></li>)}
          </ul>
        </Card>
      )}

      <div className="grid grid-cols-2 gap-4 md:grid-cols-4 xl:grid-cols-7">
        <Stat label="Audits completed" value={done.length} to="/history/audits" />
        <Stat label="Comparisons completed" value={comps.length} to="/history/comparisons" />
        <Stat label="Usability checks" value={s.usability.filter((u) => u.status !== 'draft').length} to="/usability" />
        <Stat label="Issues identified" value={issues.length} sub="excl. informational" />
        <Stat label="Open critical issues" value={critical.length} tone={critical.length ? 'text-red-700 dark:text-red-400' : undefined} />
        <Stat label="Resolved issues" value={resolved.length} tone="text-green-700 dark:text-green-400" />
        <Stat label="Reports generated" value={s.reports.length} to="/reports" />
      </div>

      <div className="mt-6 grid gap-6 lg:grid-cols-3">
        <Card title="Open findings by severity" className="lg:col-span-1">
          {totalOpen === 0 ? <p className="muted text-sm">No open findings yet. Run an audit to see a breakdown here.</p> : (
            <>
              <div className="flex h-3 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800" role="img" aria-label={dist.map((d) => `${sevLabel[d.sv]} ${d.n}`).join(', ')}>
                {dist.map((d) => d.n > 0 && <div key={d.sv} className={sevDot[d.sv]} style={{ width: `${(d.n / totalOpen) * 100}%` }} />)}
              </div>
              <ul className="mt-4 space-y-1.5 text-sm">
                {dist.map((d) => <li key={d.sv} className="flex items-center justify-between"><span className="flex items-center gap-2"><span className={cx('size-2.5 rounded-sm', sevDot[d.sv])} aria-hidden />{sevLabel[d.sv]}</span><span className="tabular-nums">{d.n}</span></li>)}
              </ul>
            </>
          )}
        </Card>
        <Card title="Recent audit activity" className="lg:col-span-2" actions={<Link to="/history/audits" className="text-xs font-medium text-blue-700 hover:underline dark:text-blue-400">View all</Link>}>
          {s.audits.filter((a) => a.status !== 'draft').length === 0 ? <EmptyState icon={<ClipboardCheck className="size-8" />} title="No audits yet" body="Audit a screen against accessibility, UX and your organisation's guidelines." action={<LinkButton to="/audit/new">Start New Audit</LinkButton>} /> : (
            <ul className="divide-y divide-slate-200 dark:divide-slate-800">
              {s.audits.filter((a) => a.status !== 'draft').slice(0, 5).map((a) => (
                <li key={a.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5">
                  <div className="min-w-0"><Link to={`/audit/${a.id}`} className="font-medium hover:underline">{a.name}</Link><div className="muted text-xs">{projName(a.projectId)} · {a.screens.length} screen(s) · {a.findings.length} findings</div></div>
                  <div className="flex items-center gap-3"><AuditStatusBadge status={a.status} /><span className="muted text-xs">{fmtRel(a.updatedAt)}</span></div>
                </li>
              ))}
            </ul>
          )}
        </Card>
        <Card title="Recent comparison activity" className="lg:col-span-2" actions={<Link to="/history/comparisons" className="text-xs font-medium text-blue-700 hover:underline dark:text-blue-400">View all</Link>}>
          {s.comparisons.filter((c) => c.status !== 'draft').length === 0 ? <EmptyState icon={<GitCompareArrows className="size-8" />} title="No comparisons yet" body="Compare an original and updated design to see what changed." action={<LinkButton to="/compare/new" variant="violet">Start New Comparison</LinkButton>} /> : (
            <ul className="divide-y divide-slate-200 dark:divide-slate-800">
              {s.comparisons.filter((c) => c.status !== 'draft').slice(0, 5).map((c) => (
                <li key={c.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5">
                  <div className="min-w-0"><Link to={`/compare/${c.id}`} className="font-medium hover:underline">{c.name}</Link><div className="muted text-xs">{projName(c.projectId)} · {c.pairs.length} pair(s) · {c.findings.length} changes</div></div>
                  <div className="flex items-center gap-3"><AuditStatusBadge status={c.status} /><span className="muted text-xs">{fmtRel(c.updatedAt)}</span></div>
                </li>
              ))}
            </ul>
          )}
        </Card>
        <div className="space-y-6">
          <Card title="Recent projects" actions={<Link to="/projects" className="text-xs font-medium text-blue-700 hover:underline dark:text-blue-400">All projects</Link>}>
            {s.projects.length === 0 ? <p className="muted text-sm">No projects yet. <Link to="/projects" className="text-blue-700 underline dark:text-blue-400">Create one</Link> to group related work.</p> : (
              <ul className="space-y-2 text-sm">{s.projects.slice(0, 5).map((p) => <li key={p.id} className="flex justify-between"><Link to={`/projects/${p.id}`} className="font-medium hover:underline">{p.name}</Link><span className="muted text-xs">{fmtRel(p.updatedAt)}</span></li>)}</ul>
            )}
          </Card>
          <Card title="Recently generated reports">
            {s.reports.length === 0 ? <p className="muted text-sm">Reports you export or share appear here.</p> : (
              <ul className="space-y-2 text-sm">{s.reports.slice(0, 5).map((r) => <li key={r.id} className="flex justify-between gap-2"><Link to="/reports" className="truncate hover:underline">{r.title}</Link><span className="muted shrink-0 text-xs">{fmtRel(r.createdAt)}</span></li>)}</ul>
            )}
          </Card>
        </div>
      </div>
    </>
  );
}
