import { Plus, Trash2, X } from 'lucide-react';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type PointerEvent as RPointerEvent } from 'react';
import { CALLOUT, CLASS_ORDER, layoutCallouts, type Callout } from '../lib/callouts';
import { COMPARE_CATEGORIES, type Classification, type CompareFinding, type Comparison, type Region } from '../lib/types';
import { cx, uid } from '../lib/util';
import { RegionCompare, useFileUrl } from './media';
import { Button, Spinner, Tabs } from './ui';

interface Line { id: string; x1: number; y1: number; x2: number; y2: number; color: string }

/**
 * "What changed" board: the screen in the middle with numbered, colour-coded boxes, and an explanation card
 * for every change on the left and right, joined to its box by a leader line.
 */
export function CalloutBoard({ c, pairId, selected, onSelect, onUpdate, onAdd, onDelete }: {
  c: Comparison; pairId: string; selected: string | null; onSelect: (id: string | null) => void;
  onUpdate: (id: string, p: Partial<CompareFinding>) => void; onAdd: (f: CompareFinding) => void; onDelete: (id: string) => void;
}) {
  const pair = c.pairs.find((p) => p.id === pairId)!;
  const [screen, setScreen] = useState<'after' | 'before'>('after');
  const [draw, setDraw] = useState(false);
  const [drag, setDrag] = useState<{ x0: number; y0: number; x: number; y: number } | null>(null);
  const url = useFileUrl(screen === 'after' ? pair.afterFileId : pair.beforeFileId);
  const items = useMemo(() => layoutCallouts(c.findings, pairId, screen), [c.findings, pairId, screen]);
  const left = items.filter((i) => i.region && i.side === 'left');
  const right = items.filter((i) => i.region && i.side === 'right');
  const unpinned = items.filter((i) => !i.region);
  const sel = items.find((i) => i.f.id === selected);

  const wrap = useRef<HTMLDivElement>(null), center = useRef<HTMLDivElement>(null);
  const cards = useRef(new Map<string, HTMLElement>()), badges = useRef(new Map<string, HTMLElement>());
  const [lines, setLines] = useState<Line[]>([]);
  const measure = useCallback(() => {
    const w = wrap.current?.getBoundingClientRect(), img = center.current?.getBoundingClientRect();
    if (!w || !img) return;
    const out: Line[] = [];
    for (const it of items) {
      if (!it.region) continue;
      const card = cards.current.get(it.f.id)?.getBoundingClientRect(), b = badges.current.get(it.f.id)?.getBoundingClientRect();
      if (!card || !b) continue;
      const isLeft = it.side === 'left';
      // Only draw leader lines in the three-column layout (cards beside the image, not stacked under it).
      if (isLeft ? card.right > img.left + 1 : card.left < img.right - 1) continue;
      const r = (v: number) => Math.round(v * 2) / 2;
      out.push({ id: it.f.id, color: CALLOUT[it.f.classification].hex, x1: r((isLeft ? card.right : card.left) - w.left), y1: r(card.top + 21 - w.top), x2: r(b.left + b.width / 2 - w.left), y2: r(b.top + b.height / 2 - w.top) });
    }
    // Only update when something moved, otherwise measuring after every render would loop forever.
    setLines((prev) => (JSON.stringify(prev) === JSON.stringify(out) ? prev : out));
  }, [items]);
  useLayoutEffect(measure);
  useEffect(() => {
    const ro = new ResizeObserver(() => measure());
    if (wrap.current) ro.observe(wrap.current);
    return () => ro.disconnect();
  }, [measure]);

  const pos = (e: RPointerEvent) => { const r = e.currentTarget.getBoundingClientRect(); return { x: Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)), y: Math.min(1, Math.max(0, (e.clientY - r.top) / r.height)) }; };
  function finish() {
    if (!drag) return;
    const reg: Region = { x: Math.min(drag.x0, drag.x), y: Math.min(drag.y0, drag.y), w: Math.abs(drag.x - drag.x0), h: Math.abs(drag.y - drag.y0) };
    setDrag(null);
    if (!Object.values(reg).every(Number.isFinite) || reg.w < 0.01 || reg.h < 0.01) return;
    const f: CompareFinding = {
      id: uid('cf_'), pairId, origin: 'manual', reviewStatus: 'open', note: '', comments: [], title: 'New callout', classification: 'requires-review', category: 'layout',
      location: 'Marked by reviewer', regionBefore: reg, regionAfter: reg, beforeState: '', afterState: '', observation: 'Area marked by the reviewer.', implication: '', considerations: '', confidence: 'high',
    };
    onAdd(f); onSelect(f.id); setDraw(false);
  }

  const counts = CLASS_ORDER.map((k) => [k, items.filter((i) => i.f.classification === k).length] as const).filter(([, n]) => n > 0);
  const card = (it: Callout) => <CalloutCard key={it.f.id} it={it} pair={pair} active={selected === it.f.id} onClick={() => onSelect(selected === it.f.id ? null : it.f.id)} refFn={(el) => { if (el) cards.current.set(it.f.id, el); else cards.current.delete(it.f.id); }} />;

  return (
    <div>
      <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="text-lg font-semibold">{c.name} – what changed</h3>
          <p className="muted text-sm">{c.before.find((s) => s.fileId === pair.beforeFileId)?.name} → {c.after.find((s) => s.fileId === pair.afterFileId)?.name}{c.screenLabel ? ` · ${c.screenLabel}` : ''}</p>
        </div>
        <ul className="flex flex-wrap gap-x-4 gap-y-1 text-sm" aria-label="Legend">
          {(counts.length ? counts : CLASS_ORDER.slice(0, 4).map((k) => [k, 0] as const)).map(([k, n]) => <li key={k} className="flex items-center gap-1.5"><span className="size-3 rounded-full" style={{ background: CALLOUT[k].hex }} aria-hidden />{CALLOUT[k].label}{n ? <span className="muted">({n})</span> : null}</li>)}
        </ul>
      </div>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <Tabs label="Screen shown" value={screen} onChange={setScreen} items={[{ id: 'after', label: 'Updated (after)' }, { id: 'before', label: 'Original (before)' }]} />
        <Button size="sm" variant={draw ? 'violet' : 'secondary'} aria-pressed={draw} onClick={() => setDraw(!draw)}><Plus className="size-3" aria-hidden />{draw ? 'Drag a box on the screen…' : 'Add callout'}</Button>
        <span className="muted text-xs">Select a card or box to edit it. Numbers follow reading order.</span>
      </div>

      <div ref={wrap} className="relative grid gap-x-14 gap-y-4 lg:grid-cols-[minmax(200px,290px)_minmax(0,1fr)_minmax(200px,290px)]">
        <ol className="order-2 space-y-3 lg:order-1" aria-label="Callouts on the left">{left.map(card)}</ol>
        <div className="order-1 lg:order-2">
          <div ref={center} className="relative overflow-hidden rounded-lg border border-slate-200 shadow-sm dark:border-slate-700">
            {url === undefined ? <div className="flex h-64 items-center justify-center"><Spinner label="Loading screen…" /></div> : url === null ? <p className="muted p-6 text-sm">Image not available on this device.</p> : (
              <img src={url} alt={`${screen === 'after' ? 'Updated' : 'Original'} design with numbered callouts`} className="block w-full select-none" draggable={false} onLoad={measure} />
            )}
            {items.filter((i) => i.region).map((it) => {
              const r = it.region!, col = CALLOUT[it.f.classification].hex, act = selected === it.f.id;
              return (
                <button key={it.f.id} type="button" onClick={() => onSelect(act ? null : it.f.id)} aria-label={`Callout ${it.n}: ${it.f.title}`}
                  className={cx('absolute rounded-[3px] border-2 border-dashed', act && 'bg-yellow-200/30 shadow-[0_0_0_3px_rgba(250,204,21,0.7)]')}
                  style={{ left: `${r.x * 100}%`, top: `${r.y * 100}%`, width: `${Math.max(1.5, r.w * 100)}%`, height: `${Math.max(1.5, r.h * 100)}%`, borderColor: col }}>
                  <span ref={(el) => { if (el) badges.current.set(it.f.id, el); else badges.current.delete(it.f.id); }}
                    className="absolute top-1/2 flex size-6 -translate-y-1/2 items-center justify-center rounded-full text-[11px] font-bold text-white ring-2 ring-white"
                    style={{ background: col, [it.side === 'left' ? 'left' : 'right']: -12 }}>{it.n}</span>
                </button>
              );
            })}
            {draw && (
              <div className="absolute inset-0 cursor-crosshair bg-violet-500/5" onPointerDown={(e) => { try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* not a real pointer */ } const p = pos(e); setDrag({ x0: p.x, y0: p.y, x: p.x, y: p.y }); }}
                onPointerMove={(e) => { if (drag) { const p = pos(e); setDrag({ ...drag, x: p.x, y: p.y }); } }} onPointerUp={finish}>
                {drag && <div className="absolute border-2 border-dashed border-violet-600 bg-violet-500/10" style={{ left: `${Math.min(drag.x0, drag.x) * 100}%`, top: `${Math.min(drag.y0, drag.y) * 100}%`, width: `${Math.abs(drag.x - drag.x0) * 100}%`, height: `${Math.abs(drag.y - drag.y0) * 100}%` }} />}
              </div>
            )}
          </div>
        </div>
        <ol className="order-3 space-y-3" aria-label="Callouts on the right">{right.map(card)}</ol>
        <svg className="pointer-events-none absolute inset-0 hidden h-full w-full overflow-visible lg:block" aria-hidden>
          {lines.map((l) => <g key={l.id} opacity={selected && selected !== l.id ? 0.35 : 1}><line x1={l.x1} y1={l.y1} x2={l.x2} y2={l.y2} stroke={l.color} strokeWidth={selected === l.id ? 2.5 : 1.75} /><circle cx={l.x1} cy={l.y1} r={3.5} fill={l.color} /></g>)}
        </svg>
      </div>

      {items.length === 0 && <p className="muted mt-4 text-center text-sm">No changes on this pair yet. Use <strong>Add callout</strong> to mark an area by hand.</p>}
      {unpinned.length > 0 && (
        <div className="mt-6">
          <h4 className="mb-2 text-sm font-semibold">Not tied to one area</h4>
          <ol className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">{unpinned.map(card)}</ol>
        </div>
      )}
      {sel && <CalloutEditor key={sel.f.id} it={sel} pair={pair} onUpdate={(p) => onUpdate(sel.f.id, p)} onClose={() => onSelect(null)} onDelete={() => { if (confirm(`Delete callout ${sel.n}, “${sel.f.title}”?`)) { onDelete(sel.f.id); onSelect(null); } }} />}
    </div>
  );
}

function CalloutCard({ it, pair, active, onClick, refFn }: { it: Callout; pair: Comparison['pairs'][number]; active: boolean; onClick: () => void; refFn: (el: HTMLLIElement | null) => void }) {
  const m = CALLOUT[it.f.classification], f = it.f;
  const note = f.note || f.implication;
  return (
    <li ref={refFn}>
      <button type="button" onClick={onClick} aria-pressed={active}
        className={cx('w-full rounded-lg border-l-4 bg-white p-3 text-left shadow-sm ring-1 ring-slate-200 hover:ring-slate-300 dark:bg-slate-900 dark:ring-slate-700', active && 'ring-2 ring-yellow-400 hover:ring-yellow-400')}
        style={{ borderLeftColor: m.hex }}>
        <div className="flex items-center gap-2">
          <span className="flex size-6 shrink-0 items-center justify-center rounded-full text-[11px] font-bold text-white" style={{ background: m.hex }}>{it.n}</span>
          <span className="rounded px-1.5 py-0.5 text-[10px] font-bold tracking-wide" style={{ color: m.hex, background: `${m.hex}1a` }}>{m.chip}</span>
          <span className="min-w-0 truncate text-sm font-semibold" title={f.title}>{f.title}</span>
        </div>
        {(f.beforeState || f.afterState) ? (
          <dl className="mt-2 grid grid-cols-[48px_1fr] gap-x-2 gap-y-1 text-xs">
            <dt className="pt-px text-[10px] font-medium tracking-wide text-slate-500 uppercase">Before</dt><dd className="text-slate-800 dark:text-slate-200">{f.beforeState || '—'}</dd>
            <dt className="pt-px text-[10px] font-medium tracking-wide text-slate-500 uppercase">After</dt><dd className="text-slate-800 dark:text-slate-200">{f.afterState || '—'}</dd>
          </dl>
        ) : <p className="muted mt-2 text-xs">{f.observation}</p>}
        {f.origin !== 'manual' && (f.regionBefore || f.regionAfter) && <div className="mt-2"><RegionCompare beforeFileId={pair.beforeFileId} afterFileId={pair.afterFileId} regionBefore={f.regionBefore} regionAfter={f.regionAfter} /></div>}
        {note && <p className="mt-2 text-[11px] text-slate-500 italic dark:text-slate-400">{note}</p>}
      </button>
    </li>
  );
}

function CalloutEditor({ it, pair, onUpdate, onClose, onDelete }: { it: Callout; pair: Comparison['pairs'][number]; onUpdate: (p: Partial<CompareFinding>) => void; onClose: () => void; onDelete: () => void }) {
  const f = it.f;
  const blur = (k: 'title' | 'beforeState' | 'afterState' | 'note') => (e: { target: { value: string } }) => { if (e.target.value !== f[k]) onUpdate({ [k]: e.target.value }); };
  return (
    <section aria-label={`Edit callout ${it.n}`} className="mt-6 rounded-lg border border-slate-200 p-4 dark:border-slate-700" style={{ borderTop: `4px solid ${CALLOUT[f.classification].hex}` }}>
      <div className="mb-3 flex items-center justify-between gap-2">
        <h4 className="font-semibold">Edit callout {it.n}</h4>
        <div className="flex gap-1">
          <Button size="sm" variant="ghost" className="text-red-700 dark:text-red-400" onClick={onDelete}><Trash2 className="size-3" aria-hidden />Delete</Button>
          <Button size="sm" variant="ghost" onClick={onClose} aria-label="Close editor"><X className="size-4" /></Button>
        </div>
      </div>
      {(f.regionBefore || f.regionAfter) && <div className="mb-3"><RegionCompare size="lg" beforeFileId={pair.beforeFileId} afterFileId={pair.afterFileId} regionBefore={f.regionBefore} regionAfter={f.regionAfter} /></div>}
      <div className="grid gap-3 md:grid-cols-2">
        <div className="md:col-span-2"><label htmlFor="ce-t" className="text-xs font-semibold">Title (what this element is)</label><input id="ce-t" className="input mt-1" defaultValue={f.title} onBlur={blur('title')} placeholder="e.g. Primary CTA" /></div>
        <div><label htmlFor="ce-c" className="text-xs font-semibold">Classification</label>
          <select id="ce-c" className="input mt-1" value={f.classification} onChange={(e) => onUpdate({ classification: e.target.value as Classification })}>{CLASS_ORDER.map((k) => <option key={k} value={k}>{CALLOUT[k].label}</option>)}</select></div>
        <div><label htmlFor="ce-k" className="text-xs font-semibold">Category</label>
          <select id="ce-k" className="input mt-1" value={f.category} onChange={(e) => onUpdate({ category: e.target.value as CompareFinding['category'] })}>{COMPARE_CATEGORIES.map((k) => <option key={k.id} value={k.id}>{k.label}</option>)}</select></div>
        <div><label htmlFor="ce-b" className="text-xs font-semibold">Before</label><textarea id="ce-b" className="input mt-1" rows={2} defaultValue={f.beforeState} onBlur={blur('beforeState')} placeholder="How it looked or read before" /></div>
        <div><label htmlFor="ce-a" className="text-xs font-semibold">After</label><textarea id="ce-a" className="input mt-1" rows={2} defaultValue={f.afterState} onBlur={blur('afterState')} placeholder="How it looks or reads now" /></div>
        <div className="md:col-span-2"><label htmlFor="ce-n" className="text-xs font-semibold">Explanation</label><textarea id="ce-n" className="input mt-1" rows={2} defaultValue={f.note} onBlur={blur('note')} placeholder="Why it changed, or what needs deciding" /></div>
      </div>
      <p className="muted mt-2 text-xs">Changes save when you leave a field. They appear on the board and in the PDF report.</p>
    </section>
  );
}
