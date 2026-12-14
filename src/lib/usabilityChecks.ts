import { deltaE, hex, parseHex } from './color';
import { rgbToHex, type RGB } from './colourMath';
import {
  alignmentNearMisses, describeLocation, isMobileLike, smallTargets, spacingInconsistencies, toRegion, unionBox,
  type Block, type Box, type ScreenModel, type TextLine,
} from './heuristics';
import type { Measure } from './ruleMeasure';
import { checkMeta } from './usabilityRules';
import type { CheckResult, Severity, UsabilityCheckId, UsabilityIssue } from './types';
import { uid } from './util';

/**
 * Automatic usability checks over the rule-based screen model (no AI, no network, no DOM), so they can be unit
 * tested. Every issue here is an estimate from pixels and says so. Organisation rules that state a measurable
 * value (sizes, colours, spacing, text) are checked the same way and cite the file the user named.
 */

export interface OrgMeasureRule { id: string; name: string; citation: string; severity: Severity; measure: Measure }
export interface ScreenRef { fileId: string; width: number; height: number }
export interface ScreenMetrics { elements: number; density: number; whitespace: number; primaryButtons: number; textLines: number; targets: number }
export interface AutoOptions { checks: UsabilityCheckId[]; scaleNote: string; org?: OrgMeasureRule[] }

const NOTE = 'Automated estimate from pixels (no AI). Confirm in the design file before acting.';
const px = (n: number) => `${Math.round(n)}px`;
const MAX_PER_CHECK = 4;

// Thresholds, calibrated on sample product screens. Density = elements per 100,000 CSS px² (≈ a 316px square).
// Phone screens are naturally denser per area, so they get higher thresholds.
export const DENSITY = { desktop: { busy: 8, cluttered: 12 }, mobile: { busy: 14, cluttered: 20 } };

export function hsv([r, g, b]: RGB) {
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn;
  let h = 0;
  if (d) h = mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return { h: (h * 60 + 360) % 360, s: mx ? d / mx : 0, v: mx / 255 };
}
export function signalHue(c: RGB): 'red' | 'amber' | 'green' | null {
  const { h, s, v } = hsv(c);
  if (s < 0.45 || v < 0.35) return null;
  if (h < 14 || h >= 340) return 'red';
  if (h >= 28 && h < 55) return 'amber';
  if (h >= 85 && h < 165) return 'green';
  return null;
}

/** Filled, saturated, button-shaped elements: what people read as primary buttons. */
export function primaryButtons(m: ScreenModel): Block[] {
  const k = m.toCss;
  return m.targets.filter((t) => {
    const w = t.box.w * k, h = t.box.h * k, c = hsv(t.fill);
    return c.s >= 0.45 && c.v >= 0.3 && h >= 28 && h <= 72 && w >= 56 && w <= 640 && w >= h * 1.3;
  });
}

/** Groups items into viewport-height windows (what is visible at once). */
function windows<T extends { box: Box }>(items: T[], m: ScreenModel, mobile: boolean): T[][] {
  const vh = (mobile ? 800 : 900) / m.toCss;
  const out: T[][] = [];
  for (const it of [...items].sort((a, b) => a.box.y - b.box.y)) {
    const w = out.find((g) => it.box.y + it.box.h - g[0].box.y <= vh);
    if (w) w.push(it); else out.push([it]);
  }
  return out;
}

export function screenMetrics(m: ScreenModel): ScreenMetrics {
  const k = m.toCss;
  const blocks = m.blocks.filter((b) => !b.pageWide);
  const elements = m.lines.length + blocks.length;
  const area = m.width * k * m.height * k;
  const density = elements / Math.max(1, area / 100000);
  // White space: share of 8px cells without ink (text, button-like elements, small shapes).
  const cell = Math.max(1, Math.round(8 / k));
  const cols = Math.ceil(m.width / cell), rows = Math.ceil(m.height / cell);
  const busy = new Uint8Array(cols * rows);
  const mark = (b: Box) => {
    for (let y = Math.floor(b.y / cell); y <= Math.min(rows - 1, Math.floor((b.y + b.h - 1) / cell)); y++)
      for (let x = Math.floor(b.x / cell); x <= Math.min(cols - 1, Math.floor((b.x + b.w - 1) / cell)); x++) busy[y * cols + x] = 1;
  };
  m.lines.forEach((l) => mark(l.box));
  m.targets.forEach((t) => mark(t.box));
  blocks.filter((b) => !b.hasContent && b.box.w * k <= 96 && b.box.h * k <= 96).forEach((b) => mark(b.box));
  let n = 0; for (const v of busy) n += v;
  return { elements, density, whitespace: 1 - n / busy.length, primaryButtons: primaryButtons(m).length, textLines: m.lines.length, targets: m.targets.length };
}

/** Estimated characters per line for a text line (average glyph ≈ 0.5em in UI sans-serif fonts). */
export const charsPerLine = (l: TextLine, k: number) => Math.round((l.box.w * k) / (0.5 * l.fontPx));

/** Lines that belong to a paragraph (another line of the same size directly above or below, same left edge). */
export function paragraphLines(m: ScreenModel): TextLine[] {
  const k = m.toCss;
  return m.lines.filter((a) => a.fontPx >= 11 && a.fontPx <= 24 && m.lines.some((b) => b !== a && Math.abs(b.fontPx - a.fontPx) <= 1.5
    && Math.abs(b.box.x - a.box.x) * k <= 4 && Math.abs(b.box.y - a.box.y) * k <= a.fontPx * 2.2));
}

export function usabilityAutoFindings(s: ScreenRef, m: ScreenModel, o: AutoOptions): { issues: UsabilityIssue[]; results: CheckResult[]; metrics: ScreenMetrics } {
  const issues: UsabilityIssue[] = []; const results: CheckResult[] = [];
  const k = m.toCss; const mobile = isMobileLike(s.width, s.height);
  const on = (c: UsabilityCheckId) => o.checks.includes(c);
  const region = (b: Box) => toRegion(b, m.width, m.height);
  const where = (b: Box) => describeLocation(b, m.width, m.height).toLowerCase();
  const result = (name: string, passed: boolean, detail: string) => results.push({ id: uid('chk_'), kind: 'deterministic', name, screenFileId: s.fileId, passed, detail });
  const add = (check: UsabilityCheckId, f: Pick<UsabilityIssue, 'title' | 'description' | 'severity' | 'evidence' | 'recommendation'> & { box?: Box | null; confidence?: UsabilityIssue['confidence'] }) => {
    const meta = checkMeta(check)!;
    issues.push({ id: uid('usi_'), screenFileId: s.fileId, title: f.title, description: f.description, severity: f.severity, region: f.box ? region(f.box) : null,
      ruleId: `usa:${check}`, ruleName: meta.name, source: 'generic', citation: meta.citation, check, evidence: `${f.evidence} ${NOTE}`,
      recommendation: f.recommendation, origin: 'automatic', confidence: f.confidence ?? 'low', status: 'open', comments: [] });
  };
  const addOrg = (r: OrgMeasureRule, f: Pick<UsabilityIssue, 'title' | 'description' | 'evidence' | 'recommendation'> & { box?: Box | null }) => {
    issues.push({ id: uid('usi_'), screenFileId: s.fileId, title: f.title, description: f.description, severity: r.severity === 'critical' ? 'high' : r.severity, region: f.box ? region(f.box) : null,
      ruleId: r.id, ruleName: r.name, source: 'organisation', citation: r.citation, check: 'org-measure', evidence: `${f.evidence} ${NOTE}`,
      recommendation: f.recommendation, origin: 'automatic', confidence: 'medium', status: 'open', comments: [] });
  };
  const metrics = screenMetrics(m);

  // 1. Tap targets: size and spacing
  if (on('targets')) {
    const tiny = smallTargets(m, 24).sort((a, b) => Math.min(a.box.w, a.box.h) - Math.min(b.box.w, b.box.h));
    tiny.slice(0, MAX_PER_CHECK).forEach((t) => add('targets', {
      title: `Small target ${px(t.box.w * k)} × ${px(t.box.h * k)}`, box: t.box, severity: Math.min(t.box.w, t.box.h) * k < 16 ? 'medium' : 'low',
      description: `A button-like element (${where(t.box)}) is below the 24 × 24px minimum. If it is interactive, it is hard to hit, especially on touch screens.`,
      evidence: `Measured bounding box of a filled ${rgbToHex(t.fill)} shape with content. ${o.scaleNote}`,
      recommendation: 'Make the hit area at least 24 × 24px (44px on touch) using padding, or leave 24px of clear space around it. If it is only a badge, accept this issue.',
    }));
    let touch: Block[] = [];
    if (mobile) {
      touch = m.targets.filter((t) => { const d = Math.min(t.box.w, t.box.h) * k; return d >= 24 && d < 44; });
      if (touch.length) add('targets', {
        title: `${touch.length} touch target${touch.length > 1 ? 's' : ''} under 44px`, box: unionBox(touch.slice(0, 6).map((t) => t.box)), severity: 'info',
        description: 'On a phone, these meet the 24px minimum but are smaller than the 44pt (iOS) / 48dp (Android) recommendation.',
        evidence: `Sizes: ${touch.slice(0, 6).map((t) => `${px(t.box.w * k)} × ${px(t.box.h * k)}`).join(', ')}. ${o.scaleNote}`,
        recommendation: 'Increase padding or the invisible hit area to 44–48px.',
      });
    }
    // Spacing: undersized targets need a 24px circle that doesn't touch another target (WCAG 2.5.8); on touch, ≥ 8px gaps.
    const close: [Block, Block, number][] = [];
    const ts = m.targets;
    for (let i = 0; i < ts.length; i++) for (let j = i + 1; j < ts.length; j++) {
      const a = ts[i].box, b = ts[j].box;
      const gx = Math.max(0, Math.max(a.x, b.x) - Math.min(a.x + a.w, b.x + b.w)) * k;
      const gy = Math.max(0, Math.max(a.y, b.y) - Math.min(a.y + a.h, b.y + b.h)) * k;
      const ovY = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y), ovX = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
      const gap = gy === 0 && ovY > 0.5 * Math.min(a.h, b.h) ? gx : gx === 0 && ovX > 0.5 * Math.min(a.w, b.w) ? gy : Infinity;
      if (!isFinite(gap) || gap === 0) continue;
      const small = Math.min(a.w, a.h, b.w, b.h) * k;
      if ((mobile && small < 48 && gap < 8) || (!mobile && small < 24 && gap < 6)) close.push([ts[i], ts[j], gap]);
    }
    close.sort((x, y) => x[2] - y[2]).slice(0, 2).forEach(([a, b, gap]) => add('targets', {
      title: `Targets only ${px(gap)} apart`, box: unionBox([a.box, b.box]), severity: 'low',
      description: `Two button-like elements (${where(a.box)}) sit ${px(gap)} apart. People can easily tap the wrong one.`,
      evidence: `Gap measured between the two filled shapes. ${o.scaleNote}`,
      recommendation: mobile ? 'Leave at least 8px between touch targets, or make them larger.' : 'Leave enough space that each small target has a clear 24px zone.',
    }));
    result('Tap targets: size and spacing', tiny.length === 0 && close.length === 0, `${m.targets.length} button-like element(s); ${tiny.length} under 24px${mobile ? `, ${touch.length} under 44px` : ''}; ${close.length} pair(s) too close.`);
  }

  // 2. Text size and line length
  if (on('text')) {
    const small = m.lines.filter((l) => l.fontPx < 12 && l.glyphs >= 3).sort((a, b) => a.fontPx - b.fontPx);
    if (small.length) add('text', {
      title: `Small text ≈${px(small[0].fontPx)}${small.length > 1 ? ` (${small.length} lines)` : ''}`, box: small[0].box, severity: small[0].fontPx < 10 ? 'medium' : 'low',
      description: `${small.length} line(s) of text are estimated below 12px. Small text is slow to read and fails people with low vision.`,
      evidence: `Estimated from measured letter heights: ${small.slice(0, 8).map((l) => px(l.fontPx)).join(', ')} (±2px). ${o.scaleNote}`,
      recommendation: 'Use at least 16px for body text and no less than 12px for captions and metadata.',
    });
    const para = paragraphLines(m).filter((l) => charsPerLine(l, k) > 80);
    if (para.length) add('text', {
      title: `Long lines ≈${Math.max(...para.map((l) => charsPerLine(l, k)))} characters`, box: unionBox(para.slice(0, 6).map((l) => l.box)), severity: 'low',
      description: 'Paragraph text runs wider than about 80 characters per line, which makes it harder to find the start of the next line.',
      evidence: `Estimated from line width and text size (≈0.5em per character): ${para.slice(0, 5).map((l) => `${charsPerLine(l, k)} chars at ${px(l.fontPx)}`).join(', ')}.`,
      recommendation: 'Limit paragraph width to roughly 45–80 characters (about 600–700px for 16px text).',
    });
    result('Text size and line length', !small.length && !para.length, `${m.lines.length} text line(s); ${small.length} under 12px; ${para.length} paragraph line(s) over 80 characters.`);
  }

  // 3. Primary action hierarchy
  if (on('hierarchy')) {
    const prim = primaryButtons(m);
    let flagged = 0;
    for (const w of windows(prim, m, mobile)) {
      // Several filled buttons visible at once compete; two identical ones side by side are a common case.
      const sameRow = w.filter((a) => w.some((b) => b !== a && Math.abs((a.box.y + a.box.h / 2) - (b.box.y + b.box.h / 2)) * k < 12 && deltaE(a.fill, b.fill) < 12));
      if (w.length >= 3 || sameRow.length >= 2) {
        const set = w.length >= 3 ? w : sameRow;
        flagged++;
        if (flagged <= 2) add('hierarchy', {
          title: `${set.length} equally strong buttons compete`, box: unionBox(set.map((b) => b.box)), severity: set.length >= 3 ? 'medium' : 'low',
          description: `${set.length} filled, saturated buttons are visible at the same time (${where(set[0].box)}). When several actions look primary, people hesitate over which one to choose.`,
          evidence: `Filled button-like elements: ${set.slice(0, 6).map((b) => `${rgbToHex(b.fill)} ${px(b.box.w * k)} × ${px(b.box.h * k)}`).join(', ')}. ${o.scaleNote}`,
          recommendation: 'Keep one primary (filled) button per view or group. Make the others secondary (outlined) or tertiary (text) buttons.',
        });
      }
    }
    result('One clear primary action per view', flagged === 0, prim.length ? `${prim.length} filled primary-looking button(s) detected${flagged ? `; ${flagged} view(s) with competing buttons` : ''}.` : 'No filled primary-looking button detected. If the screen has a main action, check that it stands out.');
  }

  // 4. Clutter
  if (on('clutter')) {
    const { density, whitespace, elements } = metrics;
    const t = DENSITY[mobile ? 'mobile' : 'desktop'];
    const level = density >= t.cluttered ? 2 : density >= t.busy ? 1 : 0;
    if (level) add('clutter', {
      title: level === 2 ? 'Very dense, cluttered screen' : 'Busy screen', box: null, severity: level === 2 ? 'medium' : 'low',
      description: `This screen has about ${density.toFixed(1)} elements per 316 × 316px area (${Math.round(whitespace * 100)}% of it free of text and controls). Dense screens take longer to scan and can hide the main task.`,
      evidence: `${elements} detected elements (text lines and shapes) on a ${mobile ? 'phone' : 'desktop'} layout. Sample ${mobile ? 'phone' : 'desktop'} screens counted as busy from ${t.busy} and cluttered from ${t.cluttered} elements per area. Data-heavy tools are naturally denser: judge against the task.`,
      recommendation: 'Remove or collapse secondary content, group related items, and add space between groups so the main task stands out.',
    });
    result('Clutter and white space', !level, `Density ${density.toFixed(1)} elements per 100k px² (${mobile ? 'phone' : 'desktop'}: busy ≥ ${t.busy}, cluttered ≥ ${t.cluttered}); ${Math.round(whitespace * 100)}% free space.`);
  }

  // 5. Alignment and spacing consistency
  if (on('alignment')) {
    const al = alignmentNearMisses(m);
    al.slice(0, 3).forEach((a) => {
      const off = Math.abs(a.edgeB - a.edgeA), odd = a.edgeA === a.majority ? a.edgeB : a.edgeA;
      add('alignment', {
        title: `Element ${px(off)} off a shared left edge`, box: unionBox(a.boxes), severity: 'low',
        description: `${a.boxes.length} element(s) start at about ${px(odd)} while nearby elements on the same surface start at ${px(a.majority)}. Small misalignments make a layout harder to scan.`,
        evidence: 'Compared left edges of text lines and shapes on the same background.',
        recommendation: `Align to ${px(a.majority)} using the grid or spacing tokens, or confirm the offset is intentional.`,
      });
    });
    const sp = spacingInconsistencies(m);
    const flagged = sp.nearPairs.length > 0;
    if (flagged) add('alignment', {
      title: `Similar but different gaps: ${sp.nearPairs.slice(0, 3).map(([a, b]) => `${a}px vs ${b}px`).join(', ')}`, box: null, severity: 'info',
      description: 'Vertical gaps between stacked elements use values that are close but not equal, which weakens grouping by proximity.',
      evidence: `Measured gaps: ${sp.gaps.map((g) => `${g}px`).join(', ')}.`,
      recommendation: 'Use the same spacing token for the same relationship (e.g. 16px between items, 32px between groups).',
    });
    result('Alignment and spacing consistency', al.length === 0 && !flagged, `${al.length} near-miss edge(s); gaps ${sp.gaps.length ? sp.gaps.map((g) => `${g}px`).join(', ') : 'not measurable'}.`);
  }

  // 6. Colour-only meaning
  if (on('colour-only')) {
    type Mark = { box: Box; c: RGB; hue: 'red' | 'amber' | 'green' };
    const marks: Mark[] = [];
    for (const d of m.marks ?? []) { const hue = signalHue(d.colour); if (hue) marks.push({ box: d.box, c: d.colour, hue }); }
    for (const l of m.lines) {
      const w = l.box.w * k, h = l.box.h * k, hue = signalHue(l.text);
      if (hue && l.glyphs <= 2 && w <= 16 && h <= 16 && w / h > 0.6 && w / h < 1.6) marks.push({ box: l.box, c: l.text, hue });
    }
    for (const b of m.blocks) {
      const w = b.box.w * k, h = b.box.h * k, hue = signalHue(b.fill);
      if (hue && !b.hasContent && w <= 24 && h <= 24 && w / h > 0.5 && w / h < 2) marks.push({ box: b.box, c: b.fill, hue });
    }
    const hues = new Set(marks.map((x) => x.hue));
    if (marks.length) add('colour-only', {
      title: hues.has('red') && hues.has('green') ? 'Red and green marks may carry meaning by colour alone' : `${marks.length} coloured status mark${marks.length > 1 ? 's' : ''} without text`,
      box: unionBox(marks.slice(0, 8).map((x) => x.box)), severity: hues.has('red') && hues.has('green') ? 'medium' : 'low',
      description: `Small ${[...hues].join(', ')} dots or shapes appear without text inside them. If their colour means something (status, error, online), people with colour vision deficiency may miss it${hues.has('red') && hues.has('green') ? ', and red versus green is the hardest pair to tell apart' : ''}.`,
      evidence: `Marks: ${marks.slice(0, 6).map((x) => `${hex(x.c)} ${px(x.box.w * k)}`).join(', ')}. Whether nearby text explains them can't be known from pixels.`,
      recommendation: 'Pair colour with a text label, icon shape or pattern (e.g. ✓ Active, ! Error), and keep the label visible.',
    });
    result('Colour is not the only way to show meaning', marks.length === 0, marks.length ? `${marks.length} small coloured mark(s): ${[...hues].join(', ')}.` : 'No small red, amber or green status marks found.');
  }

  // Organisation rules with measurable values
  for (const r of o.org ?? []) {
    const mm = r.measure; let fail = 0; let detail = '';
    if (mm.kind === 'min-target') {
      const bad = m.targets.filter((t) => Math.min(t.box.w, t.box.h) * k < mm.px - 1).sort((a, b) => Math.min(a.box.w, a.box.h) - Math.min(b.box.w, b.box.h));
      fail = bad.length; detail = `${m.targets.length} button-like element(s); ${bad.length} under ${mm.px}px.`;
      if (bad.length) addOrg(r, { title: `${bad.length} target${bad.length > 1 ? 's' : ''} under ${mm.px}px`, box: unionBox(bad.slice(0, 6).map((t) => t.box)),
        description: `Your rule requires at least ${mm.px}px. Smallest found: ${px(bad[0].box.w * k)} × ${px(bad[0].box.h * k)}.`,
        evidence: `Sizes: ${bad.slice(0, 6).map((t) => `${px(t.box.w * k)} × ${px(t.box.h * k)}`).join(', ')}. ${o.scaleNote}`, recommendation: `Increase these to at least ${mm.px}px, as the rule requires.` });
    } else if (mm.kind === 'min-text') {
      const bad = m.lines.filter((l) => l.fontPx < mm.px - 1.5).sort((a, b) => a.fontPx - b.fontPx);
      fail = bad.length; detail = `${bad.length} text line(s) under ${mm.px}px.`;
      if (bad.length) addOrg(r, { title: `Text below ${mm.px}px (≈${px(bad[0].fontPx)})`, box: unionBox(bad.slice(0, 4).map((l) => l.box)),
        description: `${bad.length} line(s) of text are smaller than the ${mm.px}px minimum in your rule.`,
        evidence: `Estimated sizes: ${bad.slice(0, 8).map((l) => px(l.fontPx)).join(', ')} (±2px). ${o.scaleNote}`, recommendation: `Use the ${mm.px}px or larger text style.` });
    } else if (mm.kind === 'max-primary') {
      const wins = windows(primaryButtons(m), m, mobile).filter((w) => w.length > mm.n);
      fail = wins.length; detail = `${primaryButtons(m).length} filled primary-looking button(s).`;
      wins.slice(0, 2).forEach((w) => addOrg(r, { title: `${w.length} primary-looking buttons in one view (rule allows ${mm.n})`, box: unionBox(w.map((b) => b.box)),
        description: `Your rule allows ${mm.n} primary button${mm.n > 1 ? 's' : ''} per view; ${w.length} filled, saturated buttons are visible together.`,
        evidence: `Buttons: ${w.slice(0, 6).map((b) => `${rgbToHex(b.fill)} ${px(b.box.w * k)} × ${px(b.box.h * k)}`).join(', ')}.`, recommendation: 'Change the extra buttons to the secondary or tertiary style.' }));
    } else if (mm.kind === 'type-sizes') {
      const bad = m.lines.filter((l) => !mm.sizes.some((v) => Math.abs(v - l.fontPx) <= Math.max(1.5, v * 0.08)));
      const sizes = [...new Set(bad.map((l) => Math.round(l.fontPx)))].sort((a, b) => a - b);
      fail = sizes.length; detail = sizes.length ? `Sizes outside the scale: ${sizes.map((v) => `~${v}px`).join(', ')}.` : 'All detected text sizes are on the scale.';
      if (sizes.length) addOrg(r, { title: `Text sizes outside the type scale: ${sizes.slice(0, 5).map((v) => `~${v}px`).join(', ')}`, box: unionBox(bad.slice(0, 4).map((l) => l.box)),
        description: `Your type scale is ${mm.sizes.join(', ')}px. ${bad.length} line(s) use other sizes.`,
        evidence: 'Estimated from letter heights (±1–2px); line height and font choice can shift estimates.', recommendation: 'Map each text style to the nearest type token.' });
    } else if (mm.kind === 'max-line-chars') {
      const bad = paragraphLines(m).filter((l) => charsPerLine(l, k) > mm.n);
      fail = bad.length; detail = `${bad.length} paragraph line(s) over ${mm.n} characters.`;
      if (bad.length) addOrg(r, { title: `Lines longer than ${mm.n} characters`, box: unionBox(bad.slice(0, 6).map((l) => l.box)),
        description: `Your rule sets a maximum of ${mm.n} characters per line; paragraph lines here reach about ${Math.max(...bad.map((l) => charsPerLine(l, k)))}.`,
        evidence: 'Estimated from line width and text size (≈0.5em per character).', recommendation: 'Constrain the text container width.' });
    } else if (mm.kind === 'spacing-grid') {
      const gaps = spacingInconsistencies(m).gaps;
      const off = [...new Set(gaps.filter((g) => { const r0 = g % mm.px; return Math.min(r0, mm.px - r0) > 1; }))];
      fail = off.length; detail = gaps.length ? `Gaps: ${gaps.map((g) => `${g}px`).join(', ')}.` : 'Not enough stacked elements to measure.';
      if (off.length) addOrg(r, { title: `Gaps off the ${mm.px}px grid: ${off.slice(0, 5).map((g) => `${g}px`).join(', ')}`, box: null,
        description: `Your rule uses a ${mm.px}px spacing grid; these vertical gaps are not multiples of ${mm.px}px.`,
        evidence: `All measured gaps: ${gaps.map((g) => `${g}px`).join(', ')}. Borders and shadows can add 1–2px.`, recommendation: `Snap gaps to the nearest multiple of ${mm.px}px.` });
    } else if (mm.kind === 'palette') {
      const pal = mm.colours.map(parseHex).filter(Boolean) as RGB[];
      const neutral = (c: RGB) => Math.max(...c) - Math.min(...c) < 18;
      const total = m.width * m.height;
      const seen: { c: RGB; share: number; box: Box }[] = [];
      for (const b of m.blocks) {
        if (neutral(b.fill)) continue;
        const share = (b.box.w * b.box.h * b.fillRatio) / total;
        const ex = seen.find((x) => deltaE(x.c, b.fill) < 4);
        if (ex) ex.share += share; else seen.push({ c: b.fill, share, box: b.box });
      }
      const off = seen.filter((x) => x.share >= 0.002 && !pal.some((p) => deltaE(p, x.c) <= 10)).sort((a, b) => b.share - a.share);
      fail = off.length; detail = off.length ? `${off.length} filled colour(s) outside the palette.` : 'Filled colours are neutrals or match the palette.';
      if (off.length) addOrg(r, { title: `Colours outside ${r.citation}: ${off.slice(0, 4).map((x) => hex(x.c)).join(', ')}`, box: off[0].box,
        description: `These filled colours are not within ΔE 10 of the colours in your rule (${mm.colours.join(', ')}).`,
        evidence: `Measured fills: ${off.slice(0, 6).map((x) => `${hex(x.c)} (${(x.share * 100).toFixed(1)}% of screen)`).join(', ')}. Greys are always allowed.`, recommendation: 'Use the nearest design-token colour, or add the colour to the rule if it is intended.' });
    }
    result(`${r.citation}: ${r.name}`, fail === 0, detail);
  }

  return { issues, results, metrics };
}
