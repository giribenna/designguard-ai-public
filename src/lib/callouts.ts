import type { Classification, CompareFinding, Region } from './types';

/** Colours and labels shared by the Callouts view and the PDF report. */
export const CALLOUT: Record<Classification, { label: string; chip: string; hex: string; rgb: [number, number, number] }> = {
  improvement: { label: 'Improvement', chip: 'IMPROVED', hex: '#16a34a', rgb: [22, 163, 74] },
  neutral: { label: 'Neutral change', chip: 'NEUTRAL', hex: '#2563eb', rgb: [37, 99, 235] },
  'requires-review': { label: 'Requires review', chip: 'REVIEW', hex: '#d97706', rgb: [217, 119, 6] },
  'needs-decision': { label: 'Needs decision', chip: 'DECIDE', hex: '#7c3aed', rgb: [124, 58, 237] },
  'potential-regression': { label: 'Potential regression', chip: 'REGRESSION', hex: '#dc2626', rgb: [220, 38, 38] },
  missed: { label: 'Missed', chip: 'MISSED', hex: '#db2777', rgb: [219, 39, 119] },
};
export const CLASS_ORDER = Object.keys(CALLOUT) as Classification[];

export interface Callout { n: number; f: CompareFinding; region: Region | null; side: 'left' | 'right' }

/** The region a finding marks on the chosen screen (falls back to the other screen's region). */
const valid = (r: Region | null | undefined): r is Region => !!r && [r.x, r.y, r.w, r.h].every(Number.isFinite);
export const regionOn = (f: CompareFinding, screen: 'before' | 'after'): Region | null => {
  const [a, b] = screen === 'after' ? [f.regionAfter, f.regionBefore] : [f.regionBefore, f.regionAfter];
  return valid(a) ? a : valid(b) ? b : null;
};

/**
 * Numbers a pair's findings in reading order (top to bottom, then left to right) and puts each callout
 * on the side of the screen nearest to its area, keeping both sides roughly balanced.
 */
export function layoutCallouts(findings: CompareFinding[], pairId: string, screen: 'before' | 'after' = 'after'): Callout[] {
  const fs = findings.filter((f) => f.pairId === pairId);
  const pinned = fs.filter((f) => regionOn(f, screen)).map((f) => ({ f, region: regionOn(f, screen)! }));
  pinned.sort((a, b) => {
    const ay = a.region.y + a.region.h / 2, by = b.region.y + b.region.h / 2;
    return Math.abs(ay - by) > 0.03 ? ay - by : a.region.x - b.region.x;
  });
  const cx = (r: Region) => r.x + r.w / 2;
  const out: Callout[] = pinned.map((p, i) => ({ n: i + 1, f: p.f, region: p.region, side: cx(p.region) < 0.5 ? 'left' : 'right' }));
  // Balance: move the most central callouts from the busier side to the other one.
  for (;;) {
    const l = out.filter((c) => c.side === 'left'), r = out.filter((c) => c.side === 'right');
    const [big, to] = l.length - r.length > 1 ? [l, 'right' as const] : r.length - l.length > 1 ? [r, 'left' as const] : [null, null];
    if (!big || !to) break;
    big.sort((a, b) => Math.abs(cx(a.region!) - 0.5) - Math.abs(cx(b.region!) - 0.5))[0].side = to;
  }
  const unpinned = fs.filter((f) => !regionOn(f, screen)).map((f, i): Callout => ({ n: pinned.length + i + 1, f, region: null, side: 'left' }));
  return [...out, ...unpinned];
}
