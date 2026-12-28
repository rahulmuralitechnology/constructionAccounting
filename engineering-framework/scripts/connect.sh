#!/usr/bin/env bash
# SPDX-License-Identifier: Apache-2.0
# Connect a project to the Engineering Framework (framework Section 45).
#   scripts/connect.sh <project-dir> [--stack python|node|java|none] [--ref <commit-or-branch>]
#                      [--source <path-or-url>] [--prefix engineering-framework]
# Run it from a clone of the framework. In <project-dir> (an existing Git repository with a clean
# working tree) it, in one commit:
#   1. vendors the framework at ONE exact commit with `git subtree add --squash` into <prefix>/;
#   2. writes .engineering-framework.json recording that commit and its VERSION;
#   3. adds .github/workflows/ci.yml for the stack (if absent) and framework-update.yml, both
#      pinned to the same commit and pointing at <prefix>/scripts;
#   4. adds the framework section to CLAUDE.md (creates CLAUDE.md from the template if absent);
#   5. installs the framework's Claude Code skills into .claude/skills/ (keeps customized ones).
# Defaults: --source is this framework clone, --ref is its HEAD (must already be pushed),
# --stack none. The manifest's update source is $FRAMEWORK_REPOSITORY or the GitHub URL below.
set -euo pipefail
root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
REPO_URL="${FRAMEWORK_REPOSITORY:-https://github.com/rahulmuralitechnology/engineering-framework.git}"
WORKFLOW_REPO="${FRAMEWORK_WORKFLOW_REPOSITORY:-rahulmuralitechnology/engineering-framework}"
project="${1:?usage: connect.sh <project-dir> [--stack ...] [--ref ...] [--source ...] [--prefix ...]}"; shift
stack=none; ref=""; source="$root"; prefix=engineering-framework
while [ $# -gt 0 ]; do
  case "$1" in
    --stack) stack="$2"; shift 2 ;;
    --ref) ref="$2"; shift 2 ;;
    --source) source="$2"; shift 2 ;;
    --prefix) prefix="$2"; shift 2 ;;
    *) echo "unknown option $1"; exit 2 ;;
  esac
done
case "$stack" in python|node|java|none) ;; *) echo "--stack must be python, node, java or none"; exit 2 ;; esac
cd "$project"
git rev-parse --is-inside-work-tree >/dev/null 2>&1 || { echo "$project is not a Git repository"; exit 2; }
[ -z "$(git status --porcelain)" ] || { echo "Working tree in $project is not clean; commit or stash first."; exit 2; }
[ ! -e "$prefix" ] || { echo "$prefix/ already exists; use the framework update workflow instead."; exit 2; }

if [ -z "$ref" ]; then ref="$(git -C "$source" rev-parse HEAD)"; fi
git fetch --quiet --no-tags "$source" "$ref" 2>/dev/null || git fetch --quiet --no-tags "$source" HEAD
sha="$(git rev-parse 'FETCH_HEAD^{commit}')"
if [[ "$ref" =~ ^[0-9a-f]{40}$ ]] && [ "$sha" != "$ref" ]; then
  echo "Fetched $sha but --ref was $ref; pass a branch, or a commit the source can serve."; exit 2
fi
version="$(git show "$sha:VERSION")"
git subtree add --prefix="$prefix" "$sha" --squash \
  -m "chore(framework): add $prefix/ at $version (${sha:0:12})" >/dev/null

cat > .engineering-framework.json <<JSON
{
  "repository": "$REPO_URL",
  "workflow_repository": "$WORKFLOW_REPO",
  "track": "production",
  "prefix": "$prefix",
  "version": "$version",
  "commit": "$sha",
  "workflow_commit": "$sha",
  "update_policy": "pull-request"
}
JSON

branch="$(git symbolic-ref --short HEAD 2>/dev/null || echo main)"
mkdir -p .github/workflows
pin() {  # $1 template, $2 destination
  sed -e "s#<FRAMEWORK_COMMIT_SHA>#$sha#g" \
      -e "s#framework-scripts-dir: scripts#framework-scripts-dir: $prefix/scripts#" \
      -e "s#branches: \[main\]#branches: [$branch]#g" "$1" > "$2"
}
if [ "$stack" != none ]; then
  if [ -e .github/workflows/ci.yml ]; then
    echo "NOTE: .github/workflows/ci.yml exists; not replaced. Add the jobs from $prefix/templates/github/workflows/$stack-ci.yml."
  else
    pin "$prefix/templates/github/workflows/$stack-ci.yml" .github/workflows/ci.yml
  fi
fi
pin "$prefix/templates/github/workflows/framework-update.yml" .github/workflows/framework-update.yml
pin "$prefix/templates/github/workflows/merge-authority.yml" .github/workflows/merge-authority.yml

# CLAUDE.md: create it if missing, then add or refresh the framework and operating-mode
# sections (autonomous by default; see operating_mode in the manifest and Section 45.3).
python3 "$prefix/scripts/claude_md.py" --root .

# Claude Code skills (feature delivery, audit, security review, release readiness, AI evaluation).
# Idempotent: existing project skills with the same name are kept, never overwritten.
python3 "$prefix/scripts/install_skills.py" --project . --source "$prefix/templates/skills"

git add -A
git -c user.name="${GIT_AUTHOR_NAME:-framework-connect}" -c user.email="${GIT_AUTHOR_EMAIL:-connect@example.invalid}" \
  commit -q -m "chore(framework): pin manifest, workflows and CLAUDE.md to $version (${sha:0:12})"
python3 "$prefix/scripts/framework_check.py" --root .
echo "Connected $(pwd) to framework $version ($sha) at $prefix/."
echo "Next: open Claude Code here and ask for anything; CLAUDE.md tells it how to work."
