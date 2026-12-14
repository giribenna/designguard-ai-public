import { colourDistance, contrastRatio, rgbToHex, type RGB } from "./colourMath";

/**
 * Rule-based visual heuristics. Pure functions over raw pixels: no DOM, no network, no AI.
 *
 * The screen is segmented into flat colour "surfaces" (backgrounds, cards, buttons) and "ink"
 * (glyphs, icons, borders). Ink is grouped into text lines; surfaces become blocks. Everything
 * reported from here is an estimate made from pixels and must be labelled as such.
 */

export interface Pixels {
  width: number;
  height: number;
  data: Uint8ClampedArray | Uint8Array; // RGBA
}

export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface TextLine {
  kind: "text";
  box: Box; // analysis pixels
  glyphs: number;
  fontPx: number; // estimated CSS px
  text: RGB;
  bg: RGB;
  bgSurface: number;
  contrast: number;
  sig: Float32Array;
  sigCols: number;
}

export interface Block {
  kind: "block";
  id: number;
  box: Box;
  fill: RGB;
  around: RGB | null;
  fillRatio: number;
  hasContent: boolean;
  pageWide: boolean;
  sig: Float32Array;
  sigCols: number;
}

export type Element = TextLine | Block;

export interface ScreenModel {
  width: number;
  height: number;
  toCss: number; // multiply analysis px by this to get estimated CSS px
  pageBg: RGB;
  lines: TextLine[];
  blocks: Block[];
  targets: Block[]; // blocks that look like buttons / chips / icon buttons
  /** Small solid shapes on their own (status dots, bullets) with their colour. */
  marks?: { box: Box; colour: RGB }[];
}

export interface AnalyseOptions {
  /** analysis px → CSS px factor (1 / (analysis scale × device pixel ratio)) */
  toCss: number;
}

const SIG_ROWS = 6;

/** Estimates device pixel ratio from original image dimensions. Stated as an assumption in findings. */
export function estimateDensity(width: number, height: number): { factor: number; note: string } {
  const portrait = height > width * 1.3;
  if (portrait) {
    if (width >= 1000) return { factor: 3, note: `Assumed a 3× mobile export (${width}px wide ≈ ${Math.round(width / 3)} CSS px).` };
    if (width >= 600) return { factor: 2, note: `Assumed a 2× mobile export (${width}px wide ≈ ${Math.round(width / 2)} CSS px).` };
    return { factor: 1, note: `Assumed a 1× export (${width}px wide).` };
  }
  if (width >= 2400) return { factor: 2, note: `Assumed a 2× (retina) export (${width}px wide ≈ ${Math.round(width / 2)} CSS px).` };
  return { factor: 1, note: `Assumed a 1× export (${width}px wide = CSS px).` };
}

export function isMobileLike(width: number, height: number) {
  return height > width * 1.3;
}

function composite(px: Pixels): Uint8Array {
  const n = px.width * px.height;
  const out = new Uint8Array(n * 3);
  const d = px.data;
  for (let i = 0; i < n; i++) {
    const a = d[i * 4 + 3] / 255;
    out[i * 3] = Math.round(d[i * 4] * a + 255 * (1 - a));
    out[i * 3 + 1] = Math.round(d[i * 4 + 1] * a + 255 * (1 - a));
    out[i * 3 + 2] = Math.round(d[i * 4 + 2] * a + 255 * (1 - a));
  }
  return out;
}

interface Comp {
  n: number;
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  r: number;
  g: number;
  b: number;
  surface: boolean;
}

function percentile(xs: number[], p: number) {
  if (!xs.length) return 0;
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.floor(p * (s.length - 1) + 0.5))];
}

function makeSig(mask: (x: number, y: number) => boolean, b: Box): { sig: Float32Array; cols: number } {
  const cols = Math.max(4, Math.min(64, Math.round((SIG_ROWS * b.w) / Math.max(1, b.h))));
  const sig = new Float32Array(cols * SIG_ROWS);
  const cnt = new Float32Array(cols * SIG_ROWS);
  for (let y = b.y; y < b.y + b.h; y++) {
    const ry = Math.min(SIG_ROWS - 1, Math.floor(((y - b.y) / b.h) * SIG_ROWS));
    for (let x = b.x; x < b.x + b.w; x++) {
      const rx = Math.min(cols - 1, Math.floor(((x - b.x) / b.w) * cols));
      const k = ry * cols + rx;
      cnt[k]++;
      if (mask(x, y)) sig[k]++;
    }
  }
  for (let k = 0; k < sig.length; k++) sig[k] = cnt[k] ? sig[k] / cnt[k] : 0;
  return { sig, cols };
}

export function sigDistance(a: { sig: Float32Array; sigCols: number }, b: { sig: Float32Array; sigCols: number }): number {
  if (a.sigCols !== b.sigCols) {
    if (Math.abs(a.sigCols - b.sigCols) > 1) return 1;
    // resample by nearest column
    const cols = Math.min(a.sigCols, b.sigCols);
    let s = 0;
    for (let r = 0; r < SIG_ROWS; r++)
      for (let c = 0; c < cols; c++) {
        const ca = Math.floor((c / cols) * a.sigCols);
        const cb = Math.floor((c / cols) * b.sigCols);
        s += Math.abs(a.sig[r * a.sigCols + ca] - b.sig[r * b.sigCols + cb]);
      }
    return s / (cols * SIG_ROWS);
  }
  let s = 0;
  for (let k = 0; k < a.sig.length; k++) s += Math.abs(a.sig[k] - b.sig[k]);
  return s / a.sig.length;
}

/** Segments the screen and detects text lines, blocks and target-like elements. */
export function analyseScreen(px: Pixels, opts: AnalyseOptions): ScreenModel {
  const W = px.width;
  const H = px.height;
  const N = W * H;
  const toCss = opts.toCss;
  const css2 = toCss * toCss;
  const rgb = composite(px);

  // 1. Flat-colour region growing (compared against the seed colour so gradients don't leak).
  const label = new Int32Array(N).fill(-1);
  const queue = new Int32Array(N);
  const comps: Comp[] = [];
  const TOL = 10;
  for (let p = 0; p < N; p++) {
    if (label[p] !== -1) continue;
    const id = comps.length;
    const sr = rgb[p * 3], sg = rgb[p * 3 + 1], sb = rgb[p * 3 + 2];
    const c: Comp = { n: 0, x0: W, y0: H, x1: 0, y1: 0, r: 0, g: 0, b: 0, surface: false };
    let qh = 0, qt = 0;
    queue[qt++] = p;
    label[p] = id;
    while (qh < qt) {
      const q = queue[qh++];
      const x = q % W;
      const y = (q - x) / W;
      c.n++;
      c.r += rgb[q * 3]; c.g += rgb[q * 3 + 1]; c.b += rgb[q * 3 + 2];
      if (x < c.x0) c.x0 = x;
      if (x > c.x1) c.x1 = x;
      if (y < c.y0) c.y0 = y;
      if (y > c.y1) c.y1 = y;
      const nb = [x > 0 ? q - 1 : -1, x < W - 1 ? q + 1 : -1, y > 0 ? q - W : -1, y < H - 1 ? q + W : -1];
      for (const m of nb) {
        if (m < 0 || label[m] !== -1) continue;
        if (Math.abs(rgb[m * 3] - sr) <= TOL && Math.abs(rgb[m * 3 + 1] - sg) <= TOL && Math.abs(rgb[m * 3 + 2] - sb) <= TOL) {
          label[m] = id;
          queue[qt++] = m;
        }
      }
    }
    c.r /= c.n; c.g /= c.n; c.b /= c.n;
    const bw = c.x1 - c.x0 + 1, bh = c.y1 - c.y0 + 1;
    const fill = c.n / (bw * bh);
    const nCss = c.n * css2;
    c.surface = nCss >= 6000 || (nCss >= 200 && fill >= 0.6 && Math.min(bw, bh) * toCss >= 12);
    comps.push(c);
  }

  let pageId = 0;
  for (let i = 1; i < comps.length; i++) if (comps[i].surface && comps[i].n > comps[pageId].n) pageId = i;
  const pageBg: RGB = [comps[pageId].r, comps[pageId].g, comps[pageId].b];
  const isInk = (p: number) => !comps[label[p]].surface;

  // 2. Ink connected components (8-connectivity) → glyph candidates.
  interface Glyph { x0: number; y0: number; x1: number; y1: number; n: number; bg: number }
  const glyphs: Glyph[] = [];
  const seen = new Uint8Array(N);
  for (let p = 0; p < N; p++) {
    if (seen[p] || !isInk(p)) continue;
    let qh = 0, qt = 0;
    queue[qt++] = p;
    seen[p] = 1;
    const g = { x0: W, y0: H, x1: 0, y1: 0, n: 0, bg: -1 };
    const touch = new Map<number, number>();
    while (qh < qt) {
      const q = queue[qh++];
      const x = q % W;
      const y = (q - x) / W;
      g.n++;
      if (x < g.x0) g.x0 = x;
      if (x > g.x1) g.x1 = x;
      if (y < g.y0) g.y0 = y;
      if (y > g.y1) g.y1 = y;
      for (let dy = -1; dy <= 1; dy++) {
        const yy = y + dy;
        if (yy < 0 || yy >= H) continue;
        for (let dx = -1; dx <= 1; dx++) {
          const xx = x + dx;
          if ((dx === 0 && dy === 0) || xx < 0 || xx >= W) continue;
          const m = yy * W + xx;
          if (isInk(m)) {
            if (!seen[m]) { seen[m] = 1; queue[qt++] = m; }
          } else {
            const l = label[m];
            touch.set(l, (touch.get(l) ?? 0) + 1);
          }
        }
      }
      if (qt > 400000) break; // giant ink area (photo) – stop growing
    }
    let best = -1, bestN = 0;
    for (const [l, k] of touch) if (k > bestN) { best = l; bestN = k; }
    g.bg = best;
    const gw = g.x1 - g.x0 + 1, gh = g.y1 - g.y0 + 1;
    const hCss = gh * toCss;
    const density = g.n / (gw * gh);
    if (best < 0 || hCss < 5 || hCss > 160 || gw > 30 * gh || density < 0.08) continue;
    glyphs.push(g);
  }

  // 3. Group glyphs into text lines.
  const parent = glyphs.map((_, i) => i);
  const find = (i: number): number => (parent[i] === i ? i : (parent[i] = find(parent[i])));
  const order = glyphs.map((_, i) => i).sort((a, b) => glyphs[a].x0 - glyphs[b].x0);
  for (let oi = 0; oi < order.length; oi++) {
    const a = glyphs[order[oi]];
    const ha = a.y1 - a.y0 + 1;
    for (let oj = oi + 1; oj < order.length; oj++) {
      const b = glyphs[order[oj]];
      if (b.x0 - a.x1 > 1.6 * ha + 2) break;
      if (b.bg !== a.bg) continue;
      const hb = b.y1 - b.y0 + 1;
      const gap = b.x0 - a.x1;
      const ov = Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0) + 1;
      const hr = Math.max(ha, hb) / Math.min(ha, hb);
      if (ov >= 0.4 * Math.min(ha, hb) && hr <= 2.3 && gap <= 1.3 * Math.max(ha, hb) + 1) parent[find(order[oi])] = find(order[oj]);
    }
  }
  const groups = new Map<number, Glyph[]>();
  glyphs.forEach((g, i) => {
    const r = find(i);
    const arr = groups.get(r) ?? [];
    arr.push(g);
    groups.set(r, arr);
  });

  const lines: TextLine[] = [];
  const marks: { box: Box; colour: RGB }[] = [];
  for (const all of groups.values()) {
    // Drop height outliers (e.g. the anti-aliased edge of an adjacent rounded badge).
    const medH = percentile(all.map((g) => g.y1 - g.y0 + 1), 0.5);
    const medC = percentile(all.map((g) => (g.y0 + g.y1) / 2), 0.5);
    const gs = all.filter((g) => g.y1 - g.y0 + 1 <= 1.6 * medH && Math.abs((g.y0 + g.y1) / 2 - medC) <= 0.4 * medH);
    if (!gs.length) continue;
    const x0 = Math.min(...gs.map((g) => g.x0));
    const y0 = Math.min(...gs.map((g) => g.y0));
    const x1 = Math.max(...gs.map((g) => g.x1));
    const y1 = Math.max(...gs.map((g) => g.y1));
    const box = { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 };
    if (gs.length === 1 && box.w / box.h > 0.6 && box.w / box.h < 1.6 && Math.max(box.w, box.h) * toCss >= 4 && Math.max(box.w, box.h) * toCss <= 24 && gs[0].n / (box.w * box.h) >= 0.55) {
      // A solid dot or small shape on its own: keep its colour for the colour-only-meaning check.
      const c: RGB = [0, 0, 0]; let n = 0;
      for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) { const p = y * W + x; if (isInk(p)) { c[0] += rgb[p * 3]; c[1] += rgb[p * 3 + 1]; c[2] += rgb[p * 3 + 2]; n++; } }
      if (n) marks.push({ box, colour: [c[0] / n, c[1] / n, c[2] / n] });
    }
    if (gs.length < 2 && box.w < 2.5 * box.h) continue;
    if (box.w < 1.2 * box.h) continue;
    if (box.h * toCss > 160) continue;
    const heights = gs.map((g) => g.y1 - g.y0 + 1);
    const p85 = percentile(heights, 0.85);
    // Cap height / ascenders ≈ 0.72–0.74em; ascender-to-descender span ≈ 0.93–0.95em. Subtract anti-aliasing.
    const fontAnalysis = Math.max((p85 - 0.6) / 0.74, (box.h - 0.8) / 0.95);
    const bgC = comps[gs[0].bg];
    const bg: RGB = [bgC.r, bgC.g, bgC.b];
    // Text colour: the ink pixels furthest from the background (reduces anti-aliasing bias).
    const ds: { d: number; p: number }[] = [];
    for (let y = y0; y <= y1; y++)
      for (let x = x0; x <= x1; x++) {
        const p = y * W + x;
        if (!isInk(p)) continue;
        const c: RGB = [rgb[p * 3], rgb[p * 3 + 1], rgb[p * 3 + 2]];
        ds.push({ d: colourDistance(c, bg), p });
      }
    if (ds.length < 4) continue;
    ds.sort((a, b) => b.d - a.d);
    // Small text rarely has fully saturated pixels, so sample a smaller, more extreme share.
    const share = fontAnalysis * toCss < 14 ? 0.06 : 0.12;
    const top = ds.slice(0, Math.max(3, Math.round(ds.length * share)));
    const text: RGB = [0, 0, 0];
    for (const t of top) { text[0] += rgb[t.p * 3]; text[1] += rgb[t.p * 3 + 1]; text[2] += rgb[t.p * 3 + 2]; }
    text[0] /= top.length; text[1] /= top.length; text[2] /= top.length;
    if (colourDistance(text, bg) < 25) continue;
    const s = makeSig((x, y) => isInk(y * W + x), box);
    lines.push({ kind: "text", box, glyphs: gs.length, fontPx: fontAnalysis * toCss, text, bg, bgSurface: gs[0].bg, contrast: contrastRatio(text, bg), sig: s.sig, sigCols: s.cols });
  }
  lines.sort((a, b) => a.box.y - b.box.y || a.box.x - b.box.x);

  // 4. Blocks: flat surfaces other than the page background.
  const glyphOwners = new Map<number, number>();
  for (const g of glyphs) glyphOwners.set(g.bg, (glyphOwners.get(g.bg) ?? 0) + 1);
  const blocks: Block[] = [];
  comps.forEach((c, id) => {
    if (!c.surface || id === pageId) return;
    const box = { x: c.x0, y: c.y0, w: c.x1 - c.x0 + 1, h: c.y1 - c.y0 + 1 };
    if (box.w * toCss < 6 || box.h * toCss < 6) return;
    const fillRatio = c.n / (box.w * box.h);
    if (fillRatio < 0.5) return;
    const fill: RGB = [c.r, c.g, c.b];
    // Colour immediately around the block (majority surface on a ring 2px outside).
    const around = new Map<number, number>();
    const ring = (x: number, y: number) => {
      if (x < 0 || y < 0 || x >= W || y >= H) return;
      const l = label[y * W + x];
      if (l !== id && comps[l].surface) around.set(l, (around.get(l) ?? 0) + 1);
    };
    for (let x = box.x - 2; x < box.x + box.w + 2; x += 2) { ring(x, box.y - 3); ring(x, box.y + box.h + 2); }
    for (let y = box.y - 2; y < box.y + box.h + 2; y += 2) { ring(box.x - 3, y); ring(box.x + box.w + 2, y); }
    let aId = -1, aN = 0;
    for (const [l, k] of around) if (k > aN) { aId = l; aN = k; }
    const s = makeSig((x, y) => label[y * W + x] !== id, box);
    blocks.push({
      kind: "block",
      id,
      box,
      fill,
      around: aId >= 0 ? [comps[aId].r, comps[aId].g, comps[aId].b] : null,
      fillRatio,
      hasContent: (glyphOwners.get(id) ?? 0) > 0,
      pageWide: box.w >= 0.9 * W || box.h >= 0.9 * H,
      sig: s.sig,
      sigCols: s.cols,
    });
  });

  const targets = blocks.filter((b) => {
    const wc = b.box.w * toCss, hc = b.box.h * toCss;
    return !b.pageWide && b.hasContent && wc <= 480 && hc <= 96 && wc / hc <= 20 && hc / wc <= 3;
  });

  return { width: W, height: H, toCss, pageBg, lines, blocks, targets, marks };
}

// ---------- Audit-level evaluations ----------

export interface ContrastIssue {
  line: TextLine;
  required: number;
  possiblyLarge: boolean;
}

export function textContrastIssues(m: ScreenModel): ContrastIssue[] {
  const out: ContrastIssue[] = [];
  for (const l of m.lines) {
    const large = l.fontPx >= 24;
    const possiblyLarge = !large && l.fontPx >= 18.5;
    const required = large ? 3 : 4.5;
    if (l.contrast < required) out.push({ line: l, required, possiblyLarge });
  }
  return out;
}

export function smallTextLines(m: ScreenModel, minPx: number) {
  return m.lines.filter((l) => l.fontPx < minPx);
}

export function smallTargets(m: ScreenModel, minPx: number) {
  return m.targets.filter((t) => Math.min(t.box.w, t.box.h) * m.toCss < minPx);
}

export function typeScale(m: ScreenModel): number[] {
  const sizes = m.lines.map((l) => l.fontPx).sort((a, b) => a - b);
  const clusters: number[][] = [];
  for (const s of sizes) {
    const last = clusters[clusters.length - 1];
    if (last && s - last[0] <= Math.max(1.5, last[0] * 0.1)) last.push(s);
    else clusters.push([s]);
  }
  return clusters.map((c) => Math.round(c.reduce((a, b) => a + b, 0) / c.length));
}

export interface AlignmentIssue {
  edgeA: number; // css px
  edgeB: number;
  boxes: Box[]; // elements on the minority edge
  majority: number;
}

/** Left edges that almost – but not quite – line up with other elements on the same surface. */
export function alignmentNearMisses(m: ScreenModel): AlignmentIssue[] {
  type E = { left: number; box: Box; surface: number; block: boolean };
  const els: E[] = [];
  const surfaceOf = (b: Block) => {
    // the surface a block sits on is approximated by its "around" colour key
    return b.around ? Math.round(b.around[0]) * 65536 + Math.round(b.around[1]) * 256 + Math.round(b.around[2]) : -1;
  };
  const blockSurfaceKey = new Map<number, number>();
  for (const b of m.blocks) blockSurfaceKey.set(b.id, Math.round(b.fill[0]) * 65536 + Math.round(b.fill[1]) * 256 + Math.round(b.fill[2]));
  for (const b of m.blocks) if (!b.pageWide) els.push({ left: b.box.x * m.toCss, box: b.box, surface: surfaceOf(b), block: true });
  for (const l of m.lines) {
    const key = Math.round(l.bg[0]) * 65536 + Math.round(l.bg[1]) * 256 + Math.round(l.bg[2]);
    els.push({ left: l.box.x * m.toCss, box: l.box, surface: key, block: false });
  }
  const bySurface = new Map<number, E[]>();
  for (const e of els) {
    if (e.surface < 0) continue;
    const a = bySurface.get(e.surface) ?? [];
    a.push(e);
    bySurface.set(e.surface, a);
  }
  const issues: AlignmentIssue[] = [];
  for (const list of bySurface.values()) {
    const sorted = [...list].sort((a, b) => a.left - b.left);
    const clusters: E[][] = [];
    for (const e of sorted) {
      const last = clusters[clusters.length - 1];
      if (last && e.left - last[last.length - 1].left <= 1.5) last.push(e);
      else clusters.push([e]);
    }
    for (let i = 0; i + 1 < clusters.length; i++) {
      const a = clusters[i], b = clusters[i + 1];
      const ca = a.reduce((s, e) => s + e.left, 0) / a.length;
      const cb = b.reduce((s, e) => s + e.left, 0) / b.length;
      const d = cb - ca;
      const anyBlock = a.some((e) => e.block) && b.some((e) => e.block);
      const min = anyBlock ? 2 : 3;
      if (d >= min && d <= 6 && (a.length >= 2 || b.length >= 2)) {
        const [maj, min2] = a.length >= b.length ? [a, b] : [b, a];
        issues.push({ edgeA: Math.round(ca), edgeB: Math.round(cb), boxes: min2.map((e) => e.box), majority: Math.round(maj === a ? ca : cb) });
      }
    }
  }
  return issues;
}

/** Vertical gaps between stacked blocks; reports similar-but-different values. */
export function spacingInconsistencies(m: ScreenModel): { gaps: number[]; nearPairs: [number, number][]; offGrid: number[] } {
  const bs = m.blocks.filter((b) => !b.pageWide);
  const gaps: number[] = [];
  for (const a of bs) {
    let best: Block | null = null;
    let bestGap = Infinity;
    for (const b of bs) {
      if (a === b) continue;
      const g = b.box.y - (a.box.y + a.box.h);
      if (g <= 0) continue;
      const ov = Math.min(a.box.x + a.box.w, b.box.x + b.box.w) - Math.max(a.box.x, b.box.x);
      if (ov < 0.5 * Math.min(a.box.w, b.box.w)) continue;
      if (g < bestGap) { bestGap = g; best = b; }
    }
    if (best) {
      const css = bestGap * m.toCss;
      if (css >= 4 && css <= 96) gaps.push(Math.round(css));
    }
  }
  const uniq = [...new Set(gaps)].sort((a, b) => a - b);
  const nearPairs: [number, number][] = [];
  for (let i = 0; i + 1 < uniq.length; i++) if (uniq[i + 1] - uniq[i] <= 3) nearPairs.push([uniq[i], uniq[i + 1]]);
  const offGrid = uniq.filter((g) => Math.min(g % 4, 4 - (g % 4)) > 1);
  return { gaps, nearPairs, offGrid };
}

/** Pairs of flat surface colours that are almost identical (likely an un-tokenised value). */
export function nearDuplicateFills(m: ScreenModel, lossy: boolean): [string, string][] {
  const fills: RGB[] = [];
  for (const b of m.blocks) {
    const c = b.fill.map((v) => Math.round(v)) as RGB;
    if (!fills.some((f) => Math.max(...f.map((v, i) => Math.abs(v - c[i]))) < (lossy ? 4 : 2))) fills.push(c);
  }
  const out: [string, string][] = [];
  for (let i = 0; i < fills.length; i++)
    for (let j = i + 1; j < fills.length; j++) {
      const d = colourDistance(fills[i], fills[j]);
      if (d <= 40) out.push([rgbToHex(fills[i]), rgbToHex(fills[j])]);
    }
  return out.slice(0, 6);
}

// ---------- Comparison: element matching ----------

export type ChangeKind = "moved" | "colour" | "resized" | "text-size" | "content" | "added" | "removed";

export interface ElementChange {
  kind: ChangeKind;
  before?: Element;
  after?: Element;
  dx?: number; // css px
  dy?: number;
  members?: number; // for grouped moves / grouped added text
  boxes?: Box[]; // after-image boxes (analysis px of after model) or before boxes for removals
  contrastBefore?: number;
  contrastAfter?: number;
  required?: number;
  contrastOf?: "text" | "label" | "shape";
  pushedBy?: Element;
}

const cssBox = (b: Box, k: number) => ({ x: b.x * k, y: b.y * k, w: b.w * k, h: b.h * k });

function iou(a: Box, b: Box) {
  const ix = Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x));
  const iy = Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y));
  const i = ix * iy;
  return i / (a.w * a.h + b.w * b.h - i || 1);
}

function inside(inner: Box, outer: Box, pad = 1) {
  return inner.x >= outer.x - pad && inner.y >= outer.y - pad && inner.x + inner.w <= outer.x + outer.w + pad && inner.y + inner.h <= outer.y + outer.h + pad;
}

/** Matches elements between two screens and classifies what changed, using rules only. */
export function diffScreens(A: ScreenModel, B: ScreenModel): ElementChange[] {
  const ea: Element[] = [...A.blocks, ...A.lines];
  const eb: Element[] = [...B.blocks, ...B.lines];
  const ka = A.toCss, kb = B.toCss;
  type Cand = { i: number; j: number; score: number };
  const cands: Cand[] = [];
  const diagA = Math.hypot(A.width * ka, A.height * ka);
  ea.forEach((a, i) => {
    const ca = cssBox(a.box, ka);
    eb.forEach((b, j) => {
      if (a.kind !== b.kind) return;
      const cb = cssBox(b.box, kb);
      if (Math.abs(ca.w - cb.w) > Math.max(3, 0.06 * ca.w) || Math.abs(ca.h - cb.h) > Math.max(2, 0.08 * ca.h)) return;
      const sd = sigDistance(a, b);
      if (sd > 0.14) return;
      const pos = Math.hypot(ca.x - cb.x, ca.y - cb.y) / diagA;
      cands.push({ i, j, score: sd * 4 + pos });
    });
  });
  cands.sort((x, y) => x.score - y.score);
  const ma = new Map<number, number>();
  const mb = new Set<number>();
  for (const c of cands) {
    if (ma.has(c.i) || mb.has(c.j)) continue;
    ma.set(c.i, c.j);
    mb.add(c.j);
  }

  const changes: ElementChange[] = [];
  const moves: { a: Element; b: Element; dx: number; dy: number }[] = [];
  const colourBlocks: Block[] = []; // after blocks whose colour changed
  for (const [i, j] of ma) {
    const a = ea[i], b = eb[j];
    const ca = cssBox(a.box, ka), cb = cssBox(b.box, kb);
    const dx = cb.x - ca.x, dy = cb.y - ca.y;
    if (Math.abs(dx) > 2 || Math.abs(dy) > 2) moves.push({ a, b, dx, dy });
    if (a.kind === "block" && b.kind === "block") {
      if (colourDistance(a.fill, b.fill) > 12) {
        colourBlocks.push(b);
        // Contrast of label text inside, if any
        const la = A.lines.find((l) => l.bgSurface === a.id);
        const lb = B.lines.find((l) => l.bgSurface === b.id);
        const ch: ElementChange = { kind: "colour", before: a, after: b, boxes: [b.box] };
        if (la && lb) {
          ch.contrastBefore = la.contrast;
          ch.contrastAfter = lb.contrast;
          ch.required = lb.fontPx >= 24 ? 3 : 4.5;
          ch.contrastOf = "label";
        } else if (a.around && b.around) {
          ch.contrastBefore = contrastRatio(a.fill, a.around);
          ch.contrastAfter = contrastRatio(b.fill, b.around);
          ch.required = 3;
          ch.contrastOf = "shape";
        }
        changes.push(ch);
      }
    } else if (a.kind === "text" && b.kind === "text") {
      const inChangedBlock = colourBlocks.some((cb2) => cb2.id === b.bgSurface);
      if (!inChangedBlock && (colourDistance(a.text, b.text) > 20 || colourDistance(a.bg, b.bg) > 12)) {
        changes.push({ kind: "colour", before: a, after: b, boxes: [b.box], contrastBefore: a.contrast, contrastAfter: b.contrast, required: b.fontPx >= 24 ? 3 : 4.5, contrastOf: "text" });
      }
    }
  }
  // Text colour changes inside changed blocks were folded into the block change above; drop any that slipped through order.
  for (let k = changes.length - 1; k >= 0; k--) {
    const c = changes[k];
    if (c.kind === "colour" && c.after?.kind === "text" && colourBlocks.some((b) => b.id === (c.after as TextLine).bgSurface)) changes.splice(k, 1);
  }

  // Remaining unmatched → resize / content change / added / removed.
  const ua = ea.map((_, i) => i).filter((i) => !ma.has(i));
  const ub = eb.map((_, j) => j).filter((j) => !mb.has(j));
  const shifts = [{ dx: 0, dy: 0 }, ...groupShifts(moves).map((g) => ({ dx: g.dx, dy: g.dy }))];
  const usedB = new Set<number>();
  const usedA = new Set<number>();
  for (const i of ua) {
    const a = ea[i];
    const ca = cssBox(a.box, ka);
    let best = -1, bestIou = 0.3;
    for (const j of ub) {
      if (usedB.has(j) || eb[j].kind !== a.kind) continue;
      const b = eb[j];
      const cb = cssBox(b.box, kb);
      for (const s of shifts) {
        const v = iou({ ...ca, x: ca.x + s.dx, y: ca.y + s.dy }, cb);
        if (v > bestIou) { bestIou = v; best = j; }
      }
    }
    if (best < 0) continue;
    const b = eb[best];
    if (a.kind === "block" && b.kind === "block") {
      if (colourDistance(a.fill, b.fill) > 25) continue;
      changes.push({ kind: "resized", before: a, after: b, boxes: [b.box] });
    } else if (a.kind === "text" && b.kind === "text") {
      if (Math.abs(a.fontPx - b.fontPx) >= 1.5) changes.push({ kind: "text-size", before: a, after: b, boxes: [b.box] });
      else changes.push({ kind: "content", before: a, after: b, boxes: [b.box] });
    }
    usedA.add(i);
    usedB.add(best);
  }

  const added = ub.filter((j) => !usedB.has(j)).map((j) => eb[j]);
  const removed = ua.filter((i) => !usedA.has(i)).map((i) => ea[i]);
  const addedRoots = foldChildren(added);
  const removedRoots = foldChildren(removed);
  for (const g of groupText(addedRoots)) changes.push({ kind: "added", after: g[0], members: g.length, boxes: g.map((e) => e.box) });
  for (const g of groupText(removedRoots)) changes.push({ kind: "removed", before: g[0], members: g.length, boxes: g.map((e) => e.box) });

  // Grouped moves, with a likely cause when an added element sits just above.
  for (const g of groupShifts(moves)) {
    const topMoved = Math.min(...g.items.map((m) => m.b.box.y * kb));
    const pushedBy = changes.find((c) => c.kind === "added" && c.after && Math.abs((c.after.box.y + c.after.box.h) * kb - topMoved) < Math.abs(g.dy) + 8 && c.after.box.y * kb < topMoved && Math.abs(g.dy) > 2);
    const roots = foldChildren(g.items.map((m) => m.b));
    changes.push({ kind: "moved", dx: g.dx, dy: g.dy, members: roots.length, boxes: roots.map((e) => e.box), after: roots[0], pushedBy: pushedBy?.after });
  }
  return changes;
}

function groupShifts(moves: { a: Element; b: Element; dx: number; dy: number }[]) {
  const groups = new Map<string, { dx: number; dy: number; items: typeof moves }>();
  for (const m of moves) {
    const key = `${Math.round(m.dx / 3)}|${Math.round(m.dy / 3)}`;
    const g = groups.get(key) ?? { dx: 0, dy: 0, items: [] };
    g.items.push(m);
    groups.set(key, g);
  }
  return [...groups.values()].map((g) => ({ ...g, dx: Math.round(g.items.reduce((s, m) => s + m.dx, 0) / g.items.length), dy: Math.round(g.items.reduce((s, m) => s + m.dy, 0) / g.items.length) })).sort((a, b) => b.items.length - a.items.length);
}

/** Removes elements that sit inside another element of the same list (e.g. a label inside a new button). */
function foldChildren<T extends Element>(els: T[]): T[] {
  return els.filter((e) => !els.some((o) => o !== e && o.kind === "block" && inside(e.box, o.box) && (o.box.w * o.box.h > e.box.w * e.box.h)));
}

/** Groups vertically adjacent text lines (a paragraph) so they are reported once. */
function groupText(els: Element[]): Element[][] {
  const out: Element[][] = [];
  const lines = els.filter((e) => e.kind === "text").sort((a, b) => a.box.y - b.box.y);
  for (const l of lines) {
    const g = out.find((grp) => {
      const last = grp[grp.length - 1];
      return last.kind === "text" && l.box.y - (last.box.y + last.box.h) <= 1.2 * last.box.h && Math.min(l.box.x + l.box.w, last.box.x + last.box.w) - Math.max(l.box.x, last.box.x) > 0;
    });
    if (g) g.push(l);
    else out.push([l]);
  }
  for (const b of els.filter((e) => e.kind === "block")) out.push([b]);
  return out;
}

// ---------- Plain-language helpers ----------

export function describeLocation(b: Box, W: number, H: number): string {
  const cx = (b.x + b.w / 2) / W;
  const cy = (b.y + b.h / 2) / H;
  const v = cy < 0.33 ? "top" : cy < 0.66 ? "middle" : "bottom";
  const h = cx < 0.33 ? "left" : cx < 0.66 ? "centre" : "right";
  return v === "middle" && h === "centre" ? "Centre of the screen" : `${v[0].toUpperCase()}${v.slice(1)} ${h} of the screen`;
}

export function describeElement(e: Element, toCss: number): string {
  const w = Math.round(e.box.w * toCss), h = Math.round(e.box.h * toCss);
  if (e.kind === "text") return `text line (~${Math.round(e.fontPx)}px, ${rgbToHex(e.text)} on ${rgbToHex(e.bg)})`;
  const noun = !e.hasContent ? "shape" : h <= 64 && w <= 480 ? "button-like element" : e.pageWide ? "full-width bar" : "panel";
  return `${rgbToHex(e.fill)} ${noun} (${w} × ${h}px)`;
}

export function toRegion(b: Box, W: number, H: number, pad = 2) {
  const x = Math.max(0, b.x - pad), y = Math.max(0, b.y - pad);
  return { x: x / W, y: y / H, w: Math.min(W - x, b.w + 2 * pad) / W, h: Math.min(H - y, b.h + 2 * pad) / H };
}

export function unionBox(bs: Box[]): Box {
  const x0 = Math.min(...bs.map((b) => b.x)), y0 = Math.min(...bs.map((b) => b.y));
  const x1 = Math.max(...bs.map((b) => b.x + b.w)), y1 = Math.max(...bs.map((b) => b.y + b.h));
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}
