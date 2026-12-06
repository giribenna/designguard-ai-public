import { BookOpen, ClipboardPaste, FileUp, Pencil, Plus, Trash2 } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Alert, Badge, Button, Card, EmptyState, Field, Modal, PageHeader, SeverityBadge, Spinner, Tabs } from '../components/ui';
import { extractDocumentText } from '../lib/files';
import { GENERIC_GUIDELINES } from '../lib/genericGuidelines';
import { parseGuidelineText, type RuleDraft } from '../lib/guidelineParser';
import { deleteCollection, deleteGuideline, saveCollection, saveGuidelines, updateSettings, useStore } from '../lib/store';
import { AUDIT_CATEGORIES, SEVERITIES, type AuditCategory, type Guideline, type GuidelineCollection, type Severity } from '../lib/types';
import { cx, uid } from '../lib/util';

const catLabel = (c: string) => AUDIT_CATEGORIES.find((x) => x.id === c)?.label ?? c;

export default function Guidelines() {
  const [params] = useSearchParams();
  const focus = params.get('focus') ?? '';
  const [tab, setTab] = useState<'generic' | 'org'>(focus && !focus.startsWith('gen:') ? 'org' : 'generic');
  return (
    <>
      <PageHeader title="Guideline Library" description="Generic standards and your organisation's own rules are kept separate. Audits clearly label which source each finding comes from." />
      <div className="mb-4"><Tabs label="Guideline source" value={tab} onChange={setTab} items={[{ id: 'generic', label: 'Generic guidelines' }, { id: 'org', label: 'Organisation guidelines' }]} /></div>
      {tab === 'generic' ? <GenericLibrary focus={focus} /> : <OrgLibrary focus={focus} />}
    </>
  );
}

function GenericLibrary({ focus }: { focus: string }) {
  const disabled = useStore((s) => s.settings.disabledGeneric);
  const [q, setQ] = useState(''); const [cat, setCat] = useState('');
  const list = GENERIC_GUIDELINES.filter((g) => (!cat || g.category === cat) && (!q || (g.name + g.description + g.reference).toLowerCase().includes(q.toLowerCase())));
  useEffect(() => { if (focus) document.getElementById(focus)?.scrollIntoView({ block: 'center' }); }, [focus]);
  const toggle = (id: string) => updateSettings({ disabledGeneric: disabled.includes(id) ? disabled.filter((x) => x !== id) : [...disabled, id] });
  return (
    <Card>
      <div className="mb-4 flex flex-wrap gap-3">
        <div className="w-64"><label htmlFor="gq" className="sr-only">Search generic guidelines</label><input id="gq" className="input" placeholder="Search guidelines…" value={q} onChange={(e) => setQ(e.target.value)} /></div>
        <div><label htmlFor="gc" className="sr-only">Category</label><select id="gc" className="input" value={cat} onChange={(e) => setCat(e.target.value)}><option value="">All categories</option>{AUDIT_CATEGORIES.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}</select></div>
        <p className="muted self-center text-xs">{list.length} guidelines · Summaries are paraphrased; consult the cited source for normative text.</p>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead className="muted border-b border-slate-200 text-xs dark:border-slate-800"><tr><th className="py-2 pr-3 font-medium">Guideline</th><th className="py-2 pr-3 font-medium">Category</th><th className="py-2 pr-3 font-medium">Source</th><th className="py-2 pr-3 font-medium">Default severity</th><th className="py-2 font-medium">Use in audits</th></tr></thead>
          <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
            {list.map((g) => (
              <tr key={g.id} id={g.id} className={cx(focus === g.id && 'bg-yellow-50 dark:bg-yellow-950/30')}>
                <td className="py-2.5 pr-3 align-top"><div className="font-medium">{g.name}</div><div className="muted text-xs">{g.description}</div><div className="mt-0.5 text-xs text-slate-500">Expected: {g.expected}</div></td>
                <td className="py-2.5 pr-3 align-top whitespace-nowrap">{catLabel(g.category)}</td>
                <td className="py-2.5 pr-3 align-top text-xs">{g.reference}</td>
                <td className="py-2.5 pr-3 align-top"><SeverityBadge s={g.severity} /></td>
                <td className="py-2.5 align-top"><input type="checkbox" className="size-4" checked={!disabled.includes(g.id)} onChange={() => toggle(g.id)} aria-label={`Use “${g.name}” in audits`} /></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Card>
  );
}

const emptyRule = (collectionId: string): Guideline => ({ id: uid('org:'), collectionId, name: '', description: '', category: 'visual-design', source: 'organisation', severity: 'medium', rationale: '', expected: '', enabled: true, updatedAt: Date.now(), origin: 'Manual' });

function OrgLibrary({ focus }: { focus: string }) {
  const { collections, orgGuidelines } = useStore((s) => s);
  const focusColl = orgGuidelines.find((g) => g.id === focus)?.collectionId;
  const [sel, setSel] = useState<string>(focusColl ?? collections[0]?.id ?? '');
  useEffect(() => { if (!collections.some((c) => c.id === sel)) setSel(collections[0]?.id ?? ''); }, [collections, sel]);
  const [collModal, setCollModal] = useState<GuidelineCollection | null>(null);
  const [ruleModal, setRuleModal] = useState<Guideline | null>(null);
  const [importOpen, setImportOpen] = useState<'file' | 'paste' | null>(null);
  const [q, setQ] = useState(''); const [cat, setCat] = useState('');
  const coll = collections.find((c) => c.id === sel);
  const rules = orgGuidelines.filter((g) => g.collectionId === sel && (!cat || g.category === cat) && (!q || (g.name + g.description).toLowerCase().includes(q.toLowerCase()))).sort((a, b) => a.category.localeCompare(b.category) || a.name.localeCompare(b.name));
  const newColl = (): GuidelineCollection => ({ id: uid('col_'), name: '', description: '', brand: '', createdAt: Date.now(), updatedAt: Date.now(), documents: [] });

  if (!collections.length) return (
    <>
      <EmptyState icon={<BookOpen className="size-8" />} title="No organisation guidelines yet" body="Create a collection for a brand, product or organisation, then upload a guideline document, paste rules or add them manually." action={<Button onClick={() => setCollModal(newColl())}><Plus className="size-4" />New collection</Button>} />
      <CollectionModal value={collModal} onClose={() => setCollModal(null)} onSaved={(c) => setSel(c.id)} />
    </>
  );
  return (
    <div className="grid gap-6 lg:grid-cols-[260px_1fr]">
      <Card title="Collections" actions={<Button size="sm" variant="secondary" onClick={() => setCollModal(newColl())}><Plus className="size-3" />New</Button>} bodyClass="p-2">
        <ul className="space-y-0.5">
          {collections.map((c) => (
            <li key={c.id}><button type="button" onClick={() => setSel(c.id)} aria-current={sel === c.id} className={cx('w-full rounded-md px-3 py-2 text-left text-sm', sel === c.id ? 'bg-slate-200/70 font-medium dark:bg-slate-800' : 'hover:bg-slate-100 dark:hover:bg-slate-800/60')}>
              {c.name}<span className="muted block text-xs">{orgGuidelines.filter((g) => g.collectionId === c.id).length} rules{c.brand ? ` · ${c.brand}` : ''}</span></button></li>
          ))}
        </ul>
      </Card>
      {coll && (
        <div className="space-y-4">
          <Card title={<div><h2 className="font-semibold">{coll.name}</h2>{coll.description && <p className="muted text-xs">{coll.description}</p>}</div>}
            actions={<div className="flex gap-1"><Button size="sm" variant="ghost" onClick={() => setCollModal(coll)}><Pencil className="size-3" />Edit</Button>
              <Button size="sm" variant="ghost" className="text-red-700 dark:text-red-400" onClick={async () => { if (confirm(`Delete “${coll.name}” and its ${orgGuidelines.filter((g) => g.collectionId === coll.id).length} rules? Past audits keep their results.`)) await deleteCollection(coll.id); }}><Trash2 className="size-3" />Delete</Button></div>}>
            <div className="flex flex-wrap gap-2">
              <Button size="sm" onClick={() => setRuleModal(emptyRule(coll.id))}><Plus className="size-3" />Add rule</Button>
              <Button size="sm" variant="secondary" onClick={() => setImportOpen('file')}><FileUp className="size-3" />Upload document</Button>
              <Button size="sm" variant="secondary" onClick={() => setImportOpen('paste')}><ClipboardPaste className="size-3" />Paste guidelines</Button>
            </div>
            {coll.documents.length > 0 && <p className="muted mt-3 text-xs">Imported documents: {coll.documents.map((d) => `${d.name} (${d.ruleCount} rules)`).join(', ')}</p>}
          </Card>
          <Card>
            <div className="mb-3 flex flex-wrap gap-3">
              <div className="w-60"><label htmlFor="oq" className="sr-only">Search rules</label><input id="oq" className="input" placeholder="Search rules…" value={q} onChange={(e) => setQ(e.target.value)} /></div>
              <div><label htmlFor="oc" className="sr-only">Category</label><select id="oc" className="input" value={cat} onChange={(e) => setCat(e.target.value)}><option value="">All categories</option>{AUDIT_CATEGORIES.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}</select></div>
            </div>
            {rules.length === 0 ? <p className="muted py-6 text-center text-sm">No rules {q || cat ? 'match your filters' : 'in this collection yet'}.</p> : (
              <ul className="divide-y divide-slate-200 dark:divide-slate-800">
                {rules.map((g) => (
                  <li key={g.id} className={cx('flex flex-wrap items-start gap-3 py-3', focus === g.id && 'bg-yellow-50 dark:bg-yellow-950/30', !g.enabled && 'opacity-60')}>
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2"><span className="font-medium">{g.name}</span><SeverityBadge s={g.severity} /><Badge>{catLabel(g.category)}</Badge>{!g.enabled && <Badge>Disabled</Badge>}</div>
                      <p className="muted mt-0.5 text-sm">{g.description}</p>
                      {g.expected && <p className="mt-0.5 text-xs text-slate-500">Expected: {g.expected}</p>}
                      <p className="mt-0.5 text-xs text-slate-500">Source: {coll.name}{g.origin ? ` · ${g.origin}` : ''}</p>
                    </div>
                    <div className="flex items-center gap-1">
                      <label className="flex items-center gap-1.5 text-xs"><input type="checkbox" className="size-4" checked={g.enabled} onChange={() => saveGuidelines([{ ...g, enabled: !g.enabled }])} />Enabled</label>
                      <Button size="sm" variant="ghost" onClick={() => setRuleModal(g)} aria-label={`Edit ${g.name}`}><Pencil className="size-3" /></Button>
                      <Button size="sm" variant="ghost" onClick={() => { if (confirm(`Delete rule “${g.name}”?`)) deleteGuideline(g.id); }} aria-label={`Delete ${g.name}`}><Trash2 className="size-3 text-red-700 dark:text-red-400" /></Button>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>
      )}
      <CollectionModal value={collModal} onClose={() => setCollModal(null)} onSaved={(c) => setSel(c.id)} />
      <RuleModal value={ruleModal} onClose={() => setRuleModal(null)} />
      {coll && <ImportModal mode={importOpen} coll={coll} onClose={() => setImportOpen(null)} />}
    </div>
  );
}

export function CollectionModal({ value, onClose, onSaved }: { value: GuidelineCollection | null; onClose: () => void; onSaved?: (c: GuidelineCollection) => void }) {
  const [v, setV] = useState<GuidelineCollection | null>(value);
  useEffect(() => setV(value), [value]);
  const [err, setErr] = useState('');
  if (!v) return null;
  const save = async () => { if (!v.name.trim()) { setErr('Give the collection a name.'); return; } await saveCollection({ ...v, name: v.name.trim() }); onSaved?.(v); onClose(); };
  return (
    <Modal open={!!value} onClose={onClose} title={v.createdAt === v.updatedAt && !v.name ? 'New guideline collection' : 'Edit collection'} footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button onClick={save}>Save collection</Button></>}>
      <div className="space-y-3">
        <Field label="Collection name" htmlFor="cn"><input id="cn" className="input" value={v.name} onChange={(e) => { setV({ ...v, name: e.target.value }); setErr(''); }} placeholder="e.g. Acme Design System 3.0" aria-invalid={!!err} aria-describedby={err ? 'cn-err' : undefined} /></Field>
        {err && <p id="cn-err" className="text-sm text-red-700 dark:text-red-400">{err}</p>}
        <Field label="Brand / product (optional)" htmlFor="cb"><input id="cb" className="input" value={v.brand} onChange={(e) => setV({ ...v, brand: e.target.value })} /></Field>
        <Field label="Description (optional)" htmlFor="cd"><textarea id="cd" className="input" rows={2} value={v.description} onChange={(e) => setV({ ...v, description: e.target.value })} /></Field>
      </div>
    </Modal>
  );
}

function RuleModal({ value, onClose }: { value: Guideline | null; onClose: () => void }) {
  const [v, setV] = useState<Guideline | null>(value);
  const [err, setErr] = useState('');
  useEffect(() => { setV(value); setErr(''); }, [value]);
  if (!v) return null;
  const save = async () => { if (!v.name.trim() || !v.description.trim()) { setErr('Name and description are required.'); return; } await saveGuidelines([{ ...v, rationale: v.rationale || v.description }]); onClose(); };
  return (
    <Modal open={!!value} onClose={onClose} size="lg" title={v.name ? 'Edit rule' : 'Add rule'} footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button onClick={save}>Save rule</Button></>}>
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="sm:col-span-2"><Field label="Rule name" htmlFor="rn"><input id="rn" className="input" value={v.name} onChange={(e) => setV({ ...v, name: e.target.value })} placeholder="e.g. Primary buttons use Brand Blue #0B5FFF" /></Field></div>
        <div className="sm:col-span-2"><Field label="Description" htmlFor="rd" hint="Include exact values (hex colours, px sizes) where possible — hex colours enable the automatic palette check."><textarea id="rd" className="input" rows={3} value={v.description} onChange={(e) => setV({ ...v, description: e.target.value })} /></Field></div>
        <Field label="Category" htmlFor="rc"><select id="rc" className="input" value={v.category} onChange={(e) => setV({ ...v, category: e.target.value as AuditCategory })}>{AUDIT_CATEGORIES.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}</select></Field>
        <Field label="Severity / priority" htmlFor="rs"><select id="rs" className="input" value={v.severity} onChange={(e) => setV({ ...v, severity: e.target.value as Severity })}>{SEVERITIES.map((s) => <option key={s} value={s}>{s[0].toUpperCase() + s.slice(1)}</option>)}</select></Field>
        <div className="sm:col-span-2"><Field label="Rule explanation (why it exists)" htmlFor="rr"><textarea id="rr" className="input" rows={2} value={v.rationale} onChange={(e) => setV({ ...v, rationale: e.target.value })} /></Field></div>
        <div className="sm:col-span-2"><Field label="Expected behaviour" htmlFor="re"><textarea id="re" className="input" rows={2} value={v.expected} onChange={(e) => setV({ ...v, expected: e.target.value })} /></Field></div>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" className="size-4" checked={v.enabled} onChange={(e) => setV({ ...v, enabled: e.target.checked })} />Enabled</label>
      </div>
      {err && <Alert kind="error" className="mt-3">{err}</Alert>}
    </Modal>
  );
}

function ImportModal({ mode, coll, onClose }: { mode: 'file' | 'paste' | null; coll: GuidelineCollection; onClose: () => void }) {
  const [text, setText] = useState(''); const [docName, setDocName] = useState('');
  const [drafts, setDrafts] = useState<RuleDraft[] | null>(null);
  const [busy, setBusy] = useState(false); const [err, setErr] = useState('');
  useEffect(() => { setText(''); setDrafts(null); setErr(''); setDocName(''); }, [mode]);
  const included = useMemo(() => drafts?.filter((d) => d.include).length ?? 0, [drafts]);
  async function onFile(f?: File) {
    if (!f) return; setBusy(true); setErr('');
    try { const t = await extractDocumentText(f); setDocName(f.name); setText(t); const d = parseGuidelineText(t); setDrafts(d); if (!d.length) setErr('No rule-like statements were found. Try pasting the relevant section instead, or add rules manually.'); }
    catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  }
  async function save() {
    if (!drafts) return;
    const now = Date.now();
    const gs: Guideline[] = drafts.filter((d) => d.include).map((d) => ({ id: uid('org:'), collectionId: coll.id, name: d.name, description: d.description, category: d.category, severity: d.severity, source: 'organisation', rationale: d.description, expected: '', enabled: true, updatedAt: now, origin: `${docName || 'Pasted text'}${d.section ? ` › ${d.section}` : ''}` }));
    await saveGuidelines(gs);
    await saveCollection({ ...coll, documents: [...coll.documents, { name: docName || 'Pasted text', importedAt: now, ruleCount: gs.length }] });
    onClose();
  }
  const upd = (i: number, p: Partial<RuleDraft>) => setDrafts((ds) => ds!.map((d, j) => (j === i ? { ...d, ...p } : d)));
  return (
    <Modal open={!!mode} onClose={onClose} size="lg" title={mode === 'file' ? `Upload guideline document to “${coll.name}”` : `Paste guidelines into “${coll.name}”`}
      footer={drafts ? <><Button variant="secondary" onClick={() => setDrafts(null)}>Back</Button><Button onClick={save} disabled={!included}>Add {included} rule{included === 1 ? '' : 's'}</Button></> : mode === 'paste' ? <><Button variant="secondary" onClick={onClose}>Cancel</Button><Button disabled={!text.trim()} onClick={() => { const d = parseGuidelineText(text); setDrafts(d); if (!d.length) setErr('No rule-like statements were found. Use one rule per line or bullet.'); }}>Extract rules</Button></> : undefined}>
      {!drafts && mode === 'file' && (
        <div>
          <p className="muted mb-3 text-sm">Supported: PDF, DOCX, TXT, MD. The document is read on this device; extracted rules are shown for your review before anything is saved.</p>
          <input type="file" accept=".pdf,.docx,.txt,.md,.markdown,text/plain,application/pdf" aria-label="Guideline document" onChange={(e) => onFile(e.target.files?.[0])} className="block text-sm file:mr-3 file:rounded-md file:border-0 file:bg-blue-700 file:px-3 file:py-2 file:text-sm file:font-medium file:text-white" />
          {busy && <div className="mt-3"><Spinner label="Reading document…" /></div>}
        </div>
      )}
      {!drafts && mode === 'paste' && (
        <Field label="Guideline text" htmlFor="pt" hint="One rule per line or bullet. Headings are used to group and categorise rules.">
          <textarea id="pt" className="input font-mono" rows={12} value={text} onChange={(e) => setText(e.target.value)} placeholder={'## Colour\n- Primary actions must use Brand Blue #0B5FFF\n- Never place white text on Sunshine Yellow #FFD400\n\n## Typography\n- Body text should be 16px Inter Regular'} />
        </Field>
      )}
      {err && <Alert kind="warning" className="mt-3">{err}</Alert>}
      {drafts && drafts.length > 0 && (
        <div>
          <p className="muted mb-3 text-sm">{drafts.length} candidate rules found{docName ? ` in ${docName}` : ''}. Untick anything that isn't a rule and adjust category or severity.</p>
          <ul className="divide-y divide-slate-200 dark:divide-slate-800">
            {drafts.map((d, i) => (
              <li key={i} className="flex flex-wrap items-start gap-3 py-2">
                <input type="checkbox" className="mt-1 size-4" checked={d.include} onChange={(e) => upd(i, { include: e.target.checked })} aria-label={`Include rule ${i + 1}`} />
                <div className="min-w-0 flex-1 text-sm">
                  <label className="sr-only" htmlFor={`dn${i}`}>Rule name</label>
                  <input id={`dn${i}`} className="input py-1 font-medium" value={d.name} onChange={(e) => upd(i, { name: e.target.value })} />
                  <p className="muted mt-1 text-xs">{d.description}</p>
                </div>
                <select aria-label="Category" className="input w-auto py-1 text-xs" value={d.category} onChange={(e) => upd(i, { category: e.target.value as AuditCategory })}>{AUDIT_CATEGORIES.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}</select>
                <select aria-label="Severity" className="input w-auto py-1 text-xs" value={d.severity} onChange={(e) => upd(i, { severity: e.target.value as Severity })}>{SEVERITIES.map((s) => <option key={s} value={s}>{s}</option>)}</select>
              </li>
            ))}
          </ul>
        </div>
      )}
    </Modal>
  );
}
