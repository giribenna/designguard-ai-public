import { useEffect, useState } from 'react';
import { Button, Card, Field, PageHeader } from '../components/ui';
import { updateSettings, useStore, wipeLocalData } from '../lib/store';
import type { GuidelineMode } from '../lib/types';
import { fmtBytes } from '../lib/util';
import { CapabilityTable } from './Help';

export default function Settings() {
  const s = useStore((x) => x.settings);
  const [name, setName] = useState(s.displayName); const [org, setOrg] = useState(s.reportOrg);
  const [saved, setSaved] = useState(false);
  const [usage, setUsage] = useState<{ usage?: number; quota?: number } | null>(null);
  const [persisted, setPersisted] = useState<boolean | null>(null);
  useEffect(() => { navigator.storage?.estimate().then(setUsage); navigator.storage?.persisted?.().then(setPersisted); }, []);
  return (
    <div className="max-w-4xl">
      <PageHeader title="Settings" description="Preferences are stored on this device." />
      <div className="space-y-6">
        <Card title="Profile">
          <form className="grid gap-4 sm:grid-cols-2" onSubmit={async (e) => { e.preventDefault(); await updateSettings({ displayName: name.trim() || 'Designer', reportOrg: org }); setSaved(true); setTimeout(() => setSaved(false), 2000); }}>
            <Field label="Display name" htmlFor="sn" hint="Shown on comments and reports."><input id="sn" className="input" value={name} onChange={(e) => setName(e.target.value)} /></Field>
            <Field label="Organisation (for reports)" htmlFor="so"><input id="so" className="input" value={org} onChange={(e) => setOrg(e.target.value)} /></Field>
            <div className="flex items-center gap-3 sm:col-span-2"><Button type="submit">Save profile</Button>{saved && <span role="status" className="text-sm text-green-700 dark:text-green-400">Saved</span>}</div>
          </form>
        </Card>
        <Card title="Preferences">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Theme" htmlFor="st"><select id="st" className="input" value={s.theme} onChange={(e) => updateSettings({ theme: e.target.value as 'light' })}><option value="system">Match system</option><option value="light">Light</option><option value="dark">Dark</option></select></Field>
            <Field label="Default guideline mode for new audits" htmlFor="sm"><select id="sm" className="input" value={s.defaultMode} onChange={(e) => updateSettings({ defaultMode: e.target.value as GuidelineMode })}><option value="both">Both Generic + Organisation-Specific</option><option value="generic">Generic Guidelines</option><option value="organisation">Organisation-Specific Guidelines</option></select></Field>
            <Field label="Start-up" htmlFor="ss"><select id="ss" className="input" value={s.onboarded ? 'last' : 'welcome'} onChange={(e) => updateSettings({ onboarded: e.target.value === 'last' })}><option value="last">Open my last-used workspace</option><option value="welcome">Show workspace selection</option></select></Field>
          </div>
        </Card>
        <Card title="Storage on this device">
          <dl className="grid gap-x-6 gap-y-2 text-sm sm:grid-cols-[220px_1fr]">
            <dt className="muted">Storage used</dt><dd>{usage?.usage !== undefined ? `${fmtBytes(usage.usage)}${usage.quota ? ` of ${fmtBytes(usage.quota)} available` : ''}` : 'Unknown'}</dd>
            <dt className="muted">Protected from automatic clean-up</dt><dd>{persisted === null ? 'Unknown' : persisted ? 'Yes' : <span className="flex flex-wrap items-center gap-2">No <Button size="sm" variant="secondary" onClick={async () => setPersisted(await navigator.storage.persist())}>Protect my data</Button></span>}</dd>
          </dl>
          <p className="muted mt-3 text-xs">Your work lives in this browser. Clearing the browser's site data for this app deletes it, so download PDF reports of anything you need to keep.</p>
        </Card>
        <Card title="What DesignGuard can do"><CapabilityTable /></Card>
        <Card title="Data & privacy">
          <p className="text-sm">Designs and results never leave this device. Deleting an audit or comparison also deletes its uploaded screens (unless used elsewhere).</p>
          <div className="mt-3"><Button variant="danger" onClick={async () => { if (confirm('Delete ALL DesignGuard data on this device — projects, uploaded designs, guidelines, audits, comparisons, reports and settings? This cannot be undone.')) { await wipeLocalData(); location.hash = '#/welcome'; location.reload(); } }}>Delete all local data</Button></div>
        </Card>
      </div>
    </div>
  );
}
