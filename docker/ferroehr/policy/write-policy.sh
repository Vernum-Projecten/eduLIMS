#!/bin/sh
# SPDX-FileCopyrightText: Ruben Talstra
# SPDX-License-Identifier: Apache-2.0
#
# Writes eduLIMS's right to commit into FerroEHR's party store: the AGENT that
# carries eduLIMS's client id and the ROLE whose `commit_composition` grant
# names the origin `device`, the analyser identifier issuer, the template
# eduLIMS-lab.v1 and the one facility eduLIMS writes at (FerroEHR book
# v6.0.0-rc7, operational-policy.md, "What a system client may do";
# policy-examples.md, "A system client"). FerroEHR 6.0 keeps this policy in
# the CDR; `ferroehr party-binding grant` cannot write the facility CLUSTER,
# so an administrator writes both parties through the Demographic API (#432).
#
# FerroEHR assigns the uids, and AQL over the party store needs a grant of its
# own, so the script keeps the uids it wrote in $STATE_DIR (agent, role). On a later
# run it reads that ROLE back: 200 means the grant is there and nothing is
# written; 404, or no state, writes both parties again. Any other answer stops
# the script with its status.
#
# Environment (all required): TOKEN_URL, ADMIN_CLIENT_ID, ADMIN_CLIENT_SECRET
# (a client whose token holds FerroEHR's admin role and its product scope),
# DEMOGRAPHIC_URL (FerroEHR's .../openehr/v1/demographic), ISSUER and
# CLIENT_ID (eduLIMS's client), FACILITY_ISSUER, FACILITY_ID and STATE_DIR (a
# writable directory that lives as long as FerroEHR's database). It prints
# status codes and uids, never a token.
set -eu

for name in TOKEN_URL ADMIN_CLIENT_ID ADMIN_CLIENT_SECRET DEMOGRAPHIC_URL ISSUER \
  CLIENT_ID FACILITY_ISSUER FACILITY_ID STATE_DIR; do
  eval "value=\${$name:-}"
  if [ -z "$value" ]; then
    echo "write-policy: $name is not set" >&2
    exit 2
  fi
done

here=$(dirname "$0")
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT

# The access token, without printing it.
curl -sS --fail-with-body -o "$work/token.json" \
  --data-urlencode grant_type=client_credentials \
  --data-urlencode "client_id=$ADMIN_CLIENT_ID" \
  --data-urlencode "client_secret=$ADMIN_CLIENT_SECRET" \
  "$TOKEN_URL" >/dev/null
token=$(sed -n 's/.*"access_token"[[:space:]]*:[[:space:]]*"\([^"]*\)".*/\1/p' "$work/token.json")
if [ -z "$token" ]; then
  echo "write-policy: the token answer holds no access_token" >&2
  exit 1
fi

# A ROLE written before: read it back.
if [ -s "$STATE_DIR/role" ]; then
  role=$(cat "$STATE_DIR/role")
  status=$(curl -sS -o /dev/null -w '%{http_code}' \
    -H "Authorization: Bearer $token" "$DEMOGRAPHIC_URL/role/$role")
  case "$status" in
    200)
      echo "write-policy: the grant is there (ROLE $role)"
      exit 0
      ;;
    404) echo "write-policy: ROLE $role is gone; writing the grant again" ;;
    *)
      echo "write-policy: reading ROLE $role answered $status" >&2
      exit 1
      ;;
  esac
fi

# render <template> <agent uid>: the template with its ${NAME} placeholders filled.
render() {
  sed -e "s|\${AGENT_UID}|$2|g" \
    -e "s|\${ISSUER}|$ISSUER|g" -e "s|\${CLIENT_ID}|$CLIENT_ID|g" \
    -e "s|\${FACILITY_ISSUER}|$FACILITY_ISSUER|g" -e "s|\${FACILITY_ID}|$FACILITY_ID|g" "$1"
}

# create <kind> <agent uid>: POST the party and print the uid of its version
# container, read from the Location header (ITS-REST 1.1.0, `201 Created`).
create() {
  render "$here/$1.json.template" "$2" >"$work/$1.json"
  status=$(curl -sS -D "$work/$1.headers" -o "$work/$1.answer" -w '%{http_code}' -X POST \
    -H "Authorization: Bearer $token" -H 'Content-Type: application/json' \
    --data-binary "@$work/$1.json" "$DEMOGRAPHIC_URL/$1")
  if [ "$1" = agent ] && [ "$status" = 409 ]; then
    echo "write-policy: FerroEHR holds an AGENT for $CLIENT_ID that $STATE_DIR does not name;" \
      "the state volume was removed without FerroEHR's database. Reset both." >&2
    exit 1
  fi
  if [ "$status" != 201 ]; then
    echo "write-policy: $1 answered $status" >&2
    cat "$work/$1.answer" >&2
    echo >&2
    exit 1
  fi
  uid=$(tr -d '\r' <"$work/$1.headers" | sed -n 's|^[Ll]ocation:.*/\([^/]*\)$|\1|p' | sed 's/::.*//')
  if [ -z "$uid" ]; then
    echo "write-policy: the $1 answer names no Location" >&2
    exit 1
  fi
  echo "$uid"
}

# An AGENT written by a run that stopped before its ROLE is used again, so a
# retry never gives the client a second AGENT.
agent=""
if [ -s "$STATE_DIR/agent" ]; then
  agent=$(cat "$STATE_DIR/agent")
  status=$(curl -sS -o /dev/null -w '%{http_code}' \
    -H "Authorization: Bearer $token" "$DEMOGRAPHIC_URL/agent/$agent")
  case "$status" in
    200) echo "write-policy: AGENT $agent is there" ;;
    404) agent="" ;;
    *)
      echo "write-policy: reading AGENT $agent answered $status" >&2
      exit 1
      ;;
  esac
fi
if [ -z "$agent" ]; then
  agent=$(create agent "")
  echo "$agent" >"$STATE_DIR/agent"
  echo "write-policy: AGENT $agent written"
fi
role=$(create role "$agent")
echo "write-policy: ROLE $role written"
echo "$role" >"$STATE_DIR/role"
