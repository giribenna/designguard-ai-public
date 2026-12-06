import { jsPDF } from 'jspdf';
import { loadImage } from './files';
import { getState, saveReport } from './store';
import { AUDIT_CATEGORIES, COMPARE_CATEGORIES, SEVERITIES, type Audit, type Comparison, type Region, type Report } from './types';
import { fmtDate, uid } from './util';

// jsPDF's built-in fonts are Latin-1 only; normalise typographic characters.
const MAP: Record<string, string> = { '“': '"', '”': '"', '‘': "'", '’': "'", '–': '-', '—': '-', '…': '...', '≥': '>=', '≤': '<=', '×': 'x', '→': '->', '✓': 'OK', '•': '-', '›': '>', 'ΔE': 'dE', 'Δ': 'd' };
const t = (s: string) => String(s ?? '').replace(/ΔE|[“”‘’–—…≥≤×→✓•›Δ]/g, (c) => MAP[c] ?? '').replace(/[^\x09\x0A\x0D\x20-\x7E\xA0-\xFF]/g, '');

const SEV_RGB: Record<string, [number, number, number]> = { critical: [185, 28, 28], high: [194, 65, 12], medium: [180, 83, 9], low: [3, 105, 161], info: [71, 85, 105] };
const CLS_RGB: Record<string, [number, number, number]> = { improvement: [21, 128, 61], 'potential-regression': [185, 28, 28], neutral: [71, 85, 105], 'requires-review': [180, 83, 9] };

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
  async image(fileId: string, maxW: number, maxH: number, markers: Region[] = [], x?: number, label?: string, noAdvance = false) {
    const img = await loadImage(fileId).catch(() => null);
    if (!img) { this.p('(image not available on this device)'); return 0; }
    const k = Math.min(maxW / img.naturalWidth, maxH / img.naturalHeight);
    const w = img.naturalWidth * k, h = img.naturalHeight * k;
    const c = document.createElement('canvas'); const scale = Math.min(2, 1200 / img.naturalWidth);
    c.width = Math.round(img.naturalWidth * scale); c.height = Math.round(img.naturalHeight * scale);
    const ctx = c.getContext('2d')!; ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height); ctx.drawImage(img, 0, 0, c.width, c.height);
    markers.forEach((r, i) => {
      ctx.strokeStyle = '#ea580c'; ctx.lineWidth = Math.max(2, c.width / 300); ctx.strokeRect(r.x * c.width, r.y * c.height, r.w * c.width, r.h * c.height);
      const rad = Math.max(9, c.width / 90); ctx.fillStyle = '#0f172a'; ctx.beginPath(); ctx.arc(r.x * c.width, r.y * c.height, rad, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#fff'; ctx.font = `bold ${rad * 1.2}px sans-serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(String(i + 1), r.x * c.width, r.y * c.height);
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
  footer() {
    const n = this.pdf.getNumberOfPages();
    for (let i = 1; i <= n; i++) {
      this.pdf.setPage(i); this.pdf.setFont('helvetica', 'normal').setFontSize(8).setTextColor(100, 116, 139);
      this.pdf.text(t(`${this.title} - DesignGuard`), this.M, this.H - 24);
      this.pdf.text(`Page ${i} of ${n}`, this.W - this.M, this.H - 24, { align: 'right' });
    }
  }
}

const catLabel = (c: string) => AUDIT_CATEGORIES.find((x) => x.id === c)?.label ?? COMPARE_CATEGORIES.find((x) => x.id === c)?.label ?? c;
const verLabel: Record<string, string> = { measured: 'Measured', automated: 'Automated test (axe-core)', 'visually-inferred': 'AI suggestion (visually inferred)', 'needs-manual-review': 'Needs manual review' };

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

  d.h2('7. Screens and evidence');
  for (const sc of a.screens) {
    const fs = findings.filter((f) => f.screenFileId === sc.fileId && f.region);
    d.h3(sc.name);
    await d.image(sc.fileId, d.W - 2 * d.M, 420, fs.map((f) => f.region!));
    if (fs.length) d.p(fs.map((f, i) => `${i + 1}. ${f.title}`).join('   '), { size: 8.5 });
  }

  d.h2('8. Guideline review checklist');
  if (!a.coverage.length) d.p('No checklist was recorded.');
  for (const [st, label] of [['issue-found', 'Issue found'], ['no-issue-observed', 'Pass'], ['not-applicable', 'Not applicable'], ['not-reviewed', 'Not reviewed']] as const) {
    const items = a.coverage.filter((c) => c.status === st); if (!items.length) continue;
    d.h3(`${label} (${items.length})`);
    d.p(items.map((c) => a.guidelineSnapshot.find((g) => g.id === c.guidelineId)?.name ?? c.guidelineId).join('; '), { size: 8.5 });
  }

  d.h2('9-11. Detailed findings, recommendations and resolution status');
  if (!findings.length) d.p('No findings were recorded.');
  findings.forEach((f, i) => {
    d.ensure(80);
    d.h3(`${i + 1}. [${f.severity.toUpperCase()}] ${f.title}`, SEV_RGB[f.severity]);
    d.p(`${catLabel(f.category)} | Source: ${f.source === 'generic' ? 'Generic standard' : f.source === 'organisation' ? 'Organisation-specific' : 'Not linked to a guideline'}${f.guidelineName ? ` - ${f.guidelineName}` : ''} | Verification: ${verLabel[f.verification]} | Confidence: ${f.confidence} | Screen: ${a.screens.find((x) => x.fileId === f.screenFileId)?.name ?? '-'} | Status: ${f.status}`, { size: 8.5, color: [100, 116, 139] });
    d.p(`What is the issue? ${f.description}`);
    if (f.evidence) d.p(`Evidence: ${f.evidence}`);
    if (f.whyItMatters) d.p(`Why it matters: ${f.whyItMatters}`);
    if (f.recommendation) d.p(`How to improve: ${f.recommendation}`, { bold: true, color: [15, 23, 42] });
    if (f.expectedOutcome) d.p(`Expected outcome: ${f.expectedOutcome}`);
    if (f.exampleBefore || f.exampleAfter) d.p(`Illustration - before: ${f.exampleBefore || '-'} / after: ${f.exampleAfter || '-'}`, { size: 8.5 });
    for (const c of f.comments) d.p(`Comment (${c.author}, ${fmtDate(c.at)}): ${c.text}`, { size: 8.5, indent: 12 });
    d.y += 4;
  });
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
  d.kv([['Changes recorded', String(ai.length)], ['Potential improvements', String(ai.filter((f) => f.classification === 'improvement').length)], ['Potential regressions', String(ai.filter((f) => f.classification === 'potential-regression').length)], ['Neutral changes', String(ai.filter((f) => f.classification === 'neutral').length)], ['Requires review', String(ai.filter((f) => f.classification === 'requires-review').length)]]);
  d.h2('2. Project information');
  d.kv([['Project', s.projects.find((p) => p.id === c.projectId)?.name ?? 'No project'], ['Screen / product', c.screenLabel || '-'], ['Description', c.description], ['Created', fmtDate(c.createdAt)]]);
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
  const groups: [string, string][] = [['improvement', '6. Identified improvements'], ['potential-regression', '7. Potential regressions'], ['neutral', '8. Neutral changes'], ['requires-review', 'Changes requiring review']];
  for (const [cls, title] of groups) {
    const fs = c.findings.filter((f) => f.classification === cls);
    d.h2(title);
    if (!fs.length) { d.p('None identified.'); continue; }
    for (const f of fs) {
      d.ensure(70);
      d.h3(`${f.title}`, CLS_RGB[f.classification]);
      d.p(`${catLabel(f.category)} | Pixel diff | Confidence: ${f.confidence} | Location: ${f.location} | Review: ${f.reviewStatus}`, { size: 8.5, color: [100, 116, 139] });
      if (f.beforeState || f.afterState) d.p(`Before: ${f.beforeState || '-'}   After: ${f.afterState || '-'}`);
      d.p(`Observed: ${f.observation}`);
      if (f.implication) d.p(`Possible impact: ${f.implication}`);
      if (f.considerations) d.p(`9. Recommendation: ${f.considerations}`, { bold: true, color: [15, 23, 42] });
      if (f.note) d.p(`Design decision note: ${f.note}`, { indent: 12, size: 8.5 });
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

export async function createReport(kind: 'audit' | 'comparison', source: Audit | Comparison): Promise<Report> {
  const blob = kind === 'audit' ? await auditPdf(source as Audit) : await comparisonPdf(source as Comparison);
  const r: Report = { id: uid('rep_'), kind, sourceId: source.id, title: `${source.name} – ${kind === 'audit' ? 'Audit' : 'Comparison'} report`, createdAt: Date.now(), updatedAt: Date.now(), blob, size: blob.size, emails: [] };
  await saveReport(r);
  return r;
}
