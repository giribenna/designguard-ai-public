import { cropCanvas, pixelDiff } from './pixels';
import { loadImage } from './files';
import { describeRegion, mergeRegions, whereIs } from './regionDescribe';
import { getState, notify, saveComparison } from './store';
import type { Comparison, Region } from './types';
import { uid } from './util';
import { screenPixels, scaleNote, type ProgressStep, type StepState } from './auditEngine';
import { comparisonHeuristicFindings } from './heuristicFindings';

const MAX_REGIONS = 12;
/** Changed areas smaller than this share of the screen are summarised instead of listed. */
const MIN_AREA = 0.0015;
const cap = (s: string) => s[0].toUpperCase() + s.slice(1);

/** Share of region a covered by region b. */
function overlap(a: Region, b: Region) {
  const ix = Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x));
  const iy = Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y));
  return (ix * iy) / (a.w * a.h || 1);
}

export async function runComparison(id: string, onProgress: (p: ProgressStep[]) => void) {
  let c = getState().comparisons.find((x) => x.id === id) as Comparison;
  const steps: ProgressStep[] = [
    { key: 'diff', label: 'Pixel difference analysis', state: 'pending' },
    { key: 'elements', label: 'Detecting moved, recoloured, resized, added and removed elements', state: 'pending' },
    { key: 'done', label: 'Compiling results', state: 'pending' },
  ];
  const upd = (key: string, state: StepState, detail?: string) => { const s = steps.find((x) => x.key === key)!; s.state = state; if (detail !== undefined) s.detail = detail; onProgress(steps.map((x) => ({ ...x }))); };
  onProgress(steps);
  // Keep findings the user already reviewed by hand; regenerate measured ones.
  c = { ...c, status: 'running', findings: c.findings.filter((f) => f.origin === 'manual') };
  await saveComparison(c);

  upd('diff', 'running');
  const busy = new Map<string, Region[]>();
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
      // Merge boxes that belong to one change; tiny specks (anti-aliasing, 1px shifts) are summarised, not listed.
      const merged = mergeRegions(p.diff.regions);
      const major = merged.filter((r) => r.w * r.h >= MIN_AREA);
      const minor = merged.length - major.length;
      const shown = (major.length ? major : merged).slice(0, MAX_REGIONS);
      const [imgB, imgA] = await Promise.all([loadImage(p.beforeFileId), loadImage(p.afterFileId)]);
      const imageAreas: Region[] = [];
      busy.set(p.id, imageAreas);
      for (const r of shown) {
        const where = whereIs(r);
        const size = `About ${(r.w * r.h * 100).toFixed(1)}% of the screen (${Math.round(r.w * 100)}% wide × ${Math.round(r.h * 100)}% tall).`;
        if (!p.diff.comparable) {
          c.findings.push({ ...base, id: uid('cf_'), title: `Changed area — ${where}`, classification: 'requires-review', location: cap(where), regionBefore: r, regionAfter: null,
            observation: `${size} ${p.diff.sizeNote}`, implication: '', considerations: 'The screens have different proportions, so this area could not be described. Compare it in the side-by-side view.', confidence: 'low' });
          continue;
        }
        const cb = cropCanvas(imgB, r, 160), ca = cropCanvas(imgA, r, 160, { w: cb.width, h: cb.height });
        const px = (cv: HTMLCanvasElement) => ({ data: cv.getContext('2d')!.getImageData(0, 0, cv.width, cv.height).data, w: cv.width, h: cv.height });
        const d = describeRegion(px(cb), px(ca), where);
        if (d.image) imageAreas.push(r);
        c.findings.push({ ...base, id: uid('cf_'), title: d.title, classification: d.classification, category: d.category, location: cap(where), regionBefore: r, regionAfter: r,
          beforeState: d.beforeState, afterState: d.afterState, observation: `${d.observation} ${size}`, implication: '',
          considerations: 'Compare the before and after thumbnails, then confirm the classification and add why it changed.', confidence: d.confidence });
      }
      const rest = merged.length - shown.length;
      if (rest > 0) c.findings.push({ ...base, id: uid('cf_'), title: `${rest} small changed area(s) on “${b.name}”`, classification: 'neutral', location: 'Various', regionBefore: null, regionAfter: null,
        observation: `${rest} tiny area(s)${minor ? ' (each under 0.15% of the screen)' : ''} also differ, often anti-aliasing or 1px shifts. ${p.diff.percent.toFixed(2)}% of pixels differ overall. See them in the Difference view.`, implication: '', considerations: '', confidence: 'medium' });
    } catch (e) { p.diff = undefined; failed = (e as Error).message; }
  }
  if (failed) upd('diff', 'failed', failed);
  else upd('diff', 'done', c.pairs.map((p) => `${p.diff?.percent.toFixed(1) ?? '?'}% changed`).join(', '));

  upd('elements', 'running');
  let elementCount = 0;
  for (const p of c.pairs) {
    if (!p.diff || p.diff.percent < 0.05) continue;
    try {
      const b = c.before.find((s) => s.fileId === p.beforeFileId)!, a = c.after.find((s) => s.fileId === p.afterFileId)!;
      const A = await screenPixels(b.fileId, b.scale), B = await screenPixels(a.fileId, a.scale);
      const note = b.scale === a.scale ? scaleNote(b.scale) : `Original: ${scaleNote(b.scale)} Updated: ${scaleNote(a.scale)}`;
      // Photos and gradients break into many flat bands for the element detector; inside an area already
      // described as an image change, those bands are noise.
      const images = busy.get(p.id) ?? [];
      const inImage = (r: Region | null) => !!r && images.some((im) => overlap(r, im) > 0.7);
      const found = comparisonHeuristicFindings(p.id, A, B, note).filter((f) => !/^(New|Removed) /.test(f.title) || !(inImage(f.regionAfter) || inImage(f.regionBefore)));
      elementCount += found.length;
      // A changed area that an element change already explains is dropped, so each change appears once in the callouts.
      const explained = found.flatMap((f) => [f.regionBefore, f.regionAfter]).filter((r): r is Region => !!r);
      c.findings = c.findings.filter((f) => f.pairId !== p.id || f.origin !== 'pixel-diff' || !f.regionBefore || images.includes(f.regionBefore) || !explained.some((r) => overlap(f.regionBefore!, r) > 0.5 || overlap(r, f.regionBefore!) > 0.7));
      c.findings.push(...found);
    } catch (e) { failed = failed || (e as Error).message; }
  }
  upd('elements', 'done', elementCount ? `${elementCount} element change(s) described` : 'No element-level changes recognised');

  upd('done', 'running');
  c.status = failed ? 'partial' : 'completed';
  c.aiStatus = 'skipped'; c.aiError = failed || undefined;
  c.completedAt = Date.now();
  await saveComparison(c);
  upd('done', 'done');
  await notify(c.status === 'completed' ? 'Comparison complete' : 'Comparison saved with partial results', `${c.name}${failed ? ` — ${failed}` : ''}`, c.status === 'completed' ? 'success' : 'info', `/compare/${c.id}`);
  return c;
}
