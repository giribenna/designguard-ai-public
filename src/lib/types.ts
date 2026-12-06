export type Severity = 'critical' | 'high' | 'medium' | 'low' | 'info';
export const SEVERITIES: Severity[] = ['critical', 'high', 'medium', 'low', 'info'];

export const AUDIT_CATEGORIES = [
  { id: 'accessibility', label: 'Accessibility' },
  { id: 'usability', label: 'Usability' },
  { id: 'visual-design', label: 'Visual Design' },
  { id: 'typography', label: 'Typography' },
  { id: 'colour-contrast', label: 'Colour and Contrast' },
  { id: 'layout-spacing', label: 'Layout and Spacing' },
  { id: 'navigation', label: 'Navigation' },
  { id: 'forms-input', label: 'Forms and Input' },
  { id: 'design-system', label: 'Design System Consistency' },
  { id: 'responsive', label: 'Responsive Design' },
] as const;
export type AuditCategory = (typeof AUDIT_CATEGORIES)[number]['id'];

export const COMPARE_CATEGORIES = [
  { id: 'layout', label: 'Layout' },
  { id: 'typography', label: 'Typography' },
  { id: 'colour', label: 'Colour' },
  { id: 'spacing', label: 'Spacing' },
  { id: 'components', label: 'Components' },
  { id: 'content', label: 'Content' },
  { id: 'accessibility-visual', label: 'Accessibility-related visual observations' },
  { id: 'visual-hierarchy', label: 'Visual hierarchy' },
  { id: 'consistency', label: 'Consistency' },
  { id: 'navigation', label: 'Navigation' },
] as const;
export type CompareCategory = (typeof COMPARE_CATEGORIES)[number]['id'];

export type Classification = 'improvement' | 'neutral' | 'requires-review' | 'needs-decision' | 'potential-regression' | 'missed';
export type Region = { x: number; y: number; w: number; h: number };

export interface Project { id: string; name: string; description: string; createdAt: number; updatedAt: number }

export interface StoredFile {
  id: string; name: string; mime: string; size: number; width: number; height: number;
  blob: Blob; createdAt: number; origin: 'upload' | 'pdf-page' | 'url-capture'; sourceName?: string;
  /** Rendered pixels per CSS pixel, for designs imported from SVG. */
  svgScale?: number;
}

export interface Screen { fileId: string; name: string; width: number; height: number; scale: 1 | 2 | 3 }

export interface Guideline {
  id: string; collectionId: string; name: string; description: string; category: AuditCategory;
  source: 'generic' | 'organisation'; severity: Severity; rationale: string; expected: string;
  enabled: boolean; reference?: string; origin?: string; updatedAt: number;
}

export interface GuidelineCollection {
  id: string; name: string; description: string; brand: string; createdAt: number; updatedAt: number;
  documents: { name: string; importedAt: number; ruleCount: number }[];
}

export type GuidelineMode = 'generic' | 'organisation' | 'both';
/** 'estimated' = rule-based estimate from detected elements (no AI); 'measured' = computed directly from pixels. */
export type Verification = 'measured' | 'estimated' | 'automated' | 'needs-manual-review';

export interface Comment { id: string; text: string; at: number; author: string }

export interface Finding {
  id: string; title: string; description: string; category: AuditCategory; severity: Severity;
  source: 'generic' | 'organisation' | 'none'; guidelineId: string; guidelineName: string;
  screenFileId: string; region: Region | null; evidence: string; whyItMatters: string;
  recommendation: string; expectedOutcome: string; exampleBefore: string; exampleAfter: string;
  confidence: 'low' | 'medium' | 'high'; verification: Verification; origin: 'deterministic' | 'axe' | 'manual';
  status: 'open' | 'resolved' | 'accepted'; comments: Comment[];
  measurement?: { fg: string; bg: string; ratio: number; required: number; estFontPx?: number };
}

export interface CheckResult { id: string; name: string; screenFileId?: string; passed: boolean; detail: string; kind: 'deterministic' | 'axe' }

export type AIStatus = 'not-run' | 'pending-online' | 'running' | 'done' | 'failed' | 'skipped';

export interface Audit {
  id: string; name: string; projectId: string; description: string; productCategory: string;
  screens: Screen[]; mode: GuidelineMode; collectionIds: string[]; categories: AuditCategory[]; url: string;
  step: number; status: 'draft' | 'running' | 'completed' | 'partial' | 'failed';
  aiStatus: AIStatus; aiError?: string; aiSummary?: string; aiModel?: string; aiRanAt?: number;
  checks: CheckResult[]; coverage: { guidelineId: string; status: string }[]; findings: Finding[];
  guidelineSnapshot: { id: string; name: string; source: 'generic' | 'organisation'; collection: string }[];
  axe?: { url: string; version: string; violations: number; incomplete: number; passes: number };
  createdAt: number; updatedAt: number; completedAt?: number;
}

export interface Pair {
  id: string; beforeFileId: string; afterFileId: string; viewportDiffers: boolean; note: string;
  diff?: { percent: number; regions: Region[]; comparable: boolean; sizeNote: string };
}

export interface CompareFinding {
  id: string; title: string; pairId: string; category: CompareCategory; classification: Classification;
  location: string; regionBefore: Region | null; regionAfter: Region | null; beforeState: string; afterState: string;
  observation: string; implication: string; considerations: string; confidence: 'low' | 'medium' | 'high';
  /** pixel-diff = changed area; heuristic = rule-based element change detection (no AI); manual = added by a reviewer. */
  origin: 'pixel-diff' | 'heuristic' | 'manual'; reviewStatus: 'open' | 'intentional' | 'flagged' | 'accepted'; note: string; comments: Comment[];
}

export const originLabel: Record<CompareFinding['origin'], string> = { 'pixel-diff': 'Pixel difference (measured)', heuristic: 'Automated estimate (rule-based, no AI)', manual: 'Marked by reviewer' };

export interface Annotation { id: string; pairId: string; side: 'before' | 'after'; x: number; y: number; text: string; at: number }

export interface Comparison {
  id: string; name: string; projectId: string; description: string; screenLabel: string;
  before: Screen[]; after: Screen[]; pairs: Pair[]; step: number;
  status: 'draft' | 'running' | 'completed' | 'partial' | 'failed';
  aiStatus: AIStatus; aiError?: string; aiSummary?: string; aiModel?: string; unchanged: string[];
  findings: CompareFinding[]; annotations: Annotation[]; createdAt: number; updatedAt: number; completedAt?: number;
}

export interface Report {
  id: string; kind: 'audit' | 'comparison'; sourceId: string; title: string; createdAt: number; updatedAt: number;
  blob: Blob; size: number; emails: { to: string[]; at: number; messageId: string }[];
}

export interface Notification { id: string; title: string; body: string; at: number; read: boolean; link?: string; kind: 'success' | 'error' | 'info' }

export interface Settings {
  displayName: string; theme: 'light' | 'dark' | 'system'; onboarded: boolean; lastWorkspace: 'audit' | 'compare' | null;
  aiConsent: 'ask' | 'always'; defaultMode: GuidelineMode; reportOrg: string; disabledGeneric: string[];
}

export type EntityName = 'projects' | 'collections' | 'guidelines' | 'audits' | 'comparisons' | 'reports' | 'files';
