import type { AuditCategory, Severity } from './types';

const CAT_KEYWORDS: [AuditCategory, RegExp][] = [
  ['colour-contrast', /contrast|colou?r|palette|hex|#[0-9a-f]{3,6}\b|brand colou?r/i],
  ['typography', /font|type(face|scale)?|typograph|heading size|line[- ]height|letter|weight/i],
  ['layout-spacing', /spacing|margin|padding|grid|gutter|layout|align|whitespace|8 ?px|4 ?px/i],
  ['forms-input', /form|input|field|label|validation|error message|checkbox|dropdown|select/i],
  ['navigation', /nav(igation)?|menu|breadcrumb|tab bar|header link|footer/i],
  ['accessibility', /accessib|wcag|screen ?reader|alt text|aria|focus|keyboard|a11y/i],
  ['responsive', /mobile|tablet|breakpoint|responsive|viewport/i],
  ['design-system', /component|button|card|icon|token|design system|pattern|modal/i],
  ['usability', /user|feedback|confirm|undo|loading|empty state/i],
];

export function guessCategory(text: string, fallback: AuditCategory = 'visual-design'): AuditCategory {
  for (const [c, re] of CAT_KEYWORDS) if (re.test(text)) return c;
  return fallback;
}
export function guessSeverity(text: string): Severity {
  if (/\b(must|required|never|always|shall|mandatory)\b/i.test(text)) return 'high';
  if (/\b(should|recommended|prefer)\b/i.test(text)) return 'medium';
  return 'low';
}

export interface RuleDraft { include: boolean; name: string; description: string; category: AuditCategory; severity: Severity; section: string }

/** Turns free-form guideline text into reviewable rule drafts. Nothing is saved until the user confirms. */
export function parseGuidelineText(text: string): RuleDraft[] {
  const lines = text.replace(/\r/g, '').split('\n').map((l) => l.trim());
  const out: RuleDraft[] = [];
  let section = ''; let sectionCat: AuditCategory | null = null;
  for (const raw of lines) {
    if (!raw) continue;
    const md = raw.match(/^#{1,6}\s+(.*)$/);
    const isHeading = md || (raw.length < 60 && !/[.:;,]$/.test(raw) && !/^[-*•\d]/.test(raw) && raw.split(' ').length <= 7 && /^[A-Z0-9]/.test(raw));
    if (isHeading) { section = (md ? md[1] : raw).trim(); const g = guessCategory(section, 'visual-design'); sectionCat = g === 'visual-design' ? null : g; continue; }
    const body = raw.replace(/^([-*•▪◦]|\d+[.)]|[a-z][.)])\s+/i, '').trim();
    if (body.length < 12) continue;
    const bulleted = body !== raw;
    if (!bulleted && !/\b(must|should|always|never|use|avoid|do not|don't|ensure|minimum|maximum|at least|required)\b/i.test(body)) continue;
    const words = body.replace(/[.:;]$/, '').split(/\s+/);
    out.push({
      include: true, section,
      name: words.slice(0, 9).join(' ') + (words.length > 9 ? '…' : ''),
      description: body, category: guessCategory(body, sectionCat ?? 'visual-design'), severity: guessSeverity(body),
    });
  }
  return out.slice(0, 300);
}
