import { ImageOff, Trash2, Upload } from 'lucide-react';
import { useEffect, useRef, useState, type ReactNode } from 'react';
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

export interface Marker { id: string; region: Region; label: string; tone?: string; active?: boolean }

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
        <button key={m.id} type="button" ref={m.active ? activeRef : undefined} onClick={() => onMarker?.(m.id)} aria-label={`Marker ${i + 1}: ${m.label}`} title={m.label}
          className={cx('absolute rounded-sm border-2 transition-shadow', m.tone ?? 'border-orange-500', m.active ? 'z-10 bg-yellow-300/25 shadow-[0_0_0_4px_rgba(250,204,21,0.6)]' : 'bg-transparent hover:bg-white/10')}
          style={{ left: `${m.region.x * 100}%`, top: `${m.region.y * 100}%`, width: `${Math.max(1.5, m.region.w * 100)}%`, height: `${Math.max(1.5, m.region.h * 100)}%` }}>
          <span className={cx('absolute -top-2.5 -left-2.5 flex size-5 items-center justify-center rounded-full text-[10px] font-bold text-white', m.active ? 'bg-yellow-600' : 'bg-slate-900')}>{i + 1}</span>
        </button>
      ))}
      {children}
    </div>
  );
}

export function DropZone({ label, description, onFiles, multiple = true, accept = ACCEPT_DESIGNS, tone = 'blue', id }: {
  label: string; description?: string; onFiles: (f: StoredFile[]) => void; multiple?: boolean; accept?: string; tone?: 'blue' | 'violet'; id: string;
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
          over ? (tone === 'violet' ? 'border-violet-600 bg-violet-50 dark:bg-violet-950/40' : 'border-blue-600 bg-blue-50 dark:bg-blue-950/40') : 'border-slate-300 dark:border-slate-700')}>
        <Upload className={cx('mb-2 size-6', tone === 'violet' ? 'text-violet-700 dark:text-violet-400' : 'text-blue-700 dark:text-blue-400')} aria-hidden />
        <div className="font-medium">{label}</div>
        <p className="muted mt-1 text-sm">{description ?? 'Drag and drop PNG, JPG, SVG or PDF files here, or'}</p>
        <label htmlFor={id} className={cx('mt-3 cursor-pointer rounded-md px-4 py-2 text-sm font-medium text-white focus-within:outline-2', tone === 'violet' ? 'bg-violet-700 hover:bg-violet-800' : 'bg-blue-700 hover:bg-blue-800')}>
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
