import { FolderKanban, Pencil, Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { Button, Card, EmptyState, Field, LinkButton, Modal, PageHeader } from '../components/ui';
import { deleteProject, newProject, saveProject, useStore } from '../lib/store';
import type { Project } from '../lib/types';
import { fmtDate, fmtRel } from '../lib/util';
import { AuditStatusBadge } from './AuditHome';

function ProjectModal({ value, onClose }: { value: Project | null; onClose: () => void }) {
  const [name, setName] = useState(value?.name ?? ''); const [desc, setDesc] = useState(value?.description ?? '');
  const [err, setErr] = useState('');
  if (!value) return null;
  return (
    <Modal open onClose={onClose} title={value.name ? 'Edit project' : 'New project'} footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button onClick={async () => { if (!name.trim()) { setErr('Enter a project name.'); return; } await saveProject({ ...value, name: name.trim(), description: desc }); onClose(); }}>Save project</Button></>}>
      <div className="space-y-3">
        <Field label="Project name" htmlFor="pn"><input id="pn" className="input" value={name} onChange={(e) => { setName(e.target.value); setErr(''); }} aria-invalid={!!err} /></Field>
        {err && <p className="text-sm text-red-700 dark:text-red-400">{err}</p>}
        <Field label="Description (optional)" htmlFor="pd"><textarea id="pd" className="input" rows={3} value={desc} onChange={(e) => setDesc(e.target.value)} /></Field>
      </div>
    </Modal>
  );
}

export default function Projects() {
  const { projects, audits, comparisons } = useStore((s) => s);
  const [edit, setEdit] = useState<Project | null>(null);
  return (
    <>
      <PageHeader title="My Projects" description="Group related audits and comparisons. Projects are shared by both workspaces; their histories stay separate." actions={<Button onClick={() => setEdit(newProject(''))}><Plus className="size-4" aria-hidden />New project</Button>} />
      {projects.length === 0 ? <EmptyState icon={<FolderKanban className="size-8" />} title="No projects yet" body="Create a project for a product, feature or client to keep its audits and comparisons together." action={<Button onClick={() => setEdit(newProject(''))}>Create project</Button>} /> : (
        <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {projects.map((p) => (
            <li key={p.id} className="card p-4">
              <Link to={`/projects/${p.id}`} className="font-semibold hover:underline">{p.name}</Link>
              {p.description && <p className="muted mt-1 line-clamp-2 text-sm">{p.description}</p>}
              <p className="muted mt-2 text-xs">{audits.filter((a) => a.projectId === p.id).length} audits · {comparisons.filter((c) => c.projectId === p.id).length} comparisons · updated {fmtRel(p.updatedAt)}</p>
            </li>
          ))}
        </ul>
      )}
      {edit && <ProjectModal value={edit} onClose={() => setEdit(null)} />}
    </>
  );
}

export function ProjectDetail() {
  const { id } = useParams(); const nav = useNavigate();
  const { projects, audits, comparisons } = useStore((s) => s);
  const p = projects.find((x) => x.id === id);
  const [edit, setEdit] = useState<Project | null>(null);
  if (!p) return <EmptyState title="Project not found" action={<Link to="/projects" className="text-blue-700 underline dark:text-blue-400">All projects</Link>} />;
  const as = audits.filter((a) => a.projectId === p.id), cs = comparisons.filter((c) => c.projectId === p.id);
  return (
    <>
      <PageHeader eyebrow={<Link to="/projects" className="hover:underline">My Projects</Link>} title={p.name} description={p.description || `Created ${fmtDate(p.createdAt)}`}
        actions={<><Button variant="secondary" onClick={() => setEdit(p)}><Pencil className="size-4" aria-hidden />Edit</Button>
          <Button variant="ghost" className="text-red-700 dark:text-red-400" onClick={async () => { if (confirm(`Delete project “${p.name}”? Its ${as.length} audits and ${cs.length} comparisons are kept and moved to “No project”.`)) { await deleteProject(p.id); nav('/projects'); } }}><Trash2 className="size-4" aria-hidden />Delete</Button></>} />
      <div className="grid gap-6 lg:grid-cols-2">
        <Card title={`Audits (${as.length})`} actions={<LinkButton to="/audit/new" className="px-2.5 py-1 text-xs">New audit</LinkButton>}>
          {as.length === 0 ? <p className="muted text-sm">No audits in this project.</p> : <ul className="divide-y divide-slate-200 dark:divide-slate-800">{as.map((a) => <li key={a.id} className="flex items-center justify-between py-2 text-sm"><Link to={a.status === 'draft' ? `/audit/new?draft=${a.id}` : `/audit/${a.id}`} className="font-medium hover:underline">{a.name || 'Untitled'}</Link><AuditStatusBadge status={a.status} /></li>)}</ul>}
        </Card>
        <Card title={`Comparisons (${cs.length})`} actions={<LinkButton to="/compare/new" variant="violet" className="px-2.5 py-1 text-xs">New comparison</LinkButton>}>
          {cs.length === 0 ? <p className="muted text-sm">No comparisons in this project.</p> : <ul className="divide-y divide-slate-200 dark:divide-slate-800">{cs.map((c) => <li key={c.id} className="flex items-center justify-between py-2 text-sm"><Link to={c.status === 'draft' ? `/compare/new?draft=${c.id}` : `/compare/${c.id}`} className="font-medium hover:underline">{c.name || 'Untitled'}</Link><AuditStatusBadge status={c.status} /></li>)}</ul>}
        </Card>
      </div>
      {edit && <ProjectModal value={edit} onClose={() => setEdit(null)} />}
    </>
  );
}
