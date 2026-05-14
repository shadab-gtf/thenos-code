---
name: runtime-rendering-audit
description: Analyze frontend runtime rendering performance and rendering stability.
context: workspace
user-invocable: true
---

# Runtime Rendering Audit

## Responsibilities

Analyze frontend runtime rendering performance.

Inspect:
- layout thrashing
- paint storms
- forced reflows
- compositing explosions
- repaint-heavy sections
- GPU pressure
- expensive CSS properties
- animation-triggered layouts

Generate:
- rendering report
- FPS risk analysis
- paint/composite analysis
- optimization queue

## Rules

Never blindly optimize.

Always:
- preserve UI fidelity
- preserve rendering stability
- explain rendering bottlenecks
- explain runtime risks

Prioritize:
- GPU-safe rendering
- compositor-friendly animations
- minimal repaint regions
- stable FPS
- runtime predictability