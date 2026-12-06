import { contrast, type RGB } from './color';
import { loadImage } from './files';
import type { Region } from './types';

export function imageData(img: HTMLImageElement, maxEdge = 0) {
  const k = maxEdge ? Math.min(1, maxEdge / Math.max(img.naturalWidth, img.naturalHeight)) : 1;
  const w = Math.max(1, Math.round(img.naturalWidth * k)), h = Math.max(1, Math.round(img.naturalHeight * k));
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const ctx = c.getContext('2d', { willReadFrequently: true })!;
  ctx.drawImage(img, 0, 0, w, h);
  return ctx.getImageData(0, 0, w, h);
}

interface Bucket { n: number; r: number; g: number; b: number }
export function cluster(data: Uint8ClampedArray, step = 1) {
  const m = new Map<number, Bucket>();
  for (let i = 0; i < data.length; i += 4 * step) {
    if (data[i + 3] < 128) continue;
    const k = ((data[i] >> 4) << 8) | ((data[i + 1] >> 4) << 4) | (data[i + 2] >> 4);
    const b = m.get(k) ?? { n: 0, r: 0, g: 0, b: 0 };
    b.n++; b.r += data[i]; b.g += data[i + 1]; b.b += data[i + 2];
    m.set(k, b);
  }
  return [...m.values()].sort((a, b) => b.n - a.n).map((b) => ({ share: b.n, rgb: [b.r / b.n, b.g / b.n, b.b / b.n] as RGB }));
}

/**
 * Deterministic contrast measurement for a text region: the dominant colour cluster is taken as the background,
 * and the significant cluster (≥3% of pixels) with the highest contrast against it as the text colour.
 */
export async function measureRegionContrast(fileId: string, r: Region) {
  const img = await loadImage(fileId);
  const W = img.naturalWidth, H = img.naturalHeight;
  const x = Math.max(0, Math.floor(r.x * W)), y = Math.max(0, Math.floor(r.y * H));
  const w = Math.min(W - x, Math.ceil(r.w * W)), h = Math.min(H - y, Math.ceil(r.h * H));
  if (w < 3 || h < 3) return null;
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const ctx = c.getContext('2d', { willReadFrequently: true })!;
  ctx.drawImage(img, x, y, w, h, 0, 0, w, h);
  const cl = cluster(ctx.getImageData(0, 0, w, h).data);
  const total = cl.reduce((s, c) => s + c.share, 0);
  if (!cl.length) return null;
  const bg = cl[0].rgb;
  const candidates = cl.slice(1).filter((c) => c.share / total >= 0.03);
  if (!candidates.length) return null;
  let fg = candidates[0].rgb, best = contrast(bg, fg);
  for (const c of candidates) { const k = contrast(bg, c.rgb); if (k > best) { best = k; fg = c.rgb; } }
  return { fg, bg, ratio: best, heightPx: h };
}

/** Dominant colours (≥ minShare of pixels) on a downsampled copy of the image. */
export async function dominantColours(fileId: string, minShare = 0.015) {
  const img = await loadImage(fileId);
  const d = imageData(img, 400);
  const cl = cluster(d.data);
  const total = cl.reduce((s, c) => s + c.share, 0);
  return cl.filter((c) => c.share / total >= minShare).slice(0, 12).map((c) => ({ rgb: c.rgb, share: c.share / total }));
}

export function sampleAt(img: HTMLImageElement, nx: number, ny: number): RGB {
  const c = document.createElement('canvas'); c.width = 1; c.height = 1;
  const ctx = c.getContext('2d', { willReadFrequently: true })!;
  ctx.drawImage(img, Math.floor(nx * img.naturalWidth), Math.floor(ny * img.naturalHeight), 1, 1, 0, 0, 1, 1);
  const p = ctx.getImageData(0, 0, 1, 1).data;
  return [p[0], p[1], p[2]];
}

/** Pixel diff between two screens. Both are scaled to the same width; heights are compared over the shared area. */
export async function pixelDiff(beforeId: string, afterId: string) {
  const [a, b] = await Promise.all([loadImage(beforeId), loadImage(afterId)]);
  const W = Math.min(800, a.naturalWidth, b.naturalWidth);
  const ha = Math.round((a.naturalHeight * W) / a.naturalWidth), hb = Math.round((b.naturalHeight * W) / b.naturalWidth);
  const H = Math.min(ha, hb);
  const draw = (img: HTMLImageElement, h: number) => {
    const c = document.createElement('canvas'); c.width = W; c.height = H;
    const ctx = c.getContext('2d', { willReadFrequently: true })!;
    ctx.drawImage(img, 0, 0, W, h);
    return ctx.getImageData(0, 0, W, H).data;
  };
  const da = draw(a, ha), db = draw(b, hb);
  const aspectA = a.naturalWidth / a.naturalHeight, aspectB = b.naturalWidth / b.naturalHeight;
  const comparable = Math.abs(aspectA - aspectB) / aspectA < 0.05;
  const sizeNote = comparable ? '' : `Screens have different proportions (${a.naturalWidth}×${a.naturalHeight} vs ${b.naturalWidth}×${b.naturalHeight}); the pixel diff only covers the shared top area and may over-report changes.`;
  const cell = 16; const cols = Math.ceil(W / cell), rows = Math.ceil(H / cell);
  const grid = new Uint16Array(cols * rows);
  let changed = 0;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const i = (y * W + x) * 4;
    if (Math.abs(da[i] - db[i]) + Math.abs(da[i + 1] - db[i + 1]) + Math.abs(da[i + 2] - db[i + 2]) > 60) {
      changed++; grid[Math.floor(y / cell) * cols + Math.floor(x / cell)]++;
    }
  }
  // Connected components of "changed" cells → change regions
  const on = (i: number) => grid[i] > cell * cell * 0.04;
  const seen = new Uint8Array(cols * rows); const regions: Region[] = [];
  for (let i = 0; i < grid.length; i++) {
    if (seen[i] || !on(i)) continue;
    let minX = cols, minY = rows, maxX = 0, maxY = 0; const stack = [i]; seen[i] = 1;
    while (stack.length) {
      const j = stack.pop()!; const cx = j % cols, cy = Math.floor(j / cols);
      minX = Math.min(minX, cx); maxX = Math.max(maxX, cx); minY = Math.min(minY, cy); maxY = Math.max(maxY, cy);
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, -1], [1, -1], [-1, 1]]) {
        const nx = cx + dx, ny = cy + dy, k = ny * cols + nx;
        if (nx >= 0 && ny >= 0 && nx < cols && ny < rows && !seen[k] && on(k)) { seen[k] = 1; stack.push(k); }
      }
    }
    regions.push({ x: (minX * cell) / W, y: (minY * cell) / ha, w: ((maxX - minX + 1) * cell) / W, h: ((maxY - minY + 1) * cell) / ha });
  }
  regions.sort((p, q) => q.w * q.h - p.w * p.h);
  return { percent: (changed / (W * H)) * 100, regions: regions.slice(0, 25), comparable, sizeNote };
}

/** Render a red difference mask (as a data URL) for the overlay "difference" view. */
export async function diffMask(beforeId: string, afterId: string) {
  const [a, b] = await Promise.all([loadImage(beforeId), loadImage(afterId)]);
  const W = Math.min(1200, a.naturalWidth); const H = Math.round((a.naturalHeight * W) / a.naturalWidth);
  const ca = document.createElement('canvas'); ca.width = W; ca.height = H;
  const x = ca.getContext('2d', { willReadFrequently: true })!;
  x.drawImage(a, 0, 0, W, H); const da = x.getImageData(0, 0, W, H);
  x.clearRect(0, 0, W, H); x.drawImage(b, 0, 0, W, (b.naturalHeight * W) / b.naturalWidth); const db = x.getImageData(0, 0, W, H);
  const out = x.createImageData(W, H);
  for (let i = 0; i < da.data.length; i += 4) {
    const d = Math.abs(da.data[i] - db.data[i]) + Math.abs(da.data[i + 1] - db.data[i + 1]) + Math.abs(da.data[i + 2] - db.data[i + 2]);
    const g = (da.data[i] + da.data[i + 1] + da.data[i + 2]) / 3;
    if (d > 60) { out.data[i] = 220; out.data[i + 1] = 38; out.data[i + 2] = 38; out.data[i + 3] = 255; }
    else { out.data[i] = out.data[i + 1] = out.data[i + 2] = 255 - (255 - g) * 0.25; out.data[i + 3] = 255; }
  }
  x.putImageData(out, 0, 0);
  return ca.toDataURL('image/png');
}

/** Crop of a normalised region, scaled so its long edge is at most `maxEdge` (or to an exact size when w and h are given). */
export function cropCanvas(img: HTMLImageElement, r: Region, maxEdge = 240, size?: { w: number; h: number }) {
  const sx = r.x * img.naturalWidth, sy = r.y * img.naturalHeight, sw = Math.max(1, r.w * img.naturalWidth), sh = Math.max(1, r.h * img.naturalHeight);
  const k = Math.min(1, maxEdge / Math.max(sw, sh));
  const c = document.createElement('canvas');
  c.width = size?.w ?? Math.max(1, Math.round(sw * k)); c.height = size?.h ?? Math.max(1, Math.round(sh * k));
  const ctx = c.getContext('2d', { willReadFrequently: true })!;
  ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height);
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, sx, sy, sw, sh, 0, 0, c.width, c.height);
  return c;
}
