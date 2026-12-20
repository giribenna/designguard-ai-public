# DesignGuard — Standalone

An offline design audit and design comparison app that runs entirely in your browser.
**No AI, no server, no account, no internet needed after the first visit.** Your designs never leave your device.

- **Design Audit**: *"Is my design following the required guidelines?"* Upload PNG/JPG/SVG/PDF screens and get measured checks plus a guided checklist of WCAG 2.2, Nielsen Norman heuristics, UX best practices and your organisation's own rules.
- **Design Comparison Studio**: *"What changed between my designs?"* Upload before/after screens. Changed areas are detected automatically, you review them side by side or with a slider, overlay or difference view, and you classify each change.
- **Usability Check**: *"Will people find their way through this design?"* Automatic usability-risk checks (no AI), a Nielsen heuristic walkthrough per screen with issues pinned on the screen, a task-flow check and a 5-second test, with a usability risk score per screen.

---

## Use it

Open the published link (see *Publish on GitHub Pages* below). It looks like `https://YOUR-USERNAME.github.io/REPO-NAME/`.

**Install it as an app (recommended):** in Chrome or Edge, click the **install icon** at the right of the address bar, or go to menu → *Cast, save and share* → *Install page as app*. DesignGuard then gets its own icon and window, and works with no internet connection.

Your work is saved in that browser on that computer. To share results, download a PDF report.

---

## What it does

| Feature | How it works |
|---|---|
| Upload designs | PNG, JPG, SVG and PDF (PDF pages are split into screens; SVGs are rendered to images locally). Stored only in your browser. |
| Measured checks | Image resolution, viewport size, and dominant colours compared with your organisation's palette (any hex colours written in your colour rules). |
| Guideline checklist | Every guideline in scope is listed. Mark each one **Pass**, **Issue found** or **Not applicable**. Issues open a form to log a finding with severity and a recommendation. |
| Automatic text contrast scan | Every audit finds the lines of text on each screen, measures text and background colours and flags every line below WCAG 2.2 AA (4.5:1, or 3:1 for large text). Text over photos is measured against the worst part of the background too. Small text (under 12px) is flagged. Guidelines with measured issues are marked "Issue found" in the checklist automatically. Use **Re-run checks** on older audits. |
| Automated layout estimates | Rule-based (no AI) checks on the text lines and shapes detected in each screen: button and icon targets under 24 × 24px (and under 44px on mobile), elements 2–6px off a shared left edge, uneven or off-grid vertical spacing, more than 7 text sizes, and near-identical surface colours. Shown as **Automated estimate** findings; they are suggestions and don't change the checklist. |
| Contrast inspector | Click the text colour, then the background, and get the exact WCAG contrast ratio. Failing results can be added as findings. |
| Guideline library | 43 built-in generic guidelines, plus your own collections: add rules by hand, paste text, or import several files at once (PDF, DOCX, TXT, Markdown, JSON, CSV). Each imported file or pasted text gets a name (e.g. "WSA DS – Buttons") that findings cite. Each rule shows whether it can be measured automatically or is a checklist item. |
| Usability Check | Upload screens in task order. **Automatic (no AI):** tap target size and spacing (WCAG 2.5.8, 44px on touch), small text and long lines (over ~80 characters), competing primary buttons, clutter (element density), alignment and spacing consistency, and small red/amber/green marks that may carry meaning by colour alone (WCAG 1.4.1). **Organisation rules** that state a value are measured too: minimum target or text size, "one primary button per view", a type scale, maximum line length, a spacing grid and brand hex colours; other rules become checklist items. **Guided:** rate each screen 0–4 on Nielsen's 10 heuristics, pin issues by clicking or dragging on the screen, mark each task-flow step clear / unsure / confusing / blocked, and run a timed 5-second test with a colleague. Each screen gets a usability risk score (100 minus points for open issues and poor ratings; it summarises risks found, not real user success), a markers or heat overlay, and a PDF report with a close-up per issue. |
| Comparison | Pixel-by-pixel difference, with changed areas boxed. Rule-based element detection then describes what changed: elements that moved (and what pushed them), changed colour, size or text size, or were added or removed. Contrast and target-size changes are labelled as possible improvements or regressions using WCAG thresholds. Every change shows **before** and **now** thumbnails of the area and the measured before/after values (colours, contrast, size, how much content), in the app and in the PDF. Nearby changed pixels are merged into one change, and tiny specks are summarised instead of listed. Views: side by side (synced scroll and zoom), slider, overlay, difference. Classify each change as Improvement / Potential regression / Neutral / Requires review, add notes, comments and pinned annotations. |
| Callouts view | A "what changed" board: the screen in the middle with numbered, colour-coded boxes, and a card for each change on the left and right (title, before, after, explanation) joined by leader lines. Draw extra boxes by hand (for example, something that should have changed but didn't). Classifications: Improvement, Neutral, Requires review, Needs decision, Potential regression, Missed. The same board is included in the PDF report as a landscape page, with numbers matching the written explanations. |
| Screens view | Numbered boxes on each audited screen, with the same numbers as the findings list and the PDF. **Maximise** opens the screen full-window: zoom with the + / − buttons, keys (+, −, 0 = fit, 1 = actual size), Ctrl/⌘ + scroll or pinch; drag or scroll to move around; double-click to zoom in. Boxes stay clickable and show their finding at the bottom. Esc closes. |
| Reports | Separate PDF reports for audits and comparisons, downloaded to your computer. In the audit report every finding with a marked area has its own close-up of that area (outlined and numbered) plus a mini map of where it sits on the screen; the full annotated screen stays in the Screens section. On devices that support it, **Share…** opens the system share menu (mail, Teams, etc.). |
| History, projects, dashboard | Everything is searchable and organised by project. |

## What it does *not* do

- It does not automatically detect judgement-based problems such as weak visual hierarchy or unclear wording. Those are covered by the checklist, which you review yourself.
- It does not test live websites, keyboard behaviour or screen readers. These can't be verified from images.
- Data is not synced between browsers or computers.

---

## Like it?

DesignGuard is free and made for fun. If it saved you some time, you can [buy me a coffee ☕](https://giribenna.github.io/designguard-ai-public/#/dashboard) from the link at the bottom of the app's sidebar (UPI: `giribenna1@axl`).

## Publish on GitHub Pages (one time)

1. Push this project to a GitHub repository.
2. On GitHub, open the repository → **Settings** → **Pages**.
3. Under **Build and deployment → Source**, choose **GitHub Actions**.
4. Open the **Actions** tab. The *Deploy to GitHub Pages* workflow builds and publishes the app. If it ran before you changed the setting, click it → **Re-run all jobs**.
5. When it shows a green tick, your app is live at `https://YOUR-USERNAME.github.io/REPO-NAME/`.

From then on, every push to `main` republishes the app automatically.

> **Private repositories:** GitHub Pages on a private repository needs a paid GitHub plan. On a free plan, make the repository **public**. Only the app code becomes visible; your designs and data never leave your browser.

---

## Run or change it on your computer (optional)

Requires [Node.js](https://nodejs.org) 20 or newer.

```powershell
npm install
```

```powershell
npm run dev
```

Open http://localhost:5173. To produce the publishable files in `dist/`:

```powershell
npm run build
```

```powershell
npm run preview
```

To run the unit tests for the automated checks:

```powershell
npm test
```

`dist/` is a plain static website and can be hosted anywhere, or opened from any web server.

## How it's built

- React 19 + TypeScript + Tailwind CSS v4, built with Vite. Relative paths (`base: './'`) and hash-based routing, so it runs from any sub-folder, including GitHub Pages.
- **Storage:** IndexedDB in the browser (`src/lib/db.ts`, `src/lib/store.ts`).
- **Offline:** a service worker is generated at build time with the exact list of built files (`sw-template.js` + the plugin in `vite.config.ts`). The whole app is cached on the first visit.
- **Analysis:** WCAG contrast and CIE ΔE colour matching (`src/lib/color.ts`), pixel difference with connected change regions (`src/lib/pixels.ts`), rule-based element detection (`src/lib/heuristics.ts`, `src/lib/heuristicFindings.ts`, tested in `tests/`), audit and comparison pipelines (`src/lib/auditEngine.ts`, `src/lib/compareEngine.ts`).
- **Files:** pdf.js (PDF pages and text), mammoth (DOCX), jsPDF (reports).
- **Icons:** `npm run icons` regenerates the PNG app icons from code (`scripts/make-icons.mjs`).

## Known limitations

- Pixel-sampled contrast can be affected by anti-aliasing, gradients or images behind text. Confirm with your design tokens.
- The automatic text scan finds text by its shape, not by reading it. Very small or blurry exports, decorative lettering and text inside photos can be missed or mistaken; export screens at 1x or higher for the best results.
- Automated estimates assume the export scale (1x, 2x, 3x) you choose for each screen. They can't tell whether an element is interactive or read the words in text.
- Pixel comparison works best when both screens have the same size. Mark pairs whose viewport intentionally differs.
- Guideline document import picks out rule-like lines (bullets, "must/should" statements). Use the review step to correct it. Scanned PDFs contain no text to import.
- Clearing the browser's site data deletes your work. Settings → *Protect my data* asks the browser to keep it.
- The main JavaScript bundle is large (~1.3 MB, mostly pdf.js and jsPDF). It is cached after the first visit.
