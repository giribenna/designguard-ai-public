import type { Rating, Severity, UsabilityReview } from './types';

/**
 * Usability risk score per screen (0–100, higher = fewer risks found). It is a summary of the risks this check
 * found and the reviewer's ratings, not a measure of whether real people succeed with the design.
 */
export const ISSUE_POINTS: Record<Severity, number> = { critical: 15, high: 10, medium: 6, low: 3, info: 1 };
export const RATING_POINTS: Record<Rating, number> = { 0: 0, 1: 2, 2: 5, 3: 10, 4: 18 };
export const AUTO_CAP = 40, REVIEW_CAP = 60;

export interface ScreenScore { score: number; auto: number; review: number; rated: number; openIssues: number; band: Band }
export type Band = 'low' | 'some' | 'notable' | 'high';
export const BAND: Record<Band, { label: string; cls: string; rgb: [number, number, number] }> = {
  low: { label: 'Low risk', cls: 'text-green-700 dark:text-green-400', rgb: [21, 128, 61] },
  some: { label: 'Some risks', cls: 'text-lime-700 dark:text-lime-400', rgb: [77, 124, 15] },
  notable: { label: 'Notable risks', cls: 'text-amber-700 dark:text-amber-400', rgb: [180, 83, 9] },
  high: { label: 'High risk', cls: 'text-red-700 dark:text-red-400', rgb: [185, 28, 28] },
};
export const bandFor = (score: number): Band => (score >= 85 ? 'low' : score >= 70 ? 'some' : score >= 50 ? 'notable' : 'high');

export function screenScore(r: Pick<UsabilityReview, 'issues' | 'ratings'>, fileId: string): ScreenScore {
  const open = r.issues.filter((i) => i.screenFileId === fileId && i.status === 'open');
  const auto = Math.min(AUTO_CAP, open.filter((i) => i.origin === 'automatic').reduce((a, i) => a + ISSUE_POINTS[i.severity], 0));
  const ratings = r.ratings.filter((x) => x.screenFileId === fileId && x.rating !== null);
  // A reviewer issue pinned under a rated heuristic is already counted by the rating.
  const ratedIds = new Set(ratings.filter((x) => (x.rating ?? 0) > 0).map((x) => x.heuristicId));
  const pinned = open.filter((i) => i.origin === 'reviewer' && !ratedIds.has(i.ruleId)).reduce((a, i) => a + ISSUE_POINTS[i.severity], 0);
  const review = Math.min(REVIEW_CAP, ratings.reduce((a, x) => a + RATING_POINTS[x.rating as Rating], 0) + pinned);
  const score = Math.max(0, Math.round(100 - auto - review));
  return { score, auto, review, rated: ratings.length, openIssues: open.length, band: bandFor(score) };
}

export function overallScore(r: Pick<UsabilityReview, 'issues' | 'ratings' | 'screens'>): number | null {
  if (!r.screens.length) return null;
  return Math.round(r.screens.reduce((a, s) => a + screenScore(r, s.fileId).score, 0) / r.screens.length);
}
