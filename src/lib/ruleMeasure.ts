/**
 * Turns an organisation rule's text into a measurable check, when the text states a value the app can measure
 * from pixels. Deterministic pattern matching, no AI. Rules that don't match stay review-checklist items.
 */

export type Measure =
  | { kind: 'min-target'; px: number }
  | { kind: 'min-text'; px: number }
  | { kind: 'max-primary'; n: number }
  | { kind: 'type-sizes'; sizes: number[] }
  | { kind: 'max-line-chars'; n: number }
  | { kind: 'spacing-grid'; px: number }
  | { kind: 'palette'; colours: string[] };

const WORD_NUM: Record<string, number> = { one: 1, single: 1, two: 2, three: 3 };
const HEX = /#(?:[0-9a-f]{6}|[0-9a-f]{3})\b/gi;
const MIN_WORDS = /(at least|min(?:imum)?\.?|no (?:smaller|less) than|not (?:smaller|less) than|≥|>=|or (?:more|larger|bigger))/i;

export function detectMeasure(text: string): Measure | null {
  const s = text.replace(/\s+/g, ' ');

  // Type scale: "Font sizes: 12, 14, 16, 20, 24px"
  const ts = s.match(/\b(?:font|type|text)[ -]?(?:sizes?|scale|ramp)\b[^.;]{0,40}?((?:\d{1,2}(?:\.\d)?\s*(?:px)?\s*(?:,|\/|\||and|or)\s*){2,}\d{1,2}(?:\.\d)?)/i);
  if (ts) {
    const sizes = [...new Set(ts[1].match(/\d{1,2}(?:\.\d)?/g)!.map(Number))].filter((v) => v >= 8 && v <= 96).sort((a, b) => a - b);
    if (sizes.length >= 3) return { kind: 'type-sizes', sizes };
  }

  // Target size: "Touch targets must be at least 44 x 44px", "Buttons are minimum 40px tall"
  const isTarget = /\b(touch|tap|click(?:able)?|hit[ -]?area|targets?|buttons?|controls?|icon buttons?)\b/i.test(s);
  if (isTarget) {
    const m = s.match(/(\d{2})\s*(?:px|pt|dp)?\s*(?:x|×|by)\s*(\d{2})\s*(px|pt|dp)/i) ?? s.match(/(\d{2})\s*(px|pt|dp)\b/i);
    if (m) {
      const v = Number(m[1]);
      const strongTarget = /\b(touch|tap|hit[ -]?area|targets?)\b/i.test(s);
      if (v >= 16 && v <= 96 && (strongTarget || MIN_WORDS.test(s))) return { kind: 'min-target', px: v };
    }
  }

  // Minimum text size: "Text must be at least 14px", "Never use text smaller than 12px"
  if (/\b(font|text|type|body|copy|labels?|captions?|typography)\b/i.test(s)) {
    const m = s.match(/(?:at least|min(?:imum)?\.?|no (?:smaller|less) than|not (?:smaller|less) than|smaller than|less than|below|under|≥|>=)\s*(?:of\s*)?(\d{1,2}(?:\.\d)?)\s*px/i)
      ?? s.match(/(\d{1,2}(?:\.\d)?)\s*px\s*(?:minimum|min\b|or (?:more|larger|bigger))/i);
    if (m) { const v = Number(m[1]); if (v >= 8 && v <= 32) return { kind: 'min-text', px: v }; }
  }

  // Primary actions: "Only one primary button per view", "No more than two primary actions"
  const pa = s.match(/\b(?:only|just|a)?\s*(one|single|1)\s+primary\s+(?:button|action|cta|call to action)/i)
    ?? s.match(/no more than\s+(one|two|three|\d)\s+primary\s+(?:buttons?|actions?|ctas?)/i)
    ?? s.match(/(?:max(?:imum)?|at most|up to)\s+(one|two|three|\d)\s+primary\s+(?:buttons?|actions?|ctas?)/i);
  if (pa) { const n = WORD_NUM[pa[1].toLowerCase()] ?? Number(pa[1]); if (n >= 1 && n <= 5) return { kind: 'max-primary', n }; }

  // Line length: "Keep lines under 80 characters"
  const ll = s.match(/(?:max(?:imum)?|no more than|up to|under|fewer than|less than|at most|≤|<=)\s*(\d{2,3})\s*char(?:acter)?s?/i)
    ?? s.match(/(\d{2,3})\s*char(?:acter)?s?\s*(?:per line|max(?:imum)?|or (?:less|fewer))/i);
  if (ll) { const n = Number(ll[1]); if (n >= 30 && n <= 200) return { kind: 'max-line-chars', n }; }

  // Spacing grid: "Use an 8px grid", "Spacing in multiples of 4"
  const sg = s.match(/(\d{1,2})\s*(?:px|pt)?[ -](?:point |pt |px )?(?:grid|spacing (?:scale|unit|system|grid)|base(?:line)? unit)/i)
    ?? s.match(/multiples? of\s*(\d{1,2})\s*(?:px|pt)?/i);
  if (sg && /spac|grid|margin|padding|gap|layout|multiple/i.test(s)) { const v = Number(sg[1]); if (v >= 2 && v <= 16) return { kind: 'spacing-grid', px: v }; }

  // Brand colours
  const hex = s.match(HEX);
  if (hex) return { kind: 'palette', colours: [...new Set(hex.map((h) => h.toLowerCase()))] };
  return null;
}

export function describeMeasure(m: Measure | null): string {
  if (!m) return 'Review checklist item';
  switch (m.kind) {
    case 'min-target': return `Automatic: button-like elements at least ${m.px}px`;
    case 'min-text': return `Automatic: text at least ${m.px}px`;
    case 'max-primary': return `Automatic: at most ${m.n} primary-looking button${m.n > 1 ? 's' : ''} per view`;
    case 'type-sizes': return `Automatic: text sizes limited to ${m.sizes.join(', ')}px`;
    case 'max-line-chars': return `Automatic: lines of text up to ${m.n} characters`;
    case 'spacing-grid': return `Automatic: gaps on a ${m.px}px grid`;
    case 'palette': return `Automatic: colours match ${m.colours.length} brand colour${m.colours.length > 1 ? 's' : ''}`;
  }
}
