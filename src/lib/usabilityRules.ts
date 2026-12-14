import type { Rating, UsabilityCheckId } from './types';

/** Built-in automatic usability checks. Each one cites the generic source it is based on. */
export const USABILITY_CHECKS: { id: UsabilityCheckId; name: string; what: string; citation: string }[] = [
  { id: 'targets', name: 'Tap target size and spacing', what: 'Button-like elements at least 24 × 24px (44px on touch screens) and not crammed together.', citation: 'WCAG 2.2 SC 2.5.8; Apple HIG 44pt / Material 48dp' },
  { id: 'text', name: 'Text size and line length', what: 'No text under 12px; paragraphs no wider than about 80 characters per line.', citation: 'WCAG 2.2 SC 1.4.8 (line width); typography best practice' },
  { id: 'hierarchy', name: 'Primary action hierarchy', what: 'One clear primary button per view; several equally strong filled buttons compete.', citation: 'Nielsen Norman Group heuristic #8; Material & HIG button guidance' },
  { id: 'clutter', name: 'Clutter and white space', what: 'Element density and the share of empty space, compared with typical screens.', citation: 'Nielsen Norman Group heuristic #8 (aesthetic and minimalist design)' },
  { id: 'alignment', name: 'Alignment and spacing consistency', what: 'Near-miss left edges (2–6px off) and similar-but-different gaps.', citation: 'Gestalt principles of proximity and alignment' },
  { id: 'colour-only', name: 'Colour-only meaning', what: 'Small red, amber or green marks (status dots, badges) that may carry meaning by colour alone.', citation: 'WCAG 2.2 SC 1.4.1 Use of colour' },
];
export const checkMeta = (id: string) => USABILITY_CHECKS.find((c) => c.id === id);

/** Nielsen's 10 usability heuristics, with prompts for the walkthrough. */
export const HEURISTICS: { id: string; n: number; name: string; prompt: string; lookFor: string[] }[] = [
  { id: 'nng-1', n: 1, name: 'Visibility of system status', prompt: 'Does the screen keep people informed about what is going on?', lookFor: ['Loading, progress and saving states', 'Current step or location shown', 'Clear success confirmation'] },
  { id: 'nng-2', n: 2, name: 'Match between system and the real world', prompt: 'Does it use the users’ language and familiar concepts?', lookFor: ['No internal jargon or codes', 'Icons follow conventions', 'Information in a natural order'] },
  { id: 'nng-3', n: 3, name: 'User control and freedom', prompt: 'Can people undo, go back or leave easily?', lookFor: ['Cancel / Back / Close visible', 'Undo for destructive actions', 'No dead ends'] },
  { id: 'nng-4', n: 4, name: 'Consistency and standards', prompt: 'Do the same things look and behave the same?', lookFor: ['Same labels for the same actions', 'Components match the design system', 'Platform conventions followed'] },
  { id: 'nng-5', n: 5, name: 'Error prevention', prompt: 'Does the design prevent mistakes before they happen?', lookFor: ['Confirmation for risky actions', 'Constrained inputs and sensible defaults', 'Disabled states explained'] },
  { id: 'nng-6', n: 6, name: 'Recognition rather than recall', prompt: 'Are options and information visible when needed?', lookFor: ['Labels on icons', 'Context kept between steps', 'Recent or suggested items'] },
  { id: 'nng-7', n: 7, name: 'Flexibility and efficiency of use', prompt: 'Can frequent users go faster without confusing new users?', lookFor: ['Shortcuts or bulk actions', 'Saved preferences', 'Smart defaults'] },
  { id: 'nng-8', n: 8, name: 'Aesthetic and minimalist design', prompt: 'Is every element needed, and does the main content stand out?', lookFor: ['One clear primary action', 'Secondary content de-emphasised', 'No decorative clutter'] },
  { id: 'nng-9', n: 9, name: 'Help users recognise, diagnose and recover from errors', prompt: 'Do error messages say what went wrong and how to fix it?', lookFor: ['Plain-language messages', 'Shown next to the problem', 'A way forward offered'] },
  { id: 'nng-10', n: 10, name: 'Help and documentation', prompt: 'Is help available where people need it?', lookFor: ['Contextual hints or tooltips', 'Link to help for complex tasks', 'Searchable, task-focused help'] },
];
export const HEURISTIC_CITATION = 'Nielsen Norman Group, 10 Usability Heuristics';

/** Generic usability pattern checklist (reviewed once per check, can be pinned to any screen). */
export const PATTERNS: { id: string; group: string; name: string; description: string; citation: string }[] = [
  { id: 'pat-form-labels', group: 'Forms', name: 'Fields have visible, persistent labels', description: 'Placeholders are not used as the only label; required and optional fields are marked with text.', citation: 'WCAG 2.2 SC 3.3.2; NN/g form design' },
  { id: 'pat-form-errors', group: 'Forms', name: 'Errors appear next to the field and explain the fix', description: 'Inline validation names the problem and how to solve it, not only a red border.', citation: 'WCAG 2.2 SC 3.3.1 & 3.3.3; NN/g heuristic #9' },
  { id: 'pat-nav-location', group: 'Navigation', name: 'Current location is clear', description: 'The active navigation item, page title or breadcrumb shows where the user is.', citation: 'NN/g heuristic #1; information architecture practice' },
  { id: 'pat-nav-exit', group: 'Navigation', name: 'There is always a way back or out', description: 'Back, Cancel or Close are visible on every step and dialog.', citation: 'NN/g heuristic #3' },
  { id: 'pat-feedback', group: 'Feedback', name: 'Actions give visible feedback', description: 'Loading, saving, success and failure states are designed for each key action.', citation: 'NN/g heuristic #1' },
  { id: 'pat-empty', group: 'Empty states', name: 'Empty states explain and offer a next step', description: 'When there is no data yet, the screen says why and offers the action to start.', citation: 'NN/g, Designing empty states' },
  { id: 'pat-destructive', group: 'Errors', name: 'Destructive actions are confirmed or undoable', description: 'Delete, discard and irreversible actions ask for confirmation or offer undo.', citation: 'NN/g heuristics #3 and #5' },
  { id: 'pat-error-pages', group: 'Errors', name: 'Error messages use plain language', description: 'No codes or blame; say what happened and what to do next.', citation: 'NN/g heuristic #9' },
];

export const RATING_LABEL: Record<Rating, string> = { 0: '0 · No problem', 1: '1 · Cosmetic', 2: '2 · Minor', 3: '3 · Major', 4: '4 · Catastrophe' };
export const RATING_SHORT: Record<Rating, string> = { 0: 'No problem', 1: 'Cosmetic', 2: 'Minor', 3: 'Major', 4: 'Catastrophe' };
