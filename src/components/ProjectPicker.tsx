import { useState } from 'react';
import { newProject, saveProject, useStore } from '../lib/store';

export function ProjectPicker({ value, onChange, id }: { value: string; onChange: (id: string) => void; id: string }) {
  const projects = useStore((s) => s.projects);
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState('');
  if (creating) return (
    <div className="flex gap-2">
      <label htmlFor={`${id}-new`} className="sr-only">New project name</label>
      <input id={`${id}-new`} autoFocus className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder="New project name"
        onKeyDown={async (e) => { if (e.key === 'Enter' && name.trim()) { e.preventDefault(); const p = newProject(name.trim()); await saveProject(p); onChange(p.id); setCreating(false); setName(''); } }} />
      <button type="button" className="rounded-md bg-slate-900 px-3 text-sm font-medium text-white disabled:opacity-50 dark:bg-slate-100 dark:text-slate-900" disabled={!name.trim()}
        onClick={async () => { const p = newProject(name.trim()); await saveProject(p); onChange(p.id); setCreating(false); setName(''); }}>Create</button>
      <button type="button" className="muted px-2 text-sm hover:underline" onClick={() => setCreating(false)}>Cancel</button>
    </div>
  );
  return (
    <select id={id} className="input" value={value} onChange={(e) => (e.target.value === '__new' ? setCreating(true) : onChange(e.target.value))}>
      <option value="">No project</option>
      {projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
      <option value="__new">+ Create new project…</option>
    </select>
  );
}

export const PRODUCT_CATEGORIES = ['Web application', 'Marketing website', 'Mobile app (iOS)', 'Mobile app (Android)', 'Dashboard / data', 'E-commerce', 'Form / onboarding flow', 'Email', 'Other'];
