<!-- SPDX-FileCopyrightText: Ruben Talstra -->
<!-- SPDX-License-Identifier: Apache-2.0 -->

# The screens of eduLIMS

A short tour of the Student portal, the Teacher portal and the Admin portal.
Every screenshot shows the demo set that `pnpm db:seed` writes: invented
people, labs, patients and values, with no real person and no material of a
real simulation (Q-PRIV-4, R-13). The student is Test Student of Lab Aurora,
the teacher is Test Teacher, and both work in the running "Demo simulation".

`pnpm docs:screenshots` renews every image from the e2e build, in the light
theme and English at 1440 by 900 pixels. Like `pnpm test:e2e`, it needs the
dev stack (`pnpm dev:db`) and a Playwright Chromium. The release cut runs it before the
tag (`docs/release.md`), and `scripts/checks/screenshots.sh` fails when this
page and `docs/screenshots/` name different images.

## Student portal

A team member sees the work of their own lab and nothing of another lab. No
screen shows a correct value or an accuracy status (Q-SIM-1).

### Overview

![The Student portal overview: a welcome for Test Student, the card of Lab Aurora in the Demo simulation, and cards for the patients, requests, tolerances, measurements and results, and upload sections.](screenshots/student-overview.png)

The overview shows the student's lab and simulation and leads to every
section of the portal.

### Patients

![The Patients screen of Lab Aurora: a table of five invented patients with name, date of birth, sex, patient ID and the number of requests, and a Register a patient button.](screenshots/student-patients.png)

The team registers the patients from the paper request forms here and sees
which patients already have a released result.

### Requests

![The Requests screen of Lab Aurora: a table of requests and control samples with their requested tests, sample numbers and lab numbers, and a Record a request button.](screenshots/student-requests.png)

The team records each request with its tests, links each sample by the sample
number on the form and gets the lab number to put on the tube.

### Tolerances

![The Tolerances screen of Lab Aurora: a table of the catalogue tests with the lab's own lower and upper limit, or "No tolerance yet", and the time of the last change.](screenshots/student-tolerances.png)

The team sets its own lower and upper limit per test, which eduLIMS checks a
result against before it is released.

### Measurements and results

![The Measurements and results screen of Lab Aurora: a card per request with each requested test, its state, the lab's tolerance, the measurements with their value and source, and a Release button.](screenshots/student-results.png)

The team sees every measurement of a requested test and releases one result to
the patient's record.

### Upload

![The Upload screen after an upload of an invented Gen5 export: a message that the plate of 96 wells read at 450 nm is uploaded, and the plate as a table of rows A to H and columns 1 to 12, each well with its absorbance and a choice of the lab's sample.](screenshots/student-upload.png)

The team uploads the Gen5 export of the Epoch 2, checks the plate and links its
wells to the lab's samples.

## Teacher portal

A teacher sees only their own simulations and the ones another teacher added
them to.

### Dashboard

![The teacher dashboard of the running Demo simulation: a leaderboard of Lab Borealis and Lab Aurora with green, yellow and red counts, released results, median turnaround and the state of each control sample, and a bar chart of the median turnaround per lab.](screenshots/teacher-dashboard.png)

The dashboard follows every lab of the running simulation live, on
turnaround time and accuracy.

### Simulations

![The Simulations screen of the Teacher portal: a table of an upcoming, a running and a past simulation with their state, labs, students, teachers and creation date, and a Create simulation button.](screenshots/teacher-simulations.png)

The teacher creates a simulation here and opens one to prepare or follow it.

### A simulation's overview

![The overview of the running Demo simulation: its state, start time, the tabs Overview, Labs, Correct values, Dashboard, Corrections and Settings, a link to the dashboard and a Finish simulation button.](screenshots/teacher-simulation.png)

The overview of one simulation says what its state asks of the teacher next,
such as finishing a running simulation.

### A simulation's labs

![The Labs tab of the Demo simulation: a table of Lab Aurora and Lab Borealis with their students, waiting addresses and join code, and a Create lab button.](screenshots/teacher-simulation-labs.png)

The teacher creates the labs of a simulation and opens one to add its
students.

## Admin portal

An administrator manages users, the test catalogue, the analysers and the
integrations, and sees no work of a lab and no correct value (B5).

### Overview

![The Admin portal overview: counts of users per role, active sessions and blocked users, the number of simulations, the state of the FerroEHR and FerroBRIDGE integrations and the latest activity.](screenshots/admin-overview.png)

The overview counts the accounts and simulations, shows the state of the
integrations and lists the latest activity.

### Test catalogue

![The Test catalogue screen: a searchable table of tests with name, unit, material, the Afinion 2 analyte they come from and their status, and an Add test button.](screenshots/admin-catalogue.png)

The administrator keeps the tests every simulation can use, with their unit,
material and source.

### Simulations

![The Simulations screen of the Admin portal: a read-only table of every simulation with its teachers, labs, students and creation date.](screenshots/admin-simulations.png)

The administrator sees every simulation and its teachers, read-only.

### Users and roles

![The Users and roles screen: a searchable table of invented users with their e-mail address, roles, sign-in methods, status, last sign-in and active sessions.](screenshots/admin-users.png)

The administrator finds people, sees where their roles come from, ends their
sessions and blocks or unblocks them.

### Activity log

![The Activity log screen: a filterable table of events with time, action, outcome, the user who acted, the user or object it was about, and details.](screenshots/admin-activity.png)

The activity log records who did what in eduLIMS, with filters to narrow it
down.

### System

![The System screen: a card leading to the identity providers and a read-only summary of each enabled provider with its protocol, redirect URI, role claim and role map.](screenshots/admin-system.png)

The System screen leads to the identity providers and summarises how each
enabled one signs people in.
