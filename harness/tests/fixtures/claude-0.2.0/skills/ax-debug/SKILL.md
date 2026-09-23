---
name: ax-debug
description: Diagnose a bug before changing anything, then make the smallest fix that is justified.
---

# AX debug

Understand the failure before editing. A fix applied to a guess is a second bug.

1. Reproduce it, or state precisely why it cannot be reproduced here.
2. Collect evidence: the error, the stack, the failing input, the log line, the test.
3. Read the code on the actual path, not the code that looks related.
4. Form hypotheses, and say what observation would rule each one out.
5. Narrow to a cause you can point at in a file.
6. Make the smallest fix that addresses that cause.
7. Add or adjust a check that fails without the fix and passes with it.

## Rules

- Do not change code to see what happens. Change it because a hypothesis predicts it.
- Do not widen a type, catch an exception, or add a null guard to make a symptom stop.
- If the cause cannot be found, say so and report the evidence gathered. That is a
  real result; a speculative fix presented as a diagnosis is not.

## Output

Symptom, evidence, cause, fix, and the check that now covers it.
