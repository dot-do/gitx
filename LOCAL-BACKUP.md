# Local backup 2027-01-01

Every commit, stash and uncommitted change that existed only on one Mac. Parents of this commit, in order:

- `a1321c355a988e07626db89c399280aeec33b7c4` stash stash@{0}: WIP on main: e1eae8e fix: P0 critical issues - DoS limits, transaction rollback, O(n²) delta
- `43b1c770693f0f8692c90458ea948ca7626e61fa` stash stash@{1}: WIP on main: 261d93c bd sync: 2026-01-12 13:31:09
- `aa98fb6446f5c167c2f8e9ecafd35c907d19673a` stash stash@{2}: On main: WIP from previous agent
- `851654200f8d0ec39d3da59020a23c5d71994f9a` snapshot ~/projects/gitx

Restore one with `git branch <name> <sha>`; a stash with `git stash apply <sha>`.
