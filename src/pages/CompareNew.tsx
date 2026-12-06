import { ArrowLeft, ArrowRight } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { DropZone, FileTile, Thumb } from '../components/media';
import { PRODUCT_CATEGORIES, ProjectPicker } from '../components/ProjectPicker';
import { Alert, Button, Card, Field, PageHeader, ProgressSteps, StepList } from '../components/ui';
import type { ProgressStep } from '../lib/auditEngine';
import { runComparison } from '../lib/compareEngine';
import { toScreen } from '../lib/files';
import { getState, saveComparison, useStore } from '../lib/store';
import type { Comparison, Pair, Screen } from '../lib/types';
import { uid } from '../lib/util';

const STEPS = ['Create comparison', 'Original / Before', 'Updated / After', 'Match screens', 'Review & compare'];

function blank(): Comparison {
  return { id: uid('cmp_'), name: '', projectId: '', description: '', screenLabel: '', before: [], after: [], pairs: [], step: 0, status: 'draft', aiStatus: 'not-run', unchanged: [], findings: [], annotations: [], createdAt: Date.now(), updatedAt: Date.now() };
}
/** Keep valid existing matches; pair remaining screens in upload order. */
function rematch(c: Comparison): Pair[] {
  const bIds = new Set(c.before.map((s) => s.fileId)), aIds = new Set(c.after.map((s) => s.fileId));
  const kept = c.pairs.filter((p) => bIds.has(p.beforeFileId) && aIds.has(p.afterFileId));
  const usedB = new Set(kept.map((p) => p.beforeFileId)), usedA = new Set(kept.map((p) => p.afterFileId));
  const freeB = c.before.filter((s) => !usedB.has(s.fileId)), freeA = c.after.filter((s) => !usedA.has(s.fileId));
  const extra = freeB.slice(0, freeA.length).map((b, i) => ({ id: uid('pair_'), beforeFileId: b.fileId, afterFileId: freeA[i].fileId, viewportDiffers: false, note: '' }));
  return [...kept, ...extra];
}
const aspectDiff = (a?: Screen, b?: Screen) => a && b ? Math.abs(a.width / a.height - b.width / b.height) / (a.width / a.height) : 0;

export default function CompareNew() {
  const [params] = useSearchParams();
  const nav = useNavigate();
  const s = useStore((x) => x);
  const draftId = params.get('draft');
  const [c, setC] = useState<Comparison>(() => (draftId && getState().comparisons.find((x) => x.id === draftId)) || blank());
  const [errors, setErrors] = useState<string[]>([]);
  const [progress, setProgress] = useState<ProgressStep[] | null>(null);
  const dirty = useRef(false);
  useEffect(() => { if (!dirty.current || progress) return; const t = setTimeout(() => saveComparison({ ...c, status: 'draft' }), 400); return () => clearTimeout(t); }, [c, progress]);
  const upd = (p: Partial<Comparison>) => { dirty.current = true; setErrors([]); setC((x) => { const n = { ...x, ...p }; if (p.before || p.after) n.pairs = rematch(n); return n; }); };

  function validate(step: number) {
    const e: string[] = [];
    if (step === 0 && !c.name.trim()) e.push('Enter a comparison name.');
    if (step === 1 && !c.before.length) e.push('Upload at least one original / before screen.');
    if (step === 2 && !c.after.length) e.push('Upload at least one updated / after screen.');
    if (step === 3 && !c.pairs.length) e.push('Match at least one original screen to an updated screen.');
    if (step === 3 && c.pairs.length > 6) e.push('Compare at most 6 screen pairs at a time.');
    return e;
  }
  function go(step: number) {
    if (step > c.step) for (let i = c.step; i < step; i++) { const e = validate(i); if (e.length) { setErrors(e); return; } }
    upd({ step });
  }
  function setMatch(beforeId: string, afterId: string) {
    dirty.current = true;
    setC((x) => {
      let pairs = x.pairs.filter((p) => p.beforeFileId !== beforeId && (afterId === '' || p.afterFileId !== afterId));
      if (afterId) pairs = [...pairs, { id: x.pairs.find((p) => p.beforeFileId === beforeId)?.id ?? uid('pair_'), beforeFileId: beforeId, afterFileId: afterId, viewportDiffers: false, note: '' }];
      return { ...x, pairs };
    });
  }
  const updPair = (id: string, p: Partial<Pair>) => { dirty.current = true; setC((x) => ({ ...x, pairs: x.pairs.map((q) => (q.id === id ? { ...q, ...p } : q)) })); };

  async function start() {
    for (let i = 0; i < 4; i++) { const e = validate(i); if (e.length) { setErrors(e); upd({ step: i }); return; } }
    const saved = { ...c, name: c.name.trim(), status: 'running' as const };
    await saveComparison(saved);
    setProgress([]);
    try { const done = await runComparison(saved.id, setProgress); nav(`/compare/${done.id}`); }
    catch (e) { setErrors([(e as Error).message]); setProgress(null); }
  }

  if (progress) return <div className="mx-auto max-w-xl"><PageHeader eyebrow="Design Comparison Studio" title={`Comparing “${c.name}”`} description="You can leave this page; you'll be notified when it finishes." /><Card><ProgressSteps steps={progress} /></Card></div>;

  return (
    <div className="mx-auto max-w-4xl">
      <PageHeader eyebrow="Design Comparison Studio" title={draftId ? 'Continue comparison' : 'New comparison'} description="Comparisons never start an audit and never modify your uploaded designs. Progress is saved as a draft automatically." />
      <StepList steps={STEPS} current={c.step} onStep={go} />
      {errors.length > 0 && <Alert kind="error" className="mb-4" title="Please fix the following">{errors.map((e) => <div key={e}>{e}</div>)}</Alert>}

      {c.step === 0 && (
        <Card title="Create comparison">
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="sm:col-span-2"><Field label="Comparison name" htmlFor="cn"><input id="cn" className="input" value={c.name} onChange={(e) => upd({ name: e.target.value })} placeholder="e.g. Pricing page v1 vs v2" /></Field></div>
            <Field label="Project" htmlFor="cp"><ProjectPicker id="cp" value={c.projectId} onChange={(projectId) => upd({ projectId })} /></Field>
            <Field label="Product or screen" htmlFor="cs"><input id="cs" className="input" list="prod-cats" value={c.screenLabel} onChange={(e) => upd({ screenLabel: e.target.value })} placeholder="e.g. Checkout – payment step" /><datalist id="prod-cats">{PRODUCT_CATEGORIES.map((p) => <option key={p} value={p} />)}</datalist></Field>
            <div className="sm:col-span-2"><Field label="Description (optional)" htmlFor="cd" hint="What was the goal of the update? This helps judge whether changes help."><textarea id="cd" className="input" rows={3} value={c.description} onChange={(e) => upd({ description: e.target.value })} /></Field></div>
          </div>
        </Card>
      )}
      {(c.step === 1 || c.step === 2) && (() => {
        const side = c.step === 1 ? 'before' : 'after';
        const list = c[side];
        return (
          <Card title={side === 'before' ? 'Original / Before Design' : 'Updated / After Design'}>
            <DropZone id={`cmp-${side}`} tone="violet" label={side === 'before' ? 'Original / Before Design' : 'Updated / After Design'} onFiles={(fs) => upd({ [side]: [...list, ...fs.map(toScreen)] } as Partial<Comparison>)} />
            {list.length > 0 && (
              <ul className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {list.map((sc, i) => <FileTile key={sc.fileId} fileId={sc.fileId} name={sc.name} meta={`${sc.width}×${sc.height}px`} onRemove={() => upd({ [side]: list.filter((_, j) => j !== i) } as Partial<Comparison>)} onReplace={(f) => upd({ [side]: list.map((x, j) => (j === i ? toScreen(f) : x)) } as Partial<Comparison>)} />)}
              </ul>
            )}
          </Card>
        );
      })()}
      {c.step === 3 && (
        <Card title="Match screens">
          <p className="muted mb-4 text-sm">Pair each original screen with its updated version. Leave a screen unmatched if it has no equivalent — unrelated screens are never compared.</p>
          <ul className="space-y-4">
            {c.before.map((b) => {
              const p = c.pairs.find((x) => x.beforeFileId === b.fileId);
              const a = c.after.find((x) => x.fileId === p?.afterFileId);
              const mismatch = aspectDiff(b, a) > 0.08;
              return (
                <li key={b.fileId} className="rounded-lg border border-slate-200 p-3 dark:border-slate-700">
                  <div className="grid items-start gap-3 sm:grid-cols-[1fr_1fr]">
                    <div><div className="text-xs font-semibold text-slate-500 uppercase">Before</div><Thumb fileId={b.fileId} alt={b.name} className="mt-1 h-28 rounded border border-slate-200 dark:border-slate-700" /><div className="mt-1 truncate text-sm">{b.name}</div></div>
                    <div><label htmlFor={`m-${b.fileId}`} className="text-xs font-semibold text-slate-500 uppercase">After</label>
                      {a ? <Thumb fileId={a.fileId} alt={a.name} className="mt-1 h-28 rounded border border-slate-200 dark:border-slate-700" /> : <div className="checker mt-1 flex h-28 items-center justify-center rounded text-xs text-slate-500">Not compared</div>}
                      <select id={`m-${b.fileId}`} className="input mt-1" value={p?.afterFileId ?? ''} onChange={(e) => setMatch(b.fileId, e.target.value)}>
                        <option value="">Not compared</option>
                        {c.after.map((x) => <option key={x.fileId} value={x.fileId} disabled={c.pairs.some((q) => q.afterFileId === x.fileId && q.beforeFileId !== b.fileId)}>{x.name}</option>)}
                      </select></div>
                  </div>
                  {p && (
                    <div className="mt-3 grid gap-2 sm:grid-cols-[auto_1fr] sm:items-center">
                      <label className="flex items-center gap-2 text-sm"><input type="checkbox" className="size-4" checked={p.viewportDiffers} onChange={(e) => updPair(p.id, { viewportDiffers: e.target.checked })} />Layout or viewport intentionally differs</label>
                      <div><label htmlFor={`n-${p.id}`} className="sr-only">Note</label><input id={`n-${p.id}`} className="input py-1.5" placeholder="Note for this pair (optional)" value={p.note} onChange={(e) => updPair(p.id, { note: e.target.value })} /></div>
                      {mismatch && !p.viewportDiffers && <Alert kind="warning" className="sm:col-span-2">These screens have different proportions ({b.width}×{b.height} vs {a!.width}×{a!.height}). If they are different viewports, tick “intentionally differs” — the pixel diff will be less reliable.</Alert>}
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
          {c.after.filter((x) => !c.pairs.some((p) => p.afterFileId === x.fileId)).length > 0 && <p className="muted mt-3 text-xs">Unmatched updated screens: {c.after.filter((x) => !c.pairs.some((p) => p.afterFileId === x.fileId)).map((x) => x.name).join(', ')}</p>}
        </Card>
      )}
      {c.step === 4 && (
        <div className="space-y-4">
          <Card title="Review comparison">
            <dl className="grid gap-x-6 gap-y-3 text-sm sm:grid-cols-[180px_1fr]">
              <dt className="muted">Name</dt><dd className="font-medium">{c.name}</dd>
              <dt className="muted">Project</dt><dd>{s.projects.find((p) => p.id === c.projectId)?.name ?? 'No project'}</dd>
              <dt className="muted">Original screens</dt><dd>{c.before.length}</dd>
              <dt className="muted">Updated screens</dt><dd>{c.after.length}</dd>
              <dt className="muted">Matched pairs</dt><dd><ul>{c.pairs.map((p) => <li key={p.id}>{c.before.find((x) => x.fileId === p.beforeFileId)?.name} → {c.after.find((x) => x.fileId === p.afterFileId)?.name}{p.viewportDiffers ? ' (viewport differs)' : ''}</li>)}</ul></dd>
            </dl>
          </Card>
          <Card title="What happens next">
            <ul className="space-y-1 text-sm">
              <li>✓ Each pair is compared pixel by pixel on this device, and changed areas are marked automatically.</li>
              <li>✓ On the results page, review each change in the side-by-side, slider, overlay or difference view, then classify it as an improvement, potential regression, neutral change or one that needs review.</li>
            </ul>
            <p className="muted mt-3 text-xs">Everything stays on this device. Nothing is uploaded.</p>
          </Card>
        </div>
      )}
      <div className="mt-6 flex justify-between">
        <Button variant="secondary" onClick={() => (c.step === 0 ? nav('/compare') : go(c.step - 1))}><ArrowLeft className="size-4" aria-hidden />{c.step === 0 ? 'Cancel' : 'Back'}</Button>
        {c.step < 4 ? <Button variant="violet" onClick={() => go(c.step + 1)}>Next<ArrowRight className="size-4" aria-hidden /></Button> : <Button variant="violet" onClick={start}>Compare Designs</Button>}
      </div>
    </div>
  );
}
