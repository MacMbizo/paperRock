# Accessibility audit (WCAG 2.2): `src/`

Date: 2026-11-30. Tool: `/a11y-audit` command from the paperRock library (`a11y_scanner.py`, `contrast_checker.py` from `claude-skills/engineering-team/a11y-audit`, reviewed before running: stdlib only, read-only, no network).

## Summary

| | Before | After fixes |
|---|---|---|
| Raw scanner findings | 208 (56 critical, 113 serious, 39 moderate) | 196 |
| Left after removing false positives | 36 | 24 (0 real critical) |

**Result: pass for the confirmed critical issues.** The remaining 24 are serious/moderate items that need a human decision (see "Manual review").

### Why most raw findings were dropped
- **Page-level checks per file** (`landmark-no-main`, `landmark-no-nav`, `landmark-no-skip-link`, `heading-missing-h1`, ~120 findings): the scanner treats every React component (and even `index.css`, `icons.tsx`) as a whole page. Not applicable to components.
- **Implicitly labelled controls**: `<label>Name <input/></label>` is a valid accessible name (WCAG 1.3.1 / 4.1.2), but the scanner only accepts `id`/`aria-label`.
- **Contrast**: the checker found no literal colour pairs because the app uses CSS variables. Contrast was verified by hand in the 2026-11-10 design review (tokens `--on-accent`, `--fg-dim`, `--danger`, `--warn`, all >= 4.5:1).

## Fixed

| File | Issue (WCAG) | Fix |
|---|---|---|
| `components/AiSettings.tsx` | Provider, Service, Base URL, Ollama URL, Model, API key: sibling `<label>` not tied to its control (1.3.1, 4.1.2) | `htmlFor` + `id` on each pair |
| `components/SemanticSettings.tsx` | Embedding provider / model labels not tied (1.3.1, 4.1.2) | `htmlFor` + `id` |
| `components/AiPanel.tsx` | Model picker `<select>` had no name (4.1.2) | `aria-label="Model"` |
| `components/Collection.tsx` | Name cell opened the note on click only, unreachable by keyboard (2.1.1) | Title is now a `<button>` inside the cell |
| `components/Collection.tsx` | Sortable column headers were click-only (2.1.1) | `<button>` in each `<th>`, plus `aria-sort` |
| `components/Collection.tsx` | Inline cell select / checkbox / text inputs unnamed (4.1.2) | `aria-label` = field name |
| `components/Collection.tsx` | Table without a name | `aria-label="Collection notes"` |
| `components/MemoryPanel.tsx` | Headings jumped h1 -> h3 (1.3.1) | Section headings are now `h2` (same styling) |

Checks after fixing: `npx tsc -b` clean, `npm test` 156/156 passed, `npx oxlint` no new warnings.

## Manual review (not changed)

- **`form-missing-fieldset`** (13): groups of checkboxes in ActivityView, AiPanel, Appearance, BatchOrganise, BriefingPreview, ClaudeSetup, GrowthView, IdeHubSettings, MemorySettings, Sidebar, SkillsView, SyncPanel. Many are single checkboxes or list-selection ticks where a fieldset adds nothing; wrap only real option groups (e.g. Appearance accent choice) in `<fieldset><legend>`.
- **`aria-live-missing`** (8): `role="status"`/`role="alert"` already imply polite/assertive live regions; adding `aria-live` is optional belt-and-braces for older screen readers.
- **Outline removal**: inline cells use `outline-none`; verify a visible focus indicator exists (2.4.7 / 2.4.11) during the next design pass.
- Not covered by static scanning: screen-reader walkthrough, 200% zoom / reflow, target size (2.5.8, ties into the planned 44px pass).

## WCAG criteria touched
1.3.1 Info and Relationships, 2.1.1 Keyboard, 2.4.6 Headings and Labels, 4.1.2 Name, Role, Value. Contrast (1.4.3) checked manually earlier.
