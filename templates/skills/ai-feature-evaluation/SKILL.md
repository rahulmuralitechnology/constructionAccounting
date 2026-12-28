---
name: ai-feature-evaluation
description: Use when building or changing a feature that calls, embeds, fine-tunes or retrieves for an AI/LLM model, or when changing prompts, models, tools or retrieval configuration.
---

# AI feature evaluation

Follows framework Section 33.

## Steps

1. **Define.** Set out the task, the success metrics, the unacceptable failure modes and the latency and cost budgets.
2. **Inventory.** Record the model ID (pinned, not an alias), prompts, tools, retrieval config, datasets and their provenance in `docs/17-ai-engineering/prompt-and-model-registry.md`.
3. **Evaluation suite.** Representative, edge and adversarial cases (prompt injection, jailbreak, data exfiltration, harmful output) with expected properties.
4. **Run evaluations** before and after the change against the release thresholds in framework Section 33.4.1. Block the change if any blocking threshold fails. Accepting a regression needs an exception approved by the AI system owner. If you use model-graded evaluation, state its limitations.
5. **RAG (if used).** Measure retrieval quality and groundedness separately, and verify document-level access control.
6. **Output safety.** Validate structured outputs against schemas. Model output never triggers irreversible actions without validation and, for high-impact actions, human confirmation.
7. **Privacy.** Confirm a lawful basis and contractual permission before sending data to providers, and redact logs.
8. **Monitoring and fallback.** Define quality, drift, cost and latency monitoring, and test the fallback path.
9. **Human oversight.** For decisions that affect people, check that each oversight control (trigger, reviewer, interface, service level, audit, monitoring) is defined and works (Section 33.9).

## Report

Include the evaluation results table (before and after), regressions, security test results, cost and latency against budget, the fallback test result, and open risks.
