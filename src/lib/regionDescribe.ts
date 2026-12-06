import { contrast, deltaE, hex, type RGB } from './color';
import type { Classification, CompareCategory, Region } from './types';

/**
 * Explains a changed area in plain words: what it looked like before and what it looks like now.
 * Fully rule-based (no AI): the area is cropped from both screens and its colours and content are measured.
 */

export interface Crop { data: Uint8ClampedArray | Uint8Array; w: number; h: number }

interface Look {
  bg: RGB;
  /** Most contrasting significant colour (text, icons, borders), if any. */
  fg: RGB | null;
  ratio: number | null;
  /** Share of pixels that differ clearly from the background (0–1): how much "content" is in the area. */
  ink: number;
  /** Colourful (not grey) share of content pixels, to tell images/illustrations from text. */
  busy: boolean;
}

function look({ data }: Crop): Look {
  const m = new Map<number, { n: number; r: number; g: number; b: number }>();
  let total = 0;
  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3] < 128) continue;
    const k = ((data[i] >> 4) << 8) | ((data[i + 1] >> 4) << 4) | (data[i + 2] >> 4);
    const b = m.get(k) ?? { n: 0, r: 0, g: 0, b: 0 };
    b.n++; b.r += data[i]; b.g += data[i + 1]; b.b += data[i + 2]; m.set(k, b); total++;
  }
  const cl = [...m.values()].sort((a, b) => b.n - a.n).map((b) => ({ share: b.n / (total || 1), rgb: [b.r / b.n, b.g / b.n, b.b / b.n] as RGB }));
  if (!cl.length) return { bg: [255, 255, 255], fg: null, ratio: null, ink: 0, busy: false };
  const bg = cl[0].rgb;
  let ink = 0;
  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3] < 128) continue;
    if (Math.abs(data[i] - bg[0]) + Math.abs(data[i + 1] - bg[1]) + Math.abs(data[i + 2] - bg[2]) > 60) ink++;
  }
  // Text is anti-aliased, so its colour spreads over several clusters: accept smaller shares when nothing bigger stands out.
  let cands = cl.slice(1).filter((c) => c.share >= 0.03 && deltaE(c.rgb, bg) > 12);
  if (!cands.length) cands = cl.slice(1).filter((c) => c.share >= 0.004 && deltaE(c.rgb, bg) > 20);
  let fg: RGB | null = null, ratio: number | null = null;
  for (const c of cands) { const r = contrast(bg, c.rgb); if (ratio === null || r > ratio) { ratio = r; fg = c.rgb; } }
  // Many distinct colours each holding a small share = photo, illustration or gradient.
  const busy = cl.filter((c) => c.share >= 0.01).length > 14 || cl[0].share < 0.25;
  return { bg, fg, ratio, ink: ink / (total || 1), busy };
}

/** Share of pixels that changed between two crops of the same size. */
function changedShare(a: Crop, b: Crop) {
  if (a.w !== b.w || a.h !== b.h) return 1;
  let n = 0, c = 0;
  for (let i = 0; i < a.data.length; i += 4) { n++; if (Math.abs(a.data[i] - b.data[i]) + Math.abs(a.data[i + 1] - b.data[i + 1]) + Math.abs(a.data[i + 2] - b.data[i + 2]) > 60) c++; }
  return c / (n || 1);
}

export interface RegionChange {
  title: string; beforeState: string; afterState: string; observation: string;
  category: CompareCategory; classification: Classification; confidence: 'low' | 'medium' | 'high';
  /** The area holds a photo, illustration or gradient in either version. */
  image?: boolean;
}

const pct = (v: number) => `${Math.round(v * 100)}%`;
function state(l: Look) {
  if (l.ink < 0.02) return `Empty ${hex(l.bg)} area`;
  if (l.busy) return `Image or illustration (${pct(l.ink)} of the area is content) on ${hex(l.bg)}`;
  return `${hex(l.fg ?? l.bg)} text/icons on ${hex(l.bg)}${l.ratio ? ` · contrast ${l.ratio.toFixed(2)}:1` : ''} · ${pct(l.ink)} of the area is content`;
}

/** Same WCAG rule the element detection uses: crossing 4.5:1 decides improvement or regression. */
function judge(before: number, after: number): Classification | null {
  if (before >= 4.5 && after < 4.5) return 'potential-regression';
  if (before < 4.5 && after >= 4.5) return 'improvement';
  return null;
}

export function describeRegion(before: Crop, after: Crop, where: string): RegionChange {
  const A = look(before), B = look(after);
  const bgChanged = deltaE(A.bg, B.bg) > 8;
  const fgChanged = !!A.fg && !!B.fg && deltaE(A.fg, B.fg) > 12;
  const moved = changedShare(before, after);
  const base = { beforeState: state(A), afterState: state(B) };
  const c = A.ratio && B.ratio && !A.busy && !B.busy ? judge(A.ratio, B.ratio) : null;
  const contrastNote = A.ratio && B.ratio && !A.busy && !B.busy && Math.abs(A.ratio - B.ratio) > 0.3
    ? ` Contrast between the main colours went from ${A.ratio.toFixed(2)}:1 to ${B.ratio.toFixed(2)}:1${c ? ` (text needs 4.5:1)` : ''}.` : '';

  if (A.ink < 0.02 && B.ink >= 0.04) return {
    ...base, image: B.busy, title: `${B.busy ? 'Image or graphic' : 'New content'} added — ${where}`, category: B.busy ? 'components' : 'content',
    classification: B.ratio && !B.busy && B.ratio < 3 ? 'potential-regression' : 'requires-review', confidence: 'medium',
    observation: `This area was empty before; now ${pct(B.ink)} of it has ${B.busy ? 'an image or graphic' : `content in ${hex(B.fg ?? B.bg)}`}.${B.ratio && !B.busy && B.ratio < 4.5 ? ` Its contrast is ${B.ratio.toFixed(2)}:1, below the 4.5:1 text minimum if this is text.` : ''}`,
  };
  if (B.ink < 0.02 && A.ink >= 0.04) return {
    ...base, image: A.busy, title: `${A.busy ? 'Image or graphic' : 'Content'} removed — ${where}`, category: A.busy ? 'components' : 'content',
    classification: 'requires-review', confidence: 'medium',
    observation: `This area had ${A.busy ? 'an image or graphic' : `content in ${hex(A.fg ?? A.bg)}`} before; now it is an empty ${hex(B.bg)} area.`,
  };
  if (bgChanged && !A.busy && !B.busy) return {
    ...base, title: `Background colour ${hex(A.bg)} → ${hex(B.bg)} — ${where}`, category: c ? 'accessibility-visual' : 'colour',
    classification: c ?? 'requires-review', confidence: 'high',
    observation: `The main colour of this area changed from ${hex(A.bg)} to ${hex(B.bg)}.${fgChanged ? ` Text/icons changed from ${hex(A.fg!)} to ${hex(B.fg!)}.` : ''}${contrastNote}`,
  };
  if (fgChanged && moved < 0.6 && !A.busy && !B.busy) return {
    ...base, title: `Text/icon colour ${hex(A.fg!)} → ${hex(B.fg!)} — ${where}`, category: c ? 'accessibility-visual' : 'colour',
    classification: c ?? 'requires-review', confidence: 'high',
    observation: `Text or icons in this area changed colour from ${hex(A.fg!)} to ${hex(B.fg!)} on ${hex(B.bg)}.${contrastNote}`,
  };
  if (A.busy || B.busy) return {
    ...base, image: true, title: `${A.busy && B.busy ? 'Image or graphic changed' : B.busy ? 'Replaced with an image or graphic' : 'Image or graphic replaced'} — ${where}`, category: 'components',
    classification: 'requires-review', confidence: 'medium',
    observation: `${pct(moved)} of this area's pixels changed. ${A.busy && B.busy ? 'Both versions contain a photo, illustration or gradient here; compare them in the thumbnails.' : 'One version has a photo, illustration or gradient here and the other does not.'}`,
  };
  const more = B.ink - A.ink;
  return {
    ...base,
    title: `${Math.abs(more) > 0.08 ? (more > 0 ? 'More content' : 'Less content') : 'Text or icon changed'} — ${where}`,
    category: 'content', classification: c ?? 'requires-review', confidence: 'medium',
    observation: `Same colours (${hex(B.fg ?? B.bg)} on ${hex(B.bg)}), but the shapes changed: ${pct(moved)} of the area's pixels differ. This usually means different wording, a different icon, or content that moved slightly. Content covers ${pct(A.ink)} of the area before and ${pct(B.ink)} after. The words themselves are not read.${contrastNote}`,
  };
}

/** Plain-language position of a region, e.g. "top left". */
export function whereIs(r: Region) {
  const cx = r.x + r.w / 2, cy = r.y + r.h / 2;
  const v = cy < 1 / 3 ? 'top' : cy < 2 / 3 ? 'middle' : 'bottom';
  const h = cx < 1 / 3 ? 'left' : cx < 2 / 3 ? 'centre' : 'right';
  return v === 'middle' && h === 'centre' ? 'centre' : `${v} ${h}`;
}

/** Region grown by a margin (share of its own size, at least `min`), clamped to the screen. */
export function padRegion(r: Region, k = 0.25, min = 0.01): Region {
  const px = Math.max(min, r.w * k), py = Math.max(min, r.h * k);
  const x = Math.max(0, r.x - px), y = Math.max(0, r.y - py);
  return { x, y, w: Math.min(1, r.x + r.w + px) - x, h: Math.min(1, r.y + r.h + py) - y };
}

/** Merges change regions that touch or nearly touch (gap below `gap`), so one change isn't split into many boxes. */
export function mergeRegions(rs: Region[], gap = 0.015): Region[] {
  const out = rs.map((r) => ({ ...r }));
  for (let changed = true; changed;) {
    changed = false;
    outer: for (let i = 0; i < out.length; i++) for (let j = i + 1; j < out.length; j++) {
      const a = out[i], b = out[j];
      if (a.x - gap <= b.x + b.w && b.x - gap <= a.x + a.w && a.y - gap <= b.y + b.h && b.y - gap <= a.y + a.h) {
        const x = Math.min(a.x, b.x), y = Math.min(a.y, b.y);
        out[i] = { x, y, w: Math.max(a.x + a.w, b.x + b.w) - x, h: Math.max(a.y + a.h, b.y + b.h) - y };
        out.splice(j, 1); changed = true; break outer;
      }
    }
  }
  return out.sort((p, q) => q.w * q.h - p.w * p.h);
}
