import { CheckCircle2, ChevronDown, ChevronRight, Maximize2, Pipette, Plus, RefreshCw, Trash2, XCircle } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ScreenImage, ScreenViewer } from '../components/media';
import { ReportActions } from '../components/ShareReport';
import { Alert, Badge, Button, Card, EmptyState, Field, Modal, PageHeader, SeverityBadge, Stat, VerificationBadge, sevLabel } from '../components/ui';
import { COVERAGE, runAudit, type CoverageStatus } from '../lib/auditEngine';
import { contrast, hex, type RGB } from '../lib/color';
import { loadImage } from '../lib/files';
import { sampleAt } from '../lib/pixels';
import { allGuidelines, deleteAudit, getState, saveAudit, useStore } from '../lib/store';
import { AUDIT_CATEGORIES, SEVERITIES, type Audit, type Finding, type Guideline, type Severity } from '../lib/types';
import { cx, fmtDate, uid } from '../lib/util';
import { AuditStatusBadge } from './AuditHome';

const catLabel = (c: string) => AUDIT_CATEGORIES.find((x) => x.id === c)?.label ?? c;
const sourceLabel = { generic: 'Generic', organisation: 'Organisation', none: 'Not linked' } as const;

export default function AuditResults() {
  const { id } = useParams();
  const a = useStore((s) => s.audits.find((x) => x.id === id));
  const projects = useStore((s) => s.projects);
  const nav = useNavigate();
  const [screenIdx, setScreenIdx] = useState(0);
  const [selected, setSelected] = useState<string | null>(null);
  const [f, setF] = useState({ q: '', sev: '', cat: '', src: '', status: 'open-all', ver: '', sort: 'severity' });
  const [inspector, setInspector] = useState(false);
  const [rerun, setRerun] = useState(false);
  const [maxi, setMaxi] = useState(false);

  const findings = useMemo(() => {
    if (!a) return [];
    const q = f.q.toLowerCase();
    const list = a.findings.filter((x) => (!f.sev || x.severity === f.sev) && (!f.cat || x.category === f.cat) && (!f.src || x.source === f.src) && (!f.ver || x.verification === f.ver)
      && (f.status === 'open-all' || x.status === f.status) && (!q || (x.title + x.description + x.evidence + x.guidelineName).toLowerCase().includes(q)));
    const scr = (x: Finding) => a.screens.findIndex((s) => s.fileId === x.screenFileId);
    return list.sort((x, y) => f.sort === 'severity' ? SEVERITIES.indexOf(x.severity) - SEVERITIES.indexOf(y.severity) : f.sort === 'category' ? x.category.localeCompare(y.category) : f.sort === 'screen' ? scr(x) - scr(y) : x.title.localeCompare(y.title));
  }, [a, f]);

  useEffect(() => { if (a && screenIdx >= a.screens.length) setScreenIdx(0); }, [a, screenIdx]);
  if (!a) return <EmptyState title="Audit not found" body="It may have been deleted." action={<Link className="text-blue-700 underline dark:text-blue-400" to="/history/audits">Audit history</Link>} />;
  if (a.status === 'draft') { nav(`/audit/new?draft=${a.id}`, { replace: true }); return null; }

  const screen = a.screens[screenIdx];
  // Same numbers as the PDF report: position in the severity-ordered list of all findings.
  const nums = new Map([...a.findings].sort((x, y) => SEVERITIES.indexOf(x.severity) - SEVERITIES.indexOf(y.severity)).map((x, i) => [x.id, i + 1]));
  const markers = a.findings.filter((x) => x.screenFileId === screen?.fileId && x.region && findings.includes(x));
  const markerList = markers.map((m) => ({ id: m.id, region: m.region!, label: m.title, active: m.id === selected, num: nums.get(m.id) }));
  const sel = a.findings.find((x) => x.id === selected && x.screenFileId === screen?.fileId);
  const screenTabs = a.screens.length > 1 && (
    <div className="flex flex-wrap gap-1" role="tablist" aria-label="Screens">
      {a.screens.map((s, i) => <button key={s.fileId} role="tab" type="button" aria-selected={i === screenIdx} onClick={() => setScreenIdx(i)} className={cx('max-w-48 truncate rounded px-2 py-1 text-xs font-medium', i === screenIdx ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900' : 'bg-slate-100 hover:bg-slate-200 dark:bg-slate-800')}>{s.name} ({a.findings.filter((x) => x.screenFileId === s.fileId).length})</button>)}
    </div>
  );
  const select = (fid: string) => { setSelected(fid); const fd = a.findings.find((x) => x.id === fid); const i = a.screens.findIndex((s) => s.fileId === fd?.screenFileId); if (i >= 0) setScreenIdx(i); };
  const updFinding = (fid: string, p: Partial<Finding>) => { const cur = getState().audits.find((x) => x.id === a.id)!; saveAudit({ ...cur, findings: cur.findings.map((x) => (x.id === fid ? { ...x, ...p } : x)) }); };
  const count = (sv: string) => a.findings.filter((x) => x.severity === sv).length;
  const passed = a.checks.filter((c) => c.passed).length;
  const reviewed = a.coverage.filter((c) => c.status !== 'not-reviewed').length;


  return (
    <>
      <PageHeader eyebrow={<span>Design Audit · {projects.find((p) => p.id === a.projectId)?.name ?? 'No project'}</span>} title={a.name}
        description={<span className="flex flex-wrap items-center gap-2"><AuditStatusBadge status={a.status} /> Last run {fmtDate(a.completedAt)} · {a.screens.length} screen(s) · {{ both: 'Generic + Organisation guidelines', generic: 'Generic guidelines', organisation: 'Organisation guidelines' }[a.mode]}</span>}
        actions={<>
          <ReportActions kind="audit" source={a} />
          <Button variant="secondary" disabled={rerun} onClick={async () => { setRerun(true); await runAudit(a.id, () => undefined).catch(() => undefined); setRerun(false); }}><RefreshCw className={cx('size-4', rerun && 'animate-spin')} aria-hidden />{rerun ? 'Re-running…' : 'Re-run checks'}</Button>
          <Button variant="secondary" onClick={() => setInspector(true)}><Pipette className="size-4" aria-hidden />Contrast inspector</Button>
          <Button variant="ghost" className="text-red-700 dark:text-red-400" onClick={async () => { if (confirm(`Delete audit “${a.name}”? Its uploaded screens are removed from this device unless used elsewhere. Generated reports stay in Reports.`)) { await deleteAudit(a.id); nav('/history/audits'); } }}><Trash2 className="size-4" aria-hidden />Delete</Button>
        </>} />

      {a.status === 'partial' && a.aiError && <Alert kind="warning" className="mb-6" title="Some checks could not run">{a.aiError}</Alert>}
      {a.coverage.length > 0 && reviewed < a.coverage.length && <Alert kind="info" className="mb-6" title={`${a.coverage.length - reviewed} of ${a.coverage.length} guidelines still to review`}>Work through the <a href="#checklist" className="font-medium underline">guideline checklist</a> below. Mark each guideline Pass, Issue found or Not applicable, and log any issue as a finding.</Alert>}

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 xl:grid-cols-8">
        <Stat label="Total findings" value={a.findings.length} />
        {SEVERITIES.slice(0, 4).map((sv) => <Stat key={sv} label={sevLabel[sv]} value={count(sv)} tone={sv === 'critical' && count(sv) ? 'text-red-700 dark:text-red-400' : undefined} />)}
        <Stat label="Checks passed" value={`${passed}/${a.checks.length}`} sub="measured" />
        <Stat label="Guidelines reviewed" value={`${reviewed}/${a.coverage.length}`} sub="checklist progress" />
        <Stat label="Resolved" value={a.findings.filter((x) => x.status === 'resolved').length} tone="text-green-700 dark:text-green-400" />
      </div>
      <p className="muted mt-2 text-xs">No overall “design quality score” is shown: a single number can't fairly represent design quality. Use the counts by severity and the checklist progress instead.</p>


      <div className="mt-6 grid gap-6 xl:grid-cols-[minmax(0,5fr)_minmax(0,6fr)]">
        <div className="xl:sticky xl:top-20 xl:self-start">
          <Card title="Screens" bodyClass="p-3" actions={screen && <Button size="sm" variant="secondary" onClick={() => setMaxi(true)} aria-label="Maximise screen" title="Open the screen in a large, zoomable view"><Maximize2 className="size-3.5" aria-hidden />Maximise</Button>}>
            {screenTabs && <div className="mb-3">{screenTabs}</div>}
            {screen ? <div className="max-h-[70vh] overflow-auto rounded border border-slate-200 p-3 dark:border-slate-800"><ScreenImage fileId={screen.fileId} alt={`Screen: ${screen.name}`} markers={markerList} onMarker={(mid) => { select(mid); document.getElementById(`f-${mid}`)?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); }} /></div> : <p className="muted text-sm">No screens.</p>}
            <p className="muted mt-2 text-xs">Numbered boxes mark findings with a location. Select a box or a finding to highlight it. Use Maximise for a larger, zoomable view. Findings you log from the checklist apply to the whole screen.</p>
          </Card>
        </div>

        <div>
          <Card title={`Findings (${findings.length} of ${a.findings.length})`} bodyClass="p-3">
            <div className="mb-3 grid grid-cols-2 gap-2 sm:grid-cols-3">
              <div className="col-span-2 sm:col-span-3"><label htmlFor="fq" className="sr-only">Search findings</label><input id="fq" type="search" className="input" placeholder="Search findings…" value={f.q} onChange={(e) => setF({ ...f, q: e.target.value })} /></div>
              <Sel id="fs" label="Severity" value={f.sev} onChange={(sev) => setF({ ...f, sev })} opts={[['', 'All severities'], ...SEVERITIES.map((s) => [s, sevLabel[s]] as [string, string])]} />
              <Sel id="fc" label="Category" value={f.cat} onChange={(cat) => setF({ ...f, cat })} opts={[['', 'All categories'], ...AUDIT_CATEGORIES.map((c) => [c.id, c.label] as [string, string])]} />
              <Sel id="fsrc" label="Guideline source" value={f.src} onChange={(src) => setF({ ...f, src })} opts={[['', 'All sources'], ['generic', 'Generic'], ['organisation', 'Organisation-specific'], ['none', 'Not linked']]} />
              <Sel id="fv" label="Verification" value={f.ver} onChange={(ver) => setF({ ...f, ver })} opts={[['', 'All verification'], ['measured', 'Measured'], ['estimated', 'Automated estimate'], ['needs-manual-review', 'Reviewer finding']]} />
              <Sel id="fst" label="Status" value={f.status} onChange={(status) => setF({ ...f, status })} opts={[['open-all', 'Any status'], ['open', 'Open'], ['resolved', 'Resolved'], ['accepted', 'Accepted / intentional']]} />
              <Sel id="fso" label="Sort by" value={f.sort} onChange={(sort) => setF({ ...f, sort })} opts={[['severity', 'Sort: severity'], ['category', 'Sort: category'], ['screen', 'Sort: screen'], ['title', 'Sort: title']]} />
            </div>
            {findings.length === 0 ? <p className="muted py-8 text-center text-sm">{a.findings.length ? 'No findings match these filters.' : 'No findings yet. Work through the guideline checklist below, or measure text with the contrast inspector.'}</p> : (
              <ul className="space-y-2">{findings.map((x) => <FindingItem key={x.id} n={nums.get(x.id)} f={x} a={a} active={selected === x.id} onSelect={() => select(x.id)} onUpdate={(p) => updFinding(x.id, p)} />)}</ul>
            )}
          </Card>
        </div>
      </div>

      <div className="mt-6 grid gap-6 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
        <Card title={`Measured checks (${passed}/${a.checks.length} passed)`}>
          {a.checks.length === 0 ? <p className="muted text-sm">No checks were run.</p> : (
            <ul className="space-y-2 text-sm">
              {a.checks.map((c) => <li key={c.id} className="flex gap-2">{c.passed ? <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-green-600" aria-label="Passed" /> : <XCircle className="mt-0.5 size-4 shrink-0 text-red-600" aria-label="Failed" />}<div><div className="font-medium">{c.name}</div><div className="muted text-xs">{c.screenFileId ? `${a.screens.find((s) => s.fileId === c.screenFileId)?.name} — ` : ''}{c.detail}</div></div></li>)}
            </ul>
          )}
        </Card>
        <Checklist audit={a} />
      </div>
      {screen && <ScreenViewer open={maxi} onClose={() => setMaxi(false)} fileId={screen.fileId} title={screen.name} markers={markerList} toolbar={screenTabs} onMarker={select}
        footer={sel ? (
          <div className="flex flex-wrap items-start gap-3">
            <span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-yellow-600 text-xs font-bold text-white">{nums.get(sel.id)}</span>
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-1.5"><SeverityBadge s={sel.severity} /><span className="font-medium">{sel.title}</span></div>
              <p className="mt-0.5 line-clamp-2 text-sm text-slate-700 dark:text-slate-300">{sel.recommendation || sel.description}</p>
            </div>
            <Button size="sm" variant="secondary" onClick={() => { setMaxi(false); setTimeout(() => document.getElementById(`f-${sel.id}`)?.scrollIntoView({ block: 'center', behavior: 'smooth' }), 50); }}>Show full finding</Button>
          </div>
        ) : markerList.length ? <p className="muted text-sm">Select a numbered box to see its finding here.</p> : undefined} />}
      <ContrastInspector open={inspector} onClose={() => setInspector(false)} audit={a} initial={screenIdx} />
    </>
  );
}

function Checklist({ audit: a }: { audit: Audit }) {
  const [q, setQ] = useState('');
  const [st, setSt] = useState<'' | CoverageStatus>('');
  const [logFor, setLogFor] = useState<Guideline | null>(null);
  const gmap = useMemo(() => new Map(allGuidelines().map((g) => [g.id, g])), []);
  const setStatus = (gid: string, status: CoverageStatus) => { const cur = getState().audits.find((x) => x.id === a.id)!; saveAudit({ ...cur, coverage: cur.coverage.map((c) => (c.guidelineId === gid ? { ...c, status } : c)) }); };
  const rows = a.coverage.map((c) => ({ c, snap: a.guidelineSnapshot.find((x) => x.id === c.guidelineId), g: gmap.get(c.guidelineId) }))
    .filter(({ c, snap, g }) => (!st || c.status === st) && (!q || `${snap?.name} ${g?.description}`.toLowerCase().includes(q.toLowerCase())));
  const tone: Record<string, string> = { 'no-issue-observed': 'border-l-green-600', 'issue-found': 'border-l-orange-500', 'not-applicable': 'border-l-slate-400', 'not-reviewed': 'border-l-transparent' };
  return (
    <Card title={<span id="checklist" className="text-sm font-semibold">Guideline review checklist</span>} bodyClass="p-3"
      actions={<div className="flex gap-2"><label htmlFor="clq" className="sr-only">Search guidelines</label><input id="clq" type="search" className="input w-40 py-1 text-xs" placeholder="Search…" value={q} onChange={(e) => setQ(e.target.value)} />
        <select aria-label="Filter by review status" className="input w-auto py-1 text-xs" value={st} onChange={(e) => setSt(e.target.value as CoverageStatus | '')}><option value="">All ({a.coverage.length})</option>{(Object.keys(COVERAGE) as CoverageStatus[]).map((k) => <option key={k} value={k}>{COVERAGE[k]} ({a.coverage.filter((c) => c.status === k).length})</option>)}</select></div>}>
      {a.coverage.length === 0 ? <p className="muted text-sm">No guidelines were in scope for this audit.</p> : rows.length === 0 ? <p className="muted py-6 text-center text-sm">No guidelines match.</p> : (
        <ul className="max-h-[36rem] space-y-1.5 overflow-y-auto pr-1">
          {rows.map(({ c, snap, g }) => (
            <li key={c.guidelineId} className={cx('rounded-md border border-l-4 border-slate-200 p-2.5 dark:border-slate-700', tone[c.status])}>
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0 flex-1">
                  <div className="text-sm font-medium">{snap?.name}</div>
                  <div className="muted text-xs">{catLabel(g?.category ?? '')} · {snap?.source === 'generic' ? 'Generic' : snap?.collection}</div>
                  {g?.description && <p className="mt-1 text-xs text-slate-700 dark:text-slate-300">{g.description}</p>}
                </div>
                <div className="flex shrink-0 flex-col items-end gap-1.5">
                  <label htmlFor={`cov-${c.guidelineId}`} className="sr-only">Review status for {snap?.name}</label>
                  <select id={`cov-${c.guidelineId}`} className="input w-36 py-1 text-xs" value={c.status} onChange={(e) => { const v = e.target.value as CoverageStatus; setStatus(c.guidelineId, v); if (v === 'issue-found' && g) setLogFor(g); }}>
                    {(Object.keys(COVERAGE) as CoverageStatus[]).map((k) => <option key={k} value={k}>{COVERAGE[k]}</option>)}
                  </select>
                  {c.status === 'issue-found' && g && <button type="button" className="flex items-center gap-1 text-xs font-medium text-blue-700 hover:underline dark:text-blue-400" onClick={() => setLogFor(g)}><Plus className="size-3" aria-hidden />Log finding</button>}
                </div>
              </div>
            </li>
          ))}
        </ul>
      )}
      <LogFindingModal audit={a} guideline={logFor} onClose={() => setLogFor(null)} />
    </Card>
  );
}

function LogFindingModal({ audit, guideline: g, onClose }: { audit: Audit; guideline: Guideline | null; onClose: () => void }) {
  const [v, setV] = useState({ title: '', description: '', severity: 'medium' as Severity, screen: '', recommendation: '' });
  useEffect(() => { if (g) setV({ title: g.name, description: '', severity: g.severity, screen: audit.screens[0]?.fileId ?? '', recommendation: g.expected }); }, [g, audit.screens]);
  if (!g) return null;
  async function save() {
    const cur = getState().audits.find((x) => x.id === audit.id)!;
    const f: Finding = { id: uid('fnd_'), title: v.title.trim() || g!.name, description: v.description.trim() || g!.description, category: g!.category, severity: v.severity, source: g!.source, guidelineId: g!.id, guidelineName: g!.name, screenFileId: v.screen, region: null, evidence: 'Identified during manual review against the guideline.', whyItMatters: g!.rationale, recommendation: v.recommendation, expectedOutcome: g!.expected, exampleBefore: '', exampleAfter: '', confidence: 'medium', verification: 'needs-manual-review', origin: 'manual', status: 'open', comments: [] };
    await saveAudit({ ...cur, findings: [...cur.findings, f] });
    onClose();
  }
  return (
    <Modal open={!!g} onClose={onClose} title="Log a finding" footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button onClick={save}>Add finding</Button></>}>
      <p className="muted mb-3 text-sm">Guideline: <span className="font-medium text-slate-900 dark:text-slate-100">{g.name}</span></p>
      <div className="space-y-3">
        <Field label="Title" htmlFor="lf-t"><input id="lf-t" className="input" value={v.title} onChange={(e) => setV({ ...v, title: e.target.value })} /></Field>
        <Field label="What is the issue?" htmlFor="lf-d" hint="Describe what you saw and where."><textarea id="lf-d" className="input" rows={3} value={v.description} onChange={(e) => setV({ ...v, description: e.target.value })} /></Field>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Severity" htmlFor="lf-s"><select id="lf-s" className="input" value={v.severity} onChange={(e) => setV({ ...v, severity: e.target.value as Severity })}>{SEVERITIES.map((s) => <option key={s} value={s}>{sevLabel[s]}</option>)}</select></Field>
          <Field label="Screen" htmlFor="lf-sc"><select id="lf-sc" className="input" value={v.screen} onChange={(e) => setV({ ...v, screen: e.target.value })}>{audit.screens.map((s) => <option key={s.fileId} value={s.fileId}>{s.name}</option>)}</select></Field>
        </div>
        <Field label="How can it be improved?" htmlFor="lf-r"><textarea id="lf-r" className="input" rows={2} value={v.recommendation} onChange={(e) => setV({ ...v, recommendation: e.target.value })} /></Field>
      </div>
    </Modal>
  );
}

function Sel({ id, label, value, onChange, opts }: { id: string; label: string; value: string; onChange: (v: string) => void; opts: [string, string][] }) {
  return <div><label htmlFor={id} className="sr-only">{label}</label><select id={id} className="input py-1.5 text-xs" value={value} onChange={(e) => onChange(e.target.value)}>{opts.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></div>;
}

function FindingItem({ f, n, a, active, onSelect, onUpdate }: { f: Finding; n?: number; a: Audit; active: boolean; onSelect: () => void; onUpdate: (p: Partial<Finding>) => void }) {
  const [open, setOpen] = useState(false);
  const [comment, setComment] = useState('');
  const name = useStore((s) => s.settings.displayName);
  useEffect(() => { if (active) setOpen(true); }, [active]);
  const screen = a.screens.find((s) => s.fileId === f.screenFileId);
  return (
    <li id={`f-${f.id}`} className={cx('rounded-md border', active ? 'border-yellow-500 ring-2 ring-yellow-300/60' : 'border-slate-200 dark:border-slate-700', f.status !== 'open' && 'opacity-75')}>
      <button type="button" className="flex w-full items-start gap-2 p-3 text-left" aria-expanded={open} onClick={() => { setOpen(!open); onSelect(); }}>
        {open ? <ChevronDown className="mt-0.5 size-4 shrink-0" aria-hidden /> : <ChevronRight className="mt-0.5 size-4 shrink-0" aria-hidden />}
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-1.5"><SeverityBadge s={f.severity} /><VerificationBadge v={f.verification} /><Badge>{sourceLabel[f.source]}</Badge>{f.status !== 'open' && <Badge className="bg-green-100 text-green-800 ring-green-300 dark:bg-green-950 dark:text-green-200 dark:ring-green-800">{f.status === 'resolved' ? 'Resolved' : 'Accepted'}</Badge>}</div>
          <div className="mt-1 font-medium">{n != null && <span className="muted mr-1 tabular-nums">{n}.</span>}{f.title}</div>
          <div className="muted mt-0.5 text-xs">{catLabel(f.category)} · {screen?.name}{f.guidelineName ? ` · ${f.guidelineName}` : ''}</div>
          {!open && <p className="mt-1 line-clamp-2 text-sm text-slate-700 dark:text-slate-300">{f.recommendation || f.description}</p>}
        </div>
      </button>
      {open && (
        <div className="space-y-3 border-t border-slate-200 p-3 text-sm dark:border-slate-700">
          <dl className="space-y-2.5">
            <div><dt className="font-semibold">What is the issue?</dt><dd className="text-slate-700 dark:text-slate-300">{f.description}</dd></div>
            {f.whyItMatters && <div><dt className="font-semibold">Why does it matter?</dt><dd className="text-slate-700 dark:text-slate-300">{f.whyItMatters}</dd></div>}
            <div><dt className="font-semibold">Which guideline does it relate to?</dt><dd className="text-slate-700 dark:text-slate-300">{f.guidelineName ? <>{f.guidelineName} — <span className="muted">{f.source === 'generic' ? 'Generic standard' : 'Organisation-specific requirement (not a WCAG violation)'}</span> <Link className="text-xs text-blue-700 underline dark:text-blue-400" to={`/guidelines?focus=${encodeURIComponent(f.guidelineId)}`}>View</Link></> : 'Not linked to a specific guideline.'}</dd></div>
            {f.recommendation && <div><dt className="font-semibold">How can you improve it?</dt><dd className="text-slate-700 dark:text-slate-300">{f.recommendation}</dd></div>}
            {f.expectedOutcome && <div><dt className="font-semibold">Expected outcome</dt><dd className="text-slate-700 dark:text-slate-300">{f.expectedOutcome}</dd></div>}
          </dl>
          {(f.exampleBefore || f.exampleAfter) && (
            <div className="grid gap-2 sm:grid-cols-2">
              <div className="rounded border border-red-200 bg-red-50/60 p-2 dark:border-red-900 dark:bg-red-950/30"><div className="text-xs font-semibold">Current</div><div className="text-xs">{f.exampleBefore || '—'}</div>{f.measurement && <Swatch fg={f.measurement.fg} bg={f.measurement.bg} />}</div>
              <div className="rounded border border-green-200 bg-green-50/60 p-2 dark:border-green-900 dark:bg-green-950/30"><div className="text-xs font-semibold">Suggested (illustrative)</div><div className="text-xs">{f.exampleAfter || '—'}</div>{f.measurement && <Swatch fg={suggestFg(f.measurement.fg, f.measurement.bg, f.measurement.required)} bg={f.measurement.bg} />}</div>
            </div>
          )}
          {f.evidence && <div className="rounded bg-slate-50 p-2 text-xs whitespace-pre-wrap dark:bg-slate-800/60"><span className="font-semibold">Evidence: </span>{f.evidence}</div>}
          <p className="muted text-xs">Confidence: {f.confidence} · Origin: {f.origin === 'manual' ? (f.verification === 'measured' ? 'Contrast inspector measurement' : 'Logged by reviewer') : f.verification === 'estimated' ? 'Automated estimate (rule-based, no AI) — confirm in your design file' : 'Measured check'} · Suggestions never modify your uploaded design.</p>
          <div className="flex flex-wrap gap-2">
            {f.status === 'open' ? <>
              <Button size="sm" onClick={() => onUpdate({ status: 'resolved' })}>Mark resolved</Button>
              <Button size="sm" variant="secondary" onClick={() => onUpdate({ status: 'accepted' })}>Accept as intentional</Button>
            </> : <Button size="sm" variant="secondary" onClick={() => onUpdate({ status: 'open' })}>Reopen</Button>}
          </div>
          <div>
            <h4 className="text-xs font-semibold">Comments</h4>
            <ul className="mt-1 space-y-1">{f.comments.map((c) => <li key={c.id} className="rounded bg-slate-50 p-2 text-xs dark:bg-slate-800/60"><span className="font-medium">{c.author}</span> <span className="muted">{fmtDate(c.at)}</span><div>{c.text}</div></li>)}</ul>
            <form className="mt-2 flex gap-2" onSubmit={(e) => { e.preventDefault(); if (!comment.trim()) return; onUpdate({ comments: [...f.comments, { id: uid('cm_'), text: comment.trim(), at: Date.now(), author: name }] }); setComment(''); }}>
              <label htmlFor={`c-${f.id}`} className="sr-only">Add a comment</label>
              <input id={`c-${f.id}`} className="input py-1.5" value={comment} onChange={(e) => setComment(e.target.value)} placeholder="Add a comment…" />
              <Button size="sm" variant="secondary" type="submit">Add</Button>
            </form>
          </div>
        </div>
      )}
    </li>
  );
}

function Swatch({ fg, bg }: { fg: string; bg: string }) {
  return <div className="mt-1 inline-block rounded px-2 py-1 text-sm font-medium ring-1 ring-slate-300" style={{ color: fg, background: bg }}>Sample text {fg}</div>;
}
/** Move the text colour toward black or white until it meets the required ratio (illustrative only). */
function suggestFg(fg: string, bg: string, req: number) {
  const p = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16)) as RGB;
  const f = p(fg), b = p(bg);
  const target: RGB = contrast([0, 0, 0], b) > contrast([255, 255, 255], b) ? [0, 0, 0] : [255, 255, 255];
  for (let t = 0; t <= 1; t += 0.02) { const c = f.map((v, i) => v + (target[i] - v) * t) as RGB; if (contrast(c, b) >= req + 0.1) return hex(c); }
  return hex(target);
}

function ContrastInspector({ open, onClose, audit, initial }: { open: boolean; onClose: () => void; audit: Audit; initial: number }) {
  const [idx, setIdx] = useState(initial);
  const [fg, setFg] = useState<RGB | null>(null); const [bg, setBg] = useState<RGB | null>(null);
  const [next, setNext] = useState<'fg' | 'bg'>('fg');
  const [large, setLarge] = useState(false);
  useEffect(() => { if (open) { setIdx(initial); setFg(null); setBg(null); setNext('fg'); } }, [open, initial]);
  const sc = audit.screens[idx];
  const ratio = fg && bg ? contrast(fg, bg) : null;
  const req = large ? 3 : 4.5;
  async function pick(x: number, y: number) { const img = await loadImage(sc.fileId); const c = sampleAt(img, x, y); if (next === 'fg') { setFg(c); setNext('bg'); } else { setBg(c); setNext('fg'); } }
  async function addFinding() {
    if (!fg || !bg || !ratio) return;
    const cur = getState().audits.find((x) => x.id === audit.id)!;
    const f: Finding = { id: uid('fnd_'), title: `Low contrast measured: ${hex(fg)} on ${hex(bg)}`, description: `Manually sampled colours have a contrast ratio of ${ratio.toFixed(2)}:1; ${large ? 'large' : 'normal'} text needs ${req}:1.`, category: 'colour-contrast', severity: ratio < 3 ? 'high' : 'medium', source: 'generic', guidelineId: 'gen:wcag-1.4.3', guidelineName: 'Text contrast (minimum)', screenFileId: sc.fileId, region: null, evidence: `Colours sampled with the contrast inspector: text ${hex(fg)}, background ${hex(bg)}.`, whyItMatters: 'Low-contrast text is hard to read for people with low vision and in bright conditions.', recommendation: `Adjust the colours to reach at least ${req}:1, e.g. text ${suggestFg(hex(fg), hex(bg), req)} on ${hex(bg)}.`, expectedOutcome: 'Text meets WCAG 2.2 AA.', exampleBefore: `${hex(fg)} on ${hex(bg)}`, exampleAfter: `${suggestFg(hex(fg), hex(bg), req)} on ${hex(bg)}`, confidence: 'high', verification: 'measured', origin: 'manual', status: 'open', comments: [], measurement: { fg: hex(fg), bg: hex(bg), ratio, required: req } };
    await saveAudit({ ...cur, findings: [...cur.findings, f] });
    onClose();
  }
  if (!sc) return null;
  return (
    <Modal open={open} onClose={onClose} size="lg" title="Contrast inspector" footer={<><Button variant="secondary" onClick={onClose}>Close</Button><Button disabled={!ratio || ratio >= req} onClick={addFinding}>Add as finding</Button></>}>
      <p className="muted mb-3 text-sm">Works offline. Click the image to sample the <strong>text colour</strong>, then the <strong>background colour</strong>. The WCAG contrast ratio is calculated on this device.</p>
      {audit.screens.length > 1 && <select aria-label="Screen" className="input mb-3 w-auto" value={idx} onChange={(e) => { setIdx(Number(e.target.value)); setFg(null); setBg(null); }}>{audit.screens.map((s, i) => <option key={s.fileId} value={i}>{s.name}</option>)}</select>}
      <div className="grid gap-4 md:grid-cols-[1fr_220px]">
        <div className="max-h-[55vh] overflow-auto rounded border border-slate-200 dark:border-slate-700"><ScreenImage fileId={sc.fileId} alt={`Screen ${sc.name} — click to sample colour`} onClickImage={pick} /></div>
        <div className="space-y-3 text-sm">
          <div className={cx('rounded border p-2', next === 'fg' && 'border-blue-600')}><div className="text-xs font-semibold">1. Text colour</div>{fg ? <div className="mt-1 flex items-center gap-2"><span className="size-5 rounded ring-1 ring-slate-300" style={{ background: hex(fg) }} />{hex(fg)}</div> : <div className="muted text-xs">Click the image</div>}</div>
          <div className={cx('rounded border p-2', next === 'bg' && 'border-blue-600')}><div className="text-xs font-semibold">2. Background colour</div>{bg ? <div className="mt-1 flex items-center gap-2"><span className="size-5 rounded ring-1 ring-slate-300" style={{ background: hex(bg) }} />{hex(bg)}</div> : <div className="muted text-xs">Then click the background</div>}</div>
          <label className="flex items-center gap-2 text-xs"><input type="checkbox" className="size-4" checked={large} onChange={(e) => setLarge(e.target.checked)} />Large text (24px+, or 18.66px+ bold)</label>
          {ratio && <div role="status" className={cx('rounded p-3', ratio >= req ? 'bg-green-50 dark:bg-green-950/40' : 'bg-red-50 dark:bg-red-950/40')}>
            <div className="text-2xl font-semibold tabular-nums">{ratio.toFixed(2)}:1</div>
            <div className="text-xs">{ratio >= req ? `Passes WCAG AA (${req}:1)` : `Fails WCAG AA (needs ${req}:1)`}</div>
            {fg && bg && <div className="mt-2 rounded px-2 py-1" style={{ color: hex(fg), background: hex(bg) }}>Sample text</div>}
          </div>}
        </div>
      </div>
    </Modal>
  );
}
