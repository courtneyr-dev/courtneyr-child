#!/usr/bin/env bash
# Run PHP tests, by default every tests/php/*-test.php. Fails if a test exits nonzero, skips a check
# or runs no check. Checks are counted by count-check.php, not by reading what a test prints.
set -uo pipefail
[ $# -gt 0 ] || set -- "$(dirname "$0")"/*-test.php
CR_CHECK_COUNT_FILE=$(mktemp)
export CR_CHECK_COUNT_FILE
trap 'rm -f "$CR_CHECK_COUNT_FILE"' EXIT
failed=0
total=0
checks=0
for test in "$@"; do
  total=$((total + 1))
  status=0
  : > "$CR_CHECK_COUNT_FILE"
  output=$(php "$test" 2>&1) || status=$?
  ran=$(grep -c '^1$' "$CR_CHECK_COUNT_FILE" || true)
  checks=$((checks + ran))
  if [ "$status" -ne 0 ]; then
    echo "::error file=$test::exited $status"
    printf '%s\n' "$output"
    failed=$((failed + 1))
  elif printf '%s\n' "$output" | grep -q '^SKIP'; then
    echo "::error file=$test::skipped a check"
    printf '%s\n' "$output" | grep '^SKIP'
    failed=$((failed + 1))
  elif [ "$ran" -eq 0 ]; then
    echo "::error file=$test::ran no checks (its assertion helper never required count-check.php)"
    printf '%s\n' "$output"
    failed=$((failed + 1))
  fi
  echo "$test: $ran checks"
done
echo "$total test files, $checks checks, $failed failed, skipped or empty"
[ "$total" -gt 0 ] && [ "$checks" -gt 0 ] && [ "$failed" -eq 0 ]
