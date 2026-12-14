import { scaleNote, screenPixels, type ProgressStep, type StepState } from './auditEngine';
import { detectMeasure, describeMeasure } from './ruleMeasure';
import { getState, notify, saveUsability, type State } from './store';
import type { Guideline, HeuristicRating, RuleReview, UsabilityReview } from './types';
import { usabilityAutoFindings, type OrgMeasureRule } from './usabilityChecks';
import { HEURISTICS, HEURISTIC_CITATION, PATTERNS, USABILITY_CHECKS } from './usabilityRules';
import { uid } from './util';

export function newUsability(): UsabilityReview {
  return {
    id: uid('usa_'), name: '', projectId: '', description: '', task: '', screens: [], step: 0, status: 'draft',
    checks: USABILITY_CHECKS.map((c) => c.id), walkthrough: true, patterns: true, collectionIds: [],
    results: [], issues: [], ratings: [], ruleReviews: [], ruleSnapshot: [], flow: [], intents: {}, fiveSecond: [],
    createdAt: Date.now(), updatedAt: Date.now(),
  };
}

/** Where an organisation rule came from, as cited on findings: the name the user gave its file, else the collection. */
export function citationFor(g: Guideline, s: State = getState()): string {
  return g.sourceName || s.collections.find((c) => c.id === g.collectionId)?.name || 'Organisation rule';
}

export function orgRulesFor(u: Pick<UsabilityReview, 'collectionIds'>, s: State = getState()): Guideline[] {
  return s.orgGuidelines.filter((g) => g.enabled && u.collectionIds.includes(g.collectionId));
}
export const measureOf = (g: Guideline) => detectMeasure(`${g.name}. ${g.description} ${g.expected ?? ''}`);

export async function runUsability(id: string, onProgress: (p: ProgressStep[]) => void = () => undefined) {
  let u = getState().usability.find((x) => x.id === id);
  if (!u) throw new Error('Usability check not found');
  const steps: ProgressStep[] = [
    { key: 'prep', label: 'Preparing screens and rules', state: 'pending' },
    { key: 'auto', label: 'Automatic checks: targets, text, hierarchy, clutter, alignment, colour', state: 'pending' },
    { key: 'list', label: 'Building the heuristic walkthrough and rule checklist', state: 'pending' },
  ];
  const upd = (key: string, state: StepState, detail?: string) => { const st = steps.find((x) => x.key === key)!; st.state = state; if (detail !== undefined) st.detail = detail; onProgress(steps.map((x) => ({ ...x }))); };
  onProgress(steps);

  const org = orgRulesFor(u);
  const orgMeasured: OrgMeasureRule[] = [];
  for (const g of org) { const m = measureOf(g); if (m) orgMeasured.push({ id: g.id, name: g.name, citation: citationFor(g), severity: g.severity, measure: m }); }
  u = {
    ...u, status: 'running', error: undefined, results: [], appVersion: typeof __APP_VERSION__ === 'string' ? __APP_VERSION__ : undefined,
    // Reviewer work (pinned issues, ratings, notes) is kept when automatic checks are re-run.
    issues: u.issues.filter((i) => i.origin === 'reviewer'),
    ruleSnapshot: [
      ...(u.patterns ? PATTERNS.map((p) => ({ id: p.id, name: p.name, source: 'generic' as const, citation: p.citation, measure: null })) : []),
      ...org.map((g) => { const m = measureOf(g); return { id: g.id, name: g.name, source: 'organisation' as const, citation: citationFor(g), measure: m ? describeMeasure(m) : null }; }),
    ],
  };
  await saveUsability(u);
  upd('prep', 'done', `${u.screens.length} screen(s), ${u.checks.length} automatic check(s), ${org.length} organisation rule(s) (${orgMeasured.length} measurable)`);

  upd('auto', 'running');
  let failed = '';
  let found = 0;
  for (const s of u.screens) {
    try {
      const m = await screenPixels(s.fileId, s.scale);
      const r = usabilityAutoFindings({ fileId: s.fileId, width: s.width, height: s.height }, m, { checks: u.checks, scaleNote: scaleNote(s.scale), org: orgMeasured });
      u.results.push(...r.results); u.issues.push(...r.issues); found += r.issues.length;
    } catch (e) {
      failed = failed || `${s.name}: ${(e as Error).message}`;
      u.results.push({ id: uid('chk_'), kind: 'deterministic', name: 'Element detection', screenFileId: s.fileId, passed: false, detail: `Could not analyse this screen: ${(e as Error).message}` });
    }
  }
  upd('auto', failed ? 'failed' : 'done', failed || (found ? `${found} possible issue(s) to review` : 'Nothing flagged'));

  upd('list', 'running');
  if (u.walkthrough) {
    const have = new Set(u.ratings.map((r) => `${r.screenFileId}|${r.heuristicId}`));
    const add: HeuristicRating[] = [];
    for (const s of u.screens) for (const h of HEURISTICS) if (!have.has(`${s.fileId}|${h.id}`)) add.push({ screenFileId: s.fileId, heuristicId: h.id, rating: null, note: '' });
    u.ratings = [...u.ratings.filter((r) => u!.screens.some((s) => s.fileId === r.screenFileId)), ...add];
  }
  const prev = new Map(u.ruleReviews.map((r) => [r.ruleId, r]));
  u.ruleReviews = u.ruleSnapshot.filter((r) => !r.measure).map((r): RuleReview => prev.get(r.id) ?? { ruleId: r.id, status: 'not-reviewed', note: '' });
  // Keep the task-flow order the user set; add new screens at the end.
  u.flow = [...u.flow.filter((f) => u!.screens.some((s) => s.fileId === f.screenFileId)), ...u.screens.filter((s) => !u!.flow.some((f) => f.screenFileId === s.fileId)).map((s) => ({ screenFileId: s.fileId, status: 'unset' as const, note: '' }))];
  upd('list', 'done', `${u.walkthrough ? `${HEURISTICS.length} heuristics per screen (${HEURISTIC_CITATION}); ` : ''}${u.ruleReviews.length} checklist rule(s)`);

  u.status = failed ? 'partial' : 'completed'; u.error = failed || undefined; u.completedAt = Date.now();
  await saveUsability(u);
  await notify(u.status === 'completed' ? 'Usability check ready' : 'Usability check saved with partial results', `${u.name}: ${found} automatic issue(s) to review`, u.status === 'completed' ? 'success' : 'info', `/usability/${u.id}`);
  return u;
}
