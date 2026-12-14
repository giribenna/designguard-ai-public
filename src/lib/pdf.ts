import { jsPDF } from 'jspdf';
import { CALLOUT, CLASS_ORDER, layoutCallouts, type Callout } from './callouts';
import { loadImage } from './files';
import { cropCanvas } from './pixels';
import { padRegion } from './regionDescribe';
import { getState, saveReport } from './store';
import { AUDIT_CATEGORIES, COMPARE_CATEGORIES, SEVERITIES, originLabel, type Audit, type Comparison, type Rating, type Region, type Report, type Severity, type UsabilityIssue, type UsabilityReview } from './types';
import { HEURISTICS, HEURISTIC_CITATION, PATTERNS, RATING_SHORT, USABILITY_CHECKS } from './usabilityRules';
import { BAND, overallScore, screenScore, bandFor } from './usabilityScore';
import { fmtDate, uid } from './util';

// jsPDF's built-in fonts are Latin-1 only; normalise typographic characters.
const MAP: Record<string, string> = { '“': '"', '”': '"', '‘': "'", '’': "'", '–': '-', '—': '-', '…': '...', '≥': '>=', '≤': '<=', '×': 'x', '→': '->', '✓': 'OK', '•': '-', '›': '>', 'ΔE': 'dE', 'Δ': 'd' };
const t = (s: string) => String(s ?? '').replace(/ΔE|[“”‘’–—…≥≤×→✓•›Δ]/g, (c) => MAP[c] ?? '').replace(/[^\x09\x0A\x0D\x20-\x7E\xA0-\xFF]/g, '');

const SEV_RGB: Record<string, [number, number, number]> = { critical: [185, 28, 28], high: [194, 65, 12], medium: [180, 83, 9], low: [3, 105, 161], info: [71, 85, 105] };
const CLS_RGB = Object.fromEntries(CLASS_ORDER.map((k) => [k, CALLOUT[k].rgb])) as Record<string, [number, number, number]>;
const HEAT_RGB: Record<string, [number, number, number]> = { critical: [220, 38, 38], high: [234, 88, 12], medium: [245, 158, 11], low: [234, 179, 8], info: [59, 130, 246] };
const HEAT_A: Record<string, number> = { critical: 0.75, high: 0.65, medium: 0.55, low: 0.45, info: 0.3 };
const tint = (c: [number, number, number], a = 0.88): [number, number, number] => c.map((v) => Math.round(v + (255 - v) * a)) as [number, number, number];

class Doc {
  pdf = new jsPDF({ unit: 'pt', format: 'a4' });
  W = this.pdf.internal.pageSize.getWidth(); H = this.pdf.internal.pageSize.getHeight();
  M = 48; y = 48;
  constructor(public title: string) {}
  ensure(h: number) { if (this.y + h > this.H - this.M) { this.pdf.addPage(); this.y = this.M; } }
  h1(s: string) { this.ensure(40); this.pdf.setFont('helvetica', 'bold').setFontSize(20).setTextColor(15, 23, 42); this.pdf.text(t(s), this.M, this.y + 16); this.y += 30; }
  h2(s: string) { this.ensure(34); this.y += 8; this.pdf.setFont('helvetica', 'bold').setFontSize(13).setTextColor(15, 23, 42); this.pdf.text(t(s), this.M, this.y + 10); this.y += 16; this.pdf.setDrawColor(226, 232, 240).line(this.M, this.y, this.W - this.M, this.y); this.y += 10; }
  h3(s: string, color: [number, number, number] = [15, 23, 42]) { this.ensure(22); this.pdf.setFont('helvetica', 'bold').setFontSize(10.5).setTextColor(...color); const lines = this.pdf.splitTextToSize(t(s), this.W - 2 * this.M); this.pdf.text(lines, this.M, this.y + 9); this.y += lines.length * 13 + 2; }
  p(s: string, opts: { size?: number; color?: [number, number, number]; bold?: boolean; indent?: number } = {}) {
    if (!s) return;
    const size = opts.size ?? 9.5; const x = this.M + (opts.indent ?? 0);
    this.pdf.setFont('helvetica', opts.bold ? 'bold' : 'normal').setFontSize(size).setTextColor(...(opts.color ?? [51, 65, 85]));
    for (const line of this.pdf.splitTextToSize(t(s), this.W - this.M - x) as string[]) { this.ensure(size + 4); this.pdf.text(line, x, this.y + size); this.y += size + 3; }
    this.y += 3;
  }
  kv(rows: [string, string][]) {
    for (const [k, v] of rows) {
      const lines = this.pdf.setFontSize(9.5).splitTextToSize(t(v || '-'), this.W - 2 * this.M - 140) as string[];
      this.ensure(lines.length * 12.5 + 4);
      this.pdf.setFont('helvetica', 'bold').setTextColor(71, 85, 105).text(t(k), this.M, this.y + 9.5);
      this.pdf.setFont('helvetica', 'normal').setTextColor(15, 23, 42).text(lines, this.M + 140, this.y + 9.5);
      this.y += lines.length * 12.5 + 4;
    }
    this.y += 4;
  }
  bar(items: { label: string; n: number; rgb: [number, number, number] }[]) {
    const total = items.reduce((a, b) => a + b.n, 0) || 1; let x = this.M; const w = this.W - 2 * this.M;
    this.ensure(50);
    for (const i of items) { const iw = (i.n / total) * w; if (iw > 0) { this.pdf.setFillColor(...i.rgb).rect(x, this.y, iw, 10, 'F'); x += iw; } }
    this.y += 20;
    this.pdf.setFontSize(9);
    let lx = this.M;
    for (const i of items) { this.pdf.setFillColor(...i.rgb).rect(lx, this.y - 7, 8, 8, 'F'); this.pdf.setTextColor(51, 65, 85).text(t(`${i.label} (${i.n})`), lx + 12, this.y); lx += 95; if (lx > this.W - 120) { lx = this.M; this.y += 14; } }
    this.y += 16;
  }
  async image(fileId: string, maxW: number, maxH: number, markers: Region[] = [], x?: number, label?: string, noAdvance = false, numbers?: number[]) {
    const img = await loadImage(fileId).catch(() => null);
    if (!img) { this.p('(image not available on this device)'); return 0; }
    const k = Math.min(maxW / img.naturalWidth, maxH / img.naturalHeight);
    const w = img.naturalWidth * k, h = img.naturalHeight * k;
    const c = document.createElement('canvas'); const scale = Math.min(2, 1200 / img.naturalWidth);
    c.width = Math.round(img.naturalWidth * scale); c.height = Math.round(img.naturalHeight * scale);
    const ctx = c.getContext('2d')!; ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height); ctx.drawImage(img, 0, 0, c.width, c.height);
    markers.forEach((r) => { ctx.strokeStyle = '#ea580c'; ctx.lineWidth = Math.max(2, c.width / 300); ctx.strokeRect(r.x * c.width, r.y * c.height, r.w * c.width, r.h * c.height); });
    // Badges drawn after all boxes so no box line crosses a number; kept inside the image so none is cut off.
    markers.forEach((r, i) => {
      const rad = Math.max(9, c.width / 90);
      const bx = Math.min(c.width - rad - 1, Math.max(rad + 1, r.x * c.width)), by = Math.min(c.height - rad - 1, Math.max(rad + 1, r.y * c.height));
      ctx.fillStyle = '#0f172a'; ctx.strokeStyle = '#fff'; ctx.lineWidth = Math.max(1.5, rad / 6); ctx.beginPath(); ctx.arc(bx, by, rad, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      ctx.fillStyle = '#fff'; ctx.font = `bold ${rad * 1.1}px sans-serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(String(numbers?.[i] ?? i + 1), bx, by + 0.5);
    });
    this.ensure(h + (label ? 16 : 6));
    const px = x ?? this.M;
    if (label) { this.pdf.setFont('helvetica', 'bold').setFontSize(9).setTextColor(71, 85, 105).text(t(label), px, this.y + 9); }
    const top = this.y + (label ? 14 : 0);
    this.pdf.addImage(c.toDataURL('image/jpeg', 0.82), 'JPEG', px, top, w, h);
    this.pdf.setDrawColor(203, 213, 225).rect(px, top, w, h);
    if (!noAdvance) this.y = top + h + 10;
    return h + (label ? 14 : 0);
  }
  /** Close-up of one finding's area: padded crop with the area outlined and its number shown, plus a mini map of where it is. */
  async findingCrop(img: HTMLImageElement, r: Region, n: number, rgb: [number, number, number]) {
    // Generous context: at least 60% of the area's size on each side and never less than ~8% of the screen.
    const p = padRegion(r, 0.6, 0.08);
    const c = cropCanvas(img, p, 1100);
    const ctx = c.getContext('2d')!;
    const sx = c.width / p.w, sy = c.height / p.h;
    const bx = (r.x - p.x) * sx, by = (r.y - p.y) * sy, bw = Math.max(2, r.w * sx), bh = Math.max(2, r.h * sy);
    const col = `rgb(${rgb.join(',')})`;
    // No dimming: colours around the area stay true so contrast can still be judged by eye.
    const lw = Math.max(2, c.width / 260);
    ctx.lineWidth = lw * 2.2; ctx.strokeStyle = 'rgba(255,255,255,0.9)'; ctx.strokeRect(bx - lw, by - lw, bw + 2 * lw, bh + 2 * lw);
    ctx.lineWidth = lw; ctx.strokeStyle = col; ctx.strokeRect(bx - lw, by - lw, bw + 2 * lw, bh + 2 * lw);
    const rad = Math.max(10, Math.min(c.width, c.height) / 16);
    const cx0 = Math.min(c.width - rad - 2, Math.max(rad + 2, bx - lw)), cy0 = Math.min(c.height - rad - 2, Math.max(rad + 2, by - lw));
    ctx.fillStyle = col; ctx.strokeStyle = '#fff'; ctx.lineWidth = Math.max(2, rad / 5); ctx.beginPath(); ctx.arc(cx0, cy0, rad, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    ctx.fillStyle = '#fff'; ctx.font = `bold ${rad * (n > 9 ? 1 : 1.2)}px sans-serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(String(n), cx0, cy0 + 0.5);
    const maxW = Math.min(300, this.W - 2 * this.M), maxH = 150;
    const k = Math.min(maxW / c.width, maxH / c.height);
    const w = c.width * k, h = c.height * k;
    this.ensure(h + 22);
    this.pdf.setFont('helvetica', 'bold').setFontSize(7.5).setTextColor(100, 116, 139).text('WHERE ON THE SCREEN', this.M, this.y + 7);
    this.pdf.addImage(c.toDataURL('image/jpeg', 0.86), 'JPEG', this.M, this.y + 11, w, h);
    this.pdf.setDrawColor(203, 213, 225).setLineWidth(0.6).rect(this.M, this.y + 11, w, h);
    // Mini map: where the close-up sits on the whole screen.
    const mk = Math.min(70 / img.naturalWidth, h / img.naturalHeight), mw = img.naturalWidth * mk, mh = img.naturalHeight * mk, mx = this.M + w + 12, my = this.y + 11;
    if (mx + mw < this.W - this.M) {
      const mc = document.createElement('canvas'); mc.width = Math.round(mw * 3); mc.height = Math.round(mh * 3);
      const m = mc.getContext('2d')!; m.fillStyle = '#fff'; m.fillRect(0, 0, mc.width, mc.height); m.drawImage(img, 0, 0, mc.width, mc.height);
      m.fillStyle = 'rgba(255,255,255,0.45)'; m.fillRect(0, 0, mc.width, mc.height);
      m.lineWidth = 3; m.strokeStyle = col; m.strokeRect(p.x * mc.width, p.y * mc.height, Math.max(3, p.w * mc.width), Math.max(3, p.h * mc.height));
      this.pdf.addImage(mc.toDataURL('image/jpeg', 0.8), 'JPEG', mx, my, mw, mh);
      this.pdf.setDrawColor(203, 213, 225).rect(mx, my, mw, mh);
      this.pdf.setFont('helvetica', 'normal').setFontSize(6.5).setTextColor(100, 116, 139).text('Location on screen', mx, my + mh + 8);
    }
    this.y += h + 18;
  }
  /** Before and after crops of one changed area, side by side. */
  async crops(beforeId: string, afterId: string, rb: Region | null, ra: Region | null) {
    const rB = rb ?? ra, rA = ra ?? rb;
    if (!rB || !rA) return;
    const [ib, ia] = await Promise.all([loadImage(beforeId).catch(() => null), loadImage(afterId).catch(() => null)]);
    if (!ib || !ia) return;
    const maxW = (this.W - 2 * this.M - 16) / 2, maxH = 90;
    const draw = (img: HTMLImageElement, r: Region, x: number, label: string) => {
      const p = padRegion(r, 0.2, 0.015);
      const c = cropCanvas(img, p, 600);
      const k = Math.min(maxW / c.width, maxH / c.height);
      const w = c.width * k, h = c.height * k;
      this.pdf.setFont('helvetica', 'bold').setFontSize(7.5).setTextColor(100, 116, 139).text(label, x, this.y + 7);
      this.pdf.addImage(c.toDataURL('image/jpeg', 0.85), 'JPEG', x, this.y + 10, w, h);
      this.pdf.setDrawColor(203, 213, 225).rect(x, this.y + 10, w, h);
      this.pdf.setDrawColor(217, 119, 6).setLineDashPattern([3, 2], 0).rect(x + (r.x - p.x) / p.w * w, this.y + 10 + (r.y - p.y) / p.h * h, r.w / p.w * w, r.h / p.h * h).setLineDashPattern([], 0);
      return h;
    };
    this.ensure(maxH + 18);
    const h = Math.max(draw(ib, rB, this.M, 'BEFORE'), draw(ia, rA, this.M + maxW + 16, 'NOW'));
    this.y += h + 16;
  }
  /** Landscape "what changed" board: the updated screen with numbered boxes, explanation cards on both sides and leader lines. */
  async calloutBoard(c: Comparison, pairId: string) {
    const pair = c.pairs.find((p) => p.id === pairId)!;
    const pinned = layoutCallouts(c.findings, pairId, 'after').filter((i) => i.region);
    if (!pinned.length) return false;
    const img = await loadImage(pair.afterFileId).catch(() => null);
    if (!img) return false;
    const scale = Math.min(1, 1600 / img.naturalWidth);
    const cv = document.createElement('canvas'); cv.width = Math.round(img.naturalWidth * scale); cv.height = Math.round(img.naturalHeight * scale);
    const cx2 = cv.getContext('2d')!; cx2.fillStyle = '#fff'; cx2.fillRect(0, 0, cv.width, cv.height); cx2.drawImage(img, 0, 0, cv.width, cv.height);
    const data = cv.toDataURL('image/jpeg', 0.85);
    const PER_PAGE = 10, pages = Math.ceil(pinned.length / PER_PAGE);
    const bName = c.before.find((s) => s.fileId === pair.beforeFileId)?.name ?? 'Before', aName = c.after.find((s) => s.fileId === pair.afterFileId)?.name ?? 'After';
    for (let pg = 0; pg < pages; pg++) {
      const chunk = pinned.slice(pg * PER_PAGE, (pg + 1) * PER_PAGE);
      const P = this.pdf; P.addPage('a4', 'landscape');
      const pw = P.internal.pageSize.getWidth(), ph = P.internal.pageSize.getHeight(), M = 28;
      P.setFont('helvetica', 'bold').setFontSize(15).setTextColor(15, 23, 42).text(t(`${c.name} - what changed`), M, M + 12);
      P.setFont('helvetica', 'normal').setFontSize(8.5).setTextColor(100, 116, 139).text(t(`${bName} -> ${aName}${c.screenLabel ? ` | ${c.screenLabel}` : ''}${pages > 1 ? ` | part ${pg + 1} of ${pages}` : ''}`), M, M + 26);
      // Legend (right-aligned)
      let lx = pw - M; P.setFontSize(8);
      for (const k of [...CLASS_ORDER].reverse()) {
        if (!chunk.some((i) => i.f.classification === k)) continue;
        const label = t(CALLOUT[k].label); lx -= P.getTextWidth(label);
        P.setTextColor(51, 65, 85).text(label, lx, M + 12); P.setFillColor(...CALLOUT[k].rgb).circle(lx - 6, M + 9.2, 3.2, 'F'); lx -= 18;
      }
      const top = M + 42, bottom = ph - 34, colW = 186, gap = 26;
      const x0 = M + colW + gap, maxW = pw - 2 * (M + colW + gap), maxH = bottom - top;
      const k = Math.min(maxW / cv.width, maxH / cv.height), w = cv.width * k, h = cv.height * k, ix = x0 + (maxW - w) / 2, iy = top;
      P.addImage(data, 'JPEG', ix, iy, w, h); P.setDrawColor(203, 213, 225).setLineWidth(0.6).rect(ix, iy, w, h);

      // Measure cards
      const inner = colW - 14;
      type Placed = { it: Callout; y: number; h: number; title: string; before: string[]; after: string[]; note: string[]; x: number };
      const clamp = (lines: string[], n: number) => lines.length > n ? [...lines.slice(0, n - 1), lines[n - 1].replace(/.{0,3}$/, '...')] : lines;
      const measure = (it: Callout): Placed => {
        const f = it.f; P.setFont('helvetica', 'normal').setFontSize(7);
        const has = f.beforeState || f.afterState;
        const before = has ? clamp(P.splitTextToSize(t(f.beforeState || '-'), inner - 36), 3) : clamp(P.splitTextToSize(t(f.observation), inner - 6), 3);
        const after = has ? clamp(P.splitTextToSize(t(f.afterState || '-'), inner - 36), 3) : [];
        P.setFont('helvetica', 'italic').setFontSize(6.5);
        const note = clamp(P.splitTextToSize(t(f.note || f.implication || ''), inner - 6), 2).filter(Boolean);
        const hh = 24 + before.length * 8.4 + (after.length ? 3 + after.length * 8.4 : 0) + (note.length ? 4 + note.length * 7.8 : 0) + 5;
        return { it, y: 0, h: hh, title: t(f.title), before, after, note, x: it.side === 'left' ? M : pw - M - colW };
      };
      const sides = (['left', 'right'] as const).map((sd) => chunk.filter((i) => i.side === sd).map(measure));
      for (const col of sides) {
        let prev = top - 8;
        for (const c0 of col) { const r = c0.it.region!; const ideal = iy + (r.y + r.h / 2) * h - 14; c0.y = Math.max(ideal, prev + 8); prev = c0.y + c0.h; }
        let limit = bottom;
        for (let i = col.length - 1; i >= 0; i--) { col[i].y = Math.min(col[i].y, limit - col[i].h); limit = col[i].y - 8; }
        let floor = top; for (const c0 of col) { if (c0.y < floor) c0.y = floor; floor = c0.y + c0.h + 8; }
      }
      const all = sides.flat();
      // Boxes, leader lines, badges
      for (const c0 of all) {
        const r = c0.it.region!, col = CALLOUT[c0.it.f.classification].rgb, left = c0.it.side === 'left';
        const bx = ix + r.x * w, by = iy + r.y * h, bw = Math.max(4, r.w * w), bh = Math.max(4, r.h * h);
        P.setLineDashPattern([3, 2], 0).setDrawColor(...col).setLineWidth(1.1).rect(bx, by, bw, bh); P.setLineDashPattern([], 0);
        const ax = left ? bx : bx + bw, ay = by + bh / 2, sx = left ? c0.x + colW : c0.x, sy = c0.y + 12;
        P.setDrawColor(...col).setLineWidth(0.9).line(sx, sy, ax, ay); P.setFillColor(...col).circle(sx, sy, 1.8, 'F');
        P.setFillColor(...col).setDrawColor(255, 255, 255).setLineWidth(1).circle(ax, ay, 6.5, 'FD');
        P.setFont('helvetica', 'bold').setFontSize(7).setTextColor(255, 255, 255).text(String(c0.it.n), ax, ay + 2.4, { align: 'center' });
      }
      // Cards
      for (const c0 of all) {
        const f = c0.it.f, m = CALLOUT[f.classification], x = c0.x, y = c0.y;
        P.setFillColor(255, 255, 255).setDrawColor(226, 232, 240).setLineWidth(0.6).roundedRect(x, y, colW, c0.h, 3, 3, 'FD');
        P.setFillColor(...m.rgb).rect(x, y, 3, c0.h, 'F');
        P.setFillColor(...m.rgb).circle(x + 14, y + 12, 6, 'F');
        P.setFont('helvetica', 'bold').setFontSize(7).setTextColor(255, 255, 255).text(String(c0.it.n), x + 14, y + 14.4, { align: 'center' });
        P.setFontSize(6.2); const chipW = P.getTextWidth(m.chip) + 6;
        P.setFillColor(...tint(m.rgb)).roundedRect(x + 24, y + 7, chipW, 10, 2, 2, 'F'); P.setTextColor(...m.rgb).text(m.chip, x + 27, y + 14);
        P.setFontSize(7.8).setTextColor(15, 23, 42); const tw = colW - (24 + chipW + 6) - 6;
        let title = c0.title; while (title.length > 3 && P.getTextWidth(title) > tw) title = title.slice(0, -4) + '...';
        P.text(title, x + 24 + chipW + 5, y + 14.6);
        let ty = y + 29;
        P.setFontSize(7);
        if (f.beforeState || f.afterState) {
          const row = (label: string, lines: string[]) => { P.setFont('helvetica', 'normal').setFontSize(5.6).setTextColor(100, 116, 139).text(label, x + 9, ty); P.setFontSize(7).setTextColor(30, 41, 59).text(lines, x + 42, ty); ty += lines.length * 8.4 + 3; };
          row('BEFORE', c0.before); row('AFTER', c0.after);
        } else { P.setFont('helvetica', 'normal').setTextColor(71, 85, 105).text(c0.before, x + 9, ty); ty += c0.before.length * 8.4 + 3; }
        if (c0.note.length) { P.setFont('helvetica', 'italic').setFontSize(6.5).setTextColor(100, 116, 139).text(c0.note, x + 9, ty + 1); }
      }
    }
    // Back to portrait for the rest of the report.
    this.pdf.addPage('a4', 'portrait'); this.y = this.M;
    return true;
  }

  /** Screen with a heat overlay (where issues cluster, by severity) and numbered boxes. */
  async heatImage(fileId: string, items: { region: Region; severity: Severity; n: number }[], maxW: number, maxH: number) {
    const img = await loadImage(fileId).catch(() => null);
    if (!img) { this.p('(image not available on this device)'); return; }
    const k = Math.min(maxW / img.naturalWidth, maxH / img.naturalHeight);
    const w = img.naturalWidth * k, h = img.naturalHeight * k;
    const c = document.createElement('canvas'); const sc = Math.min(2, 1200 / img.naturalWidth);
    c.width = Math.round(img.naturalWidth * sc); c.height = Math.round(img.naturalHeight * sc);
    const ctx = c.getContext('2d')!; ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height); ctx.drawImage(img, 0, 0, c.width, c.height);
    ctx.globalCompositeOperation = 'multiply';
    for (const it of items) {
      const r = it.region, [cr, cg, cb] = HEAT_RGB[it.severity];
      const cx0 = (r.x + r.w / 2) * c.width, cy0 = (r.y + r.h / 2) * c.height;
      const rx = Math.max(r.w * 0.9, 0.05) * c.width, ry = Math.max(r.h * 0.9, 0.035) * c.height;
      ctx.save(); ctx.translate(cx0, cy0); ctx.scale(1, ry / rx);
      const g = ctx.createRadialGradient(0, 0, 0, 0, 0, rx);
      g.addColorStop(0, `rgba(${cr},${cg},${cb},${HEAT_A[it.severity]})`); g.addColorStop(1, `rgba(${cr},${cg},${cb},0)`);
      ctx.fillStyle = g; ctx.beginPath(); ctx.arc(0, 0, rx, 0, Math.PI * 2); ctx.fill(); ctx.restore();
    }
    ctx.globalCompositeOperation = 'source-over';
    for (const it of items) {
      const r = it.region, rad = Math.max(9, c.width / 90);
      ctx.strokeStyle = 'rgba(15,23,42,0.55)'; ctx.lineWidth = Math.max(1.5, c.width / 500); ctx.setLineDash([6, 4]); ctx.strokeRect(r.x * c.width, r.y * c.height, r.w * c.width, r.h * c.height); ctx.setLineDash([]);
      const bx = Math.min(c.width - rad - 1, Math.max(rad + 1, r.x * c.width)), by = Math.min(c.height - rad - 1, Math.max(rad + 1, r.y * c.height));
      ctx.fillStyle = '#0f172a'; ctx.strokeStyle = '#fff'; ctx.lineWidth = Math.max(1.5, rad / 6); ctx.beginPath(); ctx.arc(bx, by, rad, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      ctx.fillStyle = '#fff'; ctx.font = `bold ${rad * 1.1}px sans-serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(String(it.n), bx, by + 0.5);
    }
    this.ensure(h + 6);
    this.pdf.addImage(c.toDataURL('image/jpeg', 0.82), 'JPEG', this.M, this.y, w, h);
    this.pdf.setDrawColor(203, 213, 225).rect(this.M, this.y, w, h);
    this.y += h + 10;
  }

  footer() {
    const n = this.pdf.getNumberOfPages();
    for (let i = 1; i <= n; i++) {
      this.pdf.setPage(i); this.pdf.setFont('helvetica', 'normal').setFontSize(8).setTextColor(100, 116, 139);
      const pw = this.pdf.internal.pageSize.getWidth(), ph = this.pdf.internal.pageSize.getHeight(), m = pw > ph ? 28 : this.M;
      this.pdf.text(t(`${this.title} - DesignGuard`), m, ph - 16);
      this.pdf.text(`Page ${i} of ${n}`, pw - m, ph - 16, { align: 'right' });
    }
  }
}

const catLabel = (c: string) => AUDIT_CATEGORIES.find((x) => x.id === c)?.label ?? COMPARE_CATEGORIES.find((x) => x.id === c)?.label ?? c;
const verLabel: Record<string, string> = { measured: 'Measured', automated: 'Automated test (axe-core)', estimated: 'Automated estimate (rule-based, approximate)', 'needs-manual-review': 'Needs manual review' };

export async function auditPdf(a: Audit): Promise<Blob> {
  const s = getState();
  const d = new Doc(a.name);
  d.p('DESIGN AUDIT REPORT', { size: 9, bold: true, color: [29, 78, 216] });
  d.h1(a.name);
  d.p(`Generated ${fmtDate(Date.now())}${s.settings.reportOrg ? ` for ${s.settings.reportOrg}` : ''} by ${s.settings.displayName}`, { color: [100, 116, 139] });

  d.h2('1. Audit overview');
  {
    const cov = a.coverage; const n = (st: string) => cov.filter((c) => c.status === st).length;
    d.p(`${a.screens.length} screen(s) reviewed against ${cov.length} guidelines: ${n('no-issue-observed')} passed, ${n('issue-found')} with issues, ${n('not-applicable')} not applicable, ${n('not-reviewed')} not yet reviewed. ${a.findings.length} finding(s) recorded.`);
  }
  d.p(a.status === 'partial' ? `Note: this audit has partial results. ${a.aiError ?? ''}` : '', { color: [180, 83, 9] });
  d.h2('2. Project information');
  d.kv([['Project', s.projects.find((p) => p.id === a.projectId)?.name ?? 'No project'], ['Product / screen type', a.productCategory || 'Not specified'], ['Description', a.description], ['Created', fmtDate(a.createdAt)], ['Completed', fmtDate(a.completedAt)]]);
  d.h2('3. Audit configuration');
  d.kv([['Guideline mode', { both: 'Generic + Organisation-specific', generic: 'Generic guidelines', organisation: 'Organisation-specific guidelines' }[a.mode]], ['Categories', a.categories.map(catLabel).join(', ')], ['Screens', a.screens.map((x) => `${x.name} (${x.width}x${x.height}, ${x.scale}x)`).join('; ')], ['Method', 'Measured checks on this device plus a manual guideline review']]);
  d.h2('4. Guideline sources');
  const gen = a.guidelineSnapshot.filter((g) => g.source === 'generic'); const org = a.guidelineSnapshot.filter((g) => g.source === 'organisation');
  d.p(`Generic guidelines (${gen.length}): WCAG 2.2, Nielsen Norman Group heuristics and established UX, typography, layout and form practices.`);
  const orgColls = [...new Set(org.map((g) => g.collection))];
  d.p(`Organisation-specific guidelines (${org.length})${orgColls.length ? `: ${orgColls.join(', ')}` : ''}. Organisation findings are internal requirements, not WCAG violations.`);

  const findings = [...a.findings].sort((x, y) => SEVERITIES.indexOf(x.severity) - SEVERITIES.indexOf(y.severity));
  d.h2('5. Findings summary');
  const passed = a.checks.filter((c) => c.passed).length;
  d.kv([['Total findings', String(findings.length)], ['Critical / High', `${findings.filter((f) => f.severity === 'critical').length} / ${findings.filter((f) => f.severity === 'high').length}`], ['Medium / Low / Info', `${findings.filter((f) => f.severity === 'medium').length} / ${findings.filter((f) => f.severity === 'low').length} / ${findings.filter((f) => f.severity === 'info').length}`], ['Measured checks passed', `${passed} of ${a.checks.length}`], ['Guidelines not yet reviewed', String(a.coverage.filter((c) => c.status === 'not-reviewed').length)], ['Resolved / Accepted', `${findings.filter((f) => f.status === 'resolved').length} / ${findings.filter((f) => f.status === 'accepted').length}`]]);
  d.p('DesignGuard does not reduce design quality to a single score. Measured results are calculated from image pixels; other findings were recorded by the reviewer.', { size: 8.5, color: [100, 116, 139] });
  d.h2('6. Severity distribution');
  d.bar(SEVERITIES.map((sv) => ({ label: sv[0].toUpperCase() + sv.slice(1), n: findings.filter((f) => f.severity === sv).length, rgb: SEV_RGB[sv] })));

  d.ensure(260); d.h2('7. Screens and evidence');
  for (const sc of a.screens) {
    const fs = findings.filter((f) => f.screenFileId === sc.fileId && f.region);
    d.h3(sc.name);
    await d.image(sc.fileId, d.W - 2 * d.M, 420, fs.map((f) => f.region!), undefined, undefined, false, fs.map((f) => findings.indexOf(f) + 1));
    if (fs.length) d.p(fs.map((f) => `${findings.indexOf(f) + 1}. ${f.title}`).join('   '), { size: 8.5 });
    if (fs.length) d.p('Each numbered box has its own close-up next to the finding in the detailed findings section.', { size: 8, color: [100, 116, 139] });
  }

  d.h2('8. Guideline review checklist');
  if (!a.coverage.length) d.p('No checklist was recorded.');
  for (const [st, label] of [['issue-found', 'Issue found'], ['no-issue-observed', 'Pass'], ['not-applicable', 'Not applicable'], ['not-reviewed', 'Not reviewed']] as const) {
    const items = a.coverage.filter((c) => c.status === st); if (!items.length) continue;
    d.h3(`${label} (${items.length})`);
    d.p(items.map((c) => a.guidelineSnapshot.find((g) => g.id === c.guidelineId)?.name ?? c.guidelineId).join('; '), { size: 8.5 });
  }

  d.ensure(260); d.h2('9-11. Detailed findings, recommendations and resolution status');
  if (!findings.length) d.p('No findings were recorded.');
  const imgs = new Map<string, HTMLImageElement | null>();
  const imgFor = async (id: string) => { if (!imgs.has(id)) imgs.set(id, await loadImage(id).catch(() => null)); return imgs.get(id)!; };
  for (const [i, f] of findings.entries()) {
    d.ensure(f.region ? 215 : 80);
    d.h3(`${i + 1}. [${f.severity.toUpperCase()}] ${f.title}`, SEV_RGB[f.severity]);
    d.p(`${catLabel(f.category)} | Source: ${f.source === 'generic' ? 'Generic standard' : f.source === 'organisation' ? 'Organisation-specific' : 'Not linked to a guideline'}${f.guidelineName ? ` - ${f.guidelineName}` : ''} | Verification: ${verLabel[f.verification]} | Confidence: ${f.confidence} | Screen: ${a.screens.find((x) => x.fileId === f.screenFileId)?.name ?? '-'} | Status: ${f.status}`, { size: 8.5, color: [100, 116, 139] });
    if (f.region) { const img = await imgFor(f.screenFileId); if (img) await d.findingCrop(img, f.region, i + 1, SEV_RGB[f.severity]); }
    else d.p('Applies to the whole screen (no specific area marked).', { size: 8, color: [100, 116, 139] });
    d.p(`What is the issue? ${f.description}`);
    if (f.evidence) d.p(`Evidence: ${f.evidence}`);
    if (f.whyItMatters) d.p(`Why it matters: ${f.whyItMatters}`);
    if (f.recommendation) d.p(`How to improve: ${f.recommendation}`, { bold: true, color: [15, 23, 42] });
    if (f.expectedOutcome) d.p(`Expected outcome: ${f.expectedOutcome}`);
    if (f.exampleBefore || f.exampleAfter) d.p(`Illustration - before: ${f.exampleBefore || '-'} / after: ${f.exampleAfter || '-'}`, { size: 8.5 });
    for (const c of f.comments) d.p(`Comment (${c.author}, ${fmtDate(c.at)}): ${c.text}`, { size: 8.5, indent: 12 });
    d.y += 4;
  }
  d.footer();
  return d.pdf.output('blob');
}

export async function comparisonPdf(c: Comparison): Promise<Blob> {
  const s = getState();
  const d = new Doc(c.name);
  d.p('DESIGN COMPARISON REPORT', { size: 9, bold: true, color: [109, 40, 217] });
  d.h1(c.name);
  d.p(`Generated ${fmtDate(Date.now())}${s.settings.reportOrg ? ` for ${s.settings.reportOrg}` : ''} by ${s.settings.displayName}`, { color: [100, 116, 139] });
  const ai = c.findings;
  d.h2('1. Comparison overview');
  d.p(`${c.pairs.length} matched screen pair(s). ${c.pairs.map((p) => `${c.before.find((x) => x.fileId === p.beforeFileId)?.name}: ${p.diff ? `${p.diff.percent.toFixed(1)}% of pixels changed` : 'not measured'}`).join('; ')}.`);
  if (c.status === 'partial') d.p(`Note: partial results. ${c.aiError ?? ''}`, { color: [180, 83, 9] });
  d.kv([['Changes recorded', String(ai.length)], ...CLASS_ORDER.map((k) => [CALLOUT[k].label, String(ai.filter((f) => f.classification === k).length)] as [string, string])]);
  d.h2('2. Project information');
  d.kv([['Project', s.projects.find((p) => p.id === c.projectId)?.name ?? 'No project'], ['Screen / product', c.screenLabel || '-'], ['Description', c.description], ['Created', fmtDate(c.createdAt)]]);
  const nums = new Map(c.pairs.flatMap((p) => layoutCallouts(c.findings, p.id).map((it) => [it.f.id, it.n] as const)));
  const pairName = (pid: string) => c.before.find((x) => x.fileId === c.pairs.find((p) => p.id === pid)?.beforeFileId)?.name ?? '';
  let boards = false;
  for (const p of c.pairs) boards = (await d.calloutBoard(c, p.id)) || boards;
  d.h2('3-5. Original and updated designs');
  for (const p of c.pairs) {
    const b = c.before.find((x) => x.fileId === p.beforeFileId), a = c.after.find((x) => x.fileId === p.afterFileId);
    d.h3(`${b?.name} -> ${a?.name}${p.diff ? ` (${p.diff.percent.toFixed(1)}% pixels changed)` : ''}${p.viewportDiffers ? ' - viewport intentionally differs' : ''}`);
    if (p.note) d.p(`Note: ${p.note}`, { size: 8.5 });
    const half = (d.W - 2 * d.M - 16) / 2;
    const fs = c.findings.filter((f) => f.pairId === p.id);
    const h1 = await d.image(p.beforeFileId, half, 360, fs.filter((f) => f.regionBefore).map((f) => f.regionBefore!), d.M, 'BEFORE', true);
    const h2 = await d.image(p.afterFileId, half, 360, fs.filter((f) => f.regionAfter).map((f) => f.regionAfter!), d.M + half + 16, 'AFTER', true);
    d.y += Math.max(h1, h2) + 12;
  }
  d.h2('6-9. Changes explained, by classification');
  if (boards) d.p('Numbers match the callouts on the "what changed" pages.', { size: 8.5, color: [100, 116, 139] });
  for (const cls of CLASS_ORDER) {
    const fs = c.findings.filter((f) => f.classification === cls).sort((a, b) => (a.pairId === b.pairId ? (nums.get(a.id) ?? 0) - (nums.get(b.id) ?? 0) : 0));
    if (!fs.length) continue;
    d.ensure(40); d.y += 4;
    d.p(`${CALLOUT[cls].label} (${fs.length})`, { bold: true, size: 11.5, color: CLS_RGB[cls] });
    for (const f of fs) {
      d.ensure(70);
      d.h3(`${nums.get(f.id) ?? '-'}. ${f.title}${c.pairs.length > 1 ? `  (${pairName(f.pairId)})` : ''}`, CLS_RGB[f.classification]);
      d.p(`${CALLOUT[f.classification].label} | ${catLabel(f.category)} | ${originLabel[f.origin]} | Location: ${f.location} | Review: ${f.reviewStatus}`, { size: 8.5, color: [100, 116, 139] });
      if (f.beforeState || f.afterState) { d.p(`Before: ${f.beforeState || '-'}`); d.p(`After: ${f.afterState || '-'}`); }
      const fp = c.pairs.find((x) => x.id === f.pairId);
      if (fp && (f.regionBefore || f.regionAfter)) await d.crops(fp.beforeFileId, fp.afterFileId, f.regionBefore, f.regionAfter);
      if (f.origin !== 'manual') d.p(`${f.origin === 'heuristic' ? 'Detected' : 'Measured'}: ${f.observation}`, { size: 8.5, color: [100, 116, 139] });
      if (f.considerations && f.origin === 'heuristic') d.p(`To check: ${f.considerations}`, { size: 8.5, color: [100, 116, 139] });
      if (f.implication) d.p(`Possible impact: ${f.implication}`);
      if (f.note) d.p(`Explanation: ${f.note}`, { bold: true, color: [15, 23, 42] });
      for (const cm of f.comments) d.p(`Comment (${cm.author}, ${fmtDate(cm.at)}): ${cm.text}`, { size: 8.5, indent: 12 });
    }
  }
  if (c.unchanged.length) { d.h2('Unchanged elements'); d.p(c.unchanged.join('; ')); }
  d.h2('10. Annotations');
  if (!c.annotations.length) d.p('No annotations.');
  c.annotations.forEach((an, i) => d.p(`${i + 1}. [${an.side.toUpperCase()}] ${an.text} (${fmtDate(an.at)})`));
  d.h2('11. Manual review status');
  d.kv((['open', 'intentional', 'flagged', 'accepted'] as const).map((st) => [st[0].toUpperCase() + st.slice(1), String(c.findings.filter((f) => f.reviewStatus === st).length)]));
  d.p('Changed areas were detected by pixel comparison; classifications are the reviewer’s judgement, not results of user testing.', { size: 8.5, color: [100, 116, 139] });
  d.footer();
  return d.pdf.output('blob');
}

export async function usabilityPdf(u: UsabilityReview): Promise<Blob> {
  const s = getState();
  const d = new Doc(u.name);
  d.p('USABILITY CHECK REPORT', { size: 9, bold: true, color: [15, 118, 110] });
  d.h1(u.name);
  d.p(`Generated ${fmtDate(Date.now())}${s.settings.reportOrg ? ` for ${s.settings.reportOrg}` : ''} by ${s.settings.displayName}`, { color: [100, 116, 139] });
  const issues: UsabilityIssue[] = [...u.issues].sort((a, b) => SEVERITIES.indexOf(a.severity) - SEVERITIES.indexOf(b.severity) || u.screens.findIndex((x) => x.fileId === a.screenFileId) - u.screens.findIndex((x) => x.fileId === b.screenFileId));
  const num = new Map(issues.map((x, i) => [x.id, i + 1]));
  const open = issues.filter((i) => i.status === 'open');
  const overall = overallScore(u);

  d.h2('1. Summary');
  if (overall != null) d.p(`Usability risk score: ${overall}/100 (${BAND[bandFor(overall)].label}), the average across ${u.screens.length} screen(s). Higher means fewer risks found.`, { bold: true, color: BAND[bandFor(overall)].rgb, size: 11 });
  d.p(`${open.length} open issue(s): ${open.filter((i) => i.origin === 'automatic').length} from automatic checks and ${open.filter((i) => i.origin === 'reviewer').length} pinned by the reviewer. ${open.filter((i) => i.source === 'organisation').length} relate to organisation rules.`);
  d.p('The score summarises risks found in the design and the reviewer\'s heuristic ratings. It does not predict whether real people will succeed with the design; only testing with users can show that.', { size: 8.5, color: [100, 116, 139] });
  d.ensure(30 + u.screens.length * 14);
  d.kv(u.screens.map((sc, i) => { const r = screenScore(u, sc.fileId); return [`Screen ${i + 1}`, `${sc.name}: ${r.score}/100 ${BAND[r.band].label} | ${r.openIssues} open issue(s) | ${u.walkthrough ? `${r.rated}/${HEURISTICS.length} heuristics rated` : 'no walkthrough'} | automatic -${r.auto}, review -${r.review}`] as [string, string]; }));
  d.bar(SEVERITIES.map((sv) => ({ label: sv[0].toUpperCase() + sv.slice(1), n: open.filter((f) => f.severity === sv).length, rgb: SEV_RGB[sv] })));

  d.h2('2. Context and method');
  d.kv([['Project', s.projects.find((p) => p.id === u.projectId)?.name ?? 'No project'], ['Task', u.task || '-'], ['Users and context', u.description || '-'], ['Screens (task order)', u.screens.map((x, i) => `${i + 1}. ${x.name} (${x.width}x${x.height}, ${x.scale}x)`).join('; ')], ['Checked', fmtDate(u.completedAt)]]);
  d.h3('Generic rules (built in)');
  for (const c of USABILITY_CHECKS.filter((c) => u.checks.includes(c.id))) d.p(`Automatic - ${c.name}: ${c.what} Source: ${c.citation}.`, { size: 8.5 });
  if (u.walkthrough) d.p(`Heuristic walkthrough: ${HEURISTICS.length} heuristics rated per screen with Nielsen's severity scale 0-4. Source: ${HEURISTIC_CITATION}.`, { size: 8.5 });
  if (u.patterns) d.p(`Pattern checklist: ${PATTERNS.length} checks for forms, navigation, feedback, empty states and errors (WCAG 2.2, Nielsen Norman Group).`, { size: 8.5 });
  const org = u.ruleSnapshot.filter((r) => r.source === 'organisation');
  d.h3(`Organisation rules (${org.length})`);
  if (!org.length) d.p('None used.', { size: 8.5 });
  for (const src of [...new Set(org.map((r) => r.citation))]) {
    const rs = org.filter((r) => r.citation === src);
    d.p(`${src}: ${rs.length} rule(s), ${rs.filter((r) => r.measure).length} checked automatically, ${rs.filter((r) => !r.measure).length} reviewed as a checklist.`, { size: 8.5 });
  }
  d.p('Automatic checks are estimates from image pixels (no AI). Organisation findings are internal requirements, not WCAG violations.', { size: 8, color: [100, 116, 139] });

  d.ensure(260); d.h2('3. Screens: where issues cluster');
  d.p('Heat shows open issues with a location: red is more severe, yellow less. Numbers match the issue list.', { size: 8.5, color: [100, 116, 139] });
  for (const [i, sc] of u.screens.entries()) {
    const fs = open.filter((f) => f.screenFileId === sc.fileId && f.region);
    const r = screenScore(u, sc.fileId);
    d.h3(`${i + 1}. ${sc.name} - ${r.score}/100 ${BAND[r.band].label}`, BAND[r.band].rgb);
    await d.heatImage(sc.fileId, fs.map((f) => ({ region: f.region!, severity: f.severity, n: num.get(f.id)! })), d.W - 2 * d.M, 400);
    if (fs.length) d.p(fs.map((f) => `${num.get(f.id)}. ${f.title}`).join('   '), { size: 8.5 });
    const whole = open.filter((f) => f.screenFileId === sc.fileId && !f.region);
    if (whole.length) d.p(`Applies to the whole screen: ${whole.map((f) => `${num.get(f.id)}. ${f.title}`).join('; ')}`, { size: 8.5 });
  }

  if (u.walkthrough) {
    d.ensure(120); d.h2('4. Heuristic walkthrough');
    d.p('Nielsen severity: 0 no problem, 1 cosmetic, 2 minor, 3 major, 4 catastrophe.', { size: 8.5, color: [100, 116, 139] });
    for (const [i, sc] of u.screens.entries()) {
      d.h3(`${i + 1}. ${sc.name}`);
      for (const h of HEURISTICS) {
        const r = u.ratings.find((x) => x.screenFileId === sc.fileId && x.heuristicId === h.id);
        d.p(`${h.n}. ${h.name}: ${r?.rating == null ? 'not rated' : `${r.rating} - ${RATING_SHORT[r.rating as Rating]}`}${r?.note ? `. ${r.note}` : ''}`, { size: 8.5, color: r?.rating && r.rating >= 3 ? [185, 28, 28] : [51, 65, 85] });
      }
    }
  }

  const manual = u.ruleSnapshot.filter((r) => !r.measure);
  d.ensure(100); d.h2('5. Rules checklist');
  if (!u.ruleSnapshot.length) d.p('No checklist rules were in scope.');
  for (const [st, label] of [['issue', 'Issue found'], ['pass', 'Pass'], ['na', 'Not applicable'], ['not-reviewed', 'Not reviewed']] as const) {
    const items = manual.filter((r) => (u.ruleReviews.find((x) => x.ruleId === r.id)?.status ?? 'not-reviewed') === st);
    if (!items.length) continue;
    d.h3(`${label} (${items.length})`);
    d.p(items.map((r) => `${r.name} [${r.citation}]`).join('; '), { size: 8.5 });
  }
  const auto = u.ruleSnapshot.filter((r) => r.measure);
  if (auto.length) {
    d.h3(`Checked automatically (${auto.length})`);
    for (const r of auto) { const n = open.filter((i) => i.ruleId === r.id).length; d.p(`${n ? 'Issues' : 'Pass'} - ${r.name} [${r.citation}] - ${r.measure}${n ? ` (${n} open)` : ''}`, { size: 8.5 }); }
  }

  d.ensure(100); d.h2('6. Task flow');
  d.p(u.task ? `Task: ${u.task}` : 'No task was described.');
  const fl: Record<string, string> = { unset: 'Not checked', clear: 'Clear', unsure: 'Unsure', confusing: 'Confusing', blocked: 'Blocked' };
  d.kv(u.flow.filter((f) => u.screens.some((x) => x.fileId === f.screenFileId)).map((f, i) => [`Step ${i + 1}`, `${u.screens.find((x) => x.fileId === f.screenFileId)?.name}: ${fl[f.status]}${f.note ? ` - ${f.note}` : ''}`] as [string, string]));

  d.ensure(100); d.h2('7. 5-second tests');
  if (!u.fiveSecond.length) d.p('No 5-second tests were recorded.');
  for (const sc of u.screens) {
    const rs = u.fiveSecond.filter((r) => r.screenFileId === sc.fileId); if (!rs.length) continue;
    d.h3(`${sc.name} - ${rs.length} participant(s)${u.intents[sc.fileId] ? `. Intended takeaway: ${u.intents[sc.fileId]}` : ''}`);
    const m: Record<string, string> = { unset: 'not compared', yes: 'matches intent', partly: 'partly matches', no: "doesn't match" };
    for (const r of rs) d.p(`${r.participant || 'Anonymous'} (${r.seconds}s, ${m[r.match]}): remembered "${r.remember || '-'}"; thinks it is for "${r.purpose || '-'}"; would click "${r.firstClick || '-'}".`, { size: 8.5 });
  }

  d.ensure(260); d.h2('8. Issues and recommendations');
  if (!issues.length) d.p('No issues were recorded.');
  const imgs = new Map<string, HTMLImageElement | null>();
  const imgFor = async (id: string) => { if (!imgs.has(id)) imgs.set(id, await loadImage(id).catch(() => null)); return imgs.get(id)!; };
  for (const f of issues) {
    const n = num.get(f.id)!;
    d.ensure(f.region ? 215 : 80);
    d.h3(`${n}. [${f.severity.toUpperCase()}] ${f.title}`, SEV_RGB[f.severity]);
    d.p(`${f.origin === 'reviewer' ? 'Pinned by reviewer' : 'Automatic estimate'} | Source: ${f.source === 'organisation' ? `Organisation rule - ${f.citation}` : f.source === 'generic' ? f.citation : 'Not linked'}${f.ruleName ? ` (${f.ruleName})` : ''} | Screen: ${u.screens.find((x) => x.fileId === f.screenFileId)?.name ?? '-'} | Status: ${f.status}`, { size: 8.5, color: [100, 116, 139] });
    if (f.region) { const img = await imgFor(f.screenFileId); if (img) await d.findingCrop(img, f.region, n, SEV_RGB[f.severity]); }
    else d.p('Applies to the whole screen.', { size: 8, color: [100, 116, 139] });
    if (f.description) d.p(f.description);
    if (f.evidence) d.p(`Evidence: ${f.evidence}`, { size: 8.5 });
    if (f.recommendation) d.p(`How to improve: ${f.recommendation}`, { bold: true, color: [15, 23, 42] });
    d.y += 4;
  }

  d.ensure(80); d.h2('9. Automatic checks');
  for (const sc of u.screens) {
    const rs = u.results.filter((c) => c.screenFileId === sc.fileId); if (!rs.length) continue;
    d.h3(sc.name);
    for (const c of rs) d.p(`${c.passed ? 'Pass' : 'Fail'} - ${c.name}: ${c.detail}`, { size: 8.5, color: c.passed ? [51, 65, 85] : [185, 28, 28] });
  }
  d.footer();
  return d.pdf.output('blob');
}

export async function createReport(kind: 'audit' | 'comparison' | 'usability', source: Audit | Comparison | UsabilityReview): Promise<Report> {
  const blob = kind === 'audit' ? await auditPdf(source as Audit) : kind === 'usability' ? await usabilityPdf(source as UsabilityReview) : await comparisonPdf(source as Comparison);
  const r: Report = { id: uid('rep_'), kind, sourceId: source.id, title: `${source.name} – ${kind === 'audit' ? 'Audit' : kind === 'usability' ? 'Usability' : 'Comparison'} report`, createdAt: Date.now(), updatedAt: Date.now(), blob, size: blob.size, emails: [] };
  await saveReport(r);
  return r;
}
