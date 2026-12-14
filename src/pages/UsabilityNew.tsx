import { ArrowDown, ArrowLeft, ArrowRight, ArrowUp, ClipboardPaste, FileUp, Plus } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { DropZone, FileTile } from '../components/media';
import { ProjectPicker } from '../components/ProjectPicker';
import { Alert, Badge, Button, Card, Field, PageHeader, ProgressSteps, StepList } from '../components/ui';
import type { ProgressStep } from '../lib/auditEngine';
import { toScreen } from '../lib/files';
import { getState, saveUsability, useStore } from '../lib/store';
import type { GuidelineCollection, UsabilityCheckId, UsabilityReview } from '../lib/types';
import { measureOf, newUsability, orgRulesFor, runUsability } from '../lib/usabilityEngine';
import { HEURISTICS, HEURISTIC_CITATION, PATTERNS, USABILITY_CHECKS } from '../lib/usabilityRules';
import { uid } from '../lib/util';
import { CollectionModal, ImportModal } from './Guidelines';

const STEPS = ['Create check', 'Upload screens', 'Rules', 'Review & start'];

export default function UsabilityNew() {
  const [params] = useSearchParams();
  const nav = useNavigate();
  const s = useStore((x) => x);
  const draftId = params.get('draft');
  const [u, setU] = useState<UsabilityReview>(() => (draftId && getState().usability.find((x) => x.id === draftId)) || newUsability());
  const [errors, setErrors] = useState<string[]>([]);
  const [progress, setProgress] = useState<ProgressStep[] | null>(null);
  const [collModal, setCollModal] = useState<GuidelineCollection | null>(null);
  const [importInto, setImportInto] = useState<{ coll: GuidelineCollection; mode: 'file' | 'paste' } | null>(null);
  const dirty = useRef(false);
  const errRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!dirty.current || progress) return;
    const t = setTimeout(() => saveUsability({ ...u, status: 'draft' }), 400);
    return () => clearTimeout(t);
  }, [u, progress]);
  const upd = (p: Partial<UsabilityReview>) => { dirty.current = true; setU((x) => ({ ...x, ...p })); setErrors([]); };

  const org = orgRulesFor(u, s);
  const measurable = org.filter((g) => measureOf(g)).length;
  function validate(step: number): string[] {
    const e: string[] = [];
    if (step === 0 && !u.name.trim()) e.push('Enter a name for this usability check.');
    if (step === 1 && !u.screens.length) e.push('Upload at least one screen.');
    if (step === 2 && !u.checks.length && !u.walkthrough && !u.patterns && !u.collectionIds.length) e.push('Turn on at least one automatic check, the heuristic walkthrough, or an organisation rule collection.');
    return e;
  }
  function go(step: number) {
    if (step > u.step) for (let i = u.step; i < step; i++) { const e = validate(i); if (e.length) { setErrors(e); setTimeout(() => errRef.current?.focus()); return; } }
    upd({ step });
  }
  async function start() {
    for (let i = 0; i < 3; i++) { const e = validate(i); if (e.length) { setErrors(e); upd({ step: i }); return; } }
    const saved = { ...u, status: 'running' as const, name: u.name.trim() };
    await saveUsability(saved);
    setProgress([]);
    try { const done = await runUsability(saved.id, setProgress); nav(`/usability/${done.id}`); }
    catch (e) { setErrors([(e as Error).message]); setProgress(null); }
  }
  const move = (i: number, d: -1 | 1) => { const a = [...u.screens]; const j = i + d; if (j < 0 || j >= a.length) return; [a[i], a[j]] = [a[j], a[i]]; upd({ screens: a }); };
  const toggleCheck = (id: UsabilityCheckId) => upd({ checks: u.checks.includes(id) ? u.checks.filter((x) => x !== id) : [...u.checks, id] });

  if (progress) return (
    <div className="mx-auto max-w-xl">
      <PageHeader eyebrow="Usability Check" title={`Checking “${u.name}”`} description="This only takes a moment." />
      <Card><ProgressSteps steps={progress} /></Card>
    </div>
  );

  return (
    <div className="mx-auto max-w-4xl">
      <PageHeader eyebrow="Usability Check" title={draftId ? 'Continue usability check' : 'New usability check'} description="Your progress is saved automatically as a draft on this device." />
      <StepList steps={STEPS} current={u.step} onStep={go} />
      {errors.length > 0 && <div ref={errRef} tabIndex={-1} className="mb-4 outline-none"><Alert kind="error" title="Please fix the following">{errors.map((e) => <div key={e}>{e}</div>)}</Alert></div>}

      {u.step === 0 && (
        <Card title="Create a usability check">
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="sm:col-span-2"><Field label="Name" htmlFor="un"><input id="un" className="input" value={u.name} onChange={(e) => upd({ name: e.target.value })} placeholder="e.g. Claims submission – mobile" aria-required /></Field></div>
            <Field label="Project" htmlFor="up"><ProjectPicker id="up" value={u.projectId} onChange={(projectId) => upd({ projectId })} /></Field>
            <div className="sm:col-span-2"><Field label="What are people trying to do? (optional)" htmlFor="ut" hint="The task you will check the flow against, e.g. “Submit a claim with one photo in under 2 minutes”."><input id="ut" className="input" value={u.task} onChange={(e) => upd({ task: e.target.value })} /></Field></div>
            <div className="sm:col-span-2"><Field label="Who uses it and in what context? (optional)" htmlFor="ud" hint="Included in the report."><textarea id="ud" className="input" rows={3} value={u.description} onChange={(e) => upd({ description: e.target.value })} /></Field></div>
          </div>
        </Card>
      )}

      {u.step === 1 && (
        <Card title="Upload screens in task order">
          <DropZone id="usa-files" tone="teal" label="Drop your screens here" onFiles={(fs) => upd({ screens: [...u.screens, ...fs.map(toScreen)] })} />
          {u.screens.length > 0 && (
            <>
              <p className="muted mt-4 text-xs">The order below is the order people move through the task. Use the arrows to change it; it is used for the task-flow check.</p>
              <ol className="mt-2 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {u.screens.map((sc, i) => (
                  <FileTile key={sc.fileId} fileId={sc.fileId} name={`${i + 1}. ${sc.name}`} meta={`${sc.width}×${sc.height}px`}
                    onRemove={() => upd({ screens: u.screens.filter((_, j) => j !== i) })}
                    onReplace={(f) => upd({ screens: u.screens.map((x, j) => (j === i ? toScreen(f) : x)) })}>
                    <div className="mt-2 flex flex-wrap items-center gap-2 text-xs">
                      <label className="flex items-center gap-1.5"><span className="muted">Export scale</span>
                        <select className="input w-auto py-0.5 text-xs" value={sc.scale} onChange={(e) => upd({ screens: u.screens.map((x, j) => (j === i ? { ...x, scale: Number(e.target.value) as 1 | 2 | 3 } : x)) })}>
                          <option value={1}>1x</option><option value={2}>2x</option><option value={3}>3x</option>
                        </select></label>
                      <span className="ml-auto flex gap-1">
                        <Button size="sm" variant="ghost" disabled={i === 0} onClick={() => move(i, -1)} aria-label={`Move ${sc.name} earlier`}><ArrowUp className="size-3" /></Button>
                        <Button size="sm" variant="ghost" disabled={i === u.screens.length - 1} onClick={() => move(i, 1)} aria-label={`Move ${sc.name} later`}><ArrowDown className="size-3" /></Button>
                      </span>
                    </div>
                  </FileTile>
                ))}
              </ol>
            </>
          )}
        </Card>
      )}

      {u.step === 2 && (
        <div className="space-y-4">
          <Card title="Generic usability rules (built in)">
            <fieldset><legend className="text-sm font-semibold">Automatic checks <span className="muted font-normal">· measured from pixels, no AI</span></legend>
              <ul className="mt-2 grid gap-2 sm:grid-cols-2">
                {USABILITY_CHECKS.map((c) => (
                  <li key={c.id}><label className="flex h-full gap-3 rounded-md border border-slate-200 p-3 text-sm dark:border-slate-700">
                    <input type="checkbox" className="mt-0.5 size-4" checked={u.checks.includes(c.id)} onChange={() => toggleCheck(c.id)} />
                    <span><span className="block font-medium">{c.name}</span><span className="muted block text-xs">{c.what}</span><span className="mt-1 block text-[11px] text-slate-500">Source: {c.citation}</span></span>
                  </label></li>
                ))}
              </ul>
            </fieldset>
            <fieldset className="mt-5"><legend className="text-sm font-semibold">Guided review</legend>
              <div className="mt-2 grid gap-2 sm:grid-cols-2">
                <label className="flex gap-3 rounded-md border border-slate-200 p-3 text-sm dark:border-slate-700"><input type="checkbox" className="mt-0.5 size-4" checked={u.walkthrough} onChange={(e) => upd({ walkthrough: e.target.checked })} />
                  <span><span className="block font-medium">Heuristic walkthrough</span><span className="muted block text-xs">Rate each screen 0–4 on {HEURISTICS.length} heuristics and pin issues on the screen.</span><span className="mt-1 block text-[11px] text-slate-500">Source: {HEURISTIC_CITATION}</span></span></label>
                <label className="flex gap-3 rounded-md border border-slate-200 p-3 text-sm dark:border-slate-700"><input type="checkbox" className="mt-0.5 size-4" checked={u.patterns} onChange={(e) => upd({ patterns: e.target.checked })} />
                  <span><span className="block font-medium">Common pattern checklist</span><span className="muted block text-xs">{PATTERNS.length} checks for forms, navigation, feedback, empty states and errors.</span><span className="mt-1 block text-[11px] text-slate-500">Sources: WCAG 2.2, Nielsen Norman Group</span></span></label>
              </div>
            </fieldset>
          </Card>
          <Card title="Organisation-specific rules" actions={<Button size="sm" variant="secondary" onClick={() => setCollModal({ id: uid('col_'), name: '', description: '', brand: '', createdAt: Date.now(), updatedAt: Date.now(), documents: [] })}><Plus className="size-3" />New collection</Button>}>
            <p className="muted text-sm">Use rules from your design system and documentation. Import TXT, MD, JSON, CSV, PDF or DOCX files (several at once) or paste text, and name each source so findings cite it. Rules with values are checked automatically; the rest become checklist items.</p>
            {s.collections.length === 0 ? (
              <Alert kind="info" className="mt-3">No organisation rules yet. Create a collection, for example “WSA Design System”, then import your files into it.</Alert>
            ) : (
              <ul className="mt-3 space-y-2">
                {s.collections.map((c) => {
                  const rules = s.orgGuidelines.filter((g) => g.collectionId === c.id && g.enabled);
                  const auto = rules.filter((g) => measureOf(g)).length;
                  const sources = [...new Set(rules.map((g) => g.sourceName).filter(Boolean))];
                  return (
                    <li key={c.id} className="rounded-md border border-slate-200 p-3 text-sm dark:border-slate-700">
                      <div className="flex flex-wrap items-center gap-3">
                        <label className="flex flex-1 items-center gap-3"><input type="checkbox" className="size-4" checked={u.collectionIds.includes(c.id)} onChange={(e) => upd({ collectionIds: e.target.checked ? [...u.collectionIds, c.id] : u.collectionIds.filter((x) => x !== c.id) })} />
                          <span><span className="font-medium">{c.name}</span> <span className="muted">· {rules.length} rule{rules.length === 1 ? '' : 's'} ({auto} automatic, {rules.length - auto} checklist)</span></span></label>
                        <Button size="sm" variant="ghost" onClick={() => setImportInto({ coll: c, mode: 'file' })}><FileUp className="size-3" />Import files</Button>
                        <Button size="sm" variant="ghost" onClick={() => setImportInto({ coll: c, mode: 'paste' })}><ClipboardPaste className="size-3" />Paste</Button>
                      </div>
                      {sources.length > 0 && <div className="mt-2 flex flex-wrap gap-1">{sources.map((x) => <Badge key={x}>{x}</Badge>)}</div>}
                    </li>
                  );
                })}
              </ul>
            )}
            <p className="muted mt-3 text-xs">To type rules by hand or edit them, use the <Link to="/guidelines" className="font-medium underline">Guideline Library</Link>. Your progress here is saved.</p>
          </Card>
          <CollectionModal value={collModal} onClose={() => setCollModal(null)} onSaved={(c) => upd({ collectionIds: [...u.collectionIds, c.id] })} />
          {importInto && <ImportModal mode={importInto.mode} coll={importInto.coll} onClose={() => { if (!u.collectionIds.includes(importInto.coll.id)) upd({ collectionIds: [...u.collectionIds, importInto.coll.id] }); setImportInto(null); }} />}
        </div>
      )}

      {u.step === 3 && (
        <div className="space-y-4">
          <Card title="Review">
            <dl className="grid gap-x-6 gap-y-3 text-sm sm:grid-cols-[200px_1fr]">
              <dt className="muted">Name</dt><dd className="font-medium">{u.name}</dd>
              <dt className="muted">Project</dt><dd>{s.projects.find((p) => p.id === u.projectId)?.name ?? 'No project'}</dd>
              <dt className="muted">Task</dt><dd>{u.task || '—'}</dd>
              <dt className="muted">Screens (task order)</dt><dd>{u.screens.map((x, i) => `${i + 1}. ${x.name}`).join(' → ') || '—'}</dd>
              <dt className="muted">Automatic checks</dt><dd>{u.checks.length ? USABILITY_CHECKS.filter((c) => u.checks.includes(c.id)).map((c) => c.name).join(', ') : 'None'}</dd>
              <dt className="muted">Guided review</dt><dd>{[u.walkthrough && 'Heuristic walkthrough', u.patterns && 'Pattern checklist', 'Task flow', '5-second test'].filter(Boolean).join(', ')}</dd>
              <dt className="muted">Organisation rules</dt><dd>{u.collectionIds.length ? `${org.length} rule(s) from ${u.collectionIds.map((id) => s.collections.find((c) => c.id === id)?.name).join(', ')}: ${measurable} automatic, ${org.length - measurable} checklist` : 'None'}</dd>
            </dl>
          </Card>
          <Alert kind="info" title="What to expect">Automatic checks are estimates from pixels and point to likely risks; confirm each one. The walkthrough, task flow and 5-second test are guided by you. Nothing leaves this device.</Alert>
        </div>
      )}

      <div className="mt-6 flex justify-between">
        <Button variant="secondary" onClick={() => (u.step === 0 ? nav('/usability') : go(u.step - 1))}><ArrowLeft className="size-4" aria-hidden />{u.step === 0 ? 'Cancel' : 'Back'}</Button>
        {u.step < 3 ? <Button variant="teal" onClick={() => go(u.step + 1)}>Next<ArrowRight className="size-4" aria-hidden /></Button> : <Button variant="teal" onClick={start}>Start usability check</Button>}
      </div>
    </div>
  );
}
