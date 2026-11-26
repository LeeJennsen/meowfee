#!/usr/bin/env bash
# Auto-deploy: keep this server on the newest master that passed CI.
#
# Run every 2 minutes by deploy/meowfee-autodeploy.timer (see deploy/README.md).
# Each run:
#   1. fetches origin/master; stops if there's nothing new
#   2. waits until every GitHub check on that commit has passed (skips it if one failed)
#   3. fast-forwards, rebuilds and restarts with compose.small.yaml
#   4. if the app isn't healthy within 4 minutes, goes back to the previous commit
#      and remembers the bad one so it isn't retried
# Every run also keeps the website's Android download current (sync_apk): when a newer GitHub
# release exists, its APK goes to downloads/ (served at meowfee.com/download/meowfee.apk).
#
# Needs: gh logged in (gh auth login), docker, jq, flock. Never touches .env or data.
# Logs: journalctl -u meowfee-autodeploy -n 50
#
# The whole script is one function, read completely before it runs, because step 3
# can replace this very file.
set -euo pipefail

main() {
  local repo_dir compose state_dir failed_file repo
  repo_dir=$(cd "$(dirname "$0")/.." && pwd)
  compose=(docker compose -f "$repo_dir/${MEOWFEE_COMPOSE_FILE:-compose.small.yaml}")
  state_dir="${XDG_STATE_HOME:-$HOME/.local/state}/meowfee"
  failed_file="$state_dir/failed-commit"
  mkdir -p "$state_dir"
  cd "$repo_dir"

  # One run at a time: a build can take longer than the 2-minute interval.
  exec 9>"$state_dir/autodeploy.lock"
  flock -n 9 || { echo "another run is still going; skipping"; return 0; }

  sync_apk "$repo_dir/downloads" || echo "APK download update failed; trying again next run"

  git fetch -q origin master
  local current target
  current=$(git rev-parse HEAD)
  target=$(git rev-parse origin/master)
  [[ $current == "$target" ]] && return 0

  if [[ -f $failed_file && $(cat "$failed_file") == "$target" ]]; then
    return 0  # already tried and rolled back; wait for a newer commit
  fi
  if ! git merge-base --is-ancestor "$current" "$target"; then
    echo "local commits not on origin/master; not deploying (fix by hand)"
    return 0
  fi
  if [[ -n $(git status --porcelain --untracked-files=no) ]]; then
    echo "tracked files were edited on the server; not deploying (git status to see them)"
    return 0
  fi

  # CI must have passed: every check on the commit completed with success/skipped/neutral.
  # A check that was re-run counts by its latest attempt (an earlier failed try doesn't).
  repo=$(gh repo view --json nameWithOwner -q .nameWithOwner)
  local checks total pending failed
  checks=$(gh api "repos/$repo/commits/$target/check-runs?per_page=100" \
    | jq '{check_runs: (.check_runs | group_by(.name) | map(max_by(.id)))}')
  total=$(jq '.check_runs | length' <<<"$checks")
  pending=$(jq '[.check_runs[] | select(.status != "completed")] | length' <<<"$checks")
  failed=$(jq '[.check_runs[] | select(.status == "completed" and (.conclusion | IN("success","skipped","neutral") | not))] | length' <<<"$checks")
  local short=${target:0:7}
  if (( failed > 0 )); then
    # not remembered as failed: if the checks are re-run and pass, this commit still deploys
    echo "$short: CI failed; not deploying (re-run the checks, or push a fix)"
    return 0
  fi
  if (( total == 0 || pending > 0 )); then
    echo "$short: waiting for CI ($pending of $total checks still running)"
    return 0
  fi

  echo "deploying ${current:0:7} -> $short: $(git log -1 --format=%s "$target")"
  local caddy_changed=0
  git diff --quiet "$current" "$target" -- Caddyfile || caddy_changed=1
  git merge -q --ff-only "$target"
  if up_and_healthy; then
    # Caddy keeps the Caddyfile it started with (a mounted file is pinned): restart it for a new one
    (( caddy_changed )) && { "${compose[@]}" restart caddy >/dev/null 2>&1 || echo "caddy restart failed"; }
    echo "$short is live"
    rm -f "$failed_file"
    docker image prune -f >/dev/null || true
    return 0
  fi

  echo "$short did not become healthy; rolling back to ${current:0:7}"
  "${compose[@]}" logs app --tail 40 --no-log-prefix 2>&1 | tail -40 || true
  echo "$target" >"$failed_file"
  git reset -q --hard "$current"
  if up_and_healthy; then
    echo "rolled back to ${current:0:7}"
  else
    echo "ROLLBACK ALSO UNHEALTHY: check by hand (docker compose -f compose.small.yaml logs app)"
  fi
  return 1
}

# The newest GitHub release's APK, for the website: downloads/meowfee-<version>.apk, a copy as
# meowfee.apk (the link that never changes) and latest.json (version, size, date, SHA-256), which
# the site reads to show them. The two newest versions are kept.
sync_apk() {
  local dir=$1 repo rel tag version have id name tmp
  mkdir -p "$dir"
  repo=$(gh repo view --json nameWithOwner -q .nameWithOwner) || { echo "sync_apk: can't read the repo name" >&2; return 1; }
  # plain API calls: they work with any gh version
  rel=$(gh api "repos/$repo/releases/latest" 2>/dev/null) || return 0   # no release yet
  tag=$(jq -r .tag_name <<<"$rel")
  version=${tag#v}
  id=$(jq -r '[.assets[] | select((.name | endswith(".apk")) and (.name | contains("debug") | not))][0].id // empty' <<<"$rel")
  [[ -n $id ]] || return 0
  have=$(jq -r '.version // empty' "$dir/latest.json" 2>/dev/null || true)
  [[ $have == "$version" && -f $dir/meowfee.apk ]] && return 0
  tmp="$dir/.download.apk"
  gh api -H "Accept: application/octet-stream" "repos/$repo/releases/assets/$id" >"$tmp" || { rm -f "$tmp"; echo "sync_apk: download of $tag failed" >&2; return 1; }
  [[ -s $tmp ]] || { rm -f "$tmp"; return 1; }
  local size sha
  size=$(stat -c %s "$tmp")
  sha=$(sha256sum "$tmp" | cut -d' ' -f1)
  cp "$tmp" "$dir/meowfee-$version.apk"
  mv -f "$tmp" "$dir/meowfee.apk"
  jq -n --arg v "$version" --arg f "meowfee-$version.apk" --argjson s "$size" --arg h "$sha" \
    --arg d "$(jq -r .published_at <<<"$rel")" \
    '{version: $v, file: $f, url: "/download/meowfee.apk", size: $s, sha256: $h, published: $d}' >"$dir/.latest.json.new"
  mv -f "$dir/.latest.json.new" "$dir/latest.json"
  { ls -1t "$dir"/meowfee-*.apk 2>/dev/null | tail -n +3 | xargs -r rm -f; } || true
  echo "website download: Android app $version"
}

# Build, start, and wait up to 4 minutes for the app's health check.
up_and_healthy() {
  "${compose[@]}" up -d --build --remove-orphans || true
  local id status
  for _ in $(seq 48); do
    id=$("${compose[@]}" ps -q app)
    status=$(docker inspect -f '{{.State.Health.Status}}' "$id" 2>/dev/null || echo none)
    [[ $status == healthy ]] && { "${compose[@]}" up -d >/dev/null 2>&1 || true; return 0; }
    sleep 5
  done
  return 1
}

main "$@"; exit $?
