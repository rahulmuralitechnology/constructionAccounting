#!/usr/bin/env bash
# Upgrade test for the Framework Update Manager (framework Section 45.2).
# 1. Scaffolds a project connected to THIS framework commit (scripts/adopt.sh).
# 2. Builds a synthetic newer framework (a local clone with a breaking 2.0.0 release, then a
#    non-breaking 2.1.0 release) and runs the project's own vendored updater against it.
# 3. Asserts: subtree, manifest and workflow pins all move to the new commit together; the
#    migration report and breaking flag are right; a second run is a no-op; drift is rejected.
# Needs: git, python3. Runs entirely locally (no network, no GitHub).
set -euo pipefail
root="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
work="$(mktemp -d)"
proj="$work/project"; next="$work/framework-next"
fails=0
ok()   { echo "OK:   $*"; }
bad()  { echo "FAIL: $*"; fails=$((fails + 1)); }
expect() { if eval "$2"; then ok "$1"; else bad "$1"; fi; }
manifest() { python3 -c "import json,sys;print(json.load(open('$proj/.engineering-framework.json'))['$1'])"; }
export GIT_AUTHOR_NAME=t GIT_AUTHOR_EMAIL=t@example.invalid GIT_COMMITTER_NAME=t GIT_COMMITTER_EMAIL=t@example.invalid

echo "=== scaffold a project at framework $(git -C "$root" rev-parse --short HEAD)"
"$root/scripts/adopt.sh" python "$proj" >/dev/null
start_commit="$(manifest commit)"; start_version="$(manifest version)"
expect "framework-version gate passes after connect" "python3 '$proj/engineering-framework/scripts/framework_check.py' --root '$proj' >/dev/null"
for skill in "$root"/templates/skills/*/; do
  name="$(basename "$skill")"
  expect "skill installed: $name" "cmp -s '$skill/SKILL.md' '$proj/.claude/skills/$name/SKILL.md'"
done
# The project customizes one skill; an update must never overwrite it.
echo "Project-specific rule: always run the smoke suite." >> "$proj/.claude/skills/security-review/SKILL.md"
git -C "$proj" commit -qam "Customize security-review skill"

echo "=== build a synthetic breaking release (next major)"
git clone -q "$root" "$next"
git -C "$next" checkout -q -B production "$start_commit"
major="${start_version%%.*}"; v2="$((major + 1)).0.0"; v21="$((major + 1)).1.0"
echo "$v2" > "$next/VERSION"
printf '# Changelog\n\n## [%s] – 2099-01-01\n\n### Breaking\n- Synthetic breaking change for the upgrade test.\n\n### Added\n- templates/NEW-IN-NEXT.md\n\n' "$v2" > "$work/head.md"
tail -n +2 "$next/CHANGELOG.md" >> "$work/head.md" && mv "$work/head.md" "$next/CHANGELOG.md"
echo "new file" > "$next/templates/NEW-IN-NEXT.md"
echo "- Improved step added in $v2." >> "$next/templates/skills/feature-delivery/SKILL.md"
echo "- Framework change to security review in $v2." >> "$next/templates/skills/security-review/SKILL.md"
mkdir -p "$next/templates/skills/new-skill"
printf -- '---\nname: new-skill\ndescription: Added in %s.\n---\n\n# New skill\n' "$v2" > "$next/templates/skills/new-skill/SKILL.md"
git -C "$next" add -A && git -C "$next" commit -q -m "release $v2"
v2_commit="$(git -C "$next" rev-parse HEAD)"

run_update() {
  (cd "$proj" && git switch -q -C automation/framework-update \
    && GITHUB_OUTPUT="$work/out" python3 engineering-framework/scripts/framework_update.py \
         --root . --remote "$next" --ref production --report "$work/report.md" >"$work/log" 2>&1)
}
out() { grep "^$1=" "$work/out" | tail -1 | cut -d= -f2; }

echo "=== update to $v2"
: > "$work/out"
if run_update; then ok "updater ran"; else bad "updater failed"; cat "$work/log"; fi
expect "reports updated=true"            '[ "$(out updated)" = true ]'
expect "flags breaking=true"             '[ "$(out breaking)" = true ]'
expect "manifest commit is new commit"   '[ "$(manifest commit)" = "$v2_commit" ]'
expect "manifest version is $v2"         '[ "$(manifest version)" = "$v2" ]'
expect "subtree VERSION is $v2"          '[ "$(cat "$proj/engineering-framework/VERSION")" = "$v2" ]'
expect "subtree has the new file"        '[ -f "$proj/engineering-framework/templates/NEW-IN-NEXT.md" ]'
expect "reusable workflows unchanged"    '[ "$(out workflows_changed)" = false ]'
expect "workflow files untouched"        '[ -z "$(git -C "$proj" diff --name-only main -- .github/workflows)" ]'
expect "workflow_commit kept"            '[ "$(manifest workflow_commit)" = "$start_commit" ]'
expect "report flags breaking"           'grep -q "Breaking change: \*\*YES" "$work/report.md"'
expect "report includes changelog"       'grep -q "Synthetic breaking change" "$work/report.md"'
expect "consistency gate passes"         "python3 '$proj/engineering-framework/scripts/framework_check.py' --root '$proj' >/dev/null"
expect "application code untouched"      '[ -z "$(git -C "$proj" diff --name-only main -- src tests docs)" ]'
expect "new skill installed"             '[ -f "$proj/.claude/skills/new-skill/SKILL.md" ]'
expect "unmodified skill updated"        'cmp -s "$next/templates/skills/feature-delivery/SKILL.md" "$proj/.claude/skills/feature-delivery/SKILL.md"'
expect "customized skill kept"           'grep -q "Project-specific rule" "$proj/.claude/skills/security-review/SKILL.md" && ! grep -q "Framework change to security review" "$proj/.claude/skills/security-review/SKILL.md"'
expect "report lists skill outcomes"     'grep -q "installed   .claude/skills/new-skill" "$work/report.md" && grep -q "WARNING customized .claude/skills/security-review" "$work/report.md"'
expect "skills committed with the pins"  '[ -z "$(git -C "$proj" status --porcelain)" ]'

echo "=== second run is a no-op"
: > "$work/out"; run_update || bad "updater failed on no-op"
expect "reports updated=false"           '[ "$(out updated)" = false ]'

echo "=== non-breaking release $v21 that changes a reusable workflow"
echo "$v21" > "$next/VERSION"
echo "# changed in $v21" >> "$next/.github/workflows/reusable-secret-scan.yml"
printf '# Changelog\n\n## [%s] – 2099-02-01\n\n### Added\n- Minor synthetic improvement.\n\n' "$v21" > "$work/head.md"
tail -n +2 "$next/CHANGELOG.md" >> "$work/head.md" && mv "$work/head.md" "$next/CHANGELOG.md"
git -C "$next" add -A && git -C "$next" commit -q -m "release $v21"
: > "$work/out"; run_update || { bad "updater failed for $v21"; cat "$work/log"; }
expect "minor update applied"            '[ "$(manifest version)" = "$v21" ]'
expect "minor update not breaking"       '[ "$(out breaking)" = false ]'
expect "reports workflows_changed=true"  '[ "$(out workflows_changed)" = true ]'
v21_commit="$(git -C "$next" rev-parse HEAD)"
expect "all workflow pins moved"         '! grep -h "engineering-framework/.github/workflows" "$proj"/.github/workflows/*.yml | grep -vq "@$v21_commit"'
expect "workflow_commit moved"           '[ "$(manifest workflow_commit)" = "$v21_commit" ]'
expect "ci.yml can be dispatched"        'grep -q "workflow_dispatch" "$proj/.github/workflows/ci.yml"'
expect "update job may start CI"         'grep -q "actions: write" "$proj/.github/workflows/framework-update.yml"'
expect "upgrade committed"               '[ -z "$(git -C "$proj" status --porcelain)" ]'
expect "consistency gate still passes"   "python3 '$proj/engineering-framework/scripts/framework_check.py' --root '$proj' >/dev/null"

echo "=== drift must be rejected"
cp "$proj/.github/workflows/ci.yml" "$work/ci.bak"
sed -i "0,/@[0-9a-f]\{40\}/s//@$start_commit/" "$proj/.github/workflows/ci.yml"
expect "hand-edited pin is rejected"     "! python3 '$proj/engineering-framework/scripts/framework_check.py' --root '$proj' >/dev/null 2>&1"
cp "$work/ci.bak" "$proj/.github/workflows/ci.yml"
cp "$proj/.engineering-framework.json" "$work/m.bak"
python3 - "$proj/.engineering-framework.json" <<'PY'
import json, sys
p = sys.argv[1]; m = json.load(open(p)); m["version"] = "0.0.1"; json.dump(m, open(p, "w"))
PY
expect "edited manifest version is rejected" "! python3 '$proj/engineering-framework/scripts/framework_check.py' --root '$proj' >/dev/null 2>&1"
cp "$work/m.bak" "$proj/.engineering-framework.json"
echo "tampered" >> "$proj/engineering-framework/VERSION"
expect "edited vendored VERSION is rejected" "! python3 '$proj/engineering-framework/scripts/framework_check.py' --root '$proj' >/dev/null 2>&1"
git -C "$proj" checkout -q -- engineering-framework/VERSION

echo "=== existing project that already has its own Claude Code skills"
existing="$work/existing"
mkdir -p "$existing/src" "$existing/.claude/skills/feature-delivery" "$existing/.claude/skills/our-skill"
echo "def legacy(): return 1" > "$existing/src/app.py"
echo "Our own feature-delivery process." > "$existing/.claude/skills/feature-delivery/SKILL.md"
echo "Our team skill." > "$existing/.claude/skills/our-skill/SKILL.md"
git -C "$existing" init -q -b main && git -C "$existing" add -A && git -C "$existing" commit -qm init
"$root/scripts/connect.sh" "$existing" --stack none > "$work/connect.log" 2>&1 || { bad "connect failed"; cat "$work/connect.log"; }
expect "own same-name skill kept"        'grep -qx "Our own feature-delivery process." "$existing/.claude/skills/feature-delivery/SKILL.md"'
expect "own extra skill untouched"       'grep -qx "Our team skill." "$existing/.claude/skills/our-skill/SKILL.md"'
expect "other framework skills installed" '[ -f "$existing/.claude/skills/security-review/SKILL.md" ] && [ -f "$existing/.claude/skills/release-readiness/SKILL.md" ]'
expect "setup warned about the kept skill" 'grep -q "WARNING customized .claude/skills/feature-delivery" "$work/connect.log"'
expect "re-running the installer changes nothing" '(cd "$existing" && python3 engineering-framework/scripts/install_skills.py --source engineering-framework/templates/skills >/dev/null) && [ -z "$(git -C "$existing" status --porcelain)" ]'
expect "application code untouched"      'grep -qx "def legacy(): return 1" "$existing/src/app.py"'

echo "=== shallow clones (CI default) must fail with a clear fix"
git clone -q --depth 1 "file://$proj" "$work/shallow" 2>/dev/null
expect "shallow clone is rejected"           "! python3 '$work/shallow/engineering-framework/scripts/framework_check.py' --root '$work/shallow' >/dev/null 2>&1"
shallow_msg="$(python3 "$work/shallow/engineering-framework/scripts/framework_check.py" --root "$work/shallow" 2>&1 || true)"
expect "error message says fetch-depth: 0"   '[[ "$shallow_msg" == *"fetch-depth: 0"* ]]'
git clone -q "file://$proj" "$work/full" 2>/dev/null
expect "full clone passes"                   "python3 '$work/full/engineering-framework/scripts/framework_check.py' --root '$work/full' >/dev/null"

echo "=== downgrade must be refused"
git -C "$next" checkout -q -B production "$start_commit"
(cd "$proj" && git commit -qam wip --allow-empty >/dev/null 2>&1 || true)
: > "$work/out"
if run_update; then bad "downgrade was not refused"; else ok "downgrade refused"; fi

echo "Upgrade tests: $fails failure(s)"
[ "$fails" -eq 0 ]
