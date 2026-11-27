#!/usr/bin/env bash
# Keeps the Codespace's copy of the app up to date on its own: once a minute it
# checks GitHub, and when there is a newer version it pulls, rebuilds and
# restarts. Started when the Codespace starts and by scripts/update.sh.
cd "$(dirname "$0")/.."
while true; do
  sleep 60
  git fetch -q origin main 2>/dev/null || continue
  if [ "$(git rev-parse HEAD)" != "$(git rev-parse origin/main)" ]; then
    echo "$(date -u +%FT%TZ) updating to $(git rev-parse --short origin/main)"
    # Only fast-forward; never touch local edits.
    git merge -q --ff-only origin/main && bash scripts/update.sh || echo "update failed"
  fi
done
