import { ArrowLeft, ArrowRight } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { DropZone, FileTile } from '../components/media';
import { PRODUCT_CATEGORIES, ProjectPicker } from '../components/ProjectPicker';
import { Alert, Button, Card, Field, PageHeader, ProgressSteps, StepList } from '../components/ui';
import { guidelinesFor, runAudit, type ProgressStep } from '../lib/auditEngine';
import { toScreen } from '../lib/files';
import { getState, saveAudit, useStore } from '../lib/store';
import { AUDIT_CATEGORIES, type Audit, type AuditCategory, type GuidelineMode, type GuidelineCollection } from '../lib/types';
import { cx, uid } from '../lib/util';
import { CollectionModal } from './Guidelines';

const STEPS = ['Create audit', 'Upload design', 'Guidelines', 'Categories', 'Review & start'];
const MODES: { id: GuidelineMode; title: string; body: string }[] = [
  { id: 'both', title: 'Both Generic + Organisation-Specific', body: 'Recommended. Industry standards plus your own rules — findings are labelled by source.' },
  { id: 'generic', title: 'Generic Guidelines', body: 'WCAG accessibility, Nielsen Norman heuristics, typography, layout, forms and navigation best practice.' },
  { id: 'organisation', title: 'Organisation-Specific Guidelines', body: 'Only the rules from your selected guideline collections.' },
];

function newAudit(mode: GuidelineMode): Audit {
  return { id: uid('aud_'), name: '', projectId: '', description: '', productCategory: '', screens: [], mode, collectionIds: [], categories: AUDIT_CATEGORIES.map((c) => c.id), url: '', step: 0, status: 'draft', aiStatus: 'not-run', checks: [], coverage: [], findings: [], guidelineSnapshot: [], createdAt: Date.now(), updatedAt: Date.now() };
}

export default function AuditNew() {
  const [params] = useSearchParams();
  const nav = useNavigate();
  const s = useStore((x) => x);
  const draftId = params.get('draft');
  const [a, setA] = useState<Audit>(() => (draftId && getState().audits.find((x) => x.id === draftId)) || newAudit(getState().settings.defaultMode));
  const [errors, setErrors] = useState<string[]>([]);
  const [progress, setProgress] = useState<ProgressStep[] | null>(null);
  const [collModal, setCollModal] = useState<GuidelineCollection | null>(null);
  const dirty = useRef(false);
  const errRef = useRef<HTMLDivElement>(null);

  // Persist the draft so unfinished work survives navigation, reloads and going offline.
  useEffect(() => {
    if (!dirty.current || progress) return;
    const t = setTimeout(() => saveAudit({ ...a, status: 'draft' }), 400);
    return () => clearTimeout(t);
  }, [a, progress]);
  const upd = (p: Partial<Audit>) => { dirty.current = true; setA((x) => ({ ...x, ...p })); setErrors([]); };

  const guidelines = guidelinesFor(a, s);
  function validate(step: number): string[] {
    const e: string[] = [];
    if (step === 0 && !a.name.trim()) e.push('Enter an audit name.');
    if (step === 1 && !a.screens.length) e.push('Upload at least one screen.');
    if (step === 2 && a.mode !== 'generic' && !a.collectionIds.length) e.push('Select at least one organisation guideline collection, or switch to Generic Guidelines.');
    if (step === 3 && !a.categories.length) e.push('Select at least one audit category.');
    return e;
  }
  function go(step: number) {
    if (step > a.step) for (let i = a.step; i < step; i++) { const e = validate(i); if (e.length) { setErrors(e); setTimeout(() => errRef.current?.focus()); return; } }
    upd({ step });
  }
  async function start() {
    for (let i = 0; i < 4; i++) { const e = validate(i); if (e.length) { setErrors(e); upd({ step: i }); return; } }
    const saved = { ...a, status: 'running' as const, name: a.name.trim() };
    await saveAudit(saved);
    setProgress([]);
    try {
      const done = await runAudit(saved.id, setProgress);
      nav(`/audit/${done.id}`);
    } catch (e) { setErrors([(e as Error).message]); setProgress(null); }
  }

  if (progress) return (
    <div className="mx-auto max-w-xl">
      <PageHeader eyebrow="Design Audit" title={`Auditing “${a.name}”`} description="This only takes a moment." />
      <Card><ProgressSteps steps={progress} /></Card>
    </div>
  );

  const orgColls = s.collections;
  return (
    <div className="mx-auto max-w-4xl">
      <PageHeader eyebrow="Design Audit" title={draftId ? 'Continue audit' : 'New audit'} description="Your progress is saved automatically as a draft on this device." />
      <StepList steps={STEPS} current={a.step} onStep={go} />
      {errors.length > 0 && <div ref={errRef} tabIndex={-1} className="mb-4 outline-none"><Alert kind="error" title="Please fix the following">{errors.map((e) => <div key={e}>{e}</div>)}</Alert></div>}

      {a.step === 0 && (
        <Card title="Create an audit">
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="sm:col-span-2"><Field label="Audit name" htmlFor="an"><input id="an" className="input" value={a.name} onChange={(e) => upd({ name: e.target.value })} placeholder="e.g. Checkout flow – Q3 redesign" required aria-required /></Field></div>
            <Field label="Project" htmlFor="ap"><ProjectPicker id="ap" value={a.projectId} onChange={(projectId) => upd({ projectId })} /></Field>
            <Field label="Product or screen category" htmlFor="ac"><select id="ac" className="input" value={a.productCategory} onChange={(e) => upd({ productCategory: e.target.value })}><option value="">Not specified</option>{PRODUCT_CATEGORIES.map((c) => <option key={c}>{c}</option>)}</select></Field>
            <div className="sm:col-span-2"><Field label="Description (optional)" htmlFor="ad" hint="Who uses this screen and what they are trying to do. Included in the report."><textarea id="ad" className="input" rows={3} value={a.description} onChange={(e) => upd({ description: e.target.value })} /></Field></div>
          </div>
        </Card>
      )}

      {a.step === 1 && (
        <div className="space-y-4">
          <Card title="Upload design screens">
            <DropZone id="audit-files" label="Drop your design screens here" onFiles={(fs) => upd({ screens: [...a.screens, ...fs.map(toScreen)] })} />
            {a.screens.length > 0 && (
              <ul className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {a.screens.map((sc, i) => (
                  <FileTile key={sc.fileId} fileId={sc.fileId} name={sc.name} meta={`${sc.width}×${sc.height}px`}
                    onRemove={() => upd({ screens: a.screens.filter((_, j) => j !== i) })}
                    onReplace={(f) => upd({ screens: a.screens.map((x, j) => (j === i ? toScreen(f) : x)) })}>
                    <label className="mt-2 flex items-center gap-2 text-xs"><span className="muted">Export scale</span>
                      <select className="input w-auto py-0.5 text-xs" value={sc.scale} onChange={(e) => upd({ screens: a.screens.map((x, j) => (j === i ? { ...x, scale: Number(e.target.value) as 1 | 2 | 3 } : x)) })}>
                        <option value={1}>1x</option><option value={2}>2x</option><option value={3}>3x</option>
                      </select></label>
                  </FileTile>
                ))}
              </ul>
            )}
          </Card>
        </div>
      )}

      {a.step === 2 && (
        <Card title="Select guideline mode">
          <fieldset><legend className="sr-only">Guideline mode</legend>
            <div className="grid gap-3 md:grid-cols-3">
              {MODES.map((m) => (
                <label key={m.id} className={cx('cursor-pointer rounded-lg border-2 p-4', a.mode === m.id ? 'border-blue-700 bg-blue-50 dark:bg-blue-950/40' : 'border-slate-200 hover:border-slate-300 dark:border-slate-700')}>
                  <input type="radio" name="mode" className="sr-only" checked={a.mode === m.id} onChange={() => upd({ mode: m.id })} />
                  <span className="block font-medium">{m.title}</span><span className="muted mt-1 block text-sm">{m.body}</span>
                </label>
              ))}
            </div>
          </fieldset>
          {a.mode !== 'generic' && (
            <div className="mt-5">
              <h3 className="text-sm font-semibold">Organisation guideline collections</h3>
              {orgColls.length === 0 ? (
                <Alert kind="info" className="mt-2">You don't have any organisation guidelines yet. <button type="button" className="font-medium underline" onClick={() => setCollModal({ id: uid('col_'), name: '', description: '', brand: '', createdAt: Date.now(), updatedAt: Date.now(), documents: [] })}>Create a collection</button> now and add rules in the <Link to="/guidelines" className="font-medium underline">Guideline Library</Link>.</Alert>
              ) : (
                <ul className="mt-2 space-y-2">
                  {orgColls.map((c) => {
                    const n = s.orgGuidelines.filter((g) => g.collectionId === c.id && g.enabled).length;
                    return <li key={c.id}><label className="flex items-center gap-3 text-sm"><input type="checkbox" className="size-4" checked={a.collectionIds.includes(c.id)} onChange={(e) => upd({ collectionIds: e.target.checked ? [...a.collectionIds, c.id] : a.collectionIds.filter((x) => x !== c.id) })} /><span className="font-medium">{c.name}</span><span className="muted">{n} enabled rule{n === 1 ? '' : 's'}</span></label></li>;
                  })}
                </ul>
              )}
            </div>
          )}
          <p className="muted mt-4 text-xs">{guidelines.length} guidelines currently in scope ({guidelines.filter((g) => g.source === 'generic').length} generic, {guidelines.filter((g) => g.source === 'organisation').length} organisation).</p>
          <CollectionModal value={collModal} onClose={() => setCollModal(null)} onSaved={(c) => upd({ collectionIds: [...a.collectionIds, c.id] })} />
        </Card>
      )}

      {a.step === 3 && (
        <Card title="Select audit categories" actions={<label className="flex items-center gap-2 text-sm"><input type="checkbox" className="size-4" checked={a.categories.length === AUDIT_CATEGORIES.length} onChange={(e) => upd({ categories: e.target.checked ? AUDIT_CATEGORIES.map((c) => c.id) : [] })} />Select all</label>}>
          <fieldset><legend className="sr-only">Audit categories</legend>
            <div className="grid gap-2 sm:grid-cols-2">
              {AUDIT_CATEGORIES.map((c) => {
                const n = guidelinesFor({ ...a, categories: [c.id] }, s).length;
                return <label key={c.id} className="flex items-center gap-3 rounded-md border border-slate-200 px-3 py-2.5 text-sm dark:border-slate-700"><input type="checkbox" className="size-4" checked={a.categories.includes(c.id)} onChange={(e) => upd({ categories: e.target.checked ? [...a.categories, c.id] : a.categories.filter((x) => x !== c.id) as AuditCategory[] })} /><span className="flex-1 font-medium">{c.label}</span><span className="muted text-xs">{n} guideline{n === 1 ? '' : 's'}</span></label>;
              })}
            </div>
          </fieldset>
        </Card>
      )}

      {a.step === 4 && (
        <div className="space-y-4">
          <Card title="Review audit">
            <dl className="grid gap-x-6 gap-y-3 text-sm sm:grid-cols-[180px_1fr]">
              <dt className="muted">Audit name</dt><dd className="font-medium">{a.name}</dd>
              <dt className="muted">Project</dt><dd>{s.projects.find((p) => p.id === a.projectId)?.name ?? 'No project'}</dd>
              <dt className="muted">Uploaded screens</dt><dd>{a.screens.length ? a.screens.map((x) => x.name).join(', ') : '—'}</dd>
              <dt className="muted">Guideline mode</dt><dd>{MODES.find((m) => m.id === a.mode)?.title}</dd>
              <dt className="muted">Guideline collections</dt><dd>{a.mode === 'generic' ? 'Generic library only' : a.collectionIds.map((id) => s.collections.find((c) => c.id === id)?.name).join(', ')}</dd>
              <dt className="muted">Audit categories</dt><dd>{a.categories.map((c) => AUDIT_CATEGORIES.find((x) => x.id === c)?.label).join(', ')}</dd>
              <dt className="muted">Guidelines in scope</dt><dd>{guidelines.length}</dd>
            </dl>
          </Card>
          <Card title="What happens next">
            <ul className="space-y-1 text-sm">
              <li>✓ Measured checks run on this device: image resolution, viewport and your organisation's colour palette.</li>
              <li>✓ A review checklist is built from the {guidelines.length} guidelines in scope. Work through it on the results page, marking each guideline Pass, Issue found or Not applicable.</li>
              <li>✓ Use the Contrast inspector to measure text contrast and log issues as findings.</li>
            </ul>
            <p className="muted mt-3 text-xs">Everything stays on this device. Nothing is uploaded.</p>
          </Card>
        </div>
      )}

      <div className="mt-6 flex justify-between">
        <Button variant="secondary" onClick={() => (a.step === 0 ? nav('/audit') : go(a.step - 1))}><ArrowLeft className="size-4" aria-hidden />{a.step === 0 ? 'Cancel' : 'Back'}</Button>
        {a.step < 4 ? <Button onClick={() => go(a.step + 1)}>Next<ArrowRight className="size-4" aria-hidden /></Button> : <Button onClick={start}>Start Audit</Button>}
      </div>
    </div>
  );
}
