import { HEX_RE, contrast, deltaE, hex, luminance, parseHex, type RGB } from './color';

import * as D from './db';
import { loadImage } from './files';
import { dominantColours } from './pixels';
import { scanScreenText } from './textScan';
import { analyseScreen } from './heuristics';
import { auditHeuristicFindings } from './heuristicFindings';
import { allGuidelines, getState, notify, saveAudit } from './store';
import type { Audit, CheckResult, Finding, Guideline } from './types';
import { uid } from './util';

export type StepState = 'pending' | 'running' | 'done' | 'skipped' | 'failed';
export interface ProgressStep { key: string; label: string; state: StepState; detail?: string }

export function guidelinesFor(a: Pick<Audit, 'mode' | 'collectionIds' | 'categories'>, s = getState()): Guideline[] {
  const cats = new Set(a.categories);
  return allGuidelines(s).filter((g) => {
    if (!g.enabled || !cats.has(g.category)) return false;
    if (g.source === 'generic') return a.mode !== 'organisation';
    return a.mode !== 'generic' && a.collectionIds.includes(g.collectionId);
  });
}

const blankFinding = (): Omit<Finding, 'title' | 'category' | 'severity' | 'screenFileId'> => ({
  id: uid('fnd_'), description: '', source: 'none', guidelineId: '', guidelineName: '', region: null, evidence: '', whyItMatters: '',
  recommendation: '', expectedOutcome: '', exampleBefore: '', exampleAfter: '', confidence: 'high', verification: 'measured',
  origin: 'deterministic', status: 'open', comments: [],
});

function deterministicChecks(a: Audit, guidelines: Guideline[]) {
  const checks: CheckResult[] = []; const findings: Finding[] = [];
  for (const s of a.screens) {
    const longEdge = Math.max(s.width, s.height);
    const ok = longEdge >= 640 && s.width >= 320;
    checks.push({ id: uid('chk_'), kind: 'deterministic', name: 'Image resolution suitable for analysis', screenFileId: s.fileId, passed: ok, detail: `${s.width}×${s.height}px${ok ? '' : ' — too small for reliable visual analysis; export at 1x or higher.'}` });
    const cssW = Math.round(s.width / s.scale);
    checks.push({ id: uid('chk_'), kind: 'deterministic', name: 'Viewport identified', screenFileId: s.fileId, passed: true, detail: `${cssW} CSS px wide at ${s.scale}x → ${cssW < 600 ? 'mobile' : cssW < 1024 ? 'tablet' : 'desktop'} layout.` });
  }
  return { checks, findings, paletteRules: guidelines.filter((g) => g.source === 'organisation' && (g.description + ' ' + g.expected).match(HEX_RE)) };
}

async function paletteCheck(a: Audit, rules: Guideline[]) {
  const checks: CheckResult[] = []; const findings: Finding[] = [];
  if (!rules.length) return { checks, findings };
  const palette: RGB[] = [];
  for (const r of rules) for (const h of (r.description + ' ' + r.expected).match(HEX_RE) ?? []) { const c = parseHex(h); if (c) palette.push(c); }
  // Neutrals (near-white/black/grey) are always allowed — most brand palettes don't list every grey.
  const neutral = (c: RGB) => Math.max(...c) - Math.min(...c) < 18;
  const rule = rules[0];
  for (const s of a.screens) {
    const dom = await dominantColours(s.fileId);
    const off = dom.filter((d) => !neutral(d.rgb) && !palette.some((p) => deltaE(p, d.rgb) <= 10));
    const name = `Dominant colours match the organisation palette (${palette.length} colours)`;
    if (!off.length) { checks.push({ id: uid('chk_'), kind: 'deterministic', name, screenFileId: s.fileId, passed: true, detail: `All ${dom.length} dominant colours are neutrals or within ΔE 10 of the palette.` }); continue; }
    checks.push({ id: uid('chk_'), kind: 'deterministic', name, screenFileId: s.fileId, passed: false, detail: `${off.length} dominant colour(s) outside the palette.` });
    findings.push({
      ...blankFinding(), title: 'Colours outside the organisation palette', category: 'visual-design', severity: rule.severity === 'critical' ? 'high' : rule.severity,
      screenFileId: s.fileId, source: 'organisation', guidelineId: rule.id, guidelineName: rule.name,
      description: `This screen uses ${off.length} prominent colour(s) that don't match any colour defined in your organisation's colour rules.`,
      evidence: `Measured dominant colours: ${off.map((o) => `${hex(o.rgb)} (${(o.share * 100).toFixed(1)}% of pixels)`).join(', ')}. Palette: ${palette.map(hex).join(', ')}.`,
      whyItMatters: 'Off-palette colours weaken brand consistency and may indicate components not taken from the design system.',
      recommendation: 'Replace these colours with the nearest palette colour or design-token, or add them to the palette if intentional.',
      expectedOutcome: 'All prominent colours trace back to approved brand tokens.',
      verification: 'measured', confidence: 'medium',
    });
  }
  return { checks, findings };
}

const MAX_LINE_FINDINGS = 15;

/** Nearest colour along the black/white axis that reaches the required ratio on `bg` (illustrative suggestion). */
function fixFor(fg: RGB, bg: RGB, req: number): RGB {
  const towards: RGB = luminance(fg) > luminance(bg) ? [255, 255, 255] : [0, 0, 0];
  for (let t = 0; t <= 1.0001; t += 0.05) {
    const c = fg.map((v, i) => v + (towards[i] - v) * t) as RGB;
    if (contrast(c, bg) >= req) return c;
  }
  return towards;
}

/**
 * Automatic text scan (WCAG 1.4.3 + typography). Finds lines of text on each screen, measures text vs. background
 * colour and flags every line below AA — including text over photos, where the worst part of the background counts.
 */
async function textContrastScan(a: Audit) {
  const checks: CheckResult[] = []; const findings: Finding[] = [];
  const g143 = { source: 'generic' as const, guidelineId: 'gen:wcag-1.4.3', guidelineName: 'Text contrast (minimum)' };
  for (const s of a.screens) {
    const img = await loadImage(s.fileId);
    const { lines, workScale } = await scanScreenText(img);
    // Font size is only meaningful when the export is big enough; otherwise use the stricter normal-text threshold.
    const sizeKnown = Math.max(s.width, s.height) >= 640;
    let fails = 0, busy = 0; const small: number[] = [];
    const ranked = lines.map((l) => {
      const fontPx = l.capPx / workScale / s.scale / 0.72;
      const large = sizeKnown && fontPx >= 24;
      const req = large ? 3 : 4.5;
      return { l, fontPx, large, req };
    });
    for (const r of ranked) if (sizeKnown && r.fontPx < 12) small.push(r.fontPx);
    const bad = ranked.filter((r) => r.l.ratio < r.req || (r.l.worst < r.req && r.l.bgStd > 14)).sort((x, y) => x.l.worst / x.req - y.l.worst / y.req);
    for (const r of bad.slice(0, MAX_LINE_FINDINGS)) {
      const { l, req } = r;
      const failsAvg = l.ratio < req;
      if (failsAvg) fails++; else busy++;
      const onImage = l.bgStd > 14;
      const shown = failsAvg ? l.ratio : l.worst;
      const fix = fixFor(l.fg, failsAvg ? l.bg : l.worstBg, req);
      const where = `${l.region.y < 0.33 ? 'top' : l.region.y < 0.66 ? 'middle' : 'bottom'} ${l.region.x + l.region.w / 2 < 0.33 ? 'left' : l.region.x + l.region.w / 2 < 0.66 ? 'centre' : 'right'}`;
      const sizeTxt = sizeKnown ? `≈${Math.round(r.fontPx)}px (${r.large ? 'large' : 'normal'} text, needs ${req}:1)` : `unknown — the image is too small to tell, so the stricter 4.5:1 normal-text threshold is applied`;
      findings.push({
        ...blankFinding(), ...g143, screenFileId: s.fileId, category: 'colour-contrast',
        severity: shown < 2 ? 'critical' : shown < 3 ? 'high' : 'medium',
        title: failsAvg
          ? `Low text contrast ${shown.toFixed(2)}:1 (needs ${req}:1)${onImage ? ' on image background' : ''}`
          : `Text partly unreadable over busy background (${l.worst.toFixed(2)}:1 at worst)`,
        description: failsAvg
          ? `A line of ${l.polarity} text (${where} of the screen) has a contrast ratio of ${l.ratio.toFixed(2)}:1 against its background, below the WCAG 2.2 AA minimum of ${req}:1.${onImage ? ' The text sits on a photo/texture, so contrast varies and some letters fall to ' + l.worst.toFixed(2) + ':1.' : ''}`
          : `A line of ${l.polarity} text (${where}) passes on average (${l.ratio.toFixed(2)}:1) but sits on a busy background; where the background is closest to the text colour, contrast drops to ${l.worst.toFixed(2)}:1.`,
        region: l.region,
        evidence: `Automatically detected text line (${l.chars} characters estimated). Measured text colour ${hex(l.fg)}, average background ${hex(l.bg)} → ${l.ratio.toFixed(2)}:1; worst background ${hex(l.worstBg)} → ${l.worst.toFixed(2)}:1. Background variation ${Math.round(l.bgStd)}/255${onImage ? ' (photographic or textured)' : ''}. Estimated font size: ${sizeTxt}.`,
        whyItMatters: 'Low-contrast text is hard or impossible to read for people with low vision, older users and anyone in bright light. Text over photos is especially fragile because contrast changes from letter to letter.',
        recommendation: onImage
          ? `Put the text on a solid or semi-opaque surface (e.g. a dark 50–60% scrim or gradient behind white text), move it to a calm part of the image, or change the text colour — e.g. ${hex(fix)} reaches ${req}:1 here.`
          : `Change the text or background colour to reach at least ${req}:1 — e.g. text ${hex(fix)} on ${hex(l.bg)}.`,
        expectedOutcome: `Every part of the text meets ${req}:1 (WCAG 2.2 SC 1.4.3, AA).`,
        exampleBefore: `${hex(l.fg)} on ${hex(failsAvg ? l.bg : l.worstBg)} = ${shown.toFixed(2)}:1`,
        exampleAfter: `${hex(fix)} on ${hex(failsAvg ? l.bg : l.worstBg)} = ${contrast(fix, failsAvg ? l.bg : l.worstBg).toFixed(2)}:1`,
        confidence: 'medium', verification: 'measured', origin: 'deterministic',
        measurement: { fg: hex(l.fg), bg: hex(failsAvg ? l.bg : l.worstBg), ratio: shown, required: req, estFontPx: sizeKnown ? Math.round(r.fontPx) : undefined },
      });
    }
    if (small.length) {
      findings.push({
        ...blankFinding(), source: 'generic', guidelineId: 'gen:ty-body-size', guidelineName: 'Readable body text size', screenFileId: s.fileId,
        category: 'typography', severity: Math.min(...small) < 10 ? 'high' : 'medium',
        title: `Small text detected (≈${Math.round(Math.min(...small))}px)`,
        description: `${small.length} line(s) of text are estimated below 12 CSS px, which is hard to read on most devices.`,
        evidence: `Estimated from measured letter heights at ${s.scale}x export scale: ${small.map((v) => Math.round(v) + 'px').join(', ')}. Estimates are ±2px.`,
        whyItMatters: 'Very small text strains reading, fails users with low vision and becomes illegible when contrast is also low.',
        recommendation: 'Use at least 16px for body text and no less than 12px for captions and metadata.',
        expectedOutcome: 'Body text 16px or more; secondary text 12px or more.', confidence: 'low',
      });
    }
    const allBad = bad.length;
    checks.push({
      id: uid('chk_'), kind: 'deterministic', screenFileId: s.fileId, name: 'Automatic text contrast scan (WCAG 1.4.3)', passed: lines.length > 0 && allBad === 0,
      detail: lines.length
        ? `${lines.length} text line(s) detected; ${fails} below AA${busy ? `, ${busy} unreadable in parts over a busy background` : ''}${allBad > MAX_LINE_FINDINGS ? ` (worst ${MAX_LINE_FINDINGS} reported)` : ''}.`
        : 'No text lines could be detected automatically — check text contrast manually with the contrast inspector.',
    });
  }
  return { checks, findings };
}

/** Pixels for the rule-based element detection: long edge capped at 1400px; returns the analysis→CSS px factor too. */
export async function screenPixels(fileId: string, scale: number) {
  const img = await loadImage(fileId);
  const k = Math.min(1, 1400 / Math.max(img.naturalWidth, img.naturalHeight));
  const w = Math.max(1, Math.round(img.naturalWidth * k)), h = Math.max(1, Math.round(img.naturalHeight * k));
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const ctx = c.getContext('2d', { willReadFrequently: true })!;
  ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, w, h);
  ctx.drawImage(img, 0, 0, w, h);
  return analyseScreen({ width: w, height: h, data: ctx.getImageData(0, 0, w, h).data }, { toCss: 1 / (k * scale) });
}
export const scaleNote = (scale: number) => `Sizes assume the ${scale}x export scale chosen when the screen was added.`;

/** Rule-based layout checks (no AI): target size, alignment, spacing, type scale, near-identical colours. */
async function layoutHeuristics(a: Audit) {
  const checks: CheckResult[] = []; const findings: Finding[] = [];
  for (const s of a.screens) {
    try {
      const m = await screenPixels(s.fileId, s.scale);
      const mime = (await D.get('files', s.fileId))?.mime;
      const r = auditHeuristicFindings({ fileId: s.fileId, width: s.width, height: s.height, mime }, m, scaleNote(s.scale), a.categories);
      checks.push(...r.checks); findings.push(...r.findings);
    } catch (e) {
      checks.push({ id: uid('chk_'), kind: 'deterministic', name: 'Estimated · Element detection', screenFileId: s.fileId, passed: false, detail: `Could not analyse this screen: ${(e as Error).message}` });
    }
  }
  return { checks, findings };
}

/** Checklist statuses a reviewer can give each guideline in scope. */
export const COVERAGE = {
  'not-reviewed': 'Not reviewed',
  'no-issue-observed': 'Pass',
  'issue-found': 'Issue found',
  'not-applicable': 'Not applicable',
} as const;
export type CoverageStatus = keyof typeof COVERAGE;

export async function runAudit(auditId: string, onProgress: (p: ProgressStep[]) => void) {
  let a = getState().audits.find((x) => x.id === auditId);
  if (!a) throw new Error('Audit not found');
  const steps: ProgressStep[] = [
    { key: 'prep', label: 'Preparing screens', state: 'pending' },
    { key: 'det', label: 'Measured checks (resolution, viewport, brand palette)', state: 'pending' },
    { key: 'text', label: 'Scanning text for contrast and size (WCAG 1.4.3)', state: 'pending' },
    { key: 'layout', label: 'Estimating target size, alignment, spacing and type scale', state: 'pending' },
    { key: 'list', label: 'Building the guideline review checklist', state: 'pending' },
  ];
  const upd = (key: string, state: StepState, detail?: string) => { const s = steps.find((x) => x.key === key)!; s.state = state; if (detail !== undefined) s.detail = detail; onProgress(steps.map((x) => ({ ...x }))); };
  onProgress(steps);

  const guidelines = guidelinesFor(a);
  const prev = new Map(a.coverage.map((c) => [c.guidelineId, c.status]));
  a = {
    ...a, status: 'running', checks: [], findings: a.findings.filter((f) => f.origin === 'manual'),
    guidelineSnapshot: guidelines.map((g) => ({ id: g.id, name: g.name, source: g.source, collection: g.source === 'generic' ? 'Generic' : getState().collections.find((c) => c.id === g.collectionId)?.name ?? 'Organisation' })),
  };
  await saveAudit(a);
  upd('prep', 'done', `${a.screens.length} screen(s), ${guidelines.length} guidelines in scope`);

  upd('det', 'running');
  let failed = '';
  try {
    const det = deterministicChecks(a, guidelines);
    const pal = await paletteCheck(a, det.paletteRules);
    a.checks.push(...det.checks, ...pal.checks); a.findings.push(...det.findings, ...pal.findings);
    upd('det', 'done', `${det.checks.length + pal.checks.length} checks${det.paletteRules.length ? '' : ' (no organisation colour rules with hex values, so the palette check does not apply)'}`);
  } catch (e) { failed = (e as Error).message; upd('det', 'failed', failed); }

  upd('text', 'running');
  try {
    const tx = await textContrastScan(a);
    a.checks.push(...tx.checks); a.findings.push(...tx.findings);
    const n = tx.findings.length;
    upd('text', 'done', n ? `${n} issue(s) found` : 'No text issues detected');
  } catch (e) { failed = failed || (e as Error).message; upd('text', 'failed', (e as Error).message); }

  upd('layout', 'running');
  try {
    const lh = await layoutHeuristics(a);
    a.checks.push(...lh.checks); a.findings.push(...lh.findings);
    upd('layout', 'done', lh.findings.length ? `${lh.findings.length} estimate(s) to review` : 'Nothing flagged');
  } catch (e) { failed = failed || (e as Error).message; upd('layout', 'failed', (e as Error).message); }

  upd('list', 'running');
  // Guidelines with measured issues are marked "Issue found" automatically (unless a reviewer marked them N/A).
  // Automated estimates are only suggestions, so they don't change the checklist.
  const issues = new Set(a.findings.filter((f) => f.status === 'open' && f.verification !== 'estimated').map((f) => f.guidelineId));
  a.coverage = guidelines.map((g) => {
    const p = prev.get(g.id) ?? 'not-reviewed';
    return { guidelineId: g.id, status: issues.has(g.id) && p !== 'not-applicable' ? 'issue-found' : p };
  });
  upd('list', 'done', `${a.coverage.length} guidelines to review, ${a.coverage.filter((c) => c.status === 'issue-found').length} with issues`);

  a.status = failed ? 'partial' : 'completed';
  a.aiStatus = 'skipped'; a.aiError = failed || undefined;
  a.completedAt = Date.now();
  await saveAudit(a);
  await notify(a.status === 'completed' ? 'Audit ready for review' : 'Audit saved with partial results', `${a.name}: ${a.coverage.length} guidelines to review`, a.status === 'completed' ? 'success' : 'info', `/audit/${a.id}`);
  return a;
}
