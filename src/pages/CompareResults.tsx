import { ChevronDown, ChevronRight, MapPin, RotateCcw, Trash2 } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { RegionCompare, ScreenImage, useFileUrl, type Marker } from '../components/media';
import { CalloutBoard } from '../components/CalloutBoard';
import { ReportActions } from '../components/ShareReport';
import { Alert, Badge, Button, Card, EmptyState, PageHeader, ProgressSteps, Spinner, Stat, Tabs, classMeta, verifyMeta } from '../components/ui';
import type { ProgressStep } from '../lib/auditEngine';
import { CALLOUT, layoutCallouts } from '../lib/callouts';
import { runComparison } from '../lib/compareEngine';
import { diffMask } from '../lib/pixels';
import { deleteComparison, getState, saveComparison, useStore } from '../lib/store';
import { COMPARE_CATEGORIES, originLabel, type Annotation, type Classification, type CompareFinding, type Comparison } from '../lib/types';
import { cx, fmtDate, uid } from '../lib/util';
import { AuditStatusBadge } from './AuditHome';

type View = 'side' | 'slider' | 'overlay' | 'diff' | 'callouts';
const TONE: Record<Classification, string> = { improvement: 'border-green-600', neutral: 'border-blue-600', 'requires-review': 'border-amber-500', 'needs-decision': 'border-violet-600', 'potential-regression': 'border-red-600', missed: 'border-pink-600' };
const reviewLabel = { open: 'Open', intentional: 'Intentional', flagged: 'Flagged for review', accepted: 'Accepted' } as const;

export default function CompareResults() {
  const { id } = useParams();
  const c = useStore((s) => s.comparisons.find((x) => x.id === id));
  const projects = useStore((s) => s.projects);
  const nav = useNavigate();
  const [pairIdx, setPairIdx] = useState(0);
  const [view, setView] = useState<View>('side');
  const [selected, setSelected] = useState<string | null>(null);
  const [cls, setCls] = useState<'' | Classification>('');
  const [rev, setRev] = useState('');
  const [annotate, setAnnotate] = useState(false);
  const [progress, setProgress] = useState<ProgressStep[] | null>(null);

  if (!c) return <EmptyState title="Comparison not found" body="It may have been deleted." action={<Link to="/history/comparisons" className="text-violet-700 underline dark:text-violet-400">Comparison history</Link>} />;
  if (c.status === 'draft') { nav(`/compare/new?draft=${c.id}`, { replace: true }); return null; }
  const pair = c.pairs[Math.min(pairIdx, c.pairs.length - 1)];
  const ai = c.findings;
  // Measured changes from before v1.2 have no before/now text even though the screens were comparable.
  const outdated = c.findings.some((f) => f.origin === 'pixel-diff' && f.regionBefore && !f.beforeState && !f.afterState && c.pairs.find((p) => p.id === f.pairId)?.diff?.comparable !== false);
  const n = (k: Classification) => ai.filter((f) => f.classification === k).length;
  const save = (p: Partial<Comparison>) => { const cur = getState().comparisons.find((x) => x.id === c.id)!; return saveComparison({ ...cur, ...p }); };
  const updFinding = (fid: string, p: Partial<CompareFinding>) => { const cur = getState().comparisons.find((x) => x.id === c.id)!; saveComparison({ ...cur, findings: cur.findings.map((f) => (f.id === fid ? { ...f, ...p } : f)) }); };

  async function rerun() {
    if (!confirm('Run the pixel comparison again? Detected changes (with their classifications, notes and comments) are replaced; annotations are kept.')) return;
    setProgress([]); await runComparison(c!.id, setProgress).catch(() => undefined); setProgress(null);
  }

  return (
    <>
      <PageHeader eyebrow={`Design Comparison Studio · ${projects.find((p) => p.id === c.projectId)?.name ?? 'No project'}`} title={c.name}
        description={<span className="flex flex-wrap items-center gap-2"><AuditStatusBadge status={c.status} />{fmtDate(c.completedAt)} · {c.pairs.length} matched pair(s){c.screenLabel ? ` · ${c.screenLabel}` : ''}</span>}
        actions={<>
          <ReportActions kind="comparison" source={c} />
          <Button variant="ghost" onClick={rerun}><RotateCcw className="size-4" aria-hidden />Re-run comparison</Button>
          <Button variant="ghost" className="text-red-700 dark:text-red-400" onClick={async () => { if (confirm(`Delete comparison “${c.name}”? Its screens are removed from this device unless used elsewhere.`)) { await deleteComparison(c.id); nav('/history/comparisons'); } }}><Trash2 className="size-4" aria-hidden />Delete</Button>
        </>} />
      {progress && <Card className="mb-6" title="Comparing screens"><ProgressSteps steps={progress} /></Card>}
      {!progress && outdated && <Alert kind="warning" className="mb-6" title="Made with an older version of DesignGuard">
        <p>These changes were detected before “what it was before / what it is now” descriptions were added, so they show only “Changed area”. Re-run the comparison to get before and now descriptions and thumbnails for every change. Callouts you drew yourself are kept.</p>
        <Button size="sm" variant="violet" className="mt-2" onClick={rerun}><RotateCcw className="size-3" aria-hidden />Re-run comparison now</Button>
      </Alert>}
      {c.status === 'partial' && !progress && c.aiError && <Alert kind="warning" className="mb-6" title="Some pairs could not be compared">{c.aiError}</Alert>}
      {!progress && n('requires-review') > 0 && <Alert kind="info" className="mb-6" title={`${n('requires-review')} change(s) to classify`}>Open each change below or in the Callouts view, give it a title and before/after text, and set its classification. Classifications are your judgement and appear in the report.</Alert>}

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-6">
        <Stat label="Changes detected" value={ai.length} sub="pixel and element detection" />
        <Stat label="Potential improvements" value={n('improvement')} tone="text-green-700 dark:text-green-400" />
        <Stat label="Regressions / missed" value={n('potential-regression') + n('missed')} tone={n('potential-regression') + n('missed') ? 'text-red-700 dark:text-red-400' : undefined} />
        <Stat label="Neutral changes" value={n('neutral')} />
        <Stat label="Review / decide" value={n('requires-review') + n('needs-decision')} tone="text-amber-700 dark:text-amber-400" />
        <Stat label="Pixels changed" value={pair?.diff ? `${pair.diff.percent.toFixed(1)}%` : '—'} sub="selected pair, measured" />
      </div>

      <Card className="mt-6" bodyClass="p-3" title={<div className="flex flex-wrap items-center gap-3">
        <Tabs label="Comparison view" value={view} onChange={setView} items={[{ id: 'side', label: 'Side by side' }, { id: 'slider', label: 'Slider' }, { id: 'overlay', label: 'Overlay' }, { id: 'diff', label: 'Difference' }, { id: 'callouts', label: 'Callouts' }]} />
        {c.pairs.length > 1 && <select aria-label="Screen pair" className="input w-auto py-1.5 text-sm" value={pairIdx} onChange={(e) => setPairIdx(Number(e.target.value))}>{c.pairs.map((p, i) => <option key={p.id} value={i}>{c.before.find((s) => s.fileId === p.beforeFileId)?.name} → {c.after.find((s) => s.fileId === p.afterFileId)?.name}</option>)}</select>}
      </div>} actions={view === 'side' ? <Button size="sm" variant={annotate ? 'violet' : 'secondary'} onClick={() => setAnnotate(!annotate)} aria-pressed={annotate}><MapPin className="size-3" aria-hidden />{annotate ? 'Click image to annotate' : 'Annotate'}</Button> : undefined}>
        {pair && (pair.viewportDiffers || (pair.diff && !pair.diff.comparable)) && <Alert kind="info" className="mb-3">{pair.viewportDiffers ? 'You marked this pair as intentionally different in viewport/layout. ' : ''}{pair.diff?.sizeNote}</Alert>}
        {pair && view === 'side' && <SideBySide c={c} pairId={pair.id} selected={selected} annotate={annotate} onSelect={setSelected} onAnnotate={(an) => { save({ annotations: [...getState().comparisons.find((x) => x.id === c.id)!.annotations, an] }); }} />}
        {pair && view === 'slider' && <SliderView before={pair.beforeFileId} after={pair.afterFileId} />}
        {pair && view === 'overlay' && <OverlayView before={pair.beforeFileId} after={pair.afterFileId} />}
        {pair && view === 'callouts' && <CalloutBoard c={c} pairId={pair.id} selected={selected} onSelect={setSelected} onUpdate={updFinding}
          onAdd={(f) => save({ findings: [...getState().comparisons.find((x) => x.id === c.id)!.findings, f] })}
          onDelete={(fid) => save({ findings: getState().comparisons.find((x) => x.id === c.id)!.findings.filter((f) => f.id !== fid) })} />}
        {pair && view === 'diff' && <DiffView before={pair.beforeFileId} after={pair.afterFileId} percent={pair.diff?.percent} regions={pair.diff?.regions ?? []} />}
      </Card>

      <div className="mt-6 grid gap-6 xl:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <Card title="Detected changes" bodyClass="p-3" actions={<div className="flex gap-2">
          <select aria-label="Filter by classification" className="input w-auto py-1 text-xs" value={cls} onChange={(e) => setCls(e.target.value as Classification | '')}><option value="">All classifications</option>{(Object.keys(classMeta) as Classification[]).map((k) => <option key={k} value={k}>{classMeta[k].label}</option>)}</select>
          <select aria-label="Filter by review status" className="input w-auto py-1 text-xs" value={rev} onChange={(e) => setRev(e.target.value)}><option value="">Any review status</option>{Object.entries(reviewLabel).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
        </div>}>
          <FindingGroups c={c} pairId={pair?.id} cls={cls} rev={rev} selected={selected} onSelect={(fid) => { setSelected(fid); if (view !== 'callouts') setView('side'); }} onUpdate={updFinding} onDelete={(fid) => save({ findings: getState().comparisons.find((x) => x.id === c.id)!.findings.filter((f) => f.id !== fid) })} />
        </Card>
        <Card title={`Annotations (${c.annotations.length})`}>
          {c.annotations.length === 0 ? <p className="muted text-sm">Use <strong>Annotate</strong> in the side-by-side view and click on a design to pin a note.</p> : (
            <ol className="space-y-2 text-sm">
              {c.annotations.map((an, i) => <li key={an.id} className="flex items-start justify-between gap-2"><div><span className="mr-1 inline-flex size-5 items-center justify-center rounded-full bg-violet-700 text-[10px] font-bold text-white">{i + 1}</span><span className="muted text-xs uppercase">{an.side}</span> · {c.before.find((s) => s.fileId === c.pairs.find((p) => p.id === an.pairId)?.beforeFileId)?.name}<div className="mt-0.5">{an.text}</div></div>
                <button type="button" className="text-xs text-red-700 hover:underline dark:text-red-400" onClick={() => save({ annotations: c.annotations.filter((x) => x.id !== an.id) })} aria-label={`Delete annotation ${i + 1}`}>Delete</button></li>)}
            </ol>
          )}
        </Card>
      </div>
    </>
  );
}

function SideBySide({ c, pairId, selected, annotate, onSelect, onAnnotate }: { c: Comparison; pairId: string; selected: string | null; annotate: boolean; onSelect: (id: string) => void; onAnnotate: (a: Annotation) => void }) {
  const p = c.pairs.find((x) => x.id === pairId)!;
  const [zoom, setZoom] = useState(100);
  const [draft, setDraft] = useState<{ side: 'before' | 'after'; x: number; y: number } | null>(null);
  const [text, setText] = useState('');
  const left = useRef<HTMLDivElement>(null), right = useRef<HTMLDivElement>(null);
  const sync = (from: HTMLDivElement | null, to: HTMLDivElement | null) => { if (from && to) { to.scrollTop = from.scrollTop; to.scrollLeft = from.scrollLeft; } };
  const anns = c.annotations.filter((a) => a.pairId === pairId);
  const mk = (side: 'before' | 'after'): Marker[] => layoutCallouts(c.findings, pairId, side).filter((it) => it.region).map((it) => ({ id: it.f.id, region: it.region!, label: it.f.title, active: it.f.id === selected, tone: TONE[it.f.classification] }));
  const pane = (side: 'before' | 'after', ref: React.RefObject<HTMLDivElement | null>, other: React.RefObject<HTMLDivElement | null>) => (
    <div>
      <div className="mb-1 text-xs font-semibold tracking-wide uppercase">{side === 'before' ? 'Before' : 'After'}</div>
      <div ref={ref} onScroll={() => sync(ref.current, other.current)} className="max-h-[70vh] overflow-auto rounded border border-slate-200 dark:border-slate-700">
        <div style={{ width: `${zoom}%` }}>
          <ScreenImage fileId={side === 'before' ? p.beforeFileId : p.afterFileId} alt={`${side === 'before' ? 'Original' : 'Updated'} design`} markers={mk(side)} onMarker={onSelect} onClickImage={annotate ? (x, y) => { setDraft({ side, x, y }); setText(''); } : undefined}>
            {anns.filter((a) => a.side === side).map((a) => <span key={a.id} title={a.text} className="absolute flex size-6 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full bg-violet-700 text-[11px] font-bold text-white shadow ring-2 ring-white" style={{ left: `${a.x * 100}%`, top: `${a.y * 100}%` }}>{c.annotations.indexOf(a) + 1}</span>)}
            {draft?.side === side && <span className="absolute size-4 -translate-x-1/2 -translate-y-1/2 rounded-full bg-violet-500 ring-2 ring-white" style={{ left: `${draft.x * 100}%`, top: `${draft.y * 100}%` }} />}
          </ScreenImage>
        </div>
      </div>
    </div>
  );
  return (
    <div>
      <div className="mb-2 flex items-center gap-2 text-sm"><label htmlFor="zoom" className="muted text-xs">Zoom</label><input id="zoom" type="range" min={50} max={300} step={10} value={zoom} onChange={(e) => setZoom(Number(e.target.value))} className="w-40" /><span className="tabular-nums text-xs">{zoom}%</span><span className="muted ml-2 text-xs">Panes scroll together.</span></div>
      <div className="grid gap-3 md:grid-cols-2">{pane('before', left, right)}{pane('after', right, left)}</div>
      {draft && (
        <form className="mt-3 flex gap-2" onSubmit={(e) => { e.preventDefault(); if (!text.trim()) return; onAnnotate({ id: uid('ann_'), pairId, side: draft.side, x: draft.x, y: draft.y, text: text.trim(), at: Date.now() }); setDraft(null); }}>
          <label htmlFor="ann" className="sr-only">Annotation text</label>
          <input id="ann" autoFocus className="input" placeholder={`Note on the ${draft.side} design…`} value={text} onChange={(e) => setText(e.target.value)} />
          <Button type="submit" variant="violet">Add note</Button><Button variant="secondary" onClick={() => setDraft(null)}>Cancel</Button>
        </form>
      )}
    </div>
  );
}

function SliderView({ before, after }: { before: string; after: string }) {
  const b = useFileUrl(before), a = useFileUrl(after);
  const [pos, setPos] = useState(50);
  if (!a || !b) return <Spinner label="Loading images…" />;
  return (
    <div>
      <div className="relative mx-auto max-w-4xl overflow-hidden rounded border border-slate-200 select-none dark:border-slate-700">
        <img src={a} alt="Updated design" className="block w-full" draggable={false} />
        <img src={b} alt="Original design" className="absolute inset-0 block w-full" draggable={false} style={{ clipPath: `inset(0 ${100 - pos}% 0 0)` }} />
        <div className="pointer-events-none absolute inset-y-0 w-0.5 bg-violet-600" style={{ left: `${pos}%` }} aria-hidden><span className="absolute top-1/2 -left-3 size-6 -translate-y-1/2 rounded-full border-2 border-white bg-violet-600 shadow" /></div>
        <span className="absolute top-2 left-2 rounded bg-slate-900/80 px-2 py-0.5 text-xs font-semibold text-white">Before</span>
        <span className="absolute top-2 right-2 rounded bg-slate-900/80 px-2 py-0.5 text-xs font-semibold text-white">After</span>
      </div>
      <div className="mx-auto mt-3 flex max-w-4xl items-center gap-3"><label htmlFor="slider" className="text-xs font-medium">Reveal</label><input id="slider" type="range" min={0} max={100} value={pos} onChange={(e) => setPos(Number(e.target.value))} className="flex-1" aria-valuetext={`${pos}% before, ${100 - pos}% after`} /></div>
    </div>
  );
}

function OverlayView({ before, after }: { before: string; after: string }) {
  const b = useFileUrl(before), a = useFileUrl(after);
  const [op, setOp] = useState(50);
  if (!a || !b) return <Spinner label="Loading images…" />;
  return (
    <div>
      <div className="relative mx-auto max-w-4xl overflow-hidden rounded border border-slate-200 dark:border-slate-700">
        <img src={b} alt="Original design" className="block w-full" />
        <img src={a} alt="Updated design overlaid" className="absolute inset-0 block w-full" style={{ opacity: op / 100 }} />
      </div>
      <div className="mx-auto mt-3 flex max-w-4xl items-center gap-3"><span className="text-xs font-medium">Before</span><label htmlFor="op" className="sr-only">Overlay opacity of updated design</label><input id="op" type="range" min={0} max={100} value={op} onChange={(e) => setOp(Number(e.target.value))} className="flex-1" aria-valuetext={`After at ${op}% opacity`} /><span className="text-xs font-medium">After ({op}%)</span></div>
      <p className="muted mx-auto mt-1 max-w-4xl text-xs">Ghosting or doubled edges reveal shifts in alignment, spacing, positioning and size.</p>
    </div>
  );
}

function DiffView({ before, after, percent, regions }: { before: string; after: string; percent?: number; regions: { x: number; y: number; w: number; h: number }[] }) {
  const [url, setUrl] = useState<string | null>(null); const [err, setErr] = useState('');
  useEffect(() => { let on = true; setUrl(null); diffMask(before, after).then((u) => on && setUrl(u)).catch((e) => setErr(e.message)); return () => { on = false; }; }, [before, after]);
  if (err) return <Alert kind="error">{err}</Alert>;
  if (!url) return <Spinner label="Computing pixel difference…" />;
  return (
    <div className="mx-auto max-w-4xl">
      <div className="relative overflow-hidden rounded border border-slate-200 dark:border-slate-700">
        <img src={url} alt={`Pixel difference: changed pixels in red${percent !== undefined ? `, ${percent.toFixed(1)}% changed` : ''}`} className="block w-full" />
        {regions.map((r, i) => <span key={i} className="pointer-events-none absolute border-2 border-dashed border-red-600" style={{ left: `${r.x * 100}%`, top: `${r.y * 100}%`, width: `${r.w * 100}%`, height: `${r.h * 100}%` }} />)}
      </div>
      <p className="muted mt-2 text-xs">Measured locally: red pixels differ between versions; dashed boxes group changed areas ({regions.length}). This shows <em>where</em> things changed, not whether the change is better.</p>
    </div>
  );
}

function FindingGroups({ c, pairId, cls, rev, selected, onSelect, onUpdate, onDelete }: { c: Comparison; pairId?: string; cls: string; rev: string; selected: string | null; onSelect: (id: string) => void; onUpdate: (id: string, p: Partial<CompareFinding>) => void; onDelete: (id: string) => void }) {
  const nums = useMemo(() => new Map(c.pairs.flatMap((p) => layoutCallouts(c.findings, p.id).map((it) => [it.f.id, it.n] as const))), [c]);
  const list = useMemo(() => c.findings.filter((f) => (!pairId || f.pairId === pairId) && (!cls || f.classification === cls) && (!rev || f.reviewStatus === rev)), [c, pairId, cls, rev]);
  if (!list.length) return <p className="muted py-6 text-center text-sm">{c.findings.length ? 'No findings match these filters for this pair.' : 'No findings yet.'}</p>;
  return (
    <div className="space-y-5">
      {COMPARE_CATEGORIES.map((cat) => {
        const fs = list.filter((f) => f.category === cat.id); if (!fs.length) return null;
        return <section key={cat.id}><h3 className="mb-2 text-sm font-semibold">{cat.label} <span className="muted font-normal">({fs.length})</span></h3><ul className="space-y-2">{fs.map((f) => <CFItem key={f.id} f={f} pair={c.pairs.find((p) => p.id === f.pairId)} n={nums.get(f.id)} active={selected === f.id} onSelect={() => onSelect(f.id)} onUpdate={(p) => onUpdate(f.id, p)} onDelete={() => { if (confirm(`Delete “${f.title}”?`)) onDelete(f.id); }} />)}</ul></section>;
      })}
    </div>
  );
}

function CFItem({ f, pair, n, active, onSelect, onUpdate, onDelete }: { f: CompareFinding; pair?: Comparison['pairs'][number]; n?: number; active: boolean; onSelect: () => void; onUpdate: (p: Partial<CompareFinding>) => void; onDelete: () => void }) {
  const [open, setOpen] = useState(false);
  const [comment, setComment] = useState('');
  const [note, setNote] = useState(f.note);
  const author = useStore((s) => s.settings.displayName);
  useEffect(() => { if (active) setOpen(true); }, [active]);
  return (
    <li className={cx('rounded-md border', active ? 'border-yellow-500 ring-2 ring-yellow-300/60' : 'border-slate-200 dark:border-slate-700')}>
      <button type="button" className="flex w-full items-start gap-2 p-3 text-left" aria-expanded={open} onClick={() => { setOpen(!open); onSelect(); }}>
        {open ? <ChevronDown className="mt-0.5 size-4 shrink-0" aria-hidden /> : <ChevronRight className="mt-0.5 size-4 shrink-0" aria-hidden />}
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap gap-1.5"><Badge className={classMeta[f.classification].cls}>{classMeta[f.classification].label}</Badge><Badge>{COMPARE_CATEGORIES.find((x) => x.id === f.category)?.label}</Badge>{f.origin === 'heuristic' && <span title="Rule-based change detection (no AI). Matches shapes, sizes and colours between the two images; it does not read text."><Badge className={verifyMeta.estimated.cls}>Automated estimate</Badge></span>}{f.reviewStatus !== 'open' && <Badge>{reviewLabel[f.reviewStatus]}</Badge>}<span className="muted text-xs">Confidence: {f.confidence}</span></div>
          <div className="mt-1 flex items-center gap-2 font-medium">{n && <span className="flex size-5 shrink-0 items-center justify-center rounded-full text-[10px] font-bold text-white" style={{ background: CALLOUT[f.classification].hex }}>{n}</span>}{f.title}</div>
          <div className="muted text-xs">{f.location}</div>
        </div>
      </button>
      {open && (
        <div className="space-y-3 border-t border-slate-200 p-3 text-sm dark:border-slate-700">
          {pair && (f.regionBefore || f.regionAfter) && <RegionCompare size="lg" beforeFileId={pair.beforeFileId} afterFileId={pair.afterFileId} regionBefore={f.regionBefore} regionAfter={f.regionAfter} />}
          <div><label htmlFor={`ti-${f.id}`} className="text-xs font-semibold">Title</label><input id={`ti-${f.id}`} className="input mt-1 py-1.5" defaultValue={f.title} onBlur={(e) => e.target.value.trim() && e.target.value !== f.title && onUpdate({ title: e.target.value.trim() })} /></div>
          <div><div className="text-xs font-semibold">{originLabel[f.origin]}</div><p>{f.observation}</p></div>
          <div className="grid gap-2 sm:grid-cols-2">
            <div><label htmlFor={`cls-${f.id}`} className="text-xs font-semibold">Classification</label><select id={`cls-${f.id}`} className="input mt-1 py-1.5" value={f.classification} onChange={(e) => onUpdate({ classification: e.target.value as Classification })}>{(Object.keys(classMeta) as Classification[]).map((k) => <option key={k} value={k}>{classMeta[k].label}</option>)}</select></div>
            <div><label htmlFor={`cat-${f.id}`} className="text-xs font-semibold">Category</label><select id={`cat-${f.id}`} className="input mt-1 py-1.5" value={f.category} onChange={(e) => onUpdate({ category: e.target.value as CompareFinding['category'] })}>{COMPARE_CATEGORIES.map((k) => <option key={k.id} value={k.id}>{k.label}</option>)}</select></div>
            <div><label htmlFor={`bs-${f.id}`} className="text-xs font-semibold">Before</label><input id={`bs-${f.id}`} className="input mt-1 py-1.5" defaultValue={f.beforeState} placeholder="e.g. Grey secondary button" onBlur={(e) => e.target.value !== f.beforeState && onUpdate({ beforeState: e.target.value })} /></div>
            <div><label htmlFor={`as-${f.id}`} className="text-xs font-semibold">After</label><input id={`as-${f.id}`} className="input mt-1 py-1.5" defaultValue={f.afterState} placeholder="e.g. Blue primary button" onBlur={(e) => e.target.value !== f.afterState && onUpdate({ afterState: e.target.value })} /></div>
          </div>
          <div><label htmlFor={`imp-${f.id}`} className="text-xs font-semibold">Possible impact</label><textarea id={`imp-${f.id}`} className="input mt-1" rows={2} defaultValue={f.implication} placeholder="What effect might this change have on users?" onBlur={(e) => e.target.value !== f.implication && onUpdate({ implication: e.target.value })} /></div>
          {f.considerations && <p className="muted text-xs">{f.considerations}</p>}
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="ghost" className="text-red-700 dark:text-red-400" onClick={onDelete}><Trash2 className="size-3" aria-hidden />Delete</Button>
            {(['intentional', 'flagged', 'accepted'] as const).map((st) => <Button key={st} size="sm" variant={f.reviewStatus === st ? 'violet' : 'secondary'} aria-pressed={f.reviewStatus === st} onClick={() => onUpdate({ reviewStatus: f.reviewStatus === st ? 'open' : st })}>{st === 'intentional' ? 'Mark intentional' : st === 'flagged' ? 'Flag for review' : 'Accept'}</Button>)}
          </div>
          <div><label htmlFor={`note-${f.id}`} className="text-xs font-semibold">Explanation</label>
            <textarea id={`note-${f.id}`} className="input mt-1" rows={2} value={note} onChange={(e) => setNote(e.target.value)} onBlur={() => note !== f.note && onUpdate({ note })} placeholder="Why was this change made?" /></div>
          <div>
            <div className="text-xs font-semibold">Comments</div>
            <ul className="mt-1 space-y-1">{f.comments.map((cm) => <li key={cm.id} className="rounded bg-slate-50 p-2 text-xs dark:bg-slate-800/60"><span className="font-medium">{cm.author}</span> <span className="muted">{fmtDate(cm.at)}</span><div>{cm.text}</div></li>)}</ul>
            <form className="mt-2 flex gap-2" onSubmit={(e) => { e.preventDefault(); if (!comment.trim()) return; onUpdate({ comments: [...f.comments, { id: uid('cm_'), text: comment.trim(), at: Date.now(), author }] }); setComment(''); }}>
              <label htmlFor={`cc-${f.id}`} className="sr-only">Add a comment</label><input id={`cc-${f.id}`} className="input py-1.5" value={comment} onChange={(e) => setComment(e.target.value)} placeholder="Add a comment…" /><Button size="sm" variant="secondary" type="submit">Add</Button>
            </form>
          </div>
        </div>
      )}
    </li>
  );
}
