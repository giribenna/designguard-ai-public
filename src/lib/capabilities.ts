export const CAPABILITIES: [feature: string, note: string][] = [
  ['Upload PNG, JPG, SVG and PDF designs', 'Files are processed and stored on this device only.'],
  ['Projects, audits, comparisons and reports', 'Saved in this browser (IndexedDB). Nothing is uploaded anywhere.'],
  ['Guideline library (generic and organisation)', 'Including importing PDF, DOCX and text guideline documents.'],
  ['Measured checks (resolution, viewport, brand palette)', 'Calculated from image pixels.'],
  ['Guideline review checklist', 'Mark each guideline as Pass, Issue found or Not applicable, and log issues as findings.'],
  ['Contrast inspector (WCAG contrast ratio)', 'Sample colours from your screens and measure the ratio.'],
  ['Pixel-difference comparison, slider, overlay, side-by-side', 'Changed areas are detected automatically; you classify each one.'],
  ['PDF report generation, download and sharing', 'Generated in your browser; share through your device’s share menu where supported.'],
];
