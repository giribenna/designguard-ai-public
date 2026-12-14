import { Download, Share2 } from 'lucide-react';
import { useState } from 'react';
import { createReport } from '../lib/pdf';
import type { Audit, Comparison, Report, UsabilityReview } from '../lib/types';
import { download, slug } from '../lib/util';
import { Alert, Button } from './ui';

const asFile = (r: Report) => new File([r.blob], `${slug(r.title)}.pdf`, { type: 'application/pdf' });
/** True when this device can hand a PDF to the system share menu (mail, Teams, AirDrop…). */
export const canShareFiles = () => typeof navigator.canShare === 'function' && navigator.canShare({ files: [new File([''], 'x.pdf', { type: 'application/pdf' })] });

/** Opens the device's own share menu with the PDF attached. Nothing passes through any server. */
export async function shareReport(r: Report): Promise<string> {
  try { await navigator.share({ files: [asFile(r)], title: r.title }); return ''; }
  catch (e) { return (e as Error).name === 'AbortError' ? '' : `Sharing failed: ${(e as Error).message}. Download the PDF and attach it instead.`; }
}

export function ReportActions({ kind, source }: { kind: 'audit' | 'comparison' | 'usability'; source: Audit | Comparison | UsabilityReview }) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  async function make() {
    setBusy(true); setErr('');
    try { return await createReport(kind, source); } catch (e) { setErr(`Could not generate the PDF: ${(e as Error).message}`); return null; } finally { setBusy(false); }
  }
  return (
    <>
      <Button variant="secondary" loading={busy} onClick={async () => { const r = await make(); if (r) download(r.blob, `${slug(source.name)}-${kind}-report.pdf`); }}><Download className="size-4" aria-hidden />Download PDF</Button>
      {canShareFiles() && <Button variant="secondary" disabled={busy} onClick={async () => { const r = await make(); if (r) setErr(await shareReport(r)); }}><Share2 className="size-4" aria-hidden />Share…</Button>}
      {err && <Alert kind="error" className="w-full">{err}</Alert>}
    </>
  );
}
