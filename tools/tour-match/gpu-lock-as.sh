#!/usr/bin/env bash
# Runs a command while holding the repo's shared .gpu-lock (a mkdir mutex with an owner file), waiting for whoever
# holds it. Wrap every tsc, vite build and headless Chrome run in it:  bash gpu-lock-as.sh "<your name>" <command...>
ROOT="c:/Users/sumit/OneDrive/Desktop/Sumix Developers/1.On going project/hollow-creek"
LOCK="$ROOT/.gpu-lock"
OWNER="$1"
shift
waited=0
until mkdir "$LOCK" 2>/dev/null; do
  if [ $((waited % 60)) -eq 0 ]; then echo "[gpu-lock] held by: $(cat "$LOCK/owner" 2>/dev/null) - waiting"; fi
  sleep 5
  waited=$((waited + 5))
done
echo "$OWNER (pid $$): $*" > "$LOCK/owner"
trap 'rm -rf "$LOCK"' EXIT
cd "$ROOT" && "$@"
