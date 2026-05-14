# Changelog

## 0.4.0

- Added local Ollama orchestration through the OpenAI-compatible chat completions endpoint.
- Added `Thenos: Check Ollama Connection` and `Thenos: Generate Local AI Plan`.
- Added context graph intelligence for imports, exports, routes, hooks, styles, animation surfaces, parent files, child files, and coupling.
- Added production optimization intelligence for Lighthouse readiness, smoothness, GPU safety, hydration discipline, bundle discipline, SEO, accessibility, and memory pressure.
- Added deterministic optimization heuristics for GSAP, Lenis, Motion, Three.js, Next.js, React, Redux async logic, and heavy browser-route dependencies.
- Added visual regression, runtime route scanning, rendering analysis, rerender analysis, motion analysis, bundle impact, and self-test engine foundations.
- Updated Marketplace metadata and packaging exclusions for the expanded local-first architecture.

## 0.3.5

- Updated Thenos editor/action icon to render as pure white.
- Resized Thenos SVG viewport and drawing bounds so toolbar and gutter icons match VS Code icon sizing more closely.

## 0.3.4

- Replaced scattered editor-title text commands with one Thenos icon action menu.
- CodeLens now shows one compact Thenos action per issue instead of multiple inline action labels.
- Added `Thenos` action menu with Fix, Preview Refactor, Input Refactor, File Report, and Rollback actions.

## 0.3.3

- Added fallback condition extraction so high-complexity findings produce a real code update more often.
- `Fix with Thenos` can now convert inline conditions into named booleans when deeper extraction is unsafe.
- Improved deterministic fallback behavior for active-line and file-level refactor commands.

## 0.3.2

- Fixed high-complexity refactors that only have one safe extractable branch.
- Added file-level fallback search for deterministic complexity extraction.
- Added output-channel logging for Fix with Thenos, Safe Refactor, and Input Refactor command paths.
- Added editor title buttons for Fix with Thenos, Safe Refactor, and Input Refactor.
- Added alternate shortcuts `Ctrl+Shift+Alt+T` and `Ctrl+Shift+Alt+I` for systems where `Ctrl+Alt` is intercepted.
- Improved no-plan messages so commands explain what happened and offer the next working action.

## 0.3.1

- Fixed `Preview deterministic refactor` so it uses the active issue line before falling back to file-level refactors.
- Fixed hover command links so `Fix with Thenos` and preview actions pass the exact issue line.
- Replaced generic optimized DSA hover examples with actual deterministic refactor previews from the current file.
- Changed `Thenos: Generate Engineering Report` to produce one complete whole-project report with scores, engine metrics, top files, queue, and all findings.

## 0.3.0

- Added Thenos Autonomous Scan with prioritized optimization queue.
- Added issue priority scoring for engineering risk, performance impact, bundle impact, scalability risk, confidence, and execution order.
- Added Engineering Restore Points before Thenos edits.
- Added rollback command for the latest optimization.
- Added input-driven refactor command with diff preview.
- Added optimization modes: Safe, Engineering, Aggressive, and Compiler.
- Added comment-driven directives such as `// thenos-optimize`, `// thenos-reduce-bundle`, `// thenos-improve-complexity`, and `// thenos-fix-rerenders`.
- Added autonomous optimization plan report.

## 0.2.2

- Made `Fix with Thenos` the primary action in hover and quick-fix flows.
- Added conservative high-complexity autofix that extracts safe top-level decision branches into small local helpers.
- Kept high-complexity fixes behavior-preserving by skipping branches with return, throw, break, or continue.

## 0.2.1

- Added `Fix with Thenos` quick fix action.
- Added `Ctrl+Alt+T` / `Cmd+Alt+T` shortcut for automatic deterministic fixes on the active line.
- Added simple DSA optimization previews in hovers for complexity findings.
- Added automatic nested traversal optimization from `filter(...some(...))` patterns to `Set` lookup code where the AST shape is safe.

## 0.2.0

- Added real-time open-file intelligence with diagnostics, gutter markers, inline decorations, hovers, code lenses, and status-bar file health.
- Added file health grades for performance, scalability, maintainability, complexity, and bundle impact.
- Added memory, render, style, import, and DSA heuristics for allocation-heavy loops, nested traversal, giant React components, expensive JSX trees, namespace imports, and duplicate imports.
- Added contextual quick fixes and deterministic refactor previews for import cleanup and accessibility-safe image fixes.
- Added deterministic TAB completions for optimization comments such as expensive filters, render reduction, hook extraction, component splitting, and dynamic imports.
- Added smart file priority ranking, relationship graph metrics, and local engineering timeline tracking.
- Added Marketplace capability metadata for workspace trust and virtual workspace support.

## 0.1.0

- Initial local-first engineering intelligence MVP.
- Added deep project scanning with file-level progress.
- Added AST, bundle, DSA, React, Lighthouse, SEO, and architecture analysis engines.
- Added premium VS Code side-panel dashboard.
- Added line-aware editor suggestions and diagnostics.
- Added file intelligence reports with refactor priority, file size, issue counts, and DSA-level optimization guidance.
- Added preview-first AST-safe refactor flow.
