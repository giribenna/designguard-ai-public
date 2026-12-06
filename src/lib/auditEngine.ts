import { HEX_RE, deltaE, hex, parseHex, type RGB } from './color';

import { dominantColours } from './pixels';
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

  upd('list', 'running');
  a.coverage = guidelines.map((g) => ({ guidelineId: g.id, status: prev.get(g.id) ?? 'not-reviewed' }));
  upd('list', 'done', `${a.coverage.length} guidelines to review`);

  a.status = failed ? 'partial' : 'completed';
  a.aiStatus = 'skipped'; a.aiError = failed || undefined;
  a.completedAt = Date.now();
  await saveAudit(a);
  await notify(a.status === 'completed' ? 'Audit ready for review' : 'Audit saved with partial results', `${a.name}: ${a.coverage.length} guidelines to review`, a.status === 'completed' ? 'success' : 'info', `/audit/${a.id}`);
  return a;
}
