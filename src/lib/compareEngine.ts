import { pixelDiff } from './pixels';
import { getState, notify, saveComparison } from './store';
import type { Comparison, Region } from './types';
import { uid } from './util';
import type { ProgressStep, StepState } from './auditEngine';

/** Describe where a change region sits on the screen, e.g. "Top left", "Middle". */
function where(r: Region) {
  const cx = r.x + r.w / 2, cy = r.y + r.h / 2;
  const v = cy < 1 / 3 ? 'Top' : cy < 2 / 3 ? 'Middle' : 'Bottom';
  const h = cx < 1 / 3 ? 'left' : cx < 2 / 3 ? 'centre' : 'right';
  return v === 'Middle' && h === 'centre' ? 'Centre' : `${v} ${h}`;
}

const MAX_REGIONS = 12;

export async function runComparison(id: string, onProgress: (p: ProgressStep[]) => void) {
  let c = getState().comparisons.find((x) => x.id === id) as Comparison;
  const steps: ProgressStep[] = [
    { key: 'diff', label: 'Pixel difference analysis', state: 'pending' },
    { key: 'done', label: 'Compiling results', state: 'pending' },
  ];
  const upd = (key: string, state: StepState, detail?: string) => { const s = steps.find((x) => x.key === key)!; s.state = state; if (detail !== undefined) s.detail = detail; onProgress(steps.map((x) => ({ ...x }))); };
  onProgress(steps);
  // Keep findings the user already reviewed by hand; regenerate measured ones.
  c = { ...c, status: 'running', findings: c.findings.filter((f) => f.origin !== 'pixel-diff') };
  await saveComparison(c);

  upd('diff', 'running');
  let failed = '';
  for (const p of c.pairs) {
    const b = c.before.find((s) => s.fileId === p.beforeFileId)!;
    try {
      p.diff = await pixelDiff(p.beforeFileId, p.afterFileId);
      const base = { pairId: p.id, origin: 'pixel-diff' as const, reviewStatus: 'open' as const, note: '', comments: [], beforeState: '', afterState: '', category: 'layout' as const };
      if (p.diff.percent < 0.05) {
        c.findings.push({ ...base, id: uid('cf_'), title: `No visible pixel changes on “${b.name}”`, classification: 'neutral', location: 'Whole screen', regionBefore: null, regionAfter: null,
          observation: `${p.diff.percent.toFixed(2)}% of compared pixels differ.`, implication: '', considerations: '', confidence: 'high' });
        continue;
      }
      const regions = p.diff.regions.slice(0, MAX_REGIONS);
      regions.forEach((r, i) => c.findings.push({
        ...base, id: uid('cf_'), title: `Change ${i + 1} on “${b.name}” — ${where(r).toLowerCase()}`, classification: 'requires-review', location: where(r),
        regionBefore: r, regionAfter: p.diff!.comparable ? r : null,
        observation: `A changed area covering about ${(r.w * r.h * 100).toFixed(1)}% of the screen (${Math.round(r.w * 100)}% wide × ${Math.round(r.h * 100)}% tall).${p.diff!.sizeNote ? ' ' + p.diff!.sizeNote : ''}`,
        implication: '', considerations: 'Look at this area in the side-by-side or slider view, then classify the change and record why it was made.',
        confidence: p.diff!.comparable ? 'high' : 'low',
      }));
      if (p.diff.regions.length > MAX_REGIONS) c.findings.push({ ...base, id: uid('cf_'), title: `${p.diff.regions.length - MAX_REGIONS} smaller changed area(s) on “${b.name}”`, classification: 'requires-review', location: 'Various', regionBefore: null, regionAfter: null,
        observation: `${p.diff.percent.toFixed(2)}% of pixels differ overall. The smaller areas are shown in the Difference view.`, implication: '', considerations: '', confidence: 'medium' });
    } catch (e) { p.diff = undefined; failed = (e as Error).message; }
  }
  if (failed) upd('diff', 'failed', failed);
  else upd('diff', 'done', c.pairs.map((p) => `${p.diff?.percent.toFixed(1) ?? '?'}% changed`).join(', '));

  upd('done', 'running');
  c.status = failed ? 'partial' : 'completed';
  c.aiStatus = 'skipped'; c.aiError = failed || undefined;
  c.completedAt = Date.now();
  await saveComparison(c);
  upd('done', 'done');
  await notify(c.status === 'completed' ? 'Comparison complete' : 'Comparison saved with partial results', `${c.name}${failed ? ` — ${failed}` : ''}`, c.status === 'completed' ? 'success' : 'info', `/compare/${c.id}`);
  return c;
}
