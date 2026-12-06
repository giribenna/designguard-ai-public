import { contrast, type RGB } from './color';

/**
 * Automatic text detection + contrast measurement, fully deterministic (no AI, no network).
 *
 * 1. Each pixel is compared with the average brightness of its neighbourhood, giving a "lighter than
 *    surroundings" mask and a "darker than surroundings" mask.
 * 2. Connected blobs in each mask that have the size and shape of letters are kept.
 * 3. Letters of similar height that sit side by side on one baseline are grouped into text lines.
 * 4. For every line the text colour (core of the letter strokes) and the background colour (pixels around the
 *    letters) are measured and the WCAG contrast ratio is computed — on average and for the worst part of the
 *    background, so text over photos and gradients is caught too.
 */

export interface TextLine {
  /** Normalised 0–1 region of the line, including a small margin. */
  region: { x: number; y: number; w: number; h: number };
  fg: RGB; bg: RGB; worstBg: RGB;
  ratio: number; worst: number;
  /** Standard deviation of background brightness (0–255): high = busy/photographic background. */
  bgStd: number;
  /** Tallest letter height in working pixels. */
  capPx: number;
  chars: number;
  polarity: 'light' | 'dark';
}

interface Comp { x0: number; y0: number; x1: number; y1: number; area: number; sumG: number; sumD: number; pol: 0 | 1; id: number }
interface Line { pol: 0 | 1; x0: number; y0: number; x1: number; y1: number; refH: number; comps: Comp[] }

const T = 10; // minimum brightness difference from the neighbourhood (0–255)

export function detectTextLines(px: Uint8ClampedArray, W: number, H: number): TextLine[] {
  const N = W * H;
  const R = new Uint8Array(N), G = new Uint8Array(N), B = new Uint8Array(N);
  const gray = new Float32Array(N);
  for (let i = 0, j = 0; i < N; i++, j += 4) {
    const a = px[j + 3] / 255; // composite transparency over white
    const r = px[j] * a + 255 * (1 - a), g = px[j + 1] * a + 255 * (1 - a), b = px[j + 2] * a + 255 * (1 - a);
    R[i] = r; G[i] = g; B[i] = b;
    gray[i] = 0.299 * r + 0.587 * g + 0.114 * b;
  }

  // Integral image → local mean over a (2r+1)² window.
  const W1 = W + 1;
  const S = new Float64Array(W1 * (H + 1));
  for (let y = 0; y < H; y++) {
    let row = 0;
    for (let x = 0; x < W; x++) { row += gray[y * W + x]; S[(y + 1) * W1 + x + 1] = S[y * W1 + x + 1] + row; }
  }
  const rad = Math.max(10, Math.min(60, Math.round(Math.min(W, H) * 0.035)));
  const diff = new Float32Array(N);
  for (let y = 0; y < H; y++) {
    const ya = Math.max(0, y - rad), yb = Math.min(H, y + rad + 1);
    for (let x = 0; x < W; x++) {
      const xa = Math.max(0, x - rad), xb = Math.min(W, x + rad + 1);
      const sum = S[yb * W1 + xb] - S[ya * W1 + xb] - S[yb * W1 + xa] + S[ya * W1 + xa];
      diff[y * W + x] = gray[y * W + x] - sum / ((yb - ya) * (xb - xa));
    }
  }

  // Connected components (8-connected) for each polarity. 0 = light text, 1 = dark text.
  const labels = [new Int32Array(N), new Int32Array(N)];
  const comps: Comp[] = [];
  const stack = new Int32Array(N);
  for (const pol of [0, 1] as const) {
    const lab = labels[pol];
    const on = pol === 0 ? (i: number) => diff[i] > T : (i: number) => diff[i] < -T;
    for (let s = 0; s < N; s++) {
      if (lab[s] || !on(s)) continue;
      const c: Comp = { x0: W, y0: H, x1: 0, y1: 0, area: 0, sumG: 0, sumD: 0, pol, id: comps.length + 1 };
      comps.push(c);
      let sp = 0; stack[sp++] = s; lab[s] = c.id;
      while (sp) {
        const i = stack[--sp]; const x = i % W, y = (i - x) / W;
        c.area++; c.sumG += gray[i]; c.sumD += Math.abs(diff[i]);
        if (x < c.x0) c.x0 = x; if (x > c.x1) c.x1 = x; if (y < c.y0) c.y0 = y; if (y > c.y1) c.y1 = y;
        for (let dy = -1; dy <= 1; dy++) {
          const yy = y + dy; if (yy < 0 || yy >= H) continue;
          for (let dx = -1; dx <= 1; dx++) {
            const xx = x + dx; if (xx < 0 || xx >= W) continue;
            const k = yy * W + xx;
            if (!lab[k] && on(k)) { lab[k] = c.id; stack[sp++] = k; }
          }
        }
      }
    }
  }

  // Keep blobs shaped like letters — or like whole words, which is how text looks in small/low-res exports.
  const maxH = Math.min(160, H * 0.2);
  const est = new Map<Comp, number>();
  const chars = comps.filter((c) => {
    const w = c.x1 - c.x0 + 1, h = c.y1 - c.y0 + 1, fill = c.area / (w * h);
    if (h < 6 || h > maxH || c.area < 10 || fill < 0.1) return false;
    if (fill > 0.92 && w > 0.35 * h) return false; // solid rectangles / dots are shapes, not letters
    if (w <= 1.6 * h) { est.set(c, 1); return true; }
    if (w > 14 * h || fill > 0.8 || fill < 0.18) return false; // long bars, outlines, textures
    est.set(c, Math.max(1, Math.round(w / (0.6 * h))));
    return true;
  }).sort((a, b) => a.x0 - b.x0);

  // Group into lines: same polarity, overlapping vertically, similar height, small horizontal gap.
  const lines: Line[] = [];
  for (const c of chars) {
    const h = c.y1 - c.y0 + 1, cy = (c.y0 + c.y1) / 2;
    let best: Line | null = null, bestGap = Infinity;
    for (const l of lines) {
      if (l.pol !== c.pol) continue;
      const lh = l.refH;
      if (Math.max(h, lh) / Math.min(h, lh) > 2.6) continue;
      const lcy = (l.y0 + l.y1) / 2;
      if (cy < l.y0 - 0.2 * lh || cy > l.y1 + 0.2 * lh || lcy < c.y0 - 0.2 * h || lcy > c.y1 + 0.2 * h) continue;
      const gap = c.x0 - l.x1;
      if (gap < -0.5 * lh || gap > 1.6 * Math.max(lh, h)) continue;
      if (gap < bestGap) { bestGap = gap; best = l; }
    }
    if (best) {
      best.comps.push(c);
      best.x0 = Math.min(best.x0, c.x0); best.x1 = Math.max(best.x1, c.x1);
      best.y0 = Math.min(best.y0, c.y0); best.y1 = Math.max(best.y1, c.y1);
      best.refH = Math.max(best.refH, h);
    } else lines.push({ pol: c.pol, x0: c.x0, y0: c.y0, x1: c.x1, y1: c.y1, refH: h, comps: [c] });
  }

  const calm = (l: Line) => {
    const pad = Math.max(3, Math.round(0.35 * l.refH)), lab = labels[l.pol];
    let n = 0, m = 0, q = 0;
    for (let y = Math.max(0, l.y0 - pad); y <= Math.min(H - 1, l.y1 + pad); y++) for (let x = Math.max(0, l.x0 - pad); x <= Math.min(W - 1, l.x1 + pad); x++) {
      const i = y * W + x; if (lab[i]) continue; n++; m += gray[i]; q += gray[i] * gray[i];
    }
    return n ? Math.sqrt(Math.max(0, q / n - (m / n) ** 2)) : 99;
  };
  let kept = lines.filter((l) => {
    const n = l.comps.reduce((s, c) => s + est.get(c)!, 0);
    if (n < 3 || l.x1 - l.x0 < 1.8 * l.refH) return false;
    // Letters of one line share a colour…
    const gs = l.comps.map((c) => c.sumG / c.area);
    const m = gs.reduce((s, v) => s + v, 0) / gs.length;
    if (Math.sqrt(gs.reduce((s, v) => s + (v - m) ** 2, 0) / gs.length) > 28) return false;
    // …and a baseline: most letter bottoms sit on the same row (descenders excepted).
    const bottoms = l.comps.map((c) => c.y1).sort((a, b) => a - b);
    const base = bottoms[Math.floor(bottoms.length / 2)];
    const onBase = l.comps.filter((c) => Math.abs(c.y1 - base) <= Math.max(2, 0.14 * l.refH)).length;
    if (onBase < Math.max(1, l.comps.length * 0.6)) return false;
    const tops = l.comps.filter((c) => c.y1 - c.y0 + 1 >= 0.45 * l.refH).length;
    if (tops < l.comps.length * 0.6) return false;
    // Faint candidates look a lot like photo texture (ripples, foliage). Accept them only when they read clearly
    // as a line of text on a calm surface — e.g. faint label text inside a button.
    const strength = l.comps.reduce((s, c) => s + c.sumD, 0) / l.comps.reduce((s, c) => s + c.area, 0);
    if (strength >= 20) return n >= 5 || calm(l) <= 20; // very short "words" on busy photos are usually texture
    const hs = l.comps.map((c) => c.y1 - c.y0 + 1);
    return n >= 6 && l.x1 - l.x0 >= 6 * l.refH && Math.max(...hs) / Math.min(...hs) <= 1.5 && onBase === l.comps.length
      && calm(l) <= 10;
  });

  // Where a light line and a dark line overlap (letters vs. gaps between them), keep the stronger one.
  kept.sort((a, b) => b.comps.length - a.comps.length);
  const final: Line[] = [];
  for (const l of kept) {
    const area = (l.x1 - l.x0 + 1) * (l.y1 - l.y0 + 1);
    const clash = final.some((f) => {
      const ix = Math.min(f.x1, l.x1) - Math.max(f.x0, l.x0), iy = Math.min(f.y1, l.y1) - Math.max(f.y0, l.y0);
      return ix > 0 && iy > 0 && (ix * iy) / Math.min(area, (f.x1 - f.x0 + 1) * (f.y1 - f.y0 + 1)) > 0.4;
    });
    if (!clash) final.push(l);
  }
  kept = final;

  const out: TextLine[] = [];
  for (const l of kept) {
    const lab = labels[l.pol];
    const ids = new Set(l.comps.map((c) => c.id));
    const pad = Math.max(3, Math.round(0.35 * l.refH));
    const bx0 = Math.max(0, l.x0 - pad), by0 = Math.max(0, l.y0 - pad), bx1 = Math.min(W - 1, l.x1 + pad), by1 = Math.min(H - 1, l.y1 + pad);
    const fgIdx: number[] = []; const bgIdx: number[] = [];
    const sign = l.pol === 0 ? 1 : -1;
    for (let y = by0; y <= by1; y++) for (let x = bx0; x <= bx1; x++) {
      const i = y * W + x;
      if (ids.has(lab[i])) fgIdx.push(i);
      else if (sign * diff[i] < T / 2 && !lab[i]) bgIdx.push(i);
    }
    if (fgIdx.length < 10 || bgIdx.length < 20) continue;
    // Text colour: the most saturated 30% of stroke pixels (edges are anti-aliased).
    fgIdx.sort((a, b) => sign * (diff[b] - diff[a]));
    const core = fgIdx.slice(0, Math.max(5, Math.round(fgIdx.length * 0.3)));
    const avg = (idx: number[]): RGB => {
      let r = 0, g = 0, b = 0;
      for (const i of idx) { r += R[i]; g += G[i]; b += B[i]; }
      return [r / idx.length, g / idx.length, b / idx.length];
    };
    const fg = avg(core), bg = avg(bgIdx);
    let m = 0; for (const i of bgIdx) m += gray[i]; m /= bgIdx.length;
    let v = 0; for (const i of bgIdx) v += (gray[i] - m) ** 2;
    const bgStd = Math.sqrt(v / bgIdx.length);
    // Worst background: the 10% of background pixels closest in brightness to the text.
    const fgG = 0.299 * fg[0] + 0.587 * fg[1] + 0.114 * fg[2];
    bgIdx.sort((a, b) => Math.abs(gray[a] - fgG) - Math.abs(gray[b] - fgG));
    const worstBg = avg(bgIdx.slice(0, Math.max(5, Math.round(bgIdx.length * 0.1))));
    out.push({
      region: { x: bx0 / W, y: by0 / H, w: (bx1 - bx0 + 1) / W, h: (by1 - by0 + 1) / H },
      fg, bg, worstBg, ratio: contrast(fg, bg), worst: contrast(fg, worstBg), bgStd,
      capPx: l.refH, chars: l.comps.reduce((s, c) => s + est.get(c)!, 0), polarity: l.pol === 0 ? 'light' : 'dark',
    });
  }
  return out.sort((a, b) => a.region.y - b.region.y || a.region.x - b.region.x);
}

/** Draws the screen at a working size suited to text detection (small images are enlarged) and scans it. */
export async function scanScreenText(img: HTMLImageElement) {
  const W = img.naturalWidth, H = img.naturalHeight;
  const k = Math.min(4, Math.sqrt(3_000_000 / (W * H)));
  const w = Math.max(1, Math.round(W * k)), h = Math.max(1, Math.round(H * k));
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const ctx = c.getContext('2d', { willReadFrequently: true })!;
  ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, w, h);
  ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, 0, 0, w, h);
  const lines = detectTextLines(ctx.getImageData(0, 0, w, h).data, w, h);
  return { lines, workScale: w / W };
}
