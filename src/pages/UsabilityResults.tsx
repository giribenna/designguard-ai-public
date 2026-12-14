import { ArrowDown, ArrowUp, CheckCircle2, ChevronDown, ChevronRight, Flame, MapPin, Maximize2, RefreshCw, Timer, Trash2, XCircle } from 'lucide-react';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ScreenImage, ScreenViewer, Thumb, useFileUrl } from '../components/media';
import { ReportActions } from '../components/ShareReport';
import { Alert, Badge, Button, Card, EmptyState, Field, Modal, PageHeader, SeverityBadge, Tabs, sevLabel } from '../components/ui';
import { deleteUsability, getState, saveUsability, useStore } from '../lib/store';
import { SEVERITIES, type FiveSecondResult, type FlowStatus, type Rating, type Region, type RuleReviewStatus, type Severity, type UsabilityIssue, type UsabilityReview } from '../lib/types';
import { runUsability } from '../lib/usabilityEngine';
import { HEURISTICS, HEURISTIC_CITATION, PATTERNS, RATING_LABEL, RATING_SHORT } from '../lib/usabilityRules';
import { BAND, overallScore, screenScore, bandFor } from '../lib/usabilityScore';
import { cx, fmtDate, uid } from '../lib/util';
import { UsabilityStatusBadge } from './UsabilityHome';

type Tab = 'issues' | 'heuristics' | 'rules' | 'flow' | 'five' | 'checks';
type PinCtx = { ruleId: string; ruleName: string; source: UsabilityIssue['source']; citation: string; severity: Severity };

/** Heat colours by severity (RGB). */
export const HEAT: Record<Severity, [number, number, number]> = { critical: [220, 38, 38], high: [234, 88, 12], medium: [245, 158, 11], low: [234, 179, 8], info: [59, 130, 246] };
const HEAT_ALPHA: Record<Severity, number> = { critical: 0.7, high: 0.62, medium: 0.52, low: 0.42, info: 0.3 };

export const sortIssues = (xs: UsabilityIssue[], screens: { fileId: string }[]) => [...xs].sort((a, b) => SEVERITIES.indexOf(a.severity) - SEVERITIES.indexOf(b.severity) || screens.findIndex((s) => s.fileId === a.screenFileId) - screens.findIndex((s) => s.fileId === b.screenFileId));

function HeatOverlay({ issues }: { issues: UsabilityIssue[] }) {
  return (
    <div className="pointer-events-none absolute inset-0 overflow-hidden" aria-hidden>
      {issues.filter((i) => i.region).map((i) => {
        const r = i.region!, [cr, cg, cb] = HEAT[i.severity];
        const w = Math.max(r.w * 1.8, 0.1), h = Math.max(r.h * 1.8, 0.07);
        return <div key={i.id} className="absolute mix-blend-multiply dark:mix-blend-normal" style={{ left: `${(r.x + r.w / 2 - w / 2) * 100}%`, top: `${(r.y + r.h / 2 - h / 2) * 100}%`, width: `${w * 100}%`, height: `${h * 100}%`, background: `radial-gradient(closest-side, rgba(${cr},${cg},${cb},${HEAT_ALPHA[i.severity]}), rgba(${cr},${cg},${cb},0))` }} />;
      })}
    </div>
  );
}

/** Captures a click or drag on the screen and returns the area in normalised coordinates. */
function PinLayer({ onPin }: { onPin: (r: Region) => void }) {
  const [drag, setDrag] = useState<{ x0: number; y0: number; x1: number; y1: number } | null>(null);
  const pos = (e: React.PointerEvent) => { const b = e.currentTarget.getBoundingClientRect(); return { x: Math.min(1, Math.max(0, (e.clientX - b.left) / b.width)), y: Math.min(1, Math.max(0, (e.clientY - b.top) / b.height)) }; };
  const box = drag && { x: Math.min(drag.x0, drag.x1), y: Math.min(drag.y0, drag.y1), w: Math.abs(drag.x1 - drag.x0), h: Math.abs(drag.y1 - drag.y0) };
  return (
    <div className="absolute inset-0 z-20 cursor-crosshair bg-teal-500/5 ring-2 ring-teal-600 ring-inset" role="application" aria-label="Click or drag on the screen to pin an issue"
      onPointerDown={(e) => { const p = pos(e); setDrag({ x0: p.x, y0: p.y, x1: p.x, y1: p.y }); e.currentTarget.setPointerCapture(e.pointerId); }}
      onPointerMove={(e) => { if (!drag) return; const p = pos(e); setDrag({ ...drag, x1: p.x, y1: p.y }); }}
      onPointerUp={() => {
        if (!box) return; setDrag(null);
        // A click (no real drag) pins a small area around the point.
        const r = box.w < 0.015 && box.h < 0.015 ? { x: Math.max(0, box.x - 0.04), y: Math.max(0, box.y - 0.025), w: 0.08, h: 0.05 } : box;
        onPin({ x: r.x, y: r.y, w: Math.min(r.w, 1 - r.x), h: Math.min(r.h, 1 - r.y) });
      }}>
      {box && <div className="absolute border-2 border-dashed border-teal-700 bg-teal-400/20" style={{ left: `${box.x * 100}%`, top: `${box.y * 100}%`, width: `${box.w * 100}%`, height: `${box.h * 100}%` }} />}
    </div>
  );
}

export default function UsabilityResults() {
  const { id } = useParams();
  const u = useStore((s) => s.usability.find((x) => x.id === id));
  const projects = useStore((s) => s.projects);
  const nav = useNavigate();
  const [screenIdx, setScreenIdx] = useState(0);
  const [selected, setSelected] = useState<string | null>(null);
  const [overlay, setOverlay] = useState<'boxes' | 'heat' | 'off'>('boxes');
  const [tab, setTab] = useState<Tab>('issues');
  const [pin, setPin] = useState<PinCtx | 'free' | null>(null);
  const [pending, setPending] = useState<{ region: Region; ctx: PinCtx | 'free' } | null>(null);
  const [maxi, setMaxi] = useState(false);
  const [rerun, setRerun] = useState(false);

  useEffect(() => { if (u && screenIdx >= u.screens.length) setScreenIdx(0); }, [u, screenIdx]);
  useEffect(() => { if (!pin) return; const k = (e: KeyboardEvent) => { if (e.key === 'Escape') setPin(null); }; window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k); }, [pin]);
  if (!u) return <EmptyState title="Usability check not found" body="It may have been deleted." action={<Link className="text-teal-700 underline dark:text-teal-400" to="/usability">Usability checks</Link>} />;
  if (u.status === 'draft') { nav(`/usability/new?draft=${u.id}`, { replace: true }); return null; }

  const screen = u.screens[screenIdx];
  const sorted = sortIssues(u.issues, u.screens);
  const nums = new Map(sorted.map((x, i) => [x.id, i + 1]));
  const onScreen = u.issues.filter((i) => i.screenFileId === screen?.fileId && i.status === 'open');
  const markers = overlay === 'boxes' ? onScreen.filter((i) => i.region).map((i) => ({ id: i.id, region: i.region!, label: i.title, active: i.id === selected, num: nums.get(i.id), tone: i.origin === 'reviewer' ? 'border-teal-600' : undefined })) : [];
  const save = (fn: (cur: UsabilityReview) => UsabilityReview) => { const cur = getState().usability.find((x) => x.id === u.id)!; return saveUsability(fn(cur)); };
  const select = (iid: string) => { setSelected(iid); const is = u.issues.find((x) => x.id === iid); const i = u.screens.findIndex((s) => s.fileId === is?.screenFileId); if (i >= 0) setScreenIdx(i); if (overlay === 'off') setOverlay('boxes'); };
  const overall = overallScore(u);
  const startPin = (ctx: PinCtx | 'free') => { setPin(ctx); setSelected(null); document.getElementById('usa-screen')?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); };

  const screenTabs = u.screens.length > 1 && (
    <div className="flex flex-wrap gap-1" role="tablist" aria-label="Screens">
      {u.screens.map((s, i) => <button key={s.fileId} role="tab" type="button" aria-selected={i === screenIdx} onClick={() => setScreenIdx(i)} className={cx('max-w-48 truncate rounded px-2 py-1 text-xs font-medium', i === screenIdx ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900' : 'bg-slate-100 hover:bg-slate-200 dark:bg-slate-800')}>{i + 1}. {s.name}</button>)}
    </div>
  );
  const overlayCtl = (
    <div className="inline-flex rounded-md border border-slate-300 p-0.5 text-xs dark:border-slate-700" role="group" aria-label="Overlay">
      {([['boxes', 'Markers'], ['heat', 'Heat'], ['off', 'Off']] as const).map(([k, l]) => <button key={k} type="button" aria-pressed={overlay === k} onClick={() => setOverlay(k)} className={cx('flex items-center gap-1 rounded px-2 py-1 font-medium', overlay === k ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900' : 'hover:bg-slate-100 dark:hover:bg-slate-800')}>{k === 'heat' && <Flame className="size-3" aria-hidden />}{l}</button>)}
    </div>
  );
  const tabs: { id: Tab; label: ReactNode }[] = [
    { id: 'issues', label: `Issues (${u.issues.filter((i) => i.status === 'open').length})` },
    ...(u.walkthrough ? [{ id: 'heuristics' as Tab, label: 'Heuristics' }] : []),
    { id: 'rules', label: `Rules (${u.ruleSnapshot.length})` },
    { id: 'flow', label: 'Task flow' },
    { id: 'five', label: '5-second test' },
    { id: 'checks', label: 'Checks' },
  ];

  return (
    <>
      <PageHeader eyebrow={<span>Usability Check · {projects.find((p) => p.id === u.projectId)?.name ?? 'No project'}</span>} title={u.name}
        description={<span className="flex flex-wrap items-center gap-2"><UsabilityStatusBadge status={u.status} /> Checked {fmtDate(u.completedAt)} · {u.screens.length} screen(s){u.task ? ` · Task: ${u.task}` : ''}</span>}
        actions={<>
          <ReportActions kind="usability" source={u} />
          <Button variant="secondary" disabled={rerun} onClick={async () => { setRerun(true); await runUsability(u.id).catch(() => undefined); setRerun(false); }}><RefreshCw className={cx('size-4', rerun && 'animate-spin')} aria-hidden />{rerun ? 'Re-running…' : 'Re-run automatic checks'}</Button>
          <Button variant="ghost" className="text-red-700 dark:text-red-400" onClick={async () => { if (confirm(`Delete usability check “${u.name}”? Its screens are removed from this device unless used elsewhere.`)) { await deleteUsability(u.id); nav('/usability'); } }}><Trash2 className="size-4" aria-hidden />Delete</Button>
        </>} />
      {u.status === 'partial' && u.error && <Alert kind="warning" className="mb-4" title="Some checks could not run">{u.error}</Alert>}

      <section aria-label="Usability scores" className="card mb-6 p-4">
        <div className="flex flex-wrap items-stretch gap-4">
          <div className="min-w-44 pr-4 sm:border-r sm:border-slate-200 dark:sm:border-slate-800">
            <div className="muted text-xs font-medium">Usability risk score</div>
            {overall != null && <div className={cx('mt-1 text-3xl font-semibold tabular-nums', BAND[bandFor(overall)].cls)}>{overall}<span className="text-base text-slate-500">/100</span></div>}
            {overall != null && <div className={cx('text-sm font-medium', BAND[bandFor(overall)].cls)}>{BAND[bandFor(overall)].label}</div>}
            <p className="muted mt-1 max-w-56 text-[11px]">Average of the screens. Higher means fewer risks found. It doesn't predict real user success.</p>
          </div>
          <ul className="flex flex-1 gap-3 overflow-x-auto pb-1">
            {u.screens.map((s, i) => {
              const sc = screenScore(u, s.fileId); const b = BAND[sc.band];
              return (
                <li key={s.fileId} className="shrink-0">
                  <button type="button" onClick={() => setScreenIdx(i)} aria-pressed={i === screenIdx} className={cx('flex w-56 gap-3 rounded-md border p-2 text-left', i === screenIdx ? 'border-teal-600 ring-2 ring-teal-600/30' : 'border-slate-200 hover:border-slate-300 dark:border-slate-700')}>
                    <Thumb fileId={s.fileId} alt="" className="h-16 w-12 shrink-0 rounded border border-slate-200 dark:border-slate-700" />
                    <span className="min-w-0">
                      <span className="block truncate text-xs font-medium">{i + 1}. {s.name}</span>
                      <span className={cx('block text-xl font-semibold tabular-nums', b.cls)}>{sc.score}<span className="ml-1 text-xs font-medium">{b.label}</span></span>
                      <span className="muted block text-[11px]">{sc.openIssues} open · {u.walkthrough ? `${sc.rated}/${HEURISTICS.length} rated` : 'no walkthrough'}</span>
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        </div>
        <details className="mt-3 text-xs"><summary className="muted cursor-pointer">How the score is calculated</summary>
          <p className="muted mt-1">100 minus points for open issues on the screen (automatic: critical 15, high 10, medium 6, low 3, info 1; capped at 40) and for your heuristic ratings (0 none, 1 cosmetic 2, 2 minor 5, 3 major 10, 4 catastrophe 18) plus pinned issues not covered by a rating (capped at 60). 85+ low risk · 70–84 some risks · 50–69 notable risks · under 50 high risk. Resolved and accepted issues don't count.</p>
        </details>
      </section>

      <div className="grid gap-6 xl:grid-cols-[minmax(0,5fr)_minmax(0,6fr)]">
        <div className="xl:sticky xl:top-20 xl:self-start" id="usa-screen">
          <Card title="Screen" bodyClass="p-3" actions={screen && <div className="flex flex-wrap items-center gap-1.5">{overlayCtl}
            <Button size="sm" variant={pin ? 'teal' : 'secondary'} onClick={() => (pin ? setPin(null) : startPin('free'))} aria-pressed={!!pin}><MapPin className="size-3.5" aria-hidden />{pin ? 'Cancel pin' : 'Pin issue'}</Button>
            <Button size="sm" variant="secondary" onClick={() => setMaxi(true)} title="Open the screen in a large, zoomable view"><Maximize2 className="size-3.5" aria-hidden />Maximise</Button></div>}>
            {screenTabs && <div className="mb-3">{screenTabs}</div>}
            {pin && <Alert kind="info" className="mb-3">{pin === 'free' ? 'Click or drag on the screen to mark where the issue is.' : <>Pinning an issue for <b>{pin.ruleName}</b>. Click or drag on the screen.</>} Press Esc to cancel.</Alert>}
            {screen ? (
              <div className="max-h-[70vh] overflow-auto rounded border border-slate-200 p-3 dark:border-slate-800">
                <ScreenImage fileId={screen.fileId} alt={`Screen: ${screen.name}`} markers={markers} onMarker={(mid) => { select(mid); setTab('issues'); setTimeout(() => document.getElementById(`ui-${mid}`)?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }), 30); }}>
                  {overlay === 'heat' && <HeatOverlay issues={onScreen} />}
                  {pin && <PinLayer onPin={(region) => { setPending({ region, ctx: pin }); setPin(null); }} />}
                </ScreenImage>
              </div>
            ) : <p className="muted text-sm">No screens.</p>}
            <p className="muted mt-2 text-xs">{overlay === 'heat' ? 'Heat shows where open issues cluster: red is more severe, yellow less. ' : 'Numbered boxes mark issues; teal boxes were pinned by a reviewer. '}{onScreen.filter((i) => !i.region).length > 0 && `${onScreen.filter((i) => !i.region).length} issue(s) apply to the whole screen.`}</p>
          </Card>
        </div>

        <div className="min-w-0">
          <div className="mb-3 overflow-x-auto"><Tabs label="Usability check sections" value={tab} onChange={setTab} items={tabs} /></div>
          {tab === 'issues' && <IssuesPanel u={u} nums={nums} selected={selected} screenId={screen?.fileId} onSelect={select} onUpdate={(iid, p) => save((c) => ({ ...c, issues: c.issues.map((x) => (x.id === iid ? { ...x, ...p } : x)) }))} onDelete={(iid) => save((c) => ({ ...c, issues: c.issues.filter((x) => x.id !== iid) }))} />}
          {tab === 'heuristics' && screen && <HeuristicsPanel u={u} screenId={screen.fileId} screenName={screen.name} save={save} onPin={startPin} />}
          {tab === 'rules' && <RulesPanel u={u} save={save} onPin={startPin} />}
          {tab === 'flow' && <FlowPanel u={u} save={save} onOpen={(fid) => setScreenIdx(u.screens.findIndex((s) => s.fileId === fid))} />}
          {tab === 'five' && screen && <FiveSecondPanel u={u} screenId={screen.fileId} screenName={screen.name} save={save} />}
          {tab === 'checks' && <ChecksPanel u={u} />}
        </div>
      </div>

      {screen && <ScreenViewer open={maxi} onClose={() => setMaxi(false)} fileId={screen.fileId} title={screen.name} markers={markers} onMarker={select} toolbar={<>{screenTabs}{overlayCtl}</>}
        overlay={overlay === 'heat' ? <HeatOverlay issues={onScreen} /> : undefined}
        footer={(() => { const sel = u.issues.find((x) => x.id === selected && x.screenFileId === screen.fileId); return sel ? (
          <div className="flex flex-wrap items-start gap-3"><span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-yellow-600 text-xs font-bold text-white">{nums.get(sel.id)}</span>
            <div className="min-w-0 flex-1"><div className="flex flex-wrap items-center gap-1.5"><SeverityBadge s={sel.severity} /><span className="font-medium">{sel.title}</span></div><p className="mt-0.5 line-clamp-2 text-sm text-slate-700 dark:text-slate-300">{sel.recommendation || sel.description}</p></div></div>
        ) : undefined; })()} />}
      <PinModal u={u} pending={pending} screenId={screen?.fileId} onClose={() => setPending(null)} onSaved={(iid) => { setSelected(iid); setOverlay('boxes'); }} />
    </>
  );
}

const ruleOptions = (u: UsabilityReview): PinCtx[] => [
  ...(u.walkthrough ? HEURISTICS.map((h) => ({ ruleId: h.id, ruleName: `#${h.n} ${h.name}`, source: 'generic' as const, citation: `${HEURISTIC_CITATION} #${h.n}`, severity: 'medium' as Severity })) : []),
  ...u.ruleSnapshot.map((r) => ({ ruleId: r.id, ruleName: r.name, source: r.source, citation: r.citation, severity: 'medium' as Severity })),
];

function PinModal({ u, pending, screenId, onClose, onSaved }: { u: UsabilityReview; pending: { region: Region; ctx: PinCtx | 'free' } | null; screenId?: string; onClose: () => void; onSaved: (id: string) => void }) {
  const opts = useMemo(() => ruleOptions(u), [u]);
  const [v, setV] = useState({ title: '', description: '', recommendation: '', severity: 'medium' as Severity, rule: '' });
  useEffect(() => {
    if (!pending) return;
    const c = pending.ctx === 'free' ? null : pending.ctx;
    setV({ title: '', description: '', recommendation: '', severity: c?.severity ?? 'medium', rule: c?.ruleId ?? '' });
  }, [pending]);
  if (!pending || !screenId) return null;
  const rule = opts.find((o) => o.ruleId === v.rule) ?? (pending.ctx !== 'free' ? pending.ctx : undefined);
  async function save() {
    const cur = getState().usability.find((x) => x.id === u.id)!;
    const issue: UsabilityIssue = {
      id: uid('usi_'), screenFileId: screenId!, title: v.title.trim() || rule?.ruleName || 'Usability issue', description: v.description.trim(), severity: v.severity, region: pending!.region,
      ruleId: rule?.ruleId ?? '', ruleName: rule?.ruleName ?? '', source: rule?.source ?? 'none', citation: rule?.citation ?? '', evidence: 'Pinned by a reviewer during the walkthrough.',
      recommendation: v.recommendation.trim(), origin: 'reviewer', confidence: 'medium', status: 'open', comments: [],
    };
    await saveUsability({ ...cur, issues: [...cur.issues, issue] });
    onSaved(issue.id); onClose();
  }
  return (
    <Modal open={!!pending} onClose={onClose} title="Pin a usability issue" footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button variant="teal" onClick={save}>Add issue</Button></>}>
      <div className="space-y-3">
        <Field label="Related rule" htmlFor="pm-r"><select id="pm-r" className="input" value={v.rule} onChange={(e) => setV({ ...v, rule: e.target.value })}><option value="">Not linked to a rule</option>{opts.map((o) => <option key={o.ruleId} value={o.ruleId}>{o.ruleName} — {o.citation}</option>)}</select></Field>
        <Field label="What's the problem?" htmlFor="pm-t"><input id="pm-t" className="input" value={v.title} placeholder={rule?.ruleName ?? 'e.g. “Next” is hard to find'} onChange={(e) => setV({ ...v, title: e.target.value })} /></Field>
        <Field label="Details (optional)" htmlFor="pm-d"><textarea id="pm-d" className="input" rows={3} value={v.description} onChange={(e) => setV({ ...v, description: e.target.value })} placeholder="What did you notice, and who would it affect?" /></Field>
        <Field label="Severity" htmlFor="pm-s"><select id="pm-s" className="input" value={v.severity} onChange={(e) => setV({ ...v, severity: e.target.value as Severity })}>{SEVERITIES.map((s) => <option key={s} value={s}>{sevLabel[s]}</option>)}</select></Field>
        <Field label="Suggested fix (optional)" htmlFor="pm-f"><textarea id="pm-f" className="input" rows={2} value={v.recommendation} onChange={(e) => setV({ ...v, recommendation: e.target.value })} /></Field>
      </div>
    </Modal>
  );
}

const sourceCls = (s: UsabilityIssue['source']) => s === 'organisation' ? 'bg-teal-100 text-teal-900 ring-teal-300 dark:bg-teal-950 dark:text-teal-200 dark:ring-teal-800' : undefined;

function IssuesPanel({ u, nums, selected, screenId, onSelect, onUpdate, onDelete }: { u: UsabilityReview; nums: Map<string, number>; selected: string | null; screenId?: string; onSelect: (id: string) => void; onUpdate: (id: string, p: Partial<UsabilityIssue>) => void; onDelete: (id: string) => void }) {
  const [f, setF] = useState({ scope: 'screen', src: '', status: 'open' });
  const list = sortIssues(u.issues, u.screens).filter((i) => (f.scope === 'all' || i.screenFileId === screenId) && (!f.status || i.status === f.status)
    && (!f.src || (f.src === 'reviewer' ? i.origin === 'reviewer' : f.src === 'automatic' ? i.origin === 'automatic' : i.source === f.src)));
  return (
    <Card bodyClass="p-3">
      <div className="mb-3 flex flex-wrap gap-2">
        <select aria-label="Which screens" className="input w-auto py-1.5 text-xs" value={f.scope} onChange={(e) => setF({ ...f, scope: e.target.value })}><option value="screen">This screen</option><option value="all">All screens</option></select>
        <select aria-label="Source" className="input w-auto py-1.5 text-xs" value={f.src} onChange={(e) => setF({ ...f, src: e.target.value })}><option value="">All sources</option><option value="generic">Generic rules</option><option value="organisation">Organisation rules</option><option value="automatic">Automatic estimates</option><option value="reviewer">Pinned by reviewer</option></select>
        <select aria-label="Status" className="input w-auto py-1.5 text-xs" value={f.status} onChange={(e) => setF({ ...f, status: e.target.value })}><option value="open">Open</option><option value="resolved">Resolved</option><option value="accepted">Accepted</option><option value="">Any status</option></select>
      </div>
      {list.length === 0 ? <p className="muted py-8 text-center text-sm">No issues match. Use <b>Pin issue</b> to add what you notice during the walkthrough.</p> : (
        <ul className="space-y-2">{list.map((i) => <IssueItem key={i.id} i={i} n={nums.get(i.id)} u={u} active={selected === i.id} onSelect={() => onSelect(i.id)} onUpdate={(p) => onUpdate(i.id, p)} onDelete={() => onDelete(i.id)} />)}</ul>
      )}
    </Card>
  );
}

function IssueItem({ i, n, u, active, onSelect, onUpdate, onDelete }: { i: UsabilityIssue; n?: number; u: UsabilityReview; active: boolean; onSelect: () => void; onUpdate: (p: Partial<UsabilityIssue>) => void; onDelete: () => void }) {
  const [open, setOpen] = useState(false);
  useEffect(() => { if (active) setOpen(true); }, [active]);
  const screen = u.screens.find((s) => s.fileId === i.screenFileId);
  return (
    <li id={`ui-${i.id}`} className={cx('rounded-md border', active ? 'border-yellow-500 ring-2 ring-yellow-300/60' : 'border-slate-200 dark:border-slate-700', i.status !== 'open' && 'opacity-75')}>
      <button type="button" className="flex w-full items-start gap-2 p-3 text-left" aria-expanded={open} onClick={() => { setOpen(!open); onSelect(); }}>
        {open ? <ChevronDown className="mt-0.5 size-4 shrink-0" aria-hidden /> : <ChevronRight className="mt-0.5 size-4 shrink-0" aria-hidden />}
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-1.5"><SeverityBadge s={i.severity} /><Badge className={i.origin === 'reviewer' ? 'bg-teal-50 text-teal-800 ring-teal-300 dark:bg-teal-950 dark:text-teal-200 dark:ring-teal-800' : 'bg-sky-100 text-sky-900 ring-sky-300 dark:bg-sky-950 dark:text-sky-200 dark:ring-sky-800'}>{i.origin === 'reviewer' ? 'Pinned by reviewer' : 'Automatic estimate'}</Badge>{i.citation && <Badge className={sourceCls(i.source)}>{i.citation}</Badge>}{i.status !== 'open' && <Badge className="bg-green-100 text-green-800 ring-green-300 dark:bg-green-950 dark:text-green-200 dark:ring-green-800">{i.status === 'resolved' ? 'Resolved' : 'Accepted'}</Badge>}</div>
          <div className="mt-1 font-medium">{n != null && <span className="muted mr-1 tabular-nums">{n}.</span>}{i.title}</div>
          <div className="muted mt-0.5 text-xs">{screen?.name}{i.ruleName ? ` · ${i.ruleName}` : ''}{!i.region ? ' · whole screen' : ''}</div>
        </div>
      </button>
      {open && (
        <div className="space-y-2.5 border-t border-slate-200 p-3 text-sm dark:border-slate-700">
          {i.description && <p className="text-slate-700 dark:text-slate-300">{i.description}</p>}
          {i.recommendation && <div><span className="font-semibold">How to improve: </span><span className="text-slate-700 dark:text-slate-300">{i.recommendation}</span></div>}
          <div className="muted text-xs"><span className="font-medium">Source:</span> {i.source === 'organisation' ? `Organisation rule — ${i.citation}` : i.source === 'generic' ? i.citation : 'Not linked to a rule'}{i.source === 'organisation' && ' (an internal requirement, not a WCAG violation)'}</div>
          {i.evidence && <p className="muted text-xs"><span className="font-medium">Evidence:</span> {i.evidence}</p>}
          <div className="flex flex-wrap items-center gap-2 pt-1">
            {(['open', 'resolved', 'accepted'] as const).map((st) => <Button key={st} size="sm" variant={i.status === st ? 'teal' : 'secondary'} onClick={() => onUpdate({ status: st })}>{st === 'open' ? 'Open' : st === 'resolved' ? 'Resolved' : 'Accept / intentional'}</Button>)}
            <label className="ml-auto flex items-center gap-1 text-xs"><span className="muted">Severity</span><select className="input w-auto py-1 text-xs" value={i.severity} onChange={(e) => onUpdate({ severity: e.target.value as Severity })}>{SEVERITIES.map((s) => <option key={s} value={s}>{sevLabel[s]}</option>)}</select></label>
            {i.origin === 'reviewer' && <Button size="sm" variant="ghost" className="text-red-700 dark:text-red-400" onClick={() => { if (confirm('Delete this pinned issue?')) onDelete(); }}><Trash2 className="size-3" aria-hidden />Delete</Button>}
          </div>
        </div>
      )}
    </li>
  );
}

function HeuristicsPanel({ u, screenId, screenName, save, onPin }: { u: UsabilityReview; screenId: string; screenName: string; save: (fn: (c: UsabilityReview) => UsabilityReview) => void; onPin: (c: PinCtx) => void }) {
  const [openId, setOpenId] = useState<string | null>(null);
  const rows = HEURISTICS.map((h) => ({ h, r: u.ratings.find((x) => x.screenFileId === screenId && x.heuristicId === h.id) }));
  const rated = rows.filter((x) => x.r?.rating != null).length;
  const set = (hid: string, p: { rating?: Rating | null; note?: string }) => save((c) => {
    const has = c.ratings.some((x) => x.screenFileId === screenId && x.heuristicId === hid);
    return { ...c, ratings: has ? c.ratings.map((x) => (x.screenFileId === screenId && x.heuristicId === hid ? { ...x, ...p } : x)) : [...c.ratings, { screenFileId: screenId, heuristicId: hid, rating: null, note: '', ...p }] };
  });
  const tone: Record<string, string> = { 0: 'border-l-green-600', 1: 'border-l-lime-500', 2: 'border-l-amber-500', 3: 'border-l-orange-600', 4: 'border-l-red-600' };
  return (
    <Card bodyClass="p-3" title={<div><h2 className="text-sm font-semibold">Heuristic walkthrough · {screenName}</h2><p className="muted text-xs">{rated} of {HEURISTICS.length} rated · rate the worst problem you see for each heuristic (Nielsen severity 0–4)</p></div>}>
      <ul className="space-y-1.5">
        {rows.map(({ h, r }) => {
          const pinned = u.issues.filter((i) => i.screenFileId === screenId && i.ruleId === h.id).length;
          const isOpen = openId === h.id;
          return (
            <li key={h.id} className={cx('rounded-md border border-l-4 border-slate-200 p-2.5 dark:border-slate-700', r?.rating != null ? tone[r.rating] : 'border-l-transparent')}>
              <div className="flex flex-wrap items-start gap-2">
                <button type="button" className="min-w-0 flex-1 text-left" aria-expanded={isOpen} onClick={() => setOpenId(isOpen ? null : h.id)}>
                  <div className="text-sm font-medium">{h.n}. {h.name}</div>
                  <div className="muted text-xs">{h.prompt}</div>
                </button>
                <label className="sr-only" htmlFor={`hr-${h.id}`}>Rating for {h.name}</label>
                <select id={`hr-${h.id}`} className="input w-40 py-1 text-xs" value={r?.rating ?? ''} onChange={(e) => set(h.id, { rating: e.target.value === '' ? null : (Number(e.target.value) as Rating) })}>
                  <option value="">Not rated</option>{([0, 1, 2, 3, 4] as Rating[]).map((x) => <option key={x} value={x}>{RATING_LABEL[x]}</option>)}
                </select>
                <Button size="sm" variant="secondary" onClick={() => onPin({ ruleId: h.id, ruleName: `#${h.n} ${h.name}`, source: 'generic', citation: `${HEURISTIC_CITATION} #${h.n}`, severity: r?.rating === 4 ? 'critical' : r?.rating === 3 ? 'high' : r?.rating === 1 ? 'low' : 'medium' })}><MapPin className="size-3" aria-hidden />Pin{pinned ? ` (${pinned})` : ''}</Button>
              </div>
              {(isOpen || r?.note) && (
                <div className="mt-2 space-y-2">
                  {isOpen && <ul className="muted list-disc pl-5 text-xs">{h.lookFor.map((x) => <li key={x}>{x}</li>)}</ul>}
                  <label className="sr-only" htmlFor={`hn-${h.id}`}>Notes for {h.name}</label>
                  <textarea id={`hn-${h.id}`} className="input text-xs" rows={2} placeholder="Notes (optional)" defaultValue={r?.note ?? ''} onBlur={(e) => { if (e.target.value !== (r?.note ?? '')) set(h.id, { note: e.target.value }); }} />
                </div>
              )}
            </li>
          );
        })}
      </ul>
    </Card>
  );
}

const RULE_STATUS: Record<RuleReviewStatus, string> = { 'not-reviewed': 'Not reviewed', pass: 'Pass', issue: 'Issue found', na: 'Not applicable' };

function RulesPanel({ u, save, onPin }: { u: UsabilityReview; save: (fn: (c: UsabilityReview) => UsabilityReview) => void; onPin: (c: PinCtx) => void }) {
  const auto = u.ruleSnapshot.filter((r) => r.measure);
  const manual = u.ruleSnapshot.filter((r) => !r.measure);
  const groups = [...new Set(manual.map((r) => (r.source === 'generic' ? 'Common usability patterns' : r.citation)))];
  const status = (rid: string) => u.ruleReviews.find((x) => x.ruleId === rid)?.status ?? 'not-reviewed';
  const setStatus = (rid: string, st: RuleReviewStatus) => save((c) => ({ ...c, ruleReviews: c.ruleReviews.some((x) => x.ruleId === rid) ? c.ruleReviews.map((x) => (x.ruleId === rid ? { ...x, status: st } : x)) : [...c.ruleReviews, { ruleId: rid, status: st, note: '' }] }));
  const tone: Record<RuleReviewStatus, string> = { pass: 'border-l-green-600', issue: 'border-l-orange-500', na: 'border-l-slate-400', 'not-reviewed': 'border-l-transparent' };
  if (!u.ruleSnapshot.length) return <Card><p className="muted text-sm">No checklist rules in this check. Turn on the pattern checklist or add organisation rules when you start a new check.</p></Card>;
  return (
    <div className="space-y-4">
      {auto.length > 0 && (
        <Card title={`Organisation rules checked automatically (${auto.length})`} bodyClass="p-3">
          <ul className="space-y-1.5">
            {auto.map((r) => {
              const n = u.issues.filter((i) => i.ruleId === r.id && i.status === 'open').length;
              return <li key={r.id} className="flex items-start gap-2 text-sm">{n ? <XCircle className="mt-0.5 size-4 shrink-0 text-red-600" aria-label="Issues found" /> : <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-green-600" aria-label="Passed" />}
                <div><div className="font-medium">{r.name}</div><div className="muted text-xs">{r.citation} · {r.measure}{n ? ` · ${n} open issue(s)` : ' · no issues found'}</div></div></li>;
            })}
          </ul>
        </Card>
      )}
      {groups.map((g) => (
        <Card key={g} title={<div><h2 className="text-sm font-semibold">{g}</h2><p className="muted text-xs">Review once for the whole flow; pin issues on any screen.</p></div>} bodyClass="p-3">
          <ul className="space-y-1.5">
            {manual.filter((r) => (r.source === 'generic' ? 'Common usability patterns' : r.citation) === g).map((r) => {
              const p = PATTERNS.find((x) => x.id === r.id); const g0 = getState().orgGuidelines.find((x) => x.id === r.id);
              const st = status(r.id);
              return (
                <li key={r.id} className={cx('rounded-md border border-l-4 border-slate-200 p-2.5 dark:border-slate-700', tone[st])}>
                  <div className="flex flex-wrap items-start gap-2">
                    <div className="min-w-0 flex-1"><div className="text-sm font-medium">{p ? `${p.group}: ` : ''}{r.name}</div>
                      {(p?.description || g0?.description) && <p className="mt-0.5 text-xs text-slate-700 dark:text-slate-300">{p?.description || g0?.description}</p>}
                      <p className="muted mt-0.5 text-[11px]">Source: {r.citation}</p></div>
                    <label className="sr-only" htmlFor={`rr-${r.id}`}>Review status for {r.name}</label>
                    <select id={`rr-${r.id}`} className="input w-36 py-1 text-xs" value={st} onChange={(e) => setStatus(r.id, e.target.value as RuleReviewStatus)}>{(Object.keys(RULE_STATUS) as RuleReviewStatus[]).map((k) => <option key={k} value={k}>{RULE_STATUS[k]}</option>)}</select>
                    <Button size="sm" variant="secondary" onClick={() => { if (st !== 'issue') setStatus(r.id, 'issue'); onPin({ ruleId: r.id, ruleName: r.name, source: r.source, citation: r.citation, severity: g0?.severity === 'critical' ? 'high' : g0?.severity ?? 'medium' }); }}><MapPin className="size-3" aria-hidden />Pin</Button>
                  </div>
                </li>
              );
            })}
          </ul>
        </Card>
      ))}
    </div>
  );
}

const FLOW: Record<FlowStatus, { label: string; cls: string }> = {
  unset: { label: 'Not checked', cls: '' },
  clear: { label: 'Clear', cls: 'bg-green-100 text-green-800 ring-green-300 dark:bg-green-950 dark:text-green-200 dark:ring-green-800' },
  unsure: { label: 'Unsure', cls: 'bg-sky-100 text-sky-900 ring-sky-300 dark:bg-sky-950 dark:text-sky-200 dark:ring-sky-800' },
  confusing: { label: 'Confusing', cls: 'bg-amber-100 text-amber-900 ring-amber-300 dark:bg-amber-950 dark:text-amber-200 dark:ring-amber-800' },
  blocked: { label: 'Blocked', cls: 'bg-red-100 text-red-800 ring-red-300 dark:bg-red-950 dark:text-red-200 dark:ring-red-800' },
};

function FlowPanel({ u, save, onOpen }: { u: UsabilityReview; save: (fn: (c: UsabilityReview) => UsabilityReview) => void; onOpen: (fileId: string) => void }) {
  const steps = u.flow.filter((f) => u.screens.some((s) => s.fileId === f.screenFileId));
  const move = (i: number, d: -1 | 1) => save((c) => { const a = [...c.flow]; const j = i + d; if (j < 0 || j >= a.length) return c; [a[i], a[j]] = [a[j], a[i]]; return { ...c, flow: a }; });
  const set = (fid: string, p: Partial<{ status: FlowStatus; note: string }>) => save((c) => ({ ...c, flow: c.flow.map((x) => (x.screenFileId === fid ? { ...x, ...p } : x)) }));
  const count = (s: FlowStatus) => steps.filter((x) => x.status === s).length;
  return (
    <Card bodyClass="p-3" title={<div><h2 className="text-sm font-semibold">Task flow</h2><p className="muted text-xs">Walk through the screens in order as a first-time user. Is the next step obvious on each one?</p></div>}>
      <Field label="Task" htmlFor="ft"><input id="ft" className="input" defaultValue={u.task} placeholder="e.g. Submit a claim with one photo" onBlur={(e) => { if (e.target.value !== u.task) save((c) => ({ ...c, task: e.target.value })); }} /></Field>
      <p className="muted mt-2 text-xs">{count('clear')} clear · {count('unsure')} unsure · {count('confusing')} confusing · {count('blocked')} blocked · {count('unset')} not checked</p>
      <ol className="mt-3 space-y-2">
        {steps.map((f, i) => {
          const s = u.screens.find((x) => x.fileId === f.screenFileId)!;
          return (
            <li key={f.screenFileId} className="flex gap-3 rounded-md border border-slate-200 p-2.5 dark:border-slate-700">
              <button type="button" onClick={() => onOpen(s.fileId)} className="shrink-0" aria-label={`Show ${s.name}`}><Thumb fileId={s.fileId} alt="" className="h-20 w-14 rounded border border-slate-200 dark:border-slate-700" /></button>
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2"><span className="text-sm font-medium">Step {i + 1}: {s.name}</span>{f.status !== 'unset' && <Badge className={FLOW[f.status].cls}>{FLOW[f.status].label}</Badge>}</div>
                <div className="mt-1.5 flex flex-wrap gap-1" role="group" aria-label={`Step ${i + 1} result`}>
                  {(['clear', 'unsure', 'confusing', 'blocked'] as FlowStatus[]).map((st) => <button key={st} type="button" aria-pressed={f.status === st} onClick={() => set(f.screenFileId, { status: f.status === st ? 'unset' : st })} className={cx('rounded-full border px-2.5 py-0.5 text-xs font-medium', f.status === st ? 'border-slate-900 bg-slate-900 text-white dark:border-slate-100 dark:bg-slate-100 dark:text-slate-900' : 'border-slate-300 hover:bg-slate-100 dark:border-slate-600 dark:hover:bg-slate-800')}>{FLOW[st].label}</button>)}
                </div>
                <label className="sr-only" htmlFor={`fn-${f.screenFileId}`}>Notes for step {i + 1}</label>
                <input id={`fn-${f.screenFileId}`} className="input mt-1.5 py-1 text-xs" placeholder="What would a user do next? What might confuse them?" defaultValue={f.note} onBlur={(e) => { if (e.target.value !== f.note) set(f.screenFileId, { note: e.target.value }); }} />
              </div>
              <div className="flex flex-col gap-1">
                <Button size="sm" variant="ghost" disabled={i === 0} onClick={() => move(u.flow.indexOf(f), -1)} aria-label={`Move step ${i + 1} earlier`}><ArrowUp className="size-3" /></Button>
                <Button size="sm" variant="ghost" disabled={i === steps.length - 1} onClick={() => move(u.flow.indexOf(f), 1)} aria-label={`Move step ${i + 1} later`}><ArrowDown className="size-3" /></Button>
              </div>
            </li>
          );
        })}
      </ol>
    </Card>
  );
}

function FiveSecondPanel({ u, screenId, screenName, save }: { u: UsabilityReview; screenId: string; screenName: string; save: (fn: (c: UsabilityReview) => UsabilityReview) => void }) {
  const [seconds, setSeconds] = useState(5);
  const [participant, setParticipant] = useState('');
  const [running, setRunning] = useState(false);
  const results = u.fiveSecond.filter((r) => r.screenFileId === screenId);
  const intent = u.intents[screenId] ?? '';
  const matchCls: Record<FiveSecondResult['match'], string> = { unset: '', yes: 'bg-green-100 text-green-800 ring-green-300 dark:bg-green-950 dark:text-green-200 dark:ring-green-800', partly: 'bg-amber-100 text-amber-900 ring-amber-300 dark:bg-amber-950 dark:text-amber-200 dark:ring-amber-800', no: 'bg-red-100 text-red-800 ring-red-300 dark:bg-red-950 dark:text-red-200 dark:ring-red-800' };
  return (
    <Card bodyClass="p-3" title={<div><h2 className="text-sm font-semibold">5-second test · {screenName}</h2><p className="muted text-xs">Show the screen to a colleague for a few seconds, hide it, then ask what they remember. Tests first impressions and clarity of purpose.</p></div>}>
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="sm:col-span-2"><Field label="What should people take away from this screen?" htmlFor="fi" hint="Your intended main message or purpose. Compare answers with it."><input id="fi" className="input" defaultValue={intent} placeholder="e.g. This is where I track my orders" onBlur={(e) => { if (e.target.value !== intent) save((c) => ({ ...c, intents: { ...c.intents, [screenId]: e.target.value } })); }} /></Field></div>
        <Field label="Participant (optional)" htmlFor="fp"><input id="fp" className="input" value={participant} onChange={(e) => setParticipant(e.target.value)} placeholder="e.g. Colleague from Support" /></Field>
        <Field label="Show for" htmlFor="fs"><select id="fs" className="input" value={seconds} onChange={(e) => setSeconds(Number(e.target.value))}>{[5, 7, 10].map((s) => <option key={s} value={s}>{s} seconds</option>)}</select></Field>
      </div>
      <Button variant="teal" className="mt-3" onClick={() => setRunning(true)}><Timer className="size-4" aria-hidden />Start 5-second test</Button>
      <h3 className="mt-5 text-sm font-semibold">Results ({results.length})</h3>
      {results.length === 0 ? <p className="muted mt-1 text-sm">No one has taken the test on this screen yet.</p> : (
        <ul className="mt-2 space-y-2">
          {results.map((r) => (
            <li key={r.id} className="rounded-md border border-slate-200 p-2.5 text-sm dark:border-slate-700">
              <div className="flex flex-wrap items-center gap-2"><span className="font-medium">{r.participant || 'Anonymous'}</span><span className="muted text-xs">{fmtDate(r.at)} · {r.seconds}s</span>{r.match !== 'unset' && <Badge className={matchCls[r.match]}>{{ yes: 'Matches intent', partly: 'Partly matches', no: "Doesn't match" }[r.match]}</Badge>}
                <Button size="sm" variant="ghost" className="ml-auto" onClick={() => { if (confirm('Delete this result?')) save((c) => ({ ...c, fiveSecond: c.fiveSecond.filter((x) => x.id !== r.id) })); }} aria-label="Delete result"><Trash2 className="size-3 text-red-700 dark:text-red-400" /></Button></div>
              <dl className="mt-1 grid gap-1 text-xs sm:grid-cols-[150px_1fr]">
                <dt className="muted">Remembered</dt><dd>{r.remember || '—'}</dd>
                <dt className="muted">Thinks it's for</dt><dd>{r.purpose || '—'}</dd>
                <dt className="muted">Would click first</dt><dd>{r.firstClick || '—'}</dd>
              </dl>
              <div className="mt-2 flex flex-wrap items-center gap-1 text-xs"><span className="muted mr-1">Compared with your intent:</span>
                {(['yes', 'partly', 'no'] as const).map((m) => <button key={m} type="button" aria-pressed={r.match === m} onClick={() => save((c) => ({ ...c, fiveSecond: c.fiveSecond.map((x) => (x.id === r.id ? { ...x, match: x.match === m ? 'unset' : m } : x)) }))} className={cx('rounded-full border px-2 py-0.5 font-medium', r.match === m ? 'border-slate-900 bg-slate-900 text-white dark:border-slate-100 dark:bg-slate-100 dark:text-slate-900' : 'border-slate-300 hover:bg-slate-100 dark:border-slate-600 dark:hover:bg-slate-800')}>{{ yes: 'Matches', partly: 'Partly', no: "Doesn't match" }[m]}</button>)}
              </div>
            </li>
          ))}
        </ul>
      )}
      <FiveSecondRunner open={running} fileId={screenId} seconds={seconds} onClose={() => setRunning(false)} onDone={(a) => { save((c) => ({ ...c, fiveSecond: [...c.fiveSecond, { id: uid('fst_'), screenFileId: screenId, seconds, participant: participant.trim(), ...a, match: 'unset', at: Date.now() }] })); setRunning(false); }} />
    </Card>
  );
}

/** Full-window 5-second test: get ready, show the screen for N seconds, hide it, ask three questions. */
function FiveSecondRunner({ open, fileId, seconds, onClose, onDone }: { open: boolean; fileId: string; seconds: number; onClose: () => void; onDone: (a: { remember: string; purpose: string; firstClick: string }) => void }) {
  const dlg = useRef<HTMLDialogElement>(null);
  const [phase, setPhase] = useState<'ready' | 'count' | 'show' | 'ask'>('ready');
  const [left, setLeft] = useState(3);
  const [a, setA] = useState({ remember: '', purpose: '', firstClick: '' });
  const url = useFileUrl(open ? fileId : undefined);
  useEffect(() => { const d = dlg.current; if (!d) return; if (open && !d.open) { d.showModal(); setPhase('ready'); setA({ remember: '', purpose: '', firstClick: '' }); } else if (!open && d.open) d.close(); }, [open]);
  useEffect(() => {
    if (phase !== 'count' && phase !== 'show') return;
    if (left <= 0) { if (phase === 'count') { setPhase('show'); setLeft(seconds); } else setPhase('ask'); return; }
    const t = setTimeout(() => setLeft((x) => x - 1), 1000);
    return () => clearTimeout(t);
  }, [phase, left, seconds]);
  return (
    <dialog ref={dlg} aria-label="5-second test" onClose={onClose} onCancel={(e) => { e.preventDefault(); onClose(); }} className="m-0 h-dvh max-h-none w-screen max-w-none bg-white p-0 text-slate-900 backdrop:bg-slate-950 dark:bg-slate-950 dark:text-slate-100">
      {open && (
        <div className="flex h-full flex-col items-center justify-center p-6">
          {phase === 'ready' && (
            <div className="max-w-md text-center">
              <Timer className="mx-auto size-10 text-teal-700 dark:text-teal-400" aria-hidden />
              <h2 className="mt-3 text-2xl font-semibold">5-second test</h2>
              <p className="muted mt-2">Hand the device to the participant. They will see a screen for {seconds} seconds, then answer three short questions. There are no right or wrong answers.</p>
              <div className="mt-6 flex justify-center gap-2"><Button variant="secondary" onClick={onClose}>Cancel</Button><Button variant="teal" onClick={() => { setLeft(3); setPhase('count'); }}>I'm ready</Button></div>
            </div>
          )}
          {phase === 'count' && <div className="text-center" aria-live="assertive"><p className="muted">Look at the screen that appears in…</p><div className="mt-2 text-7xl font-semibold tabular-nums">{left}</div></div>}
          {phase === 'show' && url && (
            <div className="relative flex h-full w-full items-center justify-center">
              <img src={url} alt="Screen being tested" className="max-h-full max-w-full object-contain shadow-lg" />
              <span className="absolute top-2 right-2 rounded-full bg-slate-900/80 px-3 py-1 text-sm font-medium text-white tabular-nums" aria-live="polite">{left}s</span>
            </div>
          )}
          {phase === 'ask' && (
            <form className="w-full max-w-lg space-y-3" onSubmit={(e) => { e.preventDefault(); onDone(a); }}>
              <h2 className="text-xl font-semibold">What do you remember?</h2>
              <Field label="What do you remember seeing?" htmlFor="q1"><textarea id="q1" autoFocus className="input" rows={3} value={a.remember} onChange={(e) => setA({ ...a, remember: e.target.value })} /></Field>
              <Field label="What do you think this screen is for?" htmlFor="q2"><input id="q2" className="input" value={a.purpose} onChange={(e) => setA({ ...a, purpose: e.target.value })} /></Field>
              <Field label="What would you click or tap first?" htmlFor="q3"><input id="q3" className="input" value={a.firstClick} onChange={(e) => setA({ ...a, firstClick: e.target.value })} /></Field>
              <div className="flex justify-end gap-2 pt-2"><Button variant="secondary" onClick={onClose}>Discard</Button><Button variant="teal" type="submit">Save answers</Button></div>
            </form>
          )}
        </div>
      )}
    </dialog>
  );
}

function ChecksPanel({ u }: { u: UsabilityReview }) {
  const passed = u.results.filter((c) => c.passed).length;
  return (
    <Card title={`Automatic checks (${passed}/${u.results.length} passed)`} bodyClass="p-3">
      {u.results.length === 0 ? <p className="muted text-sm">No automatic checks were run.</p> : u.screens.map((s, i) => {
        const rs = u.results.filter((c) => c.screenFileId === s.fileId);
        if (!rs.length) return null;
        return (
          <div key={s.fileId} className="mb-4">
            <h3 className="mb-1.5 text-sm font-semibold">{i + 1}. {s.name}</h3>
            <ul className="space-y-1.5 text-sm">
              {rs.map((c) => <li key={c.id} className="flex gap-2">{c.passed ? <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-green-600" aria-label="Passed" /> : <XCircle className="mt-0.5 size-4 shrink-0 text-red-600" aria-label="Failed" />}<div><div className="font-medium">{c.name}</div><div className="muted text-xs">{c.detail}</div></div></li>)}
            </ul>
          </div>
        );
      })}
      <p className="muted mt-2 text-xs">{RATING_SHORT[0]} to {RATING_SHORT[4]} ratings and pinned issues are yours; automatic checks are estimates from pixels.</p>
    </Card>
  );
}
