import { ImageOff, Minus, Plus, Trash2, Upload, X } from 'lucide-react';
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { ACCEPT_DESIGNS, fileUrl, importDesignFiles, loadImage } from '../lib/files';
import { cropCanvas } from '../lib/pixels';
import { padRegion } from '../lib/regionDescribe';
import type { Region, StoredFile } from '../lib/types';
import { cx } from '../lib/util';
import { Alert, Spinner } from './ui';

export function useFileUrl(id: string | undefined) {
  const [u, setU] = useState<string | null | undefined>(undefined);
  useEffect(() => { let on = true; setU(undefined); if (id) fileUrl(id).then((x) => on && setU(x)); return () => { on = false; }; }, [id]);
  return u;
}

export function Thumb({ fileId, alt, className }: { fileId: string; alt: string; className?: string }) {
  const u = useFileUrl(fileId);
  if (u === null) return <div className={cx('checker flex items-center justify-center', className)}><ImageOff className="size-5 text-slate-400" aria-label="File not available locally" /></div>;
  return <div className={cx('checker overflow-hidden', className)}>{u && <img src={u} alt={alt} className="h-full w-full object-contain object-top" />}</div>;
}

export interface Marker { id: string; region: Region; label: string; tone?: string; active?: boolean; /** Number shown on the badge (defaults to its position in the list). */ num?: number }

/** Screen image with optional region markers (normalised coordinates). */
export function ScreenImage({ fileId, alt, markers = [], onMarker, onClickImage, children, className, imgClass }: {
  fileId: string; alt: string; markers?: Marker[]; onMarker?: (id: string) => void; onClickImage?: (x: number, y: number) => void; children?: ReactNode; className?: string; imgClass?: string;
}) {
  const u = useFileUrl(fileId);
  const activeRef = useRef<HTMLButtonElement>(null);
  const active = markers.find((m) => m.active)?.id;
  useEffect(() => { activeRef.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); }, [active]);
  if (u === null) return <div className="checker flex h-48 items-center justify-center rounded"><span className="muted text-sm">Image not available on this device</span></div>;
  return (
    <div className={cx('relative inline-block w-full', className)}>
      {u ? <img src={u} alt={alt} draggable={false} className={cx('block w-full select-none', onClickImage && 'cursor-crosshair', imgClass)}
        onClick={(e) => { if (!onClickImage) return; const r = e.currentTarget.getBoundingClientRect(); onClickImage((e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height); }} /> : <div className="checker h-64 animate-pulse" />}
      {markers.map((m, i) => (
        <button key={m.id} type="button" ref={m.active ? activeRef : undefined} onClick={() => onMarker?.(m.id)} aria-label={`Marker ${m.num ?? i + 1}: ${m.label}`} title={m.label}
          className={cx('absolute rounded-sm border-2 transition-shadow', m.tone ?? 'border-orange-500', m.active ? 'z-10 bg-yellow-300/25 shadow-[0_0_0_4px_rgba(250,204,21,0.6)]' : 'bg-transparent hover:bg-white/10')}
          style={{ left: `${m.region.x * 100}%`, top: `${m.region.y * 100}%`, width: `${Math.max(1.5, m.region.w * 100)}%`, height: `${Math.max(1.5, m.region.h * 100)}%` }}>
          <span className={cx('absolute -top-2.5 -left-2.5 flex size-5 items-center justify-center rounded-full text-[10px] font-bold text-white', m.active ? 'bg-yellow-600' : 'bg-slate-900')}>{m.num ?? i + 1}</span>
        </button>
      ))}
      {children}
    </div>
  );
}

const ZOOM_MIN = 0.25, ZOOM_MAX = 8;

/**
 * Full-window viewer for a screen: zoom (buttons, keys + / - / 0, Ctrl or pinch + scroll), pan (drag or scroll),
 * clickable markers. Esc or the close button closes it.
 */
export function ScreenViewer({ open, onClose, fileId, title, markers = [], onMarker, toolbar, footer, overlay }: {
  open: boolean; onClose: () => void; fileId: string; title: string; markers?: Marker[]; onMarker?: (id: string) => void; toolbar?: ReactNode; footer?: ReactNode;
  /** Drawn over the screen, e.g. a heat overlay. Positioned relative to the image. */
  overlay?: ReactNode;
}) {
  const dlg = useRef<HTMLDialogElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const u = useFileUrl(open ? fileId : undefined);
  const [nat, setNat] = useState<{ w: number; h: number } | null>(null);
  const [view, setView] = useState<{ w: number; h: number }>({ w: 0, h: 0 });
  const [zoom, setZoom] = useState(1); // 1 = whole screen fits the window
  const anchor = useRef<{ fx: number; fy: number; px: number; py: number } | null>(null);
  const drag = useRef<{ x: number; y: number; sl: number; st: number; moved: boolean } | null>(null);

  useEffect(() => { const d = dlg.current; if (!d) return; if (open && !d.open) d.showModal(); else if (!open && d.open) d.close(); }, [open]);
  useEffect(() => { setZoom(1); }, [fileId, open]);
  useEffect(() => {
    setNat(null);
    if (!u) return;
    const img = new Image(); img.onload = () => setNat({ w: img.naturalWidth, h: img.naturalHeight }); img.src = u;
  }, [u]);
  useEffect(() => {
    const el = box.current; if (!el || !open) return;
    const ro = new ResizeObserver(() => setView({ w: el.clientWidth, h: el.clientHeight }));
    ro.observe(el); return () => ro.disconnect();
  }, [open]);

  const PAD = 24;
  const fit = nat && view.w ? Math.min((view.w - 2 * PAD) / nat.w, (view.h - 2 * PAD) / nat.h) : 0;
  const width = nat ? nat.w * fit * zoom : 0;
  const actual = nat && fit ? 1 / fit : 1; // zoom value that shows the screen at 100% (1 image pixel = 1 screen pixel)

  /** Changes zoom keeping the point under (px, py) — relative to the viewport — in place. */
  const zoomTo = useCallback((z: number, px?: number, py?: number) => {
    const el = box.current; if (!el) return;
    const nz = Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, z));
    const cxp = px ?? el.clientWidth / 2, cyp = py ?? el.clientHeight / 2;
    const content = el.firstElementChild as HTMLElement | null;
    if (content) {
      const r = content.getBoundingClientRect(), b = el.getBoundingClientRect();
      anchor.current = { fx: (b.left + cxp - r.left) / r.width, fy: (b.top + cyp - r.top) / r.height, px: cxp, py: cyp };
    }
    setZoom(nz);
  }, []);
  useLayoutEffect(() => {
    const el = box.current, a = anchor.current; anchor.current = null;
    if (!el || !a) return;
    const content = el.firstElementChild as HTMLElement | null; if (!content) return;
    el.scrollLeft = content.offsetLeft + a.fx * content.offsetWidth - a.px;
    el.scrollTop = content.offsetTop + a.fy * content.offsetHeight - a.py;
  }, [zoom]);

  useEffect(() => {
    const el = box.current; if (!el || !open) return;
    const onWheel = (e: WheelEvent) => {
      if (!e.ctrlKey && !e.metaKey) return; // plain scrolling pans
      e.preventDefault();
      const b = el.getBoundingClientRect();
      setZoom((z) => {
        const nz = Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, z * Math.exp(-e.deltaY * 0.01)));
        const content = el.firstElementChild as HTMLElement | null;
        if (content) { const r = content.getBoundingClientRect(); anchor.current = { fx: (e.clientX - r.left) / r.width, fy: (e.clientY - r.top) / r.height, px: e.clientX - b.left, py: e.clientY - b.top }; }
        return nz;
      });
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [open]);

  const onKey = (e: React.KeyboardEvent) => {
    if ((e.target as HTMLElement).closest('input,textarea,select')) return;
    if (e.key === '+' || e.key === '=') { e.preventDefault(); zoomTo(zoom * 1.25); }
    else if (e.key === '-' || e.key === '_') { e.preventDefault(); zoomTo(zoom / 1.25); }
    else if (e.key === '0') { e.preventDefault(); zoomTo(1); }
    else if (e.key === '1') { e.preventDefault(); zoomTo(actual); }
  };
  const btn = 'inline-flex items-center gap-1 rounded-md px-2 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-100 focus-visible:outline-2 disabled:opacity-40 dark:text-slate-200 dark:hover:bg-slate-800';

  return (
    <dialog ref={dlg} aria-label={`${title} — enlarged view`} onKeyDown={onKey} onClose={onClose} onCancel={(e) => { e.preventDefault(); onClose(); }}
      className="m-0 h-dvh max-h-none w-screen max-w-none bg-white p-0 text-slate-900 backdrop:bg-slate-950/70 dark:bg-slate-950 dark:text-slate-100">
      {open && (
        <div className="flex h-full flex-col">
          <div className="flex flex-wrap items-center gap-2 border-b border-slate-200 px-3 py-2 dark:border-slate-800">
            <h2 className="mr-2 truncate font-semibold">{title}</h2>
            {toolbar}
            <div className="ml-auto flex items-center gap-0.5" role="group" aria-label="Zoom">
              <button type="button" className={btn} onClick={() => zoomTo(zoom / 1.25)} disabled={zoom <= ZOOM_MIN} aria-label="Zoom out" title="Zoom out (-)"><Minus className="size-4" /></button>
              <span className="w-14 text-center text-sm tabular-nums" aria-live="polite">{Math.round(zoom * fit * 100)}%</span>
              <button type="button" className={btn} onClick={() => zoomTo(zoom * 1.25)} disabled={zoom >= ZOOM_MAX} aria-label="Zoom in" title="Zoom in (+)"><Plus className="size-4" /></button>
              <button type="button" className={btn} onClick={() => zoomTo(1)} title="Fit to window (0)">Fit</button>
              <button type="button" className={btn} onClick={() => zoomTo(actual)} title="Actual size (1)">100%</button>
              <button type="button" className={cx(btn, 'ml-2')} onClick={onClose} aria-label="Close enlarged view" title="Close (Esc)"><X className="size-5" /></button>
            </div>
          </div>
          <div ref={box} className={'checker relative flex min-h-0 flex-1 cursor-grab overflow-auto active:cursor-grabbing'}
            onPointerDown={(e) => { if (e.button !== 0 || (e.target as HTMLElement).closest('button')) return; const el = box.current!; drag.current = { x: e.clientX, y: e.clientY, sl: el.scrollLeft, st: el.scrollTop, moved: false }; el.setPointerCapture(e.pointerId); }}
            onPointerMove={(e) => { const d = drag.current; if (!d) return; const el = box.current!; el.scrollLeft = d.sl - (e.clientX - d.x); el.scrollTop = d.st - (e.clientY - d.y); d.moved = true; }}
            onPointerUp={() => { drag.current = null; }} onPointerCancel={() => { drag.current = null; }}
            onDoubleClick={(e) => { if ((e.target as HTMLElement).closest('button')) return; const b = box.current!.getBoundingClientRect(); zoomTo(zoom < 1.9 ? zoom * 2 : 1, e.clientX - b.left, e.clientY - b.top); }}>
            {u === null ? <p className="muted m-auto text-sm">Image not available on this device</p> : !nat || !fit ? <p className="muted m-auto text-sm">Loading…</p> : (
              <div className="m-auto shrink-0" style={{ width, padding: PAD, boxSizing: 'content-box' }}>
                <ScreenImage fileId={fileId} alt={title} markers={markers} onMarker={onMarker}>{overlay}</ScreenImage>
              </div>
            )}
          </div>
          {footer && <div className="border-t border-slate-200 px-4 py-3 dark:border-slate-800">{footer}</div>}
          <p className="muted border-t border-slate-200 px-4 py-1.5 text-xs dark:border-slate-800">Drag or scroll to move around · Ctrl/⌘ + scroll or pinch to zoom · double-click to zoom in · Esc to close</p>
        </div>
      )}
    </dialog>
  );
}

export function DropZone({ label, description, onFiles, multiple = true, accept = ACCEPT_DESIGNS, tone = 'blue', id }: {
  label: string; description?: string; onFiles: (f: StoredFile[]) => void; multiple?: boolean; accept?: string; tone?: 'blue' | 'violet' | 'teal'; id: string;
}) {
  const [over, setOver] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [errors, setErrors] = useState<string[]>([]);
  const input = useRef<HTMLInputElement>(null);
  async function handle(list: FileList | null) {
    if (!list?.length) return;
    setBusy('Processing files…'); setErrors([]);
    const r = await importDesignFiles(multiple ? list : [list[0]], setBusy);
    setBusy(null); setErrors(r.errors);
    if (r.files.length) onFiles(r.files);
    if (input.current) input.current.value = '';
  }
  return (
    <div>
      <div onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)} onDrop={(e) => { e.preventDefault(); setOver(false); handle(e.dataTransfer.files); }}
        className={cx('flex flex-col items-center justify-center rounded-lg border-2 border-dashed px-6 py-8 text-center transition-colors',
          over ? (tone === 'violet' ? 'border-violet-600 bg-violet-50 dark:bg-violet-950/40' : tone === 'teal' ? 'border-teal-600 bg-teal-50 dark:bg-teal-950/40' : 'border-blue-600 bg-blue-50 dark:bg-blue-950/40') : 'border-slate-300 dark:border-slate-700')}>
        <Upload className={cx('mb-2 size-6', tone === 'violet' ? 'text-violet-700 dark:text-violet-400' : tone === 'teal' ? 'text-teal-700 dark:text-teal-400' : 'text-blue-700 dark:text-blue-400')} aria-hidden />
        <div className="font-medium">{label}</div>
        <p className="muted mt-1 text-sm">{description ?? 'Drag and drop PNG, JPG, SVG or PDF files here, or'}</p>
        <label htmlFor={id} className={cx('mt-3 cursor-pointer rounded-md px-4 py-2 text-sm font-medium text-white focus-within:outline-2', tone === 'violet' ? 'bg-violet-700 hover:bg-violet-800' : tone === 'teal' ? 'bg-teal-700 hover:bg-teal-800' : 'bg-blue-700 hover:bg-blue-800')}>
          Choose files
          <input ref={input} id={id} type="file" accept={accept} multiple={multiple} className="sr-only" onChange={(e) => handle(e.target.files)} />
        </label>
        <p className="muted mt-2 text-xs">PNG, JPG/JPEG, SVG or PDF · up to 25 MB each · PDFs are split into pages (max 10), SVGs are rendered locally. Files are stored on this device.</p>
      </div>
      {busy && <div className="mt-2"><Spinner label={busy} /></div>}
      {errors.length > 0 && <Alert kind="warning" className="mt-2" title="Some files were not added">{errors.map((e) => <div key={e}>{e}</div>)}</Alert>}
    </div>
  );
}

export function FileTile({ fileId, name, meta, onRemove, onReplace, children }: { fileId: string; name: string; meta: string; onRemove?: () => void; onReplace?: (f: StoredFile) => void; children?: ReactNode }) {
  const rep = useRef<HTMLInputElement>(null);
  return (
    <li className="card overflow-hidden">
      <Thumb fileId={fileId} alt={`Preview of ${name}`} className="h-36 w-full border-b border-slate-200 dark:border-slate-800" />
      <div className="p-3">
        <div className="truncate text-sm font-medium" title={name}>{name}</div>
        <div className="muted text-xs">{meta}</div>
        {children}
        <div className="mt-2 flex gap-1">
          {onReplace && <>
            <button type="button" className="rounded px-2 py-1 text-xs font-medium text-blue-700 hover:bg-blue-50 dark:text-blue-400 dark:hover:bg-slate-800" onClick={() => rep.current?.click()}>Replace</button>
            <input ref={rep} type="file" accept="image/png,image/jpeg,image/svg+xml,.png,.jpg,.jpeg,.svg" className="sr-only" aria-label={`Replace ${name}`} tabIndex={-1}
              onChange={async (e) => { const f = e.target.files?.[0]; if (!f) return; const r = await importDesignFiles([f]); if (r.files[0]) onReplace(r.files[0]); else alert(r.errors.join('\n')); }} />
          </>}
          {onRemove && <button type="button" onClick={onRemove} className="ml-auto inline-flex items-center gap-1 rounded px-2 py-1 text-xs font-medium text-red-700 hover:bg-red-50 dark:text-red-400 dark:hover:bg-slate-800" aria-label={`Remove ${name}`}><Trash2 className="size-3" />Remove</button>}
        </div>
      </div>
    </li>
  );
}

/** Data URL of a region cropped from a stored design (with some surrounding context and the exact area outlined). */
function useCrop(fileId: string, r: Region | null, maxEdge: number) {
  const [u, setU] = useState<string | null | undefined>(undefined);
  const key = r ? `${r.x},${r.y},${r.w},${r.h}` : '';
  useEffect(() => {
    let on = true; setU(undefined);
    if (!r) { setU(null); return; }
    loadImage(fileId).then((img) => {
      const p = padRegion(r, 0.2, 0.015);
      const c = cropCanvas(img, p, maxEdge);
      const ctx = c.getContext('2d')!;
      const sx = c.width / p.w, sy = c.height / p.h;
      ctx.setLineDash([4, 3]); ctx.lineWidth = 1.5; ctx.strokeStyle = '#d97706';
      ctx.strokeRect((r.x - p.x) * sx, (r.y - p.y) * sy, r.w * sx, r.h * sy);
      if (on) setU(c.toDataURL('image/png'));
    }).catch(() => on && setU(null));
    return () => { on = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fileId, key, maxEdge]);
  return u;
}

/** Before and after crops of one changed area, side by side. */
export function RegionCompare({ beforeFileId, afterFileId, regionBefore, regionAfter, size = 'sm' }: {
  beforeFileId: string; afterFileId: string; regionBefore: Region | null; regionAfter: Region | null; size?: 'sm' | 'lg';
}) {
  const edge = size === 'lg' ? 480 : 240;
  const b = useCrop(beforeFileId, regionBefore ?? regionAfter, edge);
  const a = useCrop(afterFileId, regionAfter ?? regionBefore, edge);
  if (!regionBefore && !regionAfter) return null;
  const pane = (label: string, u: string | null | undefined, missing: boolean) => (
    <figure className="min-w-0">
      <figcaption className="mb-0.5 text-[10px] font-medium tracking-wide text-slate-500 uppercase dark:text-slate-400">{label}</figcaption>
      <div className={cx('checker flex items-center justify-center overflow-hidden rounded border border-slate-200 dark:border-slate-700', size === 'lg' ? 'h-40' : 'h-20')}>
        {u ? <img src={u} alt={`${label}: the changed area${missing ? ' (not present in this version)' : ''}`} className="max-h-full max-w-full object-contain" /> : u === null ? <span className="muted text-[10px]">Not available</span> : <span className="muted text-[10px]">Loading…</span>}
      </div>
    </figure>
  );
  return <div className="grid grid-cols-2 gap-2">{pane('Before', b, !regionBefore)}{pane('Now', a, !regionAfter)}</div>;
}
