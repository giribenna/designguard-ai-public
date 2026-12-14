import { Download, FileText, Share2, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { canShareFiles, shareReport } from '../components/ShareReport';
import { Alert, Badge, Button, EmptyState, PageHeader, Tabs } from '../components/ui';
import { deleteReport, useStore } from '../lib/store';
import { download, fmtBytes, fmtDate, slug } from '../lib/util';

export default function Reports() {
  const reports = useStore((s) => s.reports);
  const [kind, setKind] = useState<'all' | 'audit' | 'comparison' | 'usability'>('all');
  const [err, setErr] = useState('');
  const list = reports.filter((r) => kind === 'all' || r.kind === kind);
  return (
    <>
      <PageHeader title="Reports" description="PDF reports you've generated. Audit, comparison and usability reports are kept separate. Reports are stored on this device and work offline." />
      <div className="mb-4"><Tabs label="Report type" value={kind} onChange={setKind} items={[{ id: 'all', label: 'All' }, { id: 'audit', label: 'Audit reports' }, { id: 'comparison', label: 'Comparison reports' }, { id: 'usability', label: 'Usability reports' }]} /></div>
      {list.length === 0 ? <EmptyState icon={<FileText className="size-8" />} title="No reports yet" body="Open an audit, comparison or usability check and choose Download PDF." /> : (
        <ul className="space-y-2">
          {list.map((r) => (
            <li key={r.id} className="card flex flex-wrap items-center gap-3 p-4">
              <FileText className="size-5 text-slate-500" aria-hidden />
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2"><span className="font-medium">{r.title}</span><Badge className={r.kind === 'audit' ? 'bg-blue-100 text-blue-800 ring-blue-300 dark:bg-blue-950 dark:text-blue-200 dark:ring-blue-800' : r.kind === 'usability' ? 'bg-teal-100 text-teal-800 ring-teal-300 dark:bg-teal-950 dark:text-teal-200 dark:ring-teal-800' : 'bg-violet-100 text-violet-800 ring-violet-300 dark:bg-violet-950 dark:text-violet-200 dark:ring-violet-800'}>{r.kind === 'audit' ? 'Audit' : r.kind === 'usability' ? 'Usability' : 'Comparison'}</Badge></div>
                <div className="muted text-xs">{fmtDate(r.createdAt)} · {fmtBytes(r.size)} · <Link className="underline" to={r.kind === 'audit' ? `/audit/${r.sourceId}` : r.kind === 'usability' ? `/usability/${r.sourceId}` : `/compare/${r.sourceId}`}>Open source</Link></div>
              </div>
              <div className="flex gap-2">
                <Button size="sm" variant="secondary" onClick={() => download(r.blob, `${slug(r.title)}.pdf`)}><Download className="size-3" aria-hidden />Download</Button>
                {canShareFiles() && <Button size="sm" variant="secondary" onClick={async () => setErr(await shareReport(r))}><Share2 className="size-3" aria-hidden />Share</Button>}
                <Button size="sm" variant="ghost" onClick={() => { if (confirm(`Delete report “${r.title}”?`)) deleteReport(r.id); }} aria-label={`Delete ${r.title}`}><Trash2 className="size-3 text-red-700 dark:text-red-400" /></Button>
              </div>
            </li>
          ))}
        </ul>
      )}
      {err && <Alert kind="error" className="mt-4">{err}</Alert>}
    </>
  );
}
