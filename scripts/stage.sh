# Sourced by the `check` and `check:full` mise tasks: `stage <name> <command...>` runs one stage of the suite
# and times it. Locally the time is printed after the stage; in GitHub Actions it is also added to the job
# summary as a table row, so a stage that grows slow shows up on every run (see "Test tiers" in the Developer
# Guide's Commands page).

stage() {
  local name=$1
  shift
  echo "==> $name"
  local start=$SECONDS
  "$@"
  local took=$((SECONDS - start))
  echo "    $name: ${took}s"
  if [ -n "${GITHUB_STEP_SUMMARY:-}" ]; then
    if ! grep -q '^| Stage |' "$GITHUB_STEP_SUMMARY" 2>/dev/null; then
      printf '### Stage timings\n\n| Stage | Time |\n| --- | --: |\n' >> "$GITHUB_STEP_SUMMARY"
    fi
    echo "| $name | ${took}s |" >> "$GITHUB_STEP_SUMMARY"
  fi
}
