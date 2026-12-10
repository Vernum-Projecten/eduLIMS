---
name: review-proof-method
description: How to run throwaway fault-injection, race and probe tests for a PR without touching the worktree (git archive copy, vitest flags, the forced-order lock helpers, what the permission rules refuse)
metadata:
  type: reference
---

<!-- SPDX-FileCopyrightText: Ruben Talstra -->
<!-- SPDX-License-Identifier: Apache-2.0 -->

- **Scratch copy:** `git archive <ref> | tar -x -C <scratchpad dir>`, symlink the worktree's `node_modules`, run `pnpm i18n` there (the messages under `src/i18n` are generated), then edit only the copy. Tests reach the dev Postgres without reading any env file.
- **Vitest:** `vitest run <file> --silent=false --reporter=verbose`, or `console.log` output is hidden. When pnpm's `devEngines` refuses the Node patch version, run `./node_modules/.bin/vitest`. A scratch config is a plain-object `.mts` with `resolve.alias {"@": <worktree>/src}`; vitest's `include` sees only files under its root.
- **Races:** `createCommittedTestDb` (`src/server/db/test-committed-db.ts`) for anything that needs committed rows, parallel transactions or deferred triggers; the shared test client cannot. Force an order with `lockWaiters` and `inUserOrder` (`src/server/db/test-lock-waiters.ts`): hold a row `FOR UPDATE` in a pool client and poll `pg_stat_activity` for `wait_event_type = 'Lock'`. The wait limit is 4 s, under the 5 s vitest timeout. A `Promise.all` race forces neither order.
- **Ids:** `insertSignedInUser` ids are UUIDv7, so insertion order is id order.
- **Refused by the permission rules:** writes to the dev FerroEHR (probe it with GET only), scratch tables in the dev database, and `DROP DATABASE` or `DROP SCHEMA`; plan proofs that need neither.

Related: [[confirmed-hazards]]
