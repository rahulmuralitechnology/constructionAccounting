#!/usr/bin/env bash
# SPDX-License-Identifier: Apache-2.0
# Scaffold a NEW project from a framework starter (framework Section 0, Mode A; Section 45).
#   scripts/adopt.sh <python|node|java> <target-dir> [--ref <commit-or-branch>] [--source <path-or-url>]
# Creates <target-dir> (empty, or a fresh repository with only README/LICENSE/.gitignore) with the
# starter project, as a Git repository, then runs
# scripts/connect.sh to vendor the framework (Git subtree), write the version manifest, add CI
# and update workflows pinned to the same commit, and add the CLAUDE.md framework section.
# Then:  <target-dir>/engineering-framework/scripts/gates/<stack>.sh <target-dir>
set -euo pipefail
stack="${1:?usage: adopt.sh <python|node|java> <target-dir> [connect options]}"
target="${2:?usage: adopt.sh <python|node|java> <target-dir> [connect options]}"
shift 2
root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
starter="$root/templates/starters/$stack"
[ -d "$starter" ] || { echo "Unknown stack '$stack' (expected python, node or java)"; exit 2; }
# The target may be empty, or a fresh repository holding only .git, README, LICENSE,
# .gitignore or .gitattributes (for example an empty clone of a new GitHub repository).
mkdir -p "$target"
unexpected="$(cd "$target" && ls -A | grep -vE '^(\.git|\.gitignore|\.gitattributes|README(\..*)?|LICEN[CS]E(\..*)?)$' || true)"
if [ -n "$unexpected" ]; then
  echo "Target '$target' already contains project files:"; echo "$unexpected" | sed 's/^/  /'
  echo "Use scripts/connect.sh for existing projects."; exit 2
fi
if [ -d "$target/.git" ] && [ -n "$(git -C "$target" status --porcelain)" ]; then
  echo "Target '$target' has uncommitted changes; commit or stash them first."; exit 2
fi
[ -f "$target/.gitignore" ] && cp "$target/.gitignore" "$target/.gitignore.existing"
(cd "$starter" && tar cf - --exclude=node_modules --exclude=reports --exclude=target \
  --exclude=__pycache__ --exclude=.mypy_cache --exclude=.ruff_cache --exclude=.pytest_cache \
  --exclude=.coverage --exclude='*.egg-info' .) | (cd "$target" && tar xf - --skip-old-files)
if [ -f "$target/.gitignore.existing" ]; then  # keep the existing .gitignore, add starter lines
  starter_lines="$(cat "$starter/.gitignore")"
  mv "$target/.gitignore.existing" "$target/.gitignore"
  while IFS= read -r line; do
    grep -qxF "$line" "$target/.gitignore" || echo "$line" >> "$target/.gitignore"
  done <<< "$starter_lines"
fi
(
  cd "$target"
  [ -d .git ] || git init -q -b main
  git add -A
  git -c user.name="framework-adopt" -c user.email="adopt@example.invalid" commit -q \
    -m "Scaffold $stack project from the Engineering Framework starter"
)
"$root/scripts/connect.sh" "$target" --stack "$stack" "$@"
echo "Next: $target/engineering-framework/scripts/gates/$stack.sh $target"
