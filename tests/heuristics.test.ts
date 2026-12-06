// Unit tests for the rule-based checks (no browser, no AI, no network). Run: npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { readPng } from './png';
import { alignmentNearMisses, analyseScreen, diffScreens, nearDuplicateFills, smallTargets, smallTextLines, textContrastIssues } from '../src/lib/heuristics';
import { auditHeuristicFindings, comparisonHeuristicFindings } from '../src/lib/heuristicFindings';
import { AUDIT_CATEGORIES } from '../src/lib/types';

const fx = (n: string) => fileURLToPath(new URL(`./fixtures/${n}`, import.meta.url));
const load = (n: string, scale: number) => analyseScreen(readPng(fx(n)), { toCss: 1 / scale });
const before = load('before.png', 1);
const after = load('after.png', 1);
const before2x = load('before-2x.png', 2);

test('detects text lines with plausible sizes at 1x and 2x', () => {
  for (const m of [before, before2x]) {
    const heading = m.lines.find((l) => l.fontPx > 28);
    assert.ok(heading, 'heading found');
    assert.ok(Math.abs(heading!.fontPx - 32) <= 2, `heading ~32px, got ${heading!.fontPx}`);
    const legal = smallTextLines(m, 12);
    assert.equal(legal.length, 1, 'one small legal line');
    assert.ok(Math.abs(legal[0].fontPx - 10) <= 1.5);
  }
});

test('flags low-contrast helper text but not dark body text', () => {
  const issues = textContrastIssues(before);
  assert.ok(issues.some((i) => i.line.contrast < 2.5));
  assert.ok(!issues.some((i) => i.line.contrast > 4.5));
});

test('finds the 18px icon button as a small target, not the 42px button', () => {
  const small = smallTargets(before, 24);
  assert.ok(small.some((t) => t.box.w === 18 && t.box.h === 18));
  assert.ok(!small.some((t) => t.box.h >= 40));
});

test('finds the 3px misaligned card and near-identical blues', () => {
  assert.ok(alignmentNearMisses(before).some((a) => Math.abs(a.edgeB - a.edgeA) === 3));
  assert.ok(nearDuplicateFills(before, false).some(([a, b]) => [a, b].sort().join() === ['#1D4ED8', '#1E50DA'].join()));
});

test('identical screens produce no changes', () => {
  assert.equal(diffScreens(before, load('before.png', 1)).length, 0);
});

test('comparison findings describe and classify each change', () => {
  const f = comparisonHeuristicFindings('p1', before, after, 'test');
  assert.ok(f.every((x) => x.origin === 'heuristic' && x.pairId === 'p1' && x.reviewStatus === 'open'));
  assert.equal(f.find((x) => x.title.includes('#1D4ED8') && x.title.includes('#60A5FA'))?.classification, 'potential-regression');
  assert.equal(f.find((x) => x.title.startsWith('Text colour changed'))?.classification, 'improvement');
  assert.ok(f.some((x) => x.title.startsWith('New') && x.classification === 'requires-review' && x.regionAfter && !x.regionBefore));
  assert.ok(f.some((x) => x.title.startsWith('Removed') && x.regionBefore && !x.regionAfter));
  const moved = f.find((x) => /moved down by 74px/.test(x.title));
  assert.ok(moved && moved.regionBefore && moved.regionAfter && moved.regionAfter.y > moved.regionBefore.y);
});

test('audit estimates are labelled, linked to generic guidelines and skip contrast (handled by the text scan)', () => {
  const out = auditHeuristicFindings({ fileId: 'f', width: 1280, height: 800, mime: 'image/png' }, before, 'note', AUDIT_CATEGORIES.map((c) => c.id));
  assert.ok(out.findings.length >= 3);
  assert.ok(out.findings.every((x) => x.verification === 'estimated' && x.origin === 'deterministic' && x.guidelineId.startsWith('gen:')));
  for (const id of ['gen:wcag-2.5.8', 'gen:ls-alignment', 'gen:nng-4']) assert.ok(out.findings.some((x) => x.guidelineId === id), id);
  assert.ok(!out.findings.some((x) => x.category === 'colour-contrast'));
  assert.ok(out.checks.every((c) => c.name.startsWith('Estimated · ') && c.screenFileId === 'f'));
});

test('category filter limits which estimates run', () => {
  const out = auditHeuristicFindings({ fileId: 'f', width: 1280, height: 800 }, before, 'note', ['typography']);
  assert.ok(out.findings.every((x) => x.category === 'typography'));
});
