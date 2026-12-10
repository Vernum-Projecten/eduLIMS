<!-- SPDX-FileCopyrightText: Ruben Talstra -->
<!-- SPDX-License-Identifier: Apache-2.0 -->

# Security reviewer memory

- [Confirmed hazards](confirmed-hazards.md) — recurring patterns from fixed findings: free text, probe logs, limiters, lock order, times, retries, better-auth endpoints, body limits, e-mail folding
- [Review proof method](review-proof-method.md) — scratch copy, vitest flags, forced-order race helpers, what the permission rules refuse
- [Search NUL byte](search-nul-byte.md) — q params of users, analysers and catalogue accept U+0000 and the read throws (PR #332)
