# Pre-flight before any Closet build

The coordinator (Cloud Agent Boss) runs this checklist and records the result before launching any build. If any item fails, no launch, and the work goes back to Closet Prod Audit.

- [ ] Joe's go for this work is on record (his own words, with date).
- [ ] Spec has testable acceptance criteria and names the files/areas in scope.
- [ ] Base SHA is pinned and equals current `main`.
- [ ] Latest CI run on `main` is green (or the known failures are listed in the spec).
- [ ] No forbidden paths or data stores in scope (`.github`/CI unless Joe said so; `closet.v6`, `closet_meta`, `closet-images`, `garments_v2`; env vars; migrations).
- [ ] No paid calls needed; tests and screenshots mock outside services.
- [ ] Merge gate reminder: CPA GO on exact head SHA, head == GO SHA, checks green, merge commit (never squash), branches kept.
