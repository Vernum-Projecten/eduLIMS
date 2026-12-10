<!-- SPDX-FileCopyrightText: Ruben Talstra -->
<!-- SPDX-License-Identifier: Apache-2.0 -->

# Memory index

Every learning that should outlive a session is a file here with a line in
this index ([[memory-lives-in-repo]]). Check for an existing file before
adding one, and update it instead of duplicating.

## Owner decisions

- [Workplace simulation direction](workplace-simulation-direction.md): a
  LIMS for a workplace simulation; labs (teams) in a named simulation compete
  on turnaround time and accuracy; no classes, no grading, no hints, the
  teachers' material never public; owner 2026-11-19
- [Requirements are a draft](requirements-are-draft.md): the requirement
  IDs, the quality requirements, the acceptance criteria and the dashboard
  measures are under discussion; cite IDs, flag gaps and ask the owner, never
  invent or complete one; owner 2026-11-11
- [GitHub, not Azure DevOps](github-not-azure-devops.md): Issues, Actions,
  GHCR on Vernum-Projecten/eduLIMS instead of Azure Boards, Repos, Pipelines
  and ACR; owner 2026-11
- [No AI attribution](no-ai-attribution.md): no Co-Authored-By, no
  "Generated with", no robot emoji, no ai-assisted label anywhere, as in the
  Ferro family; hook-enforced
- [Merge gate and auto-merge](merge-gate-auto-merge.md): PR, merge queue,
  required `conclusion` check, 0 required approvals; arm
  `gh pr merge <n> --auto` on open; never `--admin`
- [Licence, SPDX and languages](spdx-and-languages.md): Apache-2.0, SPDX
  header `Ruben Talstra` on every hand-written file; everything English, UI
  text through the i18n layer with Dutch as the `nl` translation (ADR 0011)
- [Neutral project context](neutral-project-context.md): no people's names
  and no institution or course specifics; owner 2026-11-11 (the product
  description changed on 2026-11-19, see the workplace simulation direction)
- [Brand and UI](brand-and-ui.md): the Microplate mark; build from shadcn/ui
  components and blocks, user-friendly end to end; the language menu pattern
- [Multiple roles](multiple-roles.md): role sets {student}, {teacher},
  {admin}, {teacher, admin}; student exclusive; a set, not a ranking; portal
  switcher, portal in the URL, last portal saved; owner 2026-11-11
- [Supply-chain release age](supply-chain-release-age.md): pnpm
  `minimumReleaseAge: 1440`, strict; Dependabot cooldown 7 days
- [OWASP baseline](owasp-baseline.md): ASVS 5.0 Level 2 from the copies
  vendored in docs/security/vendor/; every ASVS id judged in the
  applicability table; cite ids, never the web; 2026-11-11
- [Owner-delegated decisions](owner-delegated-decisions-2026-11-11.md): what
  the maintainer decided on the owner's delegation for classes and
  invitations (#28), the Admin portal (#32) and security hardening (#39 to
  #44); the GDPR basis and the DPIA stay with the product owner; the group
  grading decision of #28 lapsed on 2026-11-19; 2026-11-11
- [Owner-delegated decisions, simulation](owner-delegated-decisions-2026-11-19.md):
  what the maintainer decided on the owner's delegation for the simulation
  (tolerances, accuracy limits, test sources, corrections, no roles in a lab,
  co-teachers, the admin view, the Won'ts); targets, urgent requests and the
  ranking stay with the owner for the next iteration; 2026-11-19

- [Runtime identity providers](runtime-identity-providers.md): OIDC and SAML
  providers in the database, managed in Admin → System with the better-auth
  SSO plugin; plugin management endpoints off; secrets under
  EDULIMS_DATA_KEY; first start through the host CLI; #46, ADR 0015

## Working with the owner

- [No vague later](no-vague-later.md): plan needed work into the current
  milestone, ordered by real dependencies; never file it as "later"

- [Operators run the image](operators-run-the-image.md): no Node or pnpm on
  the host; every operator command is a subcommand of the tools image, run
  with `docker compose run`; recurring jobs run inside the app; owner 2026-11-11
- [Run commands yourself](run-commands-yourself.md): run the needed local
  commands (env:sync, migrations, dev stack, dev database grants) and report;
  never hand them over and wait; owner 2026-11-11
- [Owner uses Podman](owner-uses-podman.md): `podman compose`, fully
  qualified image names, never touch their running containers unasked
- [Env file workflow](env-file-workflow.md): never read or edit the local env
  file; update the example and end with "run `! pnpm env:sync`"; use a
  separate worktree while the owner runs `pnpm dev`
- [Sub-workers on Opus](sub-workers-on-opus.md): the orchestrator may run on
  the most capable model; every sub-worker it spawns runs on Opus, set on the
  spawn; owner 2026-11-19
- [Main green before stopping](main-green-before-stop.md): GitHub Actions
  and the SonarCloud gate on main pass before work stops; Sonar is not a
  required check, so check it; owner 2026-11-20
- [Clean up worktrees](clean-up-worktrees.md): remove each worktree and its
  branches as soon as its PR merges or its agent finishes; owner 2026-11-12
- [Worktrees in the repository](worktrees-in-repo.md): every worktree goes
  under `.claude/worktrees/` inside the repository, never as a folder next to
  it; owner 2026-12-10

## Stack

- [Greenfield until 1.0](greenfield-until-1-0.md): no data migrations or
  compatibility shims before the first stable release; migrations may be
  edited or squashed; reset local databases; owner 2026-11-11

- [Stack decisions](stack-decisions.md): TanStack Start full SSR on Vite 8 and
  Nitro, TypeScript 7 native tsc, React 19, shadcn/ui radix-nova, Biome 2.6,
  Vitest 5, Kysely on PostgreSQL 18, better-auth with the SSO plugin, Node 26 LTS,
  pnpm 12 with library skills linked into .claude/skills
- [Charts: TanStack Charts](charts-tanstack.md): every chart through
  EduChart (name, description, table view, shape plus colour, brand chart
  palette checked at 3:1), the teacher dashboard of the games included;
  recharts removed; owner 2026-11-11 (#59)

## Family rules (carried from the Ferro repositories)

- [Memory lives in the repo](memory-lives-in-repo.md): tracked files here,
  never a per-user note
- [No personal data in requests](no-personal-data-in-requests.md): a neutral
  User-Agent and no owner contact in any call to an external service
