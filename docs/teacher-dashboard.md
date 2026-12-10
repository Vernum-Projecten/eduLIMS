<!-- SPDX-FileCopyrightText: Ruben Talstra -->
<!-- SPDX-License-Identifier: Apache-2.0 -->

# Teacher dashboard

This document describes the design of the teacher dashboard of a simulation
(requirements D11 and D13; D12 and D14 are not built in this iteration).
During a simulation a teacher follows every lab on it: how long each request
takes and how accurate each released result is. The dashboard shows the
progress and the process of a simulation. It holds no grade and no norm for
a grade (W6). A lab is the team of students that runs one laboratory in a
simulation ([ADR 0021](adr/0021-simulations-and-labs.md)); "team" on this
page means the students of one lab.

Requirement and measure IDs refer to [requirements.md](requirements.md), which
is a working draft. One of its
[open questions](requirements.md#open-questions) is held by the owner for
the next iteration (O1), and nothing is built on it. The board below is the
owner's design of 2026-11-20 (#271), which also replaces the ranking question
O3 for the teacher's board.

## Which simulation it shows

Only one simulation runs at a time (owner, 2026-11-20, #386), and the
dashboard shows that one, with no picker. With no simulation running, or with
one the teacher does not teach, it shows an empty state that says so and
links to the teacher's simulations.

## The board

The dashboard is one calm page: the running simulation's name and its start,
the time of the last read ("Last updated"), one board, and one chart below
it. The page reads the board again every 15 seconds without moving focus, and
a polite live region says how many results were released since the previous
read.

- **Rows** are the labs, each with its logo and name.
- **Columns** are the requested samples and tests of the simulation's correct
  values (#401, #408): one column per sample number and test that has a
  correct value, ordered by sample number and then test name.
- **A cell** holds the lab's released value with its accuracy status: green,
  yellow or red, each with its own icon and the status in text. A requested
  test that is measured but not released, or not measured yet, is neutral
  with its state ("Measured" or "Open") and how long the request has been
  open, counted from the server's time of the read. A released result of a
  test without limits says "No limits" and has no colour. A sample and test
  the lab has not requested says "Not requested".
- **The details of a cell** open in a popover on Enter, Space, a click or a
  tap, and Escape returns focus to the cell: the correct value, the lab's
  value, the turnaround time, the accuracy status, and the tests the team
  recorded as not offered on that request (#398).
- **A legend** above the board names each colour in words with its icon:
  green within the yellow limit, yellow beyond it but within the red limit,
  red beyond the red limit.
- **Summary columns** come first in each row: the number of green, yellow and
  red results, released of requested, the median turnaround time (G-01), and
  the number of tests the team recorded as not offered over its requests
  (#398). eduLIMS counts them and judges nothing.
- **The order** is the leaderboard (owner, 2026-11-20): most green first, then
  fewest red, then the shortest median turnaround (a lab without a release
  last), then the lab name. Each row shows its position. A toggle sorts the
  rows by lab name; each lab keeps its leaderboard position, and the choice
  is in the URL (`?sort=name`). There is no grade (W6).
- **The chart** shows the median turnaround time per lab as horizontal bars
  through `EduChart`, with its table view. A lab without a release has no bar.

The board is a real table with row and column headers, in a named region that
takes keyboard focus and scrolls on its own, so the page reflows at 320 px.
The lab column stays in view while the cells scroll; from the `sm`
breakpoint the position column stays too, and from `xl` the summary columns.
Below `sm` the lab column is narrower, so a cell at 320 px has room. Each cell is a button named
"lab, sample, test: value, status", or "lab, sample, test: state". A cell
keeps its focus across a refresh, also when the rows change order or the
cell changes state.

The accuracy colours are theme tokens (`--accuracy-*` in `src/styles/app.css`)
for light and dark. `scripts/checks/brand-contrast.sh` holds each status at
4.5:1 as text on its own surface and at 3:1 as an icon on the background.

### Current behaviour pending the owner (#271)

Four questions on #271 wait for the owner. Until the owner answers, the board
does the following:

1. **Two requests for the same sample number and test in one lab:** the
   earliest entered request fills the cell (by its server time of entry, then
   its id). The later one shows nowhere on the board.
2. **A request for a sample number or test without a correct value** gets no
   column and shows nowhere on the board. Only its tests not offered count,
   in the lab's summary.
3. **Ties:** two labs with the same green, red and median turnaround get
   different positions, split by lab name.
4. **The median turnaround** of a lab is taken over its released results on
   the board; with an even count it is the mean of the two middle values,
   rounded to a whole millisecond.

A sample number matches its column regardless of case. When a request has two
tubes with the same sample number, a release or a measurement on either tube
fills the cell.

## What the dashboard shows

The measures are G-01 and G-03 in
[Dashboard measures](requirements.md#dashboard-measures).

| What | Level | Measure | Requirement |
|---|---|---|---|
| The time of entry of a request, the time of release of its result, and the time between them (the turnaround time) | per request and per team | G-01 | D11 |
| Every measurement of a requested test, with the released one marked as the one that counts | per requested test and per team | | D11 |
| The accuracy status of a released result: green, yellow or red, by the limits the teacher set for the test | per released result and per team | G-03 | D11, D13 |

A released result shows on the dashboard without a manual reload (D11). The
teacher sees the earlier measurements beside the released one. A released
result is final (S15), so the one that counts does not change afterwards.

The board of 2026-11-20 shows the released value of a cell, and a measured
cell as "Measured", but not the earlier measurements beside the released one
that the draft D11 criterion names. Whether the board's design replaces that
part of D11 is a question for the owner on #271.

The dashboard shows a lab under its name and its logo, which the teacher
entered when creating the lab (D10, S10).

A request for a control sample, which has no patient, shows on the dashboard
with its times and its accuracy like any other result (S16).

Before a simulation the teacher enters the correct value per test and sample
number, once per simulation (D10). The values hold for every lab, so a lab
added afterwards is judged against them without any new entry. A teacher can
change a correct value before, during and after the simulation; the change is
logged and the dashboard follows the current value (D10).

The teacher also sets, per test, how far a result may be from the correct
value: the limit for yellow and the limit for red, each as a percentage of
the correct value or as an absolute distance. A value exactly on a limit gets
the better colour (D13).

## Not in this iteration

The owner held two parts back on 2026-11-19. Nothing is built for urgent
requests or time targets. The ranking came back on 2026-11-20 as the
teacher's leaderboard above; students see no ranking.

| What | Measure | Requirement | Why |
|---|---|---|---|
| Whether an urgent request was released within a time target | G-02 | D12 | What counts as urgent is not defined yet (O1). eduLIMS only logs the time a request enters the system and the time its result is released (G-01). |

## Statuses

Every status on the dashboard is a colour with an icon and text (Q-ACC-2,
R-09). That holds for the accuracy status (green, yellow, red) and for the
mark on the released measurement. A user who cannot tell the colours apart
reads the same status from the icon and the text.

## The bound of the read

Every open dashboard reads the board every 15 seconds, so the read is bounded
by the simulation's answer model, not by everything the labs recorded
(ASVS V15.1.3, V15.2.2):

- The requested tests come back only for a sample number and test that have
  a correct value; a request outside the answer model returns no row. A lab's
  rows are at most its requests for those samples times their tests.
- Requests are reached through the simulation's labs (`requests_lab_id_idx`),
  the correct value through `correct_values_key`, and the measurements are
  counted once, grouped per sample and test.
- Every read carries the session user's teacher row and the running state of
  the simulation, so a teacher removed or a finish committed during a read
  returns nothing.

## Who sees it

- Only the teacher role opens the dashboard, and a teacher sees only their
  own simulations (D11, Q-SEC-2): the ones they created and the ones another
  teacher added them to, with the same rights (D10). The server checks the
  role and the ownership of the simulation in the database query.
- An administrator sees the simulations and their labs read-only, and
  nothing of a lab's work and no correct value (B5, a Should).
- A student never sees a correct value, an accuracy status or the work of
  another team: no screen and no server response for a student account holds
  one (Q-SIM-1, W7). Every server function behind the dashboard has negative
  tests with a student account.

## Times

Every time the dashboard uses is taken on the server: the entry of a request
and the release of a result (Q-SIM-2, R-12). A client clock that is wrong
changes nothing, and a team cannot change a time.

## Data sources

| Source | What it provides | For |
|---|---|---|
| eduLIMS database (SQL) | simulations and labs with their names and logos, requests with their time of entry, the measurements, the released value and the time of release, the correct values, the accuracy limits and the tests not offered | G-01, G-03 |

The board reads only the eduLIMS database; it does not read FerroEHR. G-01
and G-03 are pure, tested functions in `src/lib/dashboard.ts`, and the board's
order is one tested function there too. G-03 compares the released value with
the correct value as exact decimals, never as binary floats. A correct value,
a limit and an accuracy status never reach FerroEHR.

Every measurement of a requested test and its release are rows in the
eduLIMS database (#270), so the dashboard reads the measurements, the
released one and the time of release there.

The released result of a control request goes to the control log of the team
and is in no patient's record (S16). It is stored in the eduLIMS database
like every release (#270), which is its source for G-03.

## Charts

Every chart on the dashboard goes through the `EduChart` component
([ADR 0016](adr/0016-charts-tanstack-charts.md)), which gives a chart its
name, its description, a table view of the same data, and a shape next to
each colour. The dashboard has one chart: the median turnaround time per lab
(owner, 2026-11-20).

## Open questions

| ID | Status | Touches |
|---|---|---|
| O1 | Held open by the owner, 2026-11-19: the time target for an urgent and for a routine request, and what counts as urgent. Nothing is built for it in this iteration. | G-02, D12 |
| O2 | Answered 2026-11-19: per test the teacher sets the limit for yellow and for red, each as a percentage of the correct value or as an absolute distance; a value exactly on a limit gets the better colour. | G-03, D13 |
| O3 | Answered for the teacher's board 2026-11-20 (#271): the leaderboard order above, teacher only, no grade. Students never see it. | G-04, D14 |
| O7 | Answered 2026-11-19: a result in the patient's record is final and cannot be changed. The teacher sees every measurement; the one the team released is the one that counts. | D11, S15 |

O1 is held by the owner for the next iteration. A later owner
decision on #264 is newer than this document.

## Related

- [Requirements](requirements.md): D9 to D15, S15, S16, B5, G-01 to G-04,
  Q-SIM-1, Q-SIM-2 and Q-ACC-2.
- [The LIMS workflow](lims-workflow.md): how a request reaches the dashboard.
- [ADR 0020](adr/0020-workplace-simulation.md): the decision for the
  simulation.
