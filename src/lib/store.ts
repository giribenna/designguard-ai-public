import { useSyncExternalStore } from 'react';
import * as D from './db';
import { GENERIC_GUIDELINES } from './genericGuidelines';
import type { Audit, Comparison, Guideline, GuidelineCollection, Notification, Project, Report, Settings, StoredFile, UsabilityReview } from './types';
import { uid } from './util';

export interface State {
  loaded: boolean;
  projects: Project[]; collections: GuidelineCollection[]; orgGuidelines: Guideline[];
  audits: Audit[]; comparisons: Comparison[]; usability: UsabilityReview[]; reports: Report[]; notifications: Notification[];
  settings: Settings;
}

export const DEFAULT_SETTINGS: Settings = {
  displayName: 'Designer', theme: 'system', onboarded: false, lastWorkspace: null,
  aiConsent: 'ask', defaultMode: 'both', reportOrg: '', disabledGeneric: [],
};

let state: State = {
  loaded: false, projects: [], collections: [], orgGuidelines: [], audits: [], comparisons: [], usability: [], reports: [], notifications: [],
  settings: DEFAULT_SETTINGS,
};
const listeners = new Set<() => void>();
const changeListeners = new Set<() => void>();
function set(patch: Partial<State>) { state = { ...state, ...patch }; listeners.forEach((l) => l()); }
export const getState = () => state;
export function useStore<T>(sel: (s: State) => T): T {
  return useSyncExternalStore((l) => { listeners.add(l); return () => listeners.delete(l); }, () => sel(state));
}
/** Called after any local change that should be synced (used by the sync engine). */
export function onLocalChange(fn: () => void) { changeListeners.add(fn); return () => changeListeners.delete(fn); }
const changed = () => changeListeners.forEach((f) => f());

const byUpdated = <T extends { updatedAt: number }>(a: T[]) => [...a].sort((x, y) => y.updatedAt - x.updatedAt);

export async function loadAll() {
  const [projects, collections, orgGuidelines, audits, comparisons, usability, reports, notifications, settings] = await Promise.all([
    D.getAll('projects'), D.getAll('collections'), D.getAll('guidelines'), D.getAll('audits'), D.getAll('comparisons'), D.getAll('usability'),
    D.getAll('reports'), D.getAll('notifications'), D.kvGet<Settings>('settings'),
  ]);
  // Audits/comparisons interrupted mid-run (e.g. tab closed) are marked so the user can resume them.
  for (const a of audits) if (a.status === 'running') { a.status = 'partial'; if (a.aiStatus === 'running') { a.aiStatus = 'failed'; a.aiError = 'Analysis was interrupted (the app was closed or reloaded). Run it again.'; } }
  for (const u of usability) if (u.status === 'running') { u.status = 'partial'; u.error = 'The check was interrupted (the app was closed or reloaded). Re-run the automatic checks.'; }
  for (const c of comparisons) if (c.status === 'running') { c.status = 'partial'; if (c.aiStatus === 'running') { c.aiStatus = 'failed'; c.aiError = 'Analysis was interrupted. Run it again.'; } }
  set({
    loaded: true, projects: byUpdated(projects), collections: byUpdated(collections), orgGuidelines: orgGuidelines,
    audits: byUpdated(audits), comparisons: byUpdated(comparisons), usability: byUpdated(usability), reports: byUpdated(reports),
    notifications: notifications.sort((a, b) => b.at - a.at), settings: { ...DEFAULT_SETTINGS, ...settings },
  });
}

type Coll = 'projects' | 'collections' | 'audits' | 'comparisons' | 'usability' | 'reports';
async function upsert<K extends Coll>(key: K, v: State[K][number] & { id: string; updatedAt: number }, sync = true) {
  v.updatedAt = Date.now();
  await D.put(key, v as never);
  const list = (state[key] as { id: string }[]).filter((x) => x.id !== v.id);
  set({ [key]: byUpdated([v, ...list] as never) } as Partial<State>);
  if (sync) { await D.enqueue(key, v.id, 'upsert'); changed(); }
}
async function remove(key: Coll, id: string) {
  await D.del(key, id);
  set({ [key]: (state[key] as { id: string }[]).filter((x) => x.id !== id) } as Partial<State>);
  await D.enqueue(key, id, 'delete'); changed();
}

export const saveProject = (p: Project) => upsert('projects', p);
export async function deleteProject(id: string) {
  for (const a of state.audits.filter((a) => a.projectId === id)) await saveAudit({ ...a, projectId: '' });
  for (const c of state.comparisons.filter((c) => c.projectId === id)) await saveComparison({ ...c, projectId: '' });
  for (const u of state.usability.filter((u) => u.projectId === id)) await saveUsability({ ...u, projectId: '' });
  await remove('projects', id);
}
export function newProject(name: string, description = ''): Project {
  return { id: uid('prj_'), name, description, createdAt: Date.now(), updatedAt: Date.now() };
}

export const saveCollection = (c: GuidelineCollection) => upsert('collections', c);
export async function deleteCollection(id: string) {
  for (const g of state.orgGuidelines.filter((g) => g.collectionId === id)) await deleteGuideline(g.id);
  await remove('collections', id);
}
export async function saveGuidelines(gs: Guideline[]) {
  const ids = new Set(gs.map((g) => g.id));
  for (const g of gs) { g.updatedAt = Date.now(); await D.put('guidelines', g); await D.enqueue('guidelines', g.id, 'upsert'); }
  set({ orgGuidelines: [...state.orgGuidelines.filter((g) => !ids.has(g.id)), ...gs] });
  changed();
}
export async function deleteGuideline(id: string) {
  await D.del('guidelines', id);
  set({ orgGuidelines: state.orgGuidelines.filter((g) => g.id !== id) });
  await D.enqueue('guidelines', id, 'delete'); changed();
}
export function allGuidelines(s: State = state): Guideline[] {
  const off = new Set(s.settings.disabledGeneric);
  return [...GENERIC_GUIDELINES.map((g) => ({ ...g, enabled: !off.has(g.id) })), ...s.orgGuidelines];
}

export const saveAudit = (a: Audit) => upsert('audits', a);
export async function deleteAudit(id: string) {
  const a = state.audits.find((x) => x.id === id);
  await remove('audits', id);
  if (a) await gcFiles(a.screens.map((s) => s.fileId));
}
export const saveComparison = (c: Comparison) => upsert('comparisons', c);
export async function deleteComparison(id: string) {
  const c = state.comparisons.find((x) => x.id === id);
  await remove('comparisons', id);
  if (c) await gcFiles([...c.before, ...c.after].map((s) => s.fileId));
}
export const saveUsability = (u: UsabilityReview) => upsert('usability', u);
export async function deleteUsability(id: string) {
  const u = state.usability.find((x) => x.id === id);
  await remove('usability', id);
  if (u) await gcFiles(u.screens.map((s) => s.fileId));
}
export const saveReport = (r: Report) => upsert('reports', r);
export const deleteReport = (id: string) => remove('reports', id);

/** Delete stored design files that are no longer referenced by any audit or comparison. */
export async function gcFiles(candidates: string[]) {
  const used = new Set<string>();
  state.audits.forEach((a) => a.screens.forEach((s) => used.add(s.fileId)));
  state.comparisons.forEach((c) => [...c.before, ...c.after].forEach((s) => used.add(s.fileId)));
  state.usability.forEach((u) => u.screens.forEach((s) => used.add(s.fileId)));
  for (const id of candidates) if (!used.has(id)) { await D.del('files', id); await D.enqueue('files', id, 'delete'); }
  changed();
}
export async function saveFile(f: StoredFile) { await D.put('files', f); await D.enqueue('files', f.id, 'upsert'); changed(); }

export async function notify(title: string, body: string, kind: Notification['kind'] = 'info', link?: string) {
  const n: Notification = { id: uid('ntf_'), title, body, kind, link, at: Date.now(), read: false };
  await D.put('notifications', n);
  set({ notifications: [n, ...state.notifications].slice(0, 100) });
}
export async function markNotificationsRead() {
  const ns = state.notifications.map((n) => ({ ...n, read: true }));
  for (const n of ns) await D.put('notifications', n);
  set({ notifications: ns });
}
export async function clearNotifications() {
  for (const n of state.notifications) await D.del('notifications', n.id);
  set({ notifications: [] });
}

export async function updateSettings(patch: Partial<Settings>) {
  const settings = { ...state.settings, ...patch };
  await D.kvSet('settings', settings);
  set({ settings });
}

export async function wipeLocalData() {
  await D.wipeAll();
  set({ projects: [], collections: [], orgGuidelines: [], audits: [], comparisons: [], usability: [], reports: [], notifications: [], settings: DEFAULT_SETTINGS });
}
