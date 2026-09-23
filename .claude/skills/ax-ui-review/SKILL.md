---
name: ax-ui-review
description: Review a frontend change for states, responsiveness, accessibility, and reuse.
---

# AX UI review

1. Confirm the requested flow, and inspect the page and its direct components.
2. Check hierarchy, spacing, typography, and reuse of existing primitives.
3. Check every state: loading, empty, error, unauthorized, and populated.
4. Check responsive layout at roughly 375px, 768px, 1024px, and 1440px, and that
   nothing scrolls horizontally by accident.
5. Check keyboard reachability, visible focus, labels and accessible names, contrast,
   image alternatives, and touch target size.
6. Check that client/server boundaries, API usage, auth behavior, and data ownership
   are unchanged.

Report each finding with a location, the user impact, and a concrete recommendation.

A successful build is not evidence of visual correctness, and neither is a
screenshot of the one state that was easy to reach.
