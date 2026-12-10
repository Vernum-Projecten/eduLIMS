---
paths:
  - "src/server/**"
  - "src/routes/**"
  - "src/start.ts"
  - "src/lib/**"
  - "docker/**"
  - ".env.example"
---

<!-- SPDX-FileCopyrightText: Ruben Talstra -->
<!-- SPDX-License-Identifier: Apache-2.0 -->

# Authentication, authorisation and security

Two of the highest-scored risks in the requirements are about access: R-01,
a student sees what belongs to another team or what only a teacher may see,
and R-13, students find the correct values of a simulation. The measures are access
per role and per team in the API (S10, D10, Q-SEC-2) and no hint for students
(Q-SIM-1). The quality requirement Q-SEC-1 is "sign-in only through SSO;
access per role", accepted when an OWASP Top 10 check finds no open endpoint
without login. This file is how the code meets them.

## Sign-in: runtime identity providers through better-auth (S1, ADR 0015)

- **better-auth** is the auth library (<https://better-auth.com/docs>), with
  the **SSO plugin** (`@better-auth/sso`, the same exact version as
  better-auth) for every identity provider: OIDC (Entra ID, Keycloak, any
  OpenID provider) and SAML 2.0. Providers live in the database
  (`ssoProvider` plus eduLIMS's `identity_provider`), managed in Admin →
  System → Identity providers and by the host CLI (`idp add`), both through
  the one service `src/server/idp/service.ts`. Nothing about a provider is in
  the environment. Answer better-auth questions from its docs (the
  `better-auth` MCP server) and the installed package source, never from
  memory.
- **The plugin's management endpoints stay unreachable** (`/sso/register`,
  `/sso/update-provider`, `/sso/delete-provider`, `/sso/providers`,
  `/sso/get-provider`, domain verification, SP-initiated SAML logout
  `/sso/saml2/logout/:providerId`): `disabledPaths`, a before-hook
  lock (`src/server/idp/sso-guards.ts`) and `providersLimit: 0`. Never
  enable `defaultSSO`, `domainVerification`, `trustEmailVerified`,
  `trustedProviders`, a shared `redirectURI` or organisation provisioning.
  `/sign-in/sso` takes a provider id only.
- **Fixed security settings, never options:** PKCE S256 and the scopes
  `openid email profile`; no UserInfo endpoint, so role claims come from the
  verified ID token; signed SAML assertions, timestamps, InResponseTo, no
  IdP-initiated sign-in, a persistent NameID (in the metadata and in every
  response), signed single-logout messages. A disabled provider is refused
  at the start, the callback, the ACS and single logout, and again in the
  sign-in gate; disabling it ends its users' sessions in the same
  transaction.
- **PKCE enforced, not only sent:** with no `nonce` yet (#74), a provider is
  saved only when its discovery lists `S256` or an administrator attests it
  (`attest_pkce`, logged with its new value). Never default the
  attestation on. An edit that changes the issuer at all, a path on the same
  origin included, needs a new client secret.
- **Disabled at once:** the 30-second provider cache is for the sign-in
  buttons only. The sign-in gate reads `enabled` uncached
  (`providerSettings(…, { fresh: true })`), and the session read
  (`src/server/session.ts`) ends a session whose `sign_in_method` names a
  disabled provider. Never put a cached read in front of either.
- **Secrets at rest:** client secrets and SAML keys are sealed with
  AES-256-GCM under `EDULIMS_DATA_KEY` (`src/server/idp/crypto.ts`) by the
  wrapped adapter (`src/server/idp/encrypted-adapter.ts`); they are
  write-only in the UI and never leave the server. A decrypt failure fails
  closed and logs `crypt_decrypt_fail`. No IdP token is kept in the clear:
  the account hooks (`src/server/idp/account-tokens.ts`) drop the access and
  refresh tokens, and the wrapped adapter seals the ID token for
  `id_token_hint`, bound to its account row; `idp rekey` re-seals both.
- **SSRF:** an issuer or metadata URL is fetched only after the origin
  check (https in production, no private address by `net.BlockList`,
  tunnelled IPv4 forms included, unless the operator lists the origin in
  `EDULIMS_IDP_PRIVATE_ORIGINS`, which must be https in production). The
  metadata fetch resolves once and checks at connect time; OIDC discovery
  trusts only the private origins, so the plugin checks the issuer's
  addresses again when it fetches. `trustedOrigins`
  is the app origin and that list only, never a stored issuer, so the sso
  plugin's fetch-time DNS check applies to every other IdP.
- The better-auth handler is mounted as a server route under `/api/auth/*`;
  the session lives in an `HttpOnly`, `Secure`, `SameSite=Lax` cookie. No
  token is ever stored in `localStorage` or exposed to client code.
- **There is no local password login** in production. A temporary local login
  may exist while the identity provider registration is pending (risk P-01);
  if one exists, it is enabled only when `NODE_ENV !== "production"` and an
  explicit flag is set, and a test proves it is off in a production build.
- The better-auth secret and the data key come from the environment (`.env`,
  never committed; `.env.example` lists the names with empty values). The
  first provider and the first administrator come from the host CLI
  (`idp add`, `admin grant`, docs/deployment.md "First start"), never from a
  setup page.

## Roles: student, teacher, admin (B1)

- A user has exactly the roles the database says (B1: "an administrator
  assigns a role; the user immediately sees only the screens of that role").
  The role names are `student`, `teacher` and `admin`. Roles may
  be seeded from the provider's role claim on every SSO sign-in (each
  provider's role claim, role map and default role; no mapped role means no
  access unless the provider has a default role or a pending admin grant
  waits), and the eduLIMS database is the source the checks read. Role ownership is **hybrid** (owner decision on #32): a
  mapped role the IdP sends is authoritative and replaces the set, with the
  provider id stored in `user.role_source`; without one, a set an administrator
  assigned in eduLIMS (`role_source = 'local'`) applies
  (`src/server/role-ownership.ts`). Only a local set is editable in the
  Admin portal (`setLocalRoles`, which writes its `authz_role_change` row in
  the same transaction).
- **SCIM owns the roles of the users it provisioned** (owner decision on
  #45, ADR 0017). For a user any provider provisioned over SCIM
  (`provisioned_by` set), the claims of a sign-in through any provider never
  change the roles, neither adding nor removing one, so another provider's
  claim can never add admin; SCIM's
  group mapping and an administrator's local roles decide. For every other
  user the claim rules above hold unchanged: a mapped claim replaces the set,
  and a set a claim gave is gone at the next sign-in without it, admin
  included. `user.role_channel` records which writer (`claim`, `scim`,
  `local`) set the roles, and every writer of `role_source` writes it too.
- **A user holds a role set, not a ranking** (ADR 0012). The allowed sets
  are {student}, {teacher}, {admin} and {teacher, admin}; student is never
  combined with another role. `validateRoleSet` (`src/lib/roles.ts`) is the
  one rule: the IdP sync refuses a conflicting set with `role_conflict`,
  every role write passes the better-auth `databaseHooks.user` guard
  (`src/server/role-guard.ts`), and a stored conflicting set gives the
  session no roles. A `CHECK` on `user.role` (migration
  `0004_user_role_check`) holds the same sets in their stored form, because
  better-auth's admin permission check splits the raw string. Roles change
  only through eduLIMS's own code: better-auth's `admin/set-role`,
  `admin/update-user` and `admin/remove-user` answer 404
  (`src/server/users/admin-endpoint-lock.ts`, #318, #345). Nobody changes
  their own roles: `setLocalRoles` refuses it with `cannot_change_own_roles`
  (owner decision on #32). The last administrator keeps the role on every
  eduLIMS path, and a user who loses a role is signed out. A sign-in refused for no role or a role conflict also revokes
  that user's live sessions (A07). No role implies another: check the specific role a
  function needs (`requireRole("teacher")`), never "admin or higher". An
  administrator who is also a teacher reaches the teams' work only as a
  teacher, in their own simulations.
- **The portal is in the URL** (`/teacher/…`); there is no active-role
  state. The saved `last_portal` picks only the landing page and grants
  nothing.
- **Authorisation is enforced on the server, in every server function and
  server route, before any data is read.** Use the shared middleware
  (`authMiddleware`, `requireRole("teacher")`) from `src/server/middleware.ts`. A
  route `beforeLoad` guard is navigation UX and never the security boundary.
- **Ownership is checked, not just role.** The work belongs to the lab, the
  team of students that runs one laboratory in a simulation (ADR 0021):
  every patient, request, sample, tolerance, measurement and result hangs
  under a lab within a simulation (S10, `docs/lims-workflow.md`). A request
  for a control sample has no patient and hangs under the lab in the same
  way (S16). A student reads and writes only the work of their own lab. A
  teacher reads only the simulations that are their own (D10, D11: "a
  teacher sees only their own simulations"): the ones they created and the
  ones another teacher added them to, with the same rights (D10). An id from the client (a
  simulation id, a lab id, a request id, a sample number) is checked against
  the session user in the same query (a join on the lab's members or on the
  simulation's teachers), never fetched first and filtered after. There are
  no roles inside a lab (S10): every member may do everything in it, and
  eduLIMS records who did what. Build no team role.
- **The administrator's view of simulations is read-only (B5, a Should).**
  It lists each simulation with its teachers, its labs and the number of
  members, and selects nothing of a lab's work and no correct value.
- **A student reaches a lab in two ways, and no other (S10, D10).** A
  teacher adds the email addresses of a lab's members, and a student who
  signs in with one of them is linked to that lab; eduLIMS sends no email.
  A student who signs in with another address joins with the lab's code.
  Only a teacher of the simulation creates a lab or changes its members.
  The service is `src/server/simulations/` (ADR 0021): a teacher's access
  joins `simulation_teachers` on the session user, a student's access goes
  through the one exported lab predicate (`studentLabsQuery`,
  `findStudentLab`), and another teacher's simulation answers `not_found`.
- **Correct values and accuracy are for teachers only (Q-SIM-1, D10).** No
  server function a student can call selects a correct value, an accuracy
  status, the teacher's limits for green, yellow and red (D13) or anything
  computed from them, and no response to a student carries one, a field the
  screen does not show included. The tolerance check of S15 uses only the
  limits the team entered itself. A team's tolerances are its own: no other
  team reads them, and the teachers of the simulation see them and every
  change to them (S13).
- **Derived data leaks too.** The dashboard queries (G-01, G-03) apply the
  same ownership filter as the detail queries. The ranking (D14, G-04) is a
  teacher-only leaderboard on the dashboard (owner, 2026-11-20, #271),
  computed from the teacher's own read; students never see a ranking.
- **The lab number is a team's own (S12, R-11).** eduLIMS gives each sample
  a lab number that is unique across the teams of every simulation, and a team
  reads only the lab numbers of its own samples. An analyser result is
  linked through the lab number in the patient ID and through nothing else
  (S5); a result with an unknown lab number goes to administrators only
  (#163).
- Every role-scoped server function has a **negative test** per role that
  proves the refusal (a student calling a teacher function gets 403, a student
  reading another team's request gets 404 or 403, a teacher reading another
  teacher's simulation gets 404 or 403), using the fixed pseudonymised test
  accounts (`testing.md`). Every function that touches a correct value has a test that
  a student account cannot read one (ADR 0020).

## Privacy (GDPR)

- **Never real personal data** in code, fixtures, seeds, logs, screenshots,
  issues or PRs. The test set uses invented students and invented patients.
- **No real person in FerroEHR (Q-PRIV-1).** FerroEHR holds the fictional
  patients of a simulation, with the details the team registers from the form
  (S11). No student's or teacher's name, student number or e-mail address is
  ever written into a composition, an EHR subject or an AQL query. Which team
  a result belongs to lives only in the eduLIMS database.
- **The teachers' simulation material stays out of everything public (Q-PRIV-4,
  R-13).** The repository and the tracker are public. No scenario, patient
  list, request form or correct value of a real simulation enters a file, a
  fixture, a seed, a log, an issue, a PR or a commit message; fixtures and
  demo data are invented for the purpose.
- **Logs carry ids, not people:** a user id, a team id, a request id. Never
  a name, an e-mail, a correct value, a token or a request body.
- The audit log (B4) records who did what, with the user id.

## The OWASP baseline for every change

The baseline is **OWASP ASVS 5.0 Level 2**, read from the copies in
`docs/security/vendor/` (never the web; `docs/security/README.md`). The
status of every requirement is in `docs/security/asvs-5.0-applicability.md`:
a change that meets a row moves it to `met` and cites its test. Look a
requirement or a cheat sheet up with `/owasp-lookup`; the `security-reviewer`
agent checks a diff against the same copies. Cheat sheets below are files in
`docs/security/vendor/cheatsheets/` without `_Cheat_Sheet.md`.

The Top 10:2025 (`docs/security/vendor/top10/`, mapped in
`docs/security/top-10-2025-mapping.md`) as the checklist, with the ASVS ids
each point answers:

- **A01 Broken Access Control (V8.2, V8.3.1, V8.4.1):** session, role and
  ownership checked in the handler; no IDOR through a guessable id; deny by
  default. The FerroEHR and FerroBRIDGE base URLs come from configuration,
  never from a request (SSRF, V1.3.6). Sheets: Authorization,
  Insecure_Direct_Object_Reference_Prevention, Multi_Tenant_Security.
- **A02 Security Misconfiguration (V3.4, V13.4, V14.3.2):** security headers
  (CSP, HSTS, `X-Content-Type-Options`, `frame-ancestors`), no default
  credentials in Compose, no debug endpoints in a production build. Sheets:
  HTTP_Headers, Content_Security_Policy, Docker_Security.
- **A03 Software Supply Chain Failures (V15.1, V15.2):** exact versions, the
  frozen lockfile, Dependabot, pinned action SHAs and image digests, the image
  scan in CI (`ci-cd.md`). Sheet: Software_Supply_Chain_Security.
- **A04 Cryptographic Failures (V11, V12.2):** HTTPS only (the reverse proxy
  terminates TLS); secrets only in the environment; cookies `Secure`. Sheets:
  Secrets_Management, Transport_Layer_Security.
- **A05 Injection (V1.2, V1.3, V1.5.1):** SQL only through Kysely's query
  builder or `sql` template tags with bound parameters, never string
  concatenation; AQL parameters through the `query_parameters` of the openEHR
  REST API, never interpolated (`integration.md`); React escapes output, and
  `dangerouslySetInnerHTML` is banned. Sheets: Query_Parameterization,
  Cross_Site_Scripting_Prevention, XML_External_Entity_Prevention.
- **A06 Insecure Design (V2.3):** the release of a result (S15) is explicit,
  confirmed, and enforced on the server: the server takes the time of release
  (Q-SIM-2), and a crafted request cannot move it or release a second result
  for the same requested test. A released result is final: no function
  changes it or releases another measurement for that requested test (S15).
  Sheets: Threat_Modeling, Abuse_Case.
- **A07 Authentication Failures (V6.3, V6.8, V7.2, V7.4, V10.5):** SSO only,
  a new session on sign-in, sign-out invalidates the server session. Two IdPs
  must not take over each other's accounts (V6.8.1). Sheets: Authentication,
  Session_Management, OAuth2.
- **A08 Software or Data Integrity Failures (V3.5.1, V5.2):** CSRF protection
  on every non-GET server function (TanStack Start's `createCsrfMiddleware` or
  better-auth's origin check); uploads are parsed, never executed. Sheets:
  Cross-Site_Request_Forgery_Prevention, File_Upload.
- **A09 Security Logging and Alerting Failures (V16.2.5, V16.3):** failed
  sign-ins, refused authorisation and rejected uploads are logged (without
  personal data); B3 shows an unreachable FerroEHR or FerroBRIDGE within 5
  minutes. Sheets: Logging, Logging_Vocabulary.
- **A10 Mishandling of Exceptional Conditions (V16.5):** a failure fails
  closed (an unreachable FerroEHR never shows another team's cached data,
  a failed role lookup denies); no stack trace or SQL text reaches the client.
  Sheet: Error_Handling.

Server functions are an API: hold them to the API Security Top 10 2023 too
(`docs/security/api-top-10-2023-mapping.md`).

## Uploads (S4; ASVS V5, sheet File_Upload)

- Accept only `.xlsx` up to a configured size limit, check the content (a
  zip with the expected workbook parts), and parse with a maintained library
  in a server function. Never trust the file name or the MIME type alone.
  Check the unpacked size and the entry count before unzipping (V5.2.3), and
  parse the workbook XML with external entities off (V1.5.1).
- **One exception to the maintained library (maintainer, 2026-11-19, on the
  owner's delegation; the security review of #297):** the Gen5 upload reads
  its container and its XML with eduLIMS's own readers in
  `src/server/upload/`. The format is one fixed contract
  (`docs/gen5-export.md`), and the XML libraries available carry advisories
  in entity handling, which these readers do not have at all: they refuse
  every DTD. The exception holds only while (a) the element, depth,
  attribute, namespace-declaration, per-part and total size caps exist, each
  with tests at and over it; (b) every raw character is checked against the
  XML Char production; (c) the seeded mutation test runs in `pnpm test` and
  asserts that every mutant gives a typed result, that nothing throws, and
  that the run stays inside its time budget; and (d) the readers serve this
  one contract and grow no general-purpose features. A second upload format
  gets a library or its own decision.
- Reject the whole file with a translated message that names the reason when
  it is not in the supplied export layout (S4 acceptance criterion); write
  nothing to FerroEHR from a rejected file. The export holds no sample
  number, so the upload validates the layout only; the team links each well
  to a sample, and the server checks that the sample belongs to that team
  (S4, S10, `integration.md`).
- The lab logo a teacher uploads on the lab's page (D10, ADR 0021) is an
  upload too: PNG or JPEG decided by the content, at most 512 KiB and 1024
  by 1024 pixels, metadata removed by `src/server/logo/` without a
  re-encode, served with `no-store` to the lab's members and the
  simulation's teachers only. The file name and the declared type are never
  read. `docs/architecture.md`, "The lab logo", is the design (#292).
