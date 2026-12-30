#!/usr/bin/env bash
# scripts/report-rates-issue.sh: files the weekly rate check's report.
#
#   bash scripts/report-rates-issue.sh report.md
#
# Opens one issue titled "Exchange rate check failed". If that issue is still
# open, it adds a comment instead, so a long outage doesn't pile up issues.
# Needs the gh command and GH_TOKEN; RUN_URL, if set, links the run.
set -euo pipefail

TITLE='Exchange rate check failed'
body="$(cat "$1")"
[ -n "${RUN_URL:-}" ] && body="$body

Run: $RUN_URL"

open=$(gh issue list --state open --search "in:title \"$TITLE\"" --json number,title \
  --jq "map(select(.title == \"$TITLE\")) | first | .number // empty")

if [ -n "$open" ]; then
  gh issue comment "$open" --body "$body"
else
  gh issue create --title "$TITLE" --body "$body"
fi
