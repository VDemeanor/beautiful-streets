#!/usr/bin/env bash
# Rebuild and restart the app in place (used in the Codespace after `git pull`).
set -euo pipefail
npm ci
npm run build
pkill -f "next start" || true
pkill -f next-server || true
(setsid nohup npm start > /tmp/beautiful-streets.log 2>&1 &)
# Keep itself up to date from here on, so new versions arrive without anyone typing.
pgrep -f "scripts/auto-update.sh" > /dev/null || (setsid nohup bash scripts/auto-update.sh > /tmp/beautiful-streets-update.log 2>&1 &)
sleep 3
echo "Beautiful Streets restarted."
