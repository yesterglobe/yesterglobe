#!/bin/bash
# Fetches the newest images and restarts what has changed. The timer from setup.sh runs it.
set -euo pipefail
cd "$(dirname "$0")"
docker compose pull --quiet
docker compose up --detach --wait --remove-orphans
docker image prune --force > /dev/null
