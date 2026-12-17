# LOC exemption review

If the loc check reports feature net tokens > 0, judge whether refactoring or deleting existing code could reasonably bring it to <= 0.

Post one PR comment:
- First line exactly `LOC-REVIEW: exempt` or `LOC-REVIEW: refactor`.
- Second line: the full head commit SHA.
- Then a short reason.

Exempt only when the growth cannot reasonably be avoided, e.g. a genuinely new feature with nothing reasonable to delete, or required generated or config code.
Otherwise `LOC-REVIEW: refactor`.

A new head SHA needs a new comment.
