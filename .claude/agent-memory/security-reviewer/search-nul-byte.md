---
name: search-nul-byte
description: Admin list search params (q) of users, analysers and the catalogue accept U+0000, which PostgreSQL rejects in a text parameter, so the read throws instead of answering; the simulations list is fixed
metadata:
  type: project
---

<!-- SPDX-FileCopyrightText: Ruben Talstra -->
<!-- SPDX-License-Identifier: Apache-2.0 -->

Found on PR #332 (2026-11-20): `?q=%00` passes the URL schema and the
server-function input, and the count query throws a pg error, so a crafted
link opens the error state. The admin simulations list now strips control
and format characters from the URL and refuses them in the input
(`UNSEARCHABLE` in `src/server/simulations/admin-schemas.ts`), though its
class lacks `\p{Cs}`. As of 2026-12-10 the plain `z.string().max(N)` shape is
still in `src/server/users/schemas.ts`, `src/server/analysers/schemas.ts` and
`src/server/catalogue/schemas.ts`.

**Why:** V2.2.1 (input validated to expected characters) and V16.5.1; low
impact, admin-only.

**How to apply:** on any new search or text input to SQL, ask for a refine
that rejects control, format and surrogate characters (or strips them in the
URL schema) plus a test with `"\u0000"`. Related: [[confirmed-hazards]].
