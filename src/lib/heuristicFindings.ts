import { colourDistance, hexToRgb, rgbToHex, type RGB } from './colourMath';
import {
  alignmentNearMisses, describeElement, describeLocation, diffScreens, isMobileLike, nearDuplicateFills, smallTargets,
  smallTextLines, spacingInconsistencies, textContrastIssues, toRegion, typeScale, unionBox,
  type Box, type ElementChange, type ScreenModel, type TextLine,
} from './heuristics';
import type { AuditCategory, CheckResult, Classification, CompareFinding, Finding, Region } from './types';
import { uid } from './util';

/**
 * Turns the rule-based pixel heuristics into findings. Pure functions (no DOM, no network, no AI), so they can be unit tested.
 * Every audit finding made here has verification "estimated"; every comparison finding has origin "heuristic".
 * Text contrast and small text are handled by textScan.ts, so they are not repeated here.
 */

const METHOD_NOTE = 'Automated rule-based estimate from pixels (no AI). Confirm against the design file before acting.';
const px = (n: number) => `${Math.round(n)}px`;

interface AuditScreenRef { fileId: string; width: number; height: number; mime?: string }

type F = Pick<Finding, 'title' | 'description' | 'category' | 'severity' | 'evidence' | 'whyItMatters' | 'recommendation' | 'expectedOutcome' | 'confidence'>
  & { guideline: [id: string, name: string]; region?: Region | null };

export function auditHeuristicFindings(s: AuditScreenRef, m: ScreenModel, scaleNote: string, categories: AuditCategory[]): { findings: Finding[]; checks: CheckResult[] } {
  const findings: Finding[] = [];
  const checks: CheckResult[] = [];
  const want = (...c: AuditCategory[]) => c.some((x) => categories.includes(x));
  const region = (b: Box) => toRegion(b, m.width, m.height);
  const k = m.toCss;
  const check = (name: string, passed: boolean, detail: string) => checks.push({ id: uid('chk_'), kind: 'deterministic', name: `Estimated · ${name}`, screenFileId: s.fileId, passed, detail });
  const add = (f: F) => findings.push({
    id: uid('fnd_'), title: f.title, description: f.description, category: f.category, severity: f.severity,
    source: 'generic', guidelineId: `gen:${f.guideline[0]}`, guidelineName: f.guideline[1], screenFileId: s.fileId, region: f.region ?? null,
    evidence: f.evidence, whyItMatters: f.whyItMatters, recommendation: f.recommendation, expectedOutcome: f.expectedOutcome,
    exampleBefore: '', exampleAfter: '', confidence: f.confidence, verification: 'estimated', origin: 'deterministic', status: 'open', comments: [],
  });
  const mobile = isMobileLike(s.width, s.height);

  // Target sizes
  if (want('accessibility', 'usability', 'forms-input', 'responsive')) {
    const tiny = smallTargets(m, 24).sort((a, b) => Math.min(a.box.w, a.box.h) - Math.min(b.box.w, b.box.h));
    check('Button-like elements at least 24 × 24px (WCAG 2.5.8)', tiny.length === 0, `${m.targets.length} button-like element(s) found; ${tiny.length} smaller than 24px in one dimension.`);
    tiny.slice(0, 4).forEach((t) => {
      const w = t.box.w * k, h = t.box.h * k;
      add({
        guideline: ['wcag-2.5.8', 'Target size (minimum)'],
        title: `Possible small target: ${px(w)} × ${px(h)}`,
        description: `A filled element with content (${rgbToHex(t.fill)}) measures about ${px(w)} × ${px(h)}. If it is interactive (a button, chip, icon button or link), it is below the 24 × 24px minimum target size.`,
        category: 'accessibility', severity: Math.min(w, h) < 16 ? 'medium' : 'low',
        evidence: `Measured from the filled shape's bounding box. ${scaleNote} Whether it is interactive cannot be known from an image; badges and labels are not targets. WCAG also allows small targets with enough spacing around them. ${METHOD_NOTE}`,
        region: region(t.box),
        whyItMatters: 'Small targets are hard to hit for people with tremors, limited dexterity, or on touch screens.',
        recommendation: 'If it is interactive, increase the hit area to at least 24 × 24px (44px on touch devices) with padding, or keep 24px of space around it. If it is a non-interactive badge, mark this finding as accepted.',
        expectedOutcome: 'Targets are easy to hit with a finger or pointer.', confidence: 'low',
      });
    });
    if (mobile) {
      const mid = m.targets.filter((t) => { const d = Math.min(t.box.w, t.box.h) * k; return d >= 24 && d < 44; });
      check('Button-like elements at least 44 × 44px on touch (platform guidance)', mid.length === 0, `${mid.length} button-like element(s) between 24 and 44px.`);
      if (mid.length) add({
        guideline: ['rd-touch', 'Touch-friendly targets on small screens'],
        title: `${mid.length} button-like element${mid.length > 1 ? 's' : ''} under 44px on a mobile screen`,
        description: "These meet WCAG's 24px minimum but are smaller than the 44pt (iOS) / 48dp (Android) touch target guidance.",
        category: 'usability', severity: 'info',
        evidence: `Sizes: ${mid.slice(0, 6).map((t) => `${px(t.box.w * k)} × ${px(t.box.h * k)}`).join(', ')}. ${scaleNote} ${METHOD_NOTE}`,
        region: region(mid[0].box),
        whyItMatters: 'Touch input is less precise than a mouse; larger targets reduce mis-taps on phones.',
        recommendation: 'Increase padding or the invisible hit area to 44–48px (Apple HIG 44pt, Material 48dp, WCAG 2.5.5).',
        expectedOutcome: 'Fewer accidental taps.', confidence: 'low',
      });
    }
  }

  // Alignment and spacing
  if (want('layout-spacing', 'visual-design')) {
    const al = alignmentNearMisses(m);
    check('Left edges align (no 2–6px near misses)', al.length === 0, al.length ? `${al.length} near-miss alignment(s).` : 'No near-miss left edges found among detected elements.');
    al.slice(0, 3).forEach((a) => {
      const off = Math.abs(a.edgeB - a.edgeA);
      const odd = a.edgeA === a.majority ? a.edgeB : a.edgeA;
      add({
        guideline: ['ls-alignment', 'Consistent alignment'],
        title: `Element ${px(off)} off a shared left edge`,
        description: `${a.boxes.length} element${a.boxes.length > 1 ? 's start' : ' starts'} at about ${px(odd)} from the left, while nearby elements on the same surface align at ${px(a.majority)}. A ${off}px difference is usually unintentional.`,
        category: 'layout-spacing', severity: 'low',
        evidence: `Compared left edges of detected text lines and filled blocks that share the same background. Letter shapes can shift edges by 1–2px. ${METHOD_NOTE}`,
        region: region(unionBox(a.boxes)),
        whyItMatters: 'Small misalignments make layouts feel less polished and suggest values outside the spacing scale.',
        recommendation: `Align it to ${px(a.majority)} using your grid or spacing tokens, or confirm the offset is intentional.`,
        expectedOutcome: 'Elements line up on a shared edge.', confidence: 'low',
      });
    });
    const sp = spacingInconsistencies(m);
    const flagged = sp.nearPairs.length > 0 || (sp.gaps.length >= 3 && sp.offGrid.length >= 2);
    check('Vertical gaps between stacked blocks are consistent', !flagged, sp.gaps.length ? `Gaps measured: ${sp.gaps.map((g) => `${g}px`).join(', ')}.` : 'Not enough stacked blocks to measure.');
    if (flagged) add({
      guideline: ['ls-spacing-scale', 'Consistent spacing scale'],
      title: sp.nearPairs.length ? `Similar but different gaps: ${sp.nearPairs.map(([a, b]) => `${a}px vs ${b}px`).join(', ')}` : `Gaps off a 4px grid: ${sp.offGrid.map((g) => `${g}px`).join(', ')}`,
      description: 'Vertical spacing between stacked blocks uses values that are close but not equal, or that do not sit on a 4px grid. This often means spacing was set by eye rather than with tokens.',
      category: 'layout-spacing', severity: 'info',
      evidence: `All measured gaps: ${sp.gaps.map((g) => `${g}px`).join(', ')}. Borders and shadows can add 1–2px to measured gaps. ${METHOD_NOTE}`,
      whyItMatters: 'Consistent spacing creates a predictable visual rhythm and is easier to build and maintain.',
      recommendation: 'Snap these gaps to the nearest spacing token (for example 4/8px steps).',
      expectedOutcome: 'Even, token-based spacing.', confidence: 'low',
    });
  }

  // Type scale
  if (want('typography', 'design-system')) {
    const sizes = typeScale(m);
    const many = sizes.length > 7;
    check('Limited number of text sizes (≤ 7)', !many, sizes.length ? `Estimated sizes: ${sizes.map((v) => `~${v}px`).join(', ')}.` : 'No text detected.');
    if (many) add({
      guideline: ['ty-scale', 'Consistent type scale'],
      title: `${sizes.length} different text sizes on one screen`,
      description: 'Many distinct text sizes weaken hierarchy and suggest sizes outside the type scale.',
      category: 'typography', severity: 'info',
      evidence: `Estimated sizes: ${sizes.map((v) => `~${v}px`).join(', ')}. Estimates can be ±1–2px. ${METHOD_NOTE}`,
      whyItMatters: 'A small, consistent set of sizes makes hierarchy easier to scan.',
      recommendation: 'Map each text style to a type token and remove one-off sizes.',
      expectedOutcome: 'Clear, consistent hierarchy.', confidence: 'low',
    });
  }

  // Near-identical surface colours
  if (want('design-system', 'visual-design', 'colour-contrast')) {
    const lossy = !!s.mime && !/png|pdf|svg/i.test(s.mime);
    const dupes = nearDuplicateFills(m, lossy);
    check('No near-identical surface colours', dupes.length === 0, dupes.length ? dupes.map(([a, b]) => `${a} ≈ ${b}`).join(', ') : 'Flat surface colours are clearly distinct.');
    dupes.slice(0, 3).forEach(([a, b]) => {
      const ra = hexToRgb(a)!, rb = hexToRgb(b)!;
      const blockA = m.blocks.find((x) => colourDistance(x.fill, ra) < 2);
      add({
        guideline: ['nng-4', 'Consistency and standards'],
        title: `Near-identical colours ${a} and ${b}`,
        description: 'Two flat surfaces use colours that are almost, but not exactly, the same. This usually means a hard-coded value instead of a token.',
        category: 'design-system', severity: 'info',
        evidence: `Measured fill colours of flat surfaces (difference ${colourDistance(ra, rb).toFixed(0)} on a 0–765 scale). ${lossy ? 'JPEG compression can shift colours slightly. ' : ''}${METHOD_NOTE}`,
        region: blockA ? region(blockA.box) : null,
        whyItMatters: 'Untokenised near-duplicates multiply over time and make theming and maintenance harder.',
        recommendation: 'Replace both with the intended colour token.',
        expectedOutcome: 'One colour value per role.', confidence: lossy ? 'low' : 'medium',
      });
    });
  }

  return { findings, checks };
}

// ---------- Comparison ----------

type Cls = 'potential-regression' | 'improvement' | 'requires-review' | 'neutral';
const CLASS_ORDER: Classification[] = ['potential-regression', 'improvement', 'requires-review', 'neutral'];

function direction(dx: number, dy: number) {
  const parts: string[] = [];
  if (Math.abs(dy) > 2) parts.push(`${dy > 0 ? 'down' : 'up'} by ${Math.abs(dy)}px`);
  if (Math.abs(dx) > 2) parts.push(`${dx > 0 ? 'right' : 'left'} by ${Math.abs(dx)}px`);
  return parts.join(' and ');
}

function judge(before: number, after: number, required: number): Cls {
  if (before >= required && after < required) return 'potential-regression';
  if (before < required && after >= required) return 'improvement';
  if (before < required && after < required) return after < before - 0.3 ? 'potential-regression' : after > before + 0.3 ? 'requires-review' : 'neutral';
  return 'neutral';
}

const cap = (s: string) => s.replace(/^./, (x) => x.toUpperCase());

export function comparisonHeuristicFindings(pairId: string, A: ScreenModel, B: ScreenModel, scaleNote: string): CompareFinding[] {
  const out: CompareFinding[] = [];
  const how = 'Rule-based change detection (no AI): detected elements (text lines and flat-coloured blocks) were matched between the two screens by shape, size and position, then position, size and colour were compared.';
  const regA = (b: Box) => toRegion(b, A.width, A.height);
  const regB = (b: Box) => toRegion(b, B.width, B.height);
  const locB = (b: Box) => describeLocation(b, B.width, B.height);
  const locA = (b: Box) => describeLocation(b, A.width, A.height);
  const push = (f: Omit<CompareFinding, 'id' | 'pairId' | 'origin' | 'reviewStatus' | 'note' | 'comments'>) =>
    out.push({ id: uid('cf_'), pairId, origin: 'heuristic', reviewStatus: 'open', note: '', comments: [], ...f });

  const changes: ElementChange[] = diffScreens(A, B);
  for (const c of changes) {
    if (c.kind === 'moved') {
      const dir = direction(c.dx!, c.dy!);
      const many = (c.members ?? 1) > 1;
      const box = unionBox(c.boxes!);
      const shift = { x: box.x - c.dx! / B.toCss, y: box.y - c.dy! / B.toCss, w: box.w, h: box.h };
      push({
        title: many ? `${c.members} elements moved ${dir}` : `${c.after ? cap(describeElement(c.after, B.toCss)) : 'Element'} moved ${dir}`,
        category: Math.abs(c.dx!) <= 24 && Math.abs(c.dy!) <= 24 ? 'spacing' : 'layout', classification: 'neutral',
        location: locB(box), regionBefore: c.before ? regA(c.before.box) : regA(shift), regionAfter: regB(box),
        beforeState: 'Original position', afterState: `Shifted ${dir}`,
        observation: `${many ? `${c.members} elements kept their appearance but moved` : 'This element kept its appearance but moved'} ${dir}.${c.pushedBy ? ` This looks like a knock-on effect of the new ${describeElement(c.pushedBy, B.toCss)} added above.` : ''} ${how} ${scaleNote}`,
        implication: c.pushedBy ? 'Content further down now starts lower, which can push key actions below the fold.' : 'Position changes can affect alignment, reading order and how quickly people find things.',
        considerations: c.pushedBy ? 'Check that important content and primary actions are still visible without scrolling.' : 'Confirm the new position is intentional and aligned to the grid.',
        confidence: 'high',
      });
    } else if (c.kind === 'colour') {
      const isText = c.after!.kind === 'text';
      const bA = c.before!, bB = c.after!;
      const from = isText ? rgbToHex((bA as TextLine).text) : rgbToHex((bA as { fill: RGB }).fill);
      const to = isText ? rgbToHex((bB as TextLine).text) : rgbToHex((bB as { fill: RGB }).fill);
      const bgChanged = isText && colourDistance((bA as TextLine).bg, (bB as TextLine).bg) > 12;
      const hasRatio = c.contrastBefore !== undefined && c.contrastAfter !== undefined;
      const cls = hasRatio ? judge(c.contrastBefore!, c.contrastAfter!, c.required!) : 'neutral';
      const ratioText = hasRatio ? ` ${c.contrastOf === 'shape' ? 'Shape-to-background' : c.contrastOf === 'label' ? 'Label' : 'Text'} contrast went from ${c.contrastBefore!.toFixed(2)}:1 to ${c.contrastAfter!.toFixed(2)}:1 (needs ${c.required}:1).` : '';
      push({
        title: isText ? (bgChanged ? `Text background changed (${rgbToHex((bA as TextLine).bg)} → ${rgbToHex((bB as TextLine).bg)})` : `Text colour changed from ${from} to ${to}`) : `Fill colour changed from ${from} to ${to}`,
        category: cls === 'potential-regression' || cls === 'improvement' ? 'accessibility-visual' : 'colour', classification: cls,
        location: locB(bB.box), regionBefore: regA(bA.box), regionAfter: regB(bB.box),
        beforeState: isText ? `${from} text on ${rgbToHex((bA as TextLine).bg)}${hasRatio ? ` (${c.contrastBefore!.toFixed(2)}:1)` : ''}` : `${from}${hasRatio ? ` (contrast ${c.contrastBefore!.toFixed(2)}:1)` : ''}`,
        afterState: isText ? `${to} text on ${rgbToHex((bB as TextLine).bg)}${hasRatio ? ` (${c.contrastAfter!.toFixed(2)}:1)` : ''}` : `${to}${hasRatio ? ` (contrast ${c.contrastAfter!.toFixed(2)}:1)` : ''}`,
        observation: `The ${describeElement(bB, B.toCss).replace(/^#\w+ /, '')} changed colour.${ratioText} Anti-aliasing can make small text measure slightly lighter.${hasRatio ? ` Labelled by WCAG thresholds: dropping below ${c.required}:1 is a potential regression; rising above it is an improvement.` : ''}`,
        implication: cls === 'potential-regression' ? 'Lower contrast makes this harder to read or see, especially for people with low vision.' : cls === 'improvement' ? 'Higher contrast makes this easier to read for more people.' : 'Colour carries meaning and brand; changes should map to defined tokens.',
        considerations: cls === 'potential-regression' ? `Use a colour that keeps at least ${c.required}:1 contrast, or confirm with the exact tokens.` : 'Confirm the new colour is a defined token in your palette.',
        confidence: 'medium',
      });
    } else if (c.kind === 'resized') {
      const a = c.before!, b = c.after!;
      const wa = Math.round(a.box.w * A.toCss), ha = Math.round(a.box.h * A.toCss), wb = Math.round(b.box.w * B.toCss), hb = Math.round(b.box.h * B.toCss);
      const target = b.kind === 'block' && B.targets.includes(b);
      const cls = target ? judge(Math.min(wa, ha), Math.min(wb, hb), 24) : 'neutral';
      push({
        title: `Element resized from ${wa} × ${ha}px to ${wb} × ${hb}px`,
        category: target ? 'components' : 'layout', classification: cls,
        location: locB(b.box), regionBefore: regA(a.box), regionAfter: regB(b.box),
        beforeState: `${wa} × ${ha}px`, afterState: `${wb} × ${hb}px`,
        observation: `A ${describeElement(b, B.toCss)} changed size.${target ? ' It looks like a button or chip, so the 24 × 24px minimum target size applies.' : ''} ${scaleNote}`,
        implication: 'Size changes affect hierarchy, emphasis and, for interactive elements, how easy they are to hit.',
        considerations: cls === 'potential-regression' ? 'Keep interactive elements at least 24 × 24px (44px on touch).' : 'Confirm the new size matches your component specification.',
        confidence: 'medium',
      });
    } else if (c.kind === 'text-size') {
      const a = c.before as TextLine, b = c.after as TextLine;
      const j = judge(a.fontPx, b.fontPx, 12);
      const cls: Cls = j === 'neutral' ? (b.fontPx < a.fontPx ? 'requires-review' : 'neutral') : j;
      push({
        title: `Text size changed from ~${Math.round(a.fontPx)}px to ~${Math.round(b.fontPx)}px`,
        category: 'typography', classification: cls,
        location: locB(b.box), regionBefore: regA(a.box), regionAfter: regB(b.box),
        beforeState: `~${Math.round(a.fontPx)}px`, afterState: `~${Math.round(b.fontPx)}px`,
        observation: `A line of text in the same place is now ${b.fontPx > a.fontPx ? 'larger' : 'smaller'}. Sizes are estimated from letter heights (±1–2px). ${scaleNote}`,
        implication: 'Text size affects hierarchy and readability; very small text is hard to read.',
        considerations: 'Confirm the new size is a defined type token.', confidence: 'medium',
      });
    } else if (c.kind === 'content') {
      const a = c.before as TextLine, b = c.after as TextLine;
      push({
        title: 'Text content changed',
        category: 'content', classification: 'requires-review',
        location: locB(b.box), regionBefore: regA(a.box), regionAfter: regB(b.box),
        beforeState: 'Original wording', afterState: 'Different wording or characters, same size',
        observation: `A ~${Math.round(b.fontPx)}px text line in the same position has different letter shapes. The wording itself is not read.`,
        implication: 'Wording changes can change meaning, tone and length in other languages.',
        considerations: 'Review the new copy against your content guidelines.', confidence: 'medium',
      });
    } else if (c.kind === 'added' || c.kind === 'removed') {
      const added = c.kind === 'added';
      const el = (added ? c.after : c.before)!;
      const M = added ? B : A;
      const box = unionBox(c.boxes!);
      const isText = el.kind === 'text';
      const lines = c.members ?? 1;
      const lowContrast = added && isText && (el as TextLine).contrast < ((el as TextLine).fontPx >= 24 ? 3 : 4.5);
      const what = isText ? (lines > 1 ? `text block (${lines} lines, ~${Math.round((el as TextLine).fontPx)}px)` : `line of text (~${Math.round((el as TextLine).fontPx)}px)`) : describeElement(el, M.toCss);
      push({
        title: `${added ? 'New' : 'Removed'} ${what}`,
        category: isText ? 'content' : 'components', classification: lowContrast ? 'potential-regression' : 'requires-review',
        location: added ? locB(box) : `${locA(box)} (in the original)`,
        regionBefore: added ? null : regA(box), regionAfter: added ? regB(box) : null,
        beforeState: added ? 'Not present' : 'Present', afterState: added ? 'Present' : 'Not present',
        observation: `${added ? 'A new' : 'The'} ${what} ${added ? 'appears in the updated design' : 'no longer appears in the updated design'}.${lowContrast ? ` Its text measures about ${(el as TextLine).contrast.toFixed(2)}:1, below the required contrast.` : ''} No matching element was found in the other screen, even allowing for moves.`,
        implication: added ? 'New content changes hierarchy and can push existing content down.' : 'Removed content may have carried information people relied on (for example legal or help text).',
        considerations: added ? 'Confirm the addition is intentional and follows your component and content guidelines.' : 'Confirm the removal is intentional and that the information is available elsewhere if needed.',
        confidence: 'medium',
      });
    }
  }

  // Screen-level accessibility estimates
  const metrics = (m: ScreenModel) => ({ contrast: textContrastIssues(m).length, small: smallTextLines(m, 12).length, targets: smallTargets(m, 24).length });
  const ma = metrics(A), mb = metrics(B);
  const keys = ['contrast', 'small', 'targets'] as const;
  const deltas = keys.filter((k) => ma[k] !== mb[k]);
  if (deltas.length) {
    const worse = deltas.filter((k) => mb[k] > ma[k]);
    const better = deltas.filter((k) => mb[k] < ma[k]);
    const cls: Cls = worse.length && better.length ? 'requires-review' : worse.length ? 'potential-regression' : 'improvement';
    const label = { contrast: 'text below required contrast', small: 'text under 12px', targets: 'button-like elements under 24px' };
    const list = (m: typeof ma) => keys.map((k) => `${label[k]}: ${m[k]}`).join('; ');
    push({
      title: `Automated accessibility estimates ${cls === 'improvement' ? 'improved' : cls === 'potential-regression' ? 'got worse' : 'changed'}`,
      category: 'accessibility-visual', classification: cls, location: 'Whole screen', regionBefore: null, regionAfter: null,
      beforeState: list(ma), afterState: list(mb),
      observation: `${deltas.map((k) => `${cap(label[k])} went from ${ma[k]} to ${mb[k]}`).join('; ')}. Counts from the same rule-based estimates run on both screens. ${scaleNote}`,
      implication: 'A quick signal of whether the update moved accessibility in the right direction.',
      considerations: worse.length ? 'Run a Design Audit on the updated screen to see each issue in detail.' : 'No action needed beyond your usual review.',
      confidence: 'medium',
    });
  }

  // Palette changes
  const fills = (m: ScreenModel) => m.blocks.map((b) => b.fill);
  const newColours = uniqueColours(fills(B).filter((c) => !fills(A).some((d) => colourDistance(c, d) < 12)));
  const goneColours = uniqueColours(fills(A).filter((c) => !fills(B).some((d) => colourDistance(c, d) < 12)));
  if (newColours.length || goneColours.length) {
    push({
      title: `Surface colours ${newColours.length ? `added: ${newColours.join(', ')}` : ''}${newColours.length && goneColours.length ? '; ' : ''}${goneColours.length ? `no longer used: ${goneColours.join(', ')}` : ''}`,
      category: 'consistency', classification: 'requires-review', location: 'Whole screen', regionBefore: null, regionAfter: null,
      beforeState: goneColours.length ? `Used ${goneColours.join(', ')}` : '—', afterState: newColours.length ? `Uses ${newColours.join(', ')}` : '—',
      observation: 'The set of flat surface colours (backgrounds, buttons, cards, badges) changed between versions. Compared the fill colours of detected flat surfaces in both screens.',
      implication: 'New colours should map to existing tokens; one-off values erode consistency.',
      considerations: 'Check each new colour is a defined token.', confidence: 'medium',
    });
  }

  return out.sort((a, b) => CLASS_ORDER.indexOf(a.classification) - CLASS_ORDER.indexOf(b.classification)).slice(0, 20);
}

function uniqueColours(cs: RGB[]) {
  const out: RGB[] = [];
  for (const c of cs) if (!out.some((d) => colourDistance(c, d) < 12)) out.push(c);
  return out.slice(0, 6).map(rgbToHex);
}

