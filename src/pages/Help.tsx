import { useEffect } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { ConnectivityIndicator } from '../components/Shell';
import { Badge, Card, PageHeader, verifyMeta } from '../components/ui';
import { CAPABILITIES } from '../lib/capabilities';
import type { Verification } from '../lib/types';

export function CapabilityTable() {
  return (
    <div className="overflow-x-auto"><table className="w-full text-left text-sm">
      <thead className="muted border-b border-slate-200 text-xs dark:border-slate-800"><tr><th className="py-2 pr-4 font-medium">Feature</th><th className="py-2 pr-4 font-medium">Works offline?</th><th className="py-2 font-medium">Notes</th></tr></thead>
      <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
        {CAPABILITIES.map(([f, n]) => <tr key={f}><td className="py-2 pr-4">{f}</td><td className="py-2 pr-4"><Badge className="bg-green-100 text-green-800 ring-green-300 dark:bg-green-950 dark:text-green-200 dark:ring-green-800">Yes</Badge></td><td className="muted py-2 text-xs">{n}</td></tr>)}
      </tbody>
    </table></div>
  );
}

export default function Help() {
  const { hash } = useLocation();
  useEffect(() => { if (hash) document.getElementById(hash.slice(1))?.scrollIntoView({ block: 'start' }); }, [hash]);
  return (
    <div className="max-w-4xl">
      <PageHeader title="Help Centre" description={`How DesignGuard works, what it measures, and how your data is stored. You are using version ${__APP_VERSION__}.`} />
      <div className="space-y-6">
        <Card title="Getting started">
          <ol className="list-decimal space-y-2 pl-5 text-sm">
            <li><strong>Design Audit</strong> answers “Is my design following the required guidelines?” Create an audit, upload PNG/JPG/SVG/PDF screens, choose generic and/or organisation guidelines and categories, then start the audit. DesignGuard runs the measured checks and gives you a checklist of every guideline in scope. Mark each one <em>Pass</em>, <em>Issue found</em> or <em>Not applicable</em>, and log issues as findings.</li>
            <li><strong>Design Comparison Studio</strong> answers “What changed between versions, and what impact might it have?” Upload original and updated screens, match them, and compare. Changed areas are detected automatically, and moved, recoloured, resized, added and removed elements are described for you, with contrast and target-size changes labelled as possible improvements or regressions. You classify each one as an improvement, potential regression, neutral change, or one that needs review.</li>
            <li><strong>Usability Check</strong> answers “Will people find their way through this design?” Upload screens in task order. Automatic checks (no AI) flag small or crowded tap targets, small text and long lines, competing primary buttons, clutter, misalignment and colour-only meaning. Then rate each screen against Nielsen's 10 heuristics (0–4), pin issues on the screen, mark each task-flow step clear or confusing, and run a 5-second test with a colleague. Each screen gets a usability risk score; it summarises risks found, not real user success.</li>
            <li>Add your own rules in the <Link className="text-blue-700 underline dark:text-blue-400" to="/guidelines">Guideline Library</Link>: type them, paste text, or import several files at once (PDF, DOCX, TXT, Markdown, JSON or CSV). Give each file a name such as “WSA DS – Buttons”; findings cite that name. Rules that state a value (px sizes, hex colours, a spacing grid, characters per line, “one primary button”) are checked automatically in the Usability Check; other rules become checklist items you review.</li>
            <li>Download a PDF report from any results page, or share it through your device's share menu where available. Reports are listed under <Link className="text-blue-700 underline dark:text-blue-400" to="/reports">Reports</Link>.</li>
            <li>Install DesignGuard as an app: in Chrome or Edge, click the install icon at the right of the address bar (or menu → <em>Install DesignGuard</em>). It then opens in its own window and works with no internet connection.</li>
            <li>You can switch workspaces any time from the sidebar or <Link className="text-blue-700 underline dark:text-blue-400" to="/welcome">return to the workspace selection screen</Link>.</li>
          </ol>
        </Card>
        <Card title="How findings are recorded">
          <p className="mb-3 text-sm">Every finding is labelled with how it was established. A static screenshot can't prove everything — keyboard behaviour, focus order and screen-reader labels need the real product or source code.</p>
          <ul className="space-y-2 text-sm">{(['measured', 'estimated', 'needs-manual-review'] as Verification[]).map((v) => <li key={v} className="flex gap-2"><Badge className={verifyMeta[v].cls}>{verifyMeta[v].label}</Badge><span>{verifyMeta[v].help}</span></li>)}</ul>
          <p className="muted mt-3 text-sm">Organisation-specific findings are your internal requirements and are never described as WCAG violations. There is no single “quality score”: severity counts and verification levels are more honest.</p>
        </Card>
        <Card title="Offline use and your data" className="scroll-mt-24">
          <div id="connectivity" className="scroll-mt-24" />
          <div className="mb-3 flex flex-wrap items-center justify-between gap-3"><p className="text-sm">DesignGuard is a standalone app: everything runs in your browser on this device. There is no server, no account and no AI service, and nothing you upload is sent anywhere. After the first visit, it works with no internet connection at all.</p><ConnectivityIndicator /></div>
          <CapabilityTable />
        </Card>
        <Card title="Privacy and your data">
          <ul className="list-disc space-y-1.5 pl-5 text-sm">
            <li>Uploaded designs, guidelines, audits and reports are stored in this browser (IndexedDB) on this device only.</li>
            <li>Nothing is uploaded or shared unless you download a report or use your device's share menu yourself.</li>
            <li>Data in one browser is not visible in another browser or on another computer. Use PDF reports to share results.</li>
            <li>Clearing this site's data in your browser deletes your work. You can protect it from automatic clean-up in <Link className="text-blue-700 underline dark:text-blue-400" to="/settings">Settings</Link>.</li>
            <li>Delete an audit or comparison to remove its screens, or delete all local data in Settings.</li>
          </ul>
        </Card>
        <Card title="FAQ">
          <dl className="space-y-3 text-sm">
            <div><dt className="font-semibold">Does DesignGuard detect design problems automatically?</dt><dd className="muted">It measures what can be measured from pixels: resolution, brand palette, text contrast and size, and visual changes between versions. It also makes rule-based estimates (no AI) of button and target size, near-miss alignment, spacing consistency, number of text sizes and near-identical colours, and in comparisons it describes elements that moved, changed colour or size, or were added or removed. Estimates are labelled “Automated estimate” and don't change your checklist. Judgement-based guidelines such as hierarchy or clarity are reviewed by you through the checklist.</dd></div>
            <div><dt className="font-semibold">How accurate is the contrast measurement?</dt><dd className="muted">It samples real pixels. Anti-aliasing, gradients and images behind text can affect the result, so confirm with your design tokens.</dd></div>
            <div><dt className="font-semibold">Can I compare screens of different sizes?</dt><dd className="muted">Yes, but mark the pair as “viewport intentionally differs”. Pixel diffs between different viewports are less reliable.</dd></div>
            <div><dt className="font-semibold">Does DesignGuard change my designs?</dt><dd className="muted">No. Uploaded files are never modified; recommendations are suggestions for you to review.</dd></div>
          </dl>
        </Card>
      </div>
    </div>
  );
}
