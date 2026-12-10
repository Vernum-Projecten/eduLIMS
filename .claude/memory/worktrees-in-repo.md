---
name: worktrees-in-repo
description: Git worktrees go under .claude/worktrees/ inside the repository, never as folders next to it; owner 2026-12-10
metadata:
  type: feedback
---

<!-- SPDX-FileCopyrightText: Ruben Talstra -->
<!-- SPDX-License-Identifier: Apache-2.0 -->

Create every git worktree under `.claude/worktrees/<name>` inside the
repository (`git worktree add .claude/worktrees/<name> -b <type>/<slug>
origin/HEAD`), never as a folder next to the repository such as
`../eduLIMS-<name>`. `.gitignore` ignores `.claude/worktrees/`, so a worktree
never shows as an untracked change.

**Why:** an owner decision on #433 (2026-12-10). Worktrees in one known,
ignored place are easy to find and to remove.

**How to apply:** pass a path under `.claude/worktrees/` to every
`git worktree add`, for an agent's worktree too, and remove it when its work
is done, as [[clean-up-worktrees]] asks.
