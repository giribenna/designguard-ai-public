// Unit tests for the Usability check: automatic checks, organisation rule import and measurable rules. Run: npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { readPng } from './png';
import { analyseScreen } from '../src/lib/heuristics';
import { detectMeasure } from '../src/lib/ruleMeasure';
import { parseRuleFile, parseRulesCsv, parseRulesJson, readCsv } from '../src/lib/ruleImport';
import { usabilityAutoFindings, type OrgMeasureRule } from '../src/lib/usabilityChecks';
import { USABILITY_CHECKS } from '../src/lib/usabilityRules';
import { screenScore } from '../src/lib/usabilityScore';

const fx = (n: string) => fileURLToPath(new URL(`./fixtures/${n}`, import.meta.url));
const ALL = USABILITY_CHECKS.map((c) => c.id);
function run(n: string, scale: number, org: OrgMeasureRule[] = []) {
  const p = readPng(fx(n));
  const m = analyseScreen(p, { toCss: 1 / scale });
  return usabilityAutoFindings({ fileId: n, width: p.width, height: p.height }, m, { checks: ALL, scaleNote: '', org });
}
const clean = run('usability-clean.png', 1);
const cluttered = run('usability-cluttered.png', 1);
const article = run('usability-article.png', 1);
const mobile = run('usability-mobile-2x.png', 2);

test('a clean sign-in screen raises no automatic usability issues', () => {
  assert.equal(clean.issues.length, 0, clean.issues.map((i) => i.title).join('; '));
  assert.ok(clean.results.every((r) => r.passed));
  assert.equal(clean.metrics.primaryButtons, 1);
});

test('flags competing primary buttons and clutter on a dense dashboard', () => {
  assert.ok(cluttered.issues.some((i) => i.check === 'hierarchy' && i.severity === 'medium'));
  assert.ok(cluttered.issues.some((i) => i.check === 'clutter'));
  assert.ok(cluttered.metrics.density > clean.metrics.density * 5);
});

test('flags long paragraph lines and two identical primary buttons side by side', () => {
  assert.ok(article.issues.some((i) => i.check === 'text' && /Long lines/.test(i.title)));
  assert.ok(article.issues.some((i) => i.check === 'hierarchy' && /2 equally strong/.test(i.title)));
});

test('mobile: small touch targets, cramped buttons, small text and red/green status dots', () => {
  const t = mobile.issues.map((i) => i.title).join(' | ');
  assert.ok(mobile.issues.some((i) => i.check === 'targets' && /under 44px/.test(i.title)), t);
  assert.ok(mobile.issues.some((i) => i.check === 'targets' && /apart/.test(i.title)), t);
  assert.ok(mobile.issues.some((i) => i.check === 'colour-only' && /Red and green/.test(i.title)), t);
  assert.ok(mobile.issues.some((i) => i.check === 'text' && /Small text/.test(i.title)), t);
  assert.ok(mobile.issues.every((i) => i.citation && i.source === 'generic'));
});

test('organisation rules with values are measured and cite the named source', () => {
  const org: OrgMeasureRule[] = [
    { id: 'org:1', name: 'Touch targets 48px', citation: 'WSA DS – Buttons', severity: 'high', measure: { kind: 'min-target', px: 48 } },
    { id: 'org:2', name: 'One primary button', citation: 'WSA DS – Buttons', severity: 'medium', measure: { kind: 'max-primary', n: 1 } },
    { id: 'org:3', name: 'Brand teal only', citation: 'WSA DS – Colour', severity: 'medium', measure: { kind: 'palette', colours: ['#0f766e'] } },
  ];
  const r = run('usability-mobile-2x.png', 2, org);
  const mine = r.issues.filter((i) => i.source === 'organisation');
  assert.ok(mine.some((i) => i.ruleId === 'org:1' && i.citation === 'WSA DS – Buttons'));
  assert.ok(mine.some((i) => i.ruleId === 'org:2'));
  assert.ok(!mine.some((i) => i.ruleId === 'org:3'), 'teal matches the palette; greys are allowed');
});

test('detects measurable values in rule text', () => {
  assert.deepEqual(detectMeasure('Touch targets must be at least 44 x 44px'), { kind: 'min-target', px: 44 });
  assert.deepEqual(detectMeasure('Buttons are a minimum of 40px tall'), { kind: 'min-target', px: 40 });
  assert.deepEqual(detectMeasure('Never use text smaller than 12px'), { kind: 'min-text', px: 12 });
  assert.deepEqual(detectMeasure('Body copy at least 16px'), { kind: 'min-text', px: 16 });
  assert.deepEqual(detectMeasure('Only one primary button per view'), { kind: 'max-primary', n: 1 });
  assert.deepEqual(detectMeasure('Font sizes: 12, 14, 16, 20, 24 and 32px'), { kind: 'type-sizes', sizes: [12, 14, 16, 20, 24, 32] });
  assert.deepEqual(detectMeasure('Keep lines under 80 characters'), { kind: 'max-line-chars', n: 80 });
  assert.deepEqual(detectMeasure('Use an 8px spacing grid for margins'), { kind: 'spacing-grid', px: 8 });
  assert.deepEqual(detectMeasure('Primary colour is #0B5FFF'), { kind: 'palette', colours: ['#0b5fff'] });
  assert.equal(detectMeasure('Use a modal only for blocking actions'), null);
  assert.equal(detectMeasure('Write button labels as verbs'), null);
});

test('imports rules from JSON in several shapes', () => {
  const a = parseRulesJson('["Use sentence case for buttons", "Never use more than one primary button"]');
  assert.equal(a.length, 2);
  const b = parseRulesJson(JSON.stringify({ rules: [{ title: 'Primary button', description: 'Only one primary button per view', severity: 'high', category: 'design-system' }] }));
  assert.equal(b[0].name, 'Primary button'); assert.equal(b[0].severity, 'high'); assert.equal(b[0].category, 'design-system');
  const c = parseRulesJson(JSON.stringify({ Buttons: ['Labels start with a verb'], Forms: [{ rule: 'Labels sit above fields' }] }));
  assert.deepEqual(c.map((x) => x.section), ['Buttons', 'Forms']);
  assert.throws(() => parseRulesJson('{oops'));
});

test('imports rules from CSV with or without a header row', () => {
  assert.deepEqual(readCsv('a,"b, c",d\n"x ""y""",2,3'), [['a', 'b, c', 'd'], ['x "y"', '2', '3']]);
  const h = parseRulesCsv('Rule,Description,Priority,Component\nOne primary,Only one primary button per view,P1,Buttons\nDates,"Show dates as 14 Dec 2026, never 12/14",P3,Content');
  assert.equal(h.length, 2); assert.equal(h[0].severity, 'high'); assert.equal(h[0].section, 'Buttons'); assert.equal(h[1].severity, 'low');
  const n = parseRulesCsv('Use verbs on buttons\nKeep forms to one column');
  assert.equal(n.length, 2);
  assert.equal(parseRuleFile('rules.csv', 'Name;Description\nA;Use an 8px grid').length, 1);
  assert.equal(parseRuleFile('rules.md', '## Buttons\n- Only one primary button per view\n- Buttons must be at least 44px tall').length, 2);
});

test('screen score falls with open issues and poor heuristic ratings, and ignores resolved issues', () => {
  const base = { issues: mobile.issues, ratings: [] };
  const s0 = screenScore(base, 'usability-mobile-2x.png');
  assert.ok(s0.score < 100 && s0.auto > 0);
  const s1 = screenScore({ issues: mobile.issues, ratings: [{ screenFileId: 'usability-mobile-2x.png', heuristicId: 'nng-1', rating: 4, note: '' }] }, 'usability-mobile-2x.png');
  assert.ok(s1.score < s0.score);
  const s2 = screenScore({ issues: mobile.issues.map((i) => ({ ...i, status: 'resolved' as const })), ratings: [] }, 'usability-mobile-2x.png');
  assert.equal(s2.score, 100);
});
