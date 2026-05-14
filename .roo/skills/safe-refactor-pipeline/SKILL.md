---
name: safe-refactor-pipeline
description: Before modifications:
- inspect architecture
- analyze dependencies
- analyze runtime impact
- generate deterministic patch plan

Before applying:
- create rollback point
- generate preview diff
- validate TypeScript
- validate lint
- benchmark expected improvements

Never:
- silently mutate architecture
- bypass approval workflows
---

# Safe Refactor Pipeline

## Instructions

Add your skill instructions here.
