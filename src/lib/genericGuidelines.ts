import type { AuditCategory, Guideline, Severity } from './types';

type G = [id: string, cat: AuditCategory, sev: Severity, name: string, description: string, expected: string, source: string];

// Generic, widely-recognised guidance. Paraphrased summaries — consult the referenced source for the normative text.
const RAW: G[] = [
  // Accessibility (WCAG 2.2)
  ['wcag-1.1.1', 'accessibility', 'high', 'Text alternatives for non-text content', 'Meaningful images, icons and controls need a text alternative; decorative images should be ignorable.', 'Icon-only controls have an accessible name; informative images have alt text (verify in code).', 'WCAG 2.2 SC 1.1.1 (A)'],
  ['wcag-1.3.1', 'accessibility', 'high', 'Info and relationships', 'Structure shown visually (headings, lists, tables, form groups) must also be available programmatically.', 'Visual headings, groups and labels map to semantic structure (verify in code).', 'WCAG 2.2 SC 1.3.1 (A)'],
  ['wcag-1.3.3', 'accessibility', 'medium', 'Sensory characteristics', 'Instructions should not rely only on shape, colour, size, position or sound.', 'Instructions reference visible labels, not only “the green button” or “on the right”.', 'WCAG 2.2 SC 1.3.3 (A)'],
  ['wcag-1.4.1', 'accessibility', 'high', 'Use of colour', 'Colour must not be the only visual means of conveying information, indicating an action or distinguishing an element.', 'Errors, links, states and chart series use an additional cue (icon, text, underline, pattern).', 'WCAG 2.2 SC 1.4.1 (A)'],
  ['wcag-1.4.3', 'colour-contrast', 'high', 'Text contrast (minimum)', 'Text needs a contrast ratio of at least 4.5:1 against its background (3:1 for large text: 24px+ regular or 18.66px+ bold).', 'All body text ≥ 4.5:1; large text ≥ 3:1.', 'WCAG 2.2 SC 1.4.3 (AA)'],
  ['wcag-1.4.4', 'typography', 'medium', 'Resize text', 'Text must remain readable and functional when zoomed to 200%.', 'Layouts reflow without clipping or overlapping text (verify in a browser).', 'WCAG 2.2 SC 1.4.4 (AA)'],
  ['wcag-1.4.10', 'responsive', 'medium', 'Reflow', 'Content should reflow to a 320 CSS px wide viewport without two-dimensional scrolling.', 'A mobile layout exists without horizontal scrolling for main content.', 'WCAG 2.2 SC 1.4.10 (AA)'],
  ['wcag-1.4.11', 'colour-contrast', 'high', 'Non-text contrast', 'Boundaries of interactive components, focus indicators and meaningful graphics need at least 3:1 contrast against adjacent colours.', 'Input borders, toggles, icons and chart lines ≥ 3:1.', 'WCAG 2.2 SC 1.4.11 (AA)'],
  ['wcag-1.4.12', 'typography', 'low', 'Text spacing', 'Content must tolerate increased line, paragraph, letter and word spacing without loss.', 'Containers allow text to grow; avoid fixed-height text boxes.', 'WCAG 2.2 SC 1.4.12 (AA)'],
  ['wcag-2.4.4', 'navigation', 'medium', 'Link purpose', 'The purpose of each link should be clear from its text or context.', 'Avoid repeated vague links such as “Click here” or “Read more” without context.', 'WCAG 2.2 SC 2.4.4 (A)'],
  ['wcag-2.4.6', 'navigation', 'medium', 'Headings and labels', 'Headings and labels describe topic or purpose.', 'Every section has a descriptive heading; every field a descriptive label.', 'WCAG 2.2 SC 2.4.6 (AA)'],
  ['wcag-2.4.7', 'accessibility', 'high', 'Focus visible', 'Keyboard focus must be visible on interactive elements.', 'Designs specify a clear focus state for every interactive component (verify in browser).', 'WCAG 2.2 SC 2.4.7 (AA)'],
  ['wcag-2.5.8', 'accessibility', 'medium', 'Target size (minimum)', 'Pointer targets should be at least 24×24 CSS px or have enough spacing.', 'Icon buttons and links have ≥ 24×24 px hit areas (44×44 recommended on touch).', 'WCAG 2.2 SC 2.5.8 (AA)'],
  ['wcag-3.3.1', 'forms-input', 'high', 'Error identification', 'Input errors are identified and described to the user in text.', 'Each invalid field shows a specific text message, not only a red border.', 'WCAG 2.2 SC 3.3.1 (A)'],
  ['wcag-3.3.2', 'forms-input', 'high', 'Labels or instructions', 'Inputs have visible labels or instructions.', 'Every field has a persistent visible label (placeholder alone is not a label).', 'WCAG 2.2 SC 3.3.2 (A)'],
  ['wcag-3.2.4', 'design-system', 'low', 'Consistent identification', 'Components with the same function are identified consistently.', 'The same action uses the same label and icon across screens.', 'WCAG 2.2 SC 3.2.4 (AA)'],
  // Nielsen Norman Group heuristics
  ['nng-1', 'usability', 'medium', 'Visibility of system status', 'Keep users informed about what is going on through timely, appropriate feedback.', 'Loading, progress, success and error states are designed and visible.', 'Nielsen Norman Group heuristic #1'],
  ['nng-2', 'usability', 'low', 'Match between system and the real world', 'Use words, phrases and concepts familiar to the user rather than internal jargon.', 'Labels use plain user language; icons follow conventions.', 'Nielsen Norman Group heuristic #2'],
  ['nng-3', 'usability', 'medium', 'User control and freedom', 'Provide clearly marked exits, undo and cancel.', 'Destructive or multi-step flows show Cancel/Back and allow undo where possible.', 'Nielsen Norman Group heuristic #3'],
  ['nng-4', 'design-system', 'medium', 'Consistency and standards', 'Follow platform and product conventions; the same thing should look and behave the same.', 'Buttons, inputs, spacing and terminology are consistent across screens.', 'Nielsen Norman Group heuristic #4'],
  ['nng-5', 'usability', 'medium', 'Error prevention', 'Prevent problems before they occur with constraints, defaults and confirmations.', 'Risky actions ask for confirmation; inputs constrain invalid values.', 'Nielsen Norman Group heuristic #5'],
  ['nng-6', 'usability', 'low', 'Recognition rather than recall', 'Minimise memory load by making options, actions and information visible.', 'Key options are visible; context is retained between steps.', 'Nielsen Norman Group heuristic #6'],
  ['nng-7', 'usability', 'low', 'Flexibility and efficiency of use', 'Offer accelerators for expert users without confusing novices.', 'Frequent actions are quick to reach; shortcuts or bulk actions where useful.', 'Nielsen Norman Group heuristic #7'],
  ['nng-8', 'visual-design', 'medium', 'Aesthetic and minimalist design', 'Interfaces should not contain irrelevant or rarely needed information that competes with relevant content.', 'Each screen has a clear primary purpose; secondary content is de-emphasised.', 'Nielsen Norman Group heuristic #8'],
  ['nng-9', 'forms-input', 'medium', 'Help users recognise, diagnose and recover from errors', 'Error messages use plain language, indicate the problem precisely and suggest a solution.', 'Messages explain what went wrong and how to fix it.', 'Nielsen Norman Group heuristic #9'],
  ['nng-10', 'usability', 'low', 'Help and documentation', 'Provide help that is easy to search and focused on the user’s task.', 'Contextual help or tooltips exist for complex inputs.', 'Nielsen Norman Group heuristic #10'],
  // Visual design / typography / layout
  ['vd-hierarchy', 'visual-design', 'medium', 'Clear visual hierarchy', 'Size, weight, colour and position should make the most important content and primary action stand out.', 'One clear primary action per view; headings visibly stronger than body text.', 'General UX principle'],
  ['vd-primary-action', 'visual-design', 'medium', 'Distinguish primary and secondary actions', 'Primary, secondary and destructive actions should be visually distinct and not compete.', 'A single primary button style per group; destructive actions visually distinct.', 'General UX principle'],
  ['ty-body-size', 'typography', 'medium', 'Readable body text size', 'Body text should be large enough to read comfortably (commonly ≥ 16px on web, ≥ 14px minimum for dense UI).', 'Body copy ≈16px; no essential text below 12px.', 'Typography best practice'],
  ['ty-line-length', 'typography', 'low', 'Comfortable line length', 'Long-form text is easiest to read at roughly 45–90 characters per line.', 'Paragraph containers constrain width.', 'Typography best practice'],
  ['ty-scale', 'typography', 'low', 'Consistent type scale', 'Use a limited, consistent set of font sizes and weights.', 'Typically ≤ 6 distinct text styles per screen.', 'Typography best practice'],
  ['ty-line-height', 'typography', 'low', 'Adequate line height', 'Body text line height of about 1.4–1.6 improves readability.', 'Paragraph text is not cramped.', 'Typography best practice'],
  ['ls-alignment', 'layout-spacing', 'low', 'Consistent alignment', 'Elements should align to a consistent grid or set of edges.', 'Left edges and baselines line up; no near-miss alignments.', 'Layout best practice'],
  ['ls-spacing-scale', 'layout-spacing', 'low', 'Consistent spacing scale', 'Spacing should follow a consistent scale and group related items (proximity).', 'Related items closer together than unrelated ones; spacing values repeat.', 'Layout best practice'],
  ['ls-density', 'layout-spacing', 'low', 'Appropriate density and white space', 'Avoid cramped layouts and excessive empty space; give content room to breathe.', 'Balanced density for the task.', 'Layout best practice'],
  ['nav-location', 'navigation', 'medium', 'Show where the user is', 'Navigation should indicate the current location and how to move elsewhere.', 'Active nav item highlighted; page title matches nav label; breadcrumbs for deep structures.', 'Information architecture best practice'],
  ['nav-labels', 'navigation', 'low', 'Clear, predictable navigation labels', 'Navigation labels should be short, distinct and predictive of content.', 'No ambiguous or overlapping menu labels.', 'Information architecture best practice'],
  ['ia-grouping', 'navigation', 'low', 'Logical information grouping', 'Related information and controls should be grouped and ordered by importance and task flow.', 'Content follows the user’s task order.', 'Information architecture best practice'],
  ['form-required', 'forms-input', 'medium', 'Indicate required and optional fields', 'Make it clear which fields are required and which optional.', 'Required/optional is marked consistently with text, not colour alone.', 'Form usability best practice'],
  ['form-grouping', 'forms-input', 'low', 'Logical form structure', 'Group related fields, use a single column where possible, and order fields logically.', 'Single-column forms with related fields grouped under headings.', 'Form usability best practice'],
  ['form-input-size', 'forms-input', 'low', 'Input width matches expected content', 'Field widths should hint at the expected length of input.', 'Postcode fields shorter than address fields, etc.', 'Form usability best practice'],
  ['rd-touch', 'responsive', 'medium', 'Touch-friendly targets on small screens', 'On touch devices, targets should be about 44×44 px with adequate spacing.', 'Mobile designs use large, well-spaced tap targets.', 'Apple HIG / Material guidance'],
  ['rd-priority', 'responsive', 'low', 'Content priority across breakpoints', 'Important content and actions remain visible and reachable on small screens.', 'Primary content appears first on mobile layouts.', 'Responsive design best practice'],
];

export const GENERIC_GUIDELINES: Guideline[] = RAW.map(([id, category, severity, name, description, expected, reference]) => ({
  id: `gen:${id}`, collectionId: 'generic', name, description, category, source: 'generic', severity,
  rationale: description, expected, enabled: true, reference, updatedAt: 0,
}));
