#!/usr/bin/env bash
# Deploys a commit on the server: fetch, check out, install, restart. Run on the server, or let the
# "Deploy to server" GitHub workflow run it over SSH.
#   bash deploy/update.sh            -> latest origin/master
#   bash deploy/update.sh <commit>   -> that commit (it must be on master)
set -euo pipefail
REPO="$(cd "$(dirname "$0")/.." && pwd)"
cd "$REPO"
export PATH="$HOME/.bun/bin:$PATH"

git fetch --quiet origin master --tags
REF="${1:-origin/master}"
SHA="$(git rev-parse --verify "$REF^{commit}")"
git merge-base --is-ancestor "$SHA" origin/master || { echo "$SHA is not on master; refusing to deploy."; exit 1; }

git checkout --quiet --detach "$SHA"
bun install --frozen-lockfile
pm2 startOrReload deploy/ecosystem.config.cjs --update-env
pm2 save
echo "Deployed $(git log -1 --format='%h %s')"
