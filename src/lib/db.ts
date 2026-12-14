import { openDB, type IDBPDatabase } from 'idb';
import type { Audit, Comparison, Guideline, GuidelineCollection, Notification, Project, Report, StoredFile, UsabilityReview } from './types';

export interface SyncItem { key: string; entity: string; entityId: string; op: 'upsert' | 'delete'; at: number; attempts: number; error?: string }

export type Stores = {
  projects: Project; collections: GuidelineCollection; guidelines: Guideline; audits: Audit;
  comparisons: Comparison; usability: UsabilityReview; reports: Report; files: StoredFile; notifications: Notification;
};
export type StoreName = keyof Stores;
export const DATA_STORES: StoreName[] = ['projects', 'collections', 'guidelines', 'audits', 'comparisons', 'usability', 'reports', 'files', 'notifications'];

let dbp: Promise<IDBPDatabase> | null = null;
export function db() {
  if (!dbp) {
    // v2 adds the "usability" store. Stores are only created when missing, so existing data is kept.
    dbp = openDB('designguard', 2, {
      upgrade(d) {
        for (const s of DATA_STORES) if (!d.objectStoreNames.contains(s)) d.createObjectStore(s, { keyPath: 'id' });
        if (!d.objectStoreNames.contains('syncQueue')) d.createObjectStore('syncQueue', { keyPath: 'key' });
        if (!d.objectStoreNames.contains('kv')) d.createObjectStore('kv');
      },
      // An older copy of the app open in another tab must let go so this one can upgrade.
      blocking() { dbp?.then((x) => x.close()); location.reload(); },
    });
  }
  return dbp;
}

export async function getAll<S extends StoreName>(s: S): Promise<Stores[S][]> { return (await db()).getAll(s); }
export async function get<S extends StoreName>(s: S, id: string): Promise<Stores[S] | undefined> { return (await db()).get(s, id); }
export async function put<S extends StoreName>(s: S, v: Stores[S]) { await (await db()).put(s, v); }
export async function del(s: StoreName, id: string) { await (await db()).delete(s, id); }
export async function kvGet<T>(k: string): Promise<T | undefined> { return (await db()).get('kv', k); }
export async function kvSet(k: string, v: unknown) { await (await db()).put('kv', v, k); }

/** The standalone app keeps everything on this device, so there is nothing to sync. */
export async function enqueue(_entity: string, _entityId: string, _op: 'upsert' | 'delete') { /* no-op */ }
export async function queue(): Promise<SyncItem[]> { return (await db()).getAll('syncQueue'); }
export async function dequeue(key: string) { await (await db()).delete('syncQueue', key); }
export async function updateQueueItem(i: SyncItem) { await (await db()).put('syncQueue', i); }

export async function wipeAll() {
  const d = await db();
  for (const s of [...DATA_STORES, 'syncQueue', 'kv'] as const) await d.clear(s);
}
