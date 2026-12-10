---
name: confirmed-hazards
description: Security hazard patterns confirmed in earlier eduLIMS reviews (#28 to #405), one line each with where the fix lives; check every new diff for the same shape
metadata:
  type: project
---

<!-- SPDX-FileCopyrightText: Ruben Talstra -->
<!-- SPDX-License-Identifier: Apache-2.0 -->

Each finding behind these lines was fixed, and its fix carries a `// NOTE:`
or a row in `docs/security/asvs-5.0-applicability.md`. The pattern is what
recurs in new code. Re-verify against the current code before citing (last
checked 2026-12-10).

- **Free text:** a forbidden class without `\p{Cs}` lets a lone surrogate through; a jsonb write of it throws, a text write stores U+FFFD. Multiline fields need the same refine as one-line ones. The shared class is `CONTROL_OR_FORMAT` in `src/lib/catalogue.ts` (V2.2.1).
- **Unlogged probes:** a read or write that answers `null` or `refused("…_not_found")` for an id in another tenant must call `logNotFound` (`src/server/simulations/access.ts`); a new object id inside an owned simulation needs its own probe log (V16.3.2).
- **Refusals before the audit row:** every `refused(...)` return needs a `recordAudit` before it; a limiter branch that refunds the charge and still writes a row escapes both the limit and log-once (V16.3.2, V16.3.3).
- **Wiring test:** a new `*/functions.ts` whose reads trust only the middleware needs a structural test like `src/server/admin-overview/functions.test.ts`; it matches the literal `.middleware([requireRole("admin")])`, so an alias escapes it (V8.2.1).
- **In-process limiters:** count before the first `await` and refund on success; a full map must never refuse unseen user keys; the client IP comes only from `clientIpOf` (`src/server/client-ip.ts`), which answers `null` without `EDULIMS_TRUSTED_PROXIES` (better-auth `getIP` trusts a lone X-Forwarded-For) (V2.4.1).
- **Lock order:** a new multi-row lock must fit the global order in `docs/architecture.md` (simulations, administrators, other users; a student's place before the user row); prove it with the forced-order helpers in [[review-proof-method]].
- **Unlocked state reads:** a write that checks `state = 'running'`, a membership or a retirement without a lock lets a concurrent finish, removal or retirement commit first; ask for `FOR SHARE` in the write's transaction (#341, #403).
- **Times:** a time column the dashboard uses is set by a `BEFORE INSERT` trigger (`measurements_recorded_at` in migration 0023, `requests_entered_at` in 0020), never by a column default the insert can override (Q-SIM-2).
- **Validator-only rules:** a rule only in the Zod schema is bypassed by seeds, the CLI and importers; ask for the same rule in the service or a CHECK (the UCUM unit, migration 0028).
- **Retries:** clamp an exponent before multiplying an interval (`src/server/results/ehr-write-lease.ts`); ask what stops a permanent error. As of 2026-12-10 `result_ehr_writes` has only `pending` and `written`, so a permanent build error still retries hourly forever.
- **better-auth endpoints:** `disabledPaths` closes the HTTP router only; `auth.api.*` stays open unless a before-hook matches `ctx.path` (`src/server/users/admin-endpoint-lock.ts`). rou3 matches an endpoint with no method to every method; on a new plugin, re-run `src/server/auth-route-methods.test.ts`.
- **Body limits:** an early 413 or 411 needs `Connection: close`, or Node drains the whole declared body; Start parses a form body before the function middleware, so a per-URL form limit admits anonymous bodies of that size (`src/server/form-body-limit.ts`).
- **E-mail folding:** JS `toLowerCase` folds KELVIN SIGN onto ASCII k, and better-auth lower-cases before `validateUserInfo`, so only the raw ID-token claim or SAML attribute shows it (`src/lib/email-fold.ts`); every grant or link matched on an address needs the check.
- **SCIM bodies:** a check on a PATCH body must mirror the plugin's `applySCIMUserPatch`: a blank `path` is pathless, and pathless keys may be URN-prefixed or filtered (`emails[type eq "work"].value`) (`src/server/scim/emails.ts`).
- **Identifiers into FerroEHR:** an identifier read from a file or a form goes to a composition only after a register lookup (the Epoch reader serial, `src/server/upload/uploads.ts`), so a student number cannot become a device id (Q-PRIV-1).
- **Isolation fixtures:** a teacher-read test seeds a row in another teacher's simulation that must not appear; a student test mixes a lab id with an id from the student's lab in another simulation; the R-01 foreign-lab probe is another lab of the same running simulation (V8.2.2).
