<!-- Generated from FRAMEWORK.md by scripts/split_framework.py. Do not edit; edit the framework file and re-run the script. -->

# SECTION 26 — REQUIRED PROJECT DIRECTORY STRUCTURE

Create a documentation structure appropriate to the project.

Suggested baseline:

project-root/
|
|-- CLAUDE.md
|-- README.md
|-- CONTRIBUTING.md
|-- SECURITY.md
|-- CHANGELOG.md
|-- .gitignore
|-- .editorconfig
|-- .env.example
|
|-- .claude/
|   |-- settings.json
|   |-- rules/
|   |-- agents/
|   |-- skills/
|   |-- commands/
|
|-- docs/
|   |-- 00-project-audit/          (Modes B and C)
|   |-- 01-requirements/
|   |-- 02-project-management/
|   |-- 03-architecture/
|   |-- 04-development/
|   |-- 05-data-and-integration/
|   |-- 06-ui-ux/
|   |-- 07-testing/
|   |-- 08-security/
|   |-- 09-supply-chain/
|   |-- 10-devops/
|   |-- 11-operations/
|   |-- 12-configuration-management/
|   |-- 13-compliance/
|   |-- 14-governance/
|   |-- 15-release/
|   |-- 16-maintenance/
|   |-- 17-ai-engineering/         (when AI is used)
|   |-- evidence/
|
|-- src/
|-- tests/
|-- scripts/
|-- infrastructure/
|-- security/
|-- test-results/
|-- reports/

Adapt this structure to the project. Do not create empty or unnecessary directories merely to satisfy the template.

---
