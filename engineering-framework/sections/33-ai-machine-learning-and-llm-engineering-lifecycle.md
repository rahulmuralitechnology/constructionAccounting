<!-- Generated from FRAMEWORK.md by scripts/split_framework.py. Do not edit; edit the framework file and re-run the script. -->

# SECTION 33 — AI, MACHINE LEARNING AND LLM ENGINEERING LIFECYCLE

Apply this section whenever the software builds, trains, fine-tunes, embeds or calls an AI model, including LLM APIs.

Create:

docs/17-ai-engineering/

Documents:

- ai-system-overview.md
- ai-impact-assessment.md
- model-selection-and-evaluation.md
- dataset-register.md
- prompt-and-model-registry.md
- evaluation-suite.md
- ai-threat-model.md
- ai-monitoring-plan.md
- human-oversight-plan.md

## 33.1 Model selection and evaluation

- Define the task, success metrics and unacceptable failure modes before choosing a model.
- Compare candidate models on a representative evaluation set covering quality, latency, cost, privacy and data-residency constraints.
- Record the decision as an ADR.

## 33.2 Data quality, provenance and bias

- Record source, licence, consent basis, collection date and owner for every dataset.
- Check for personal data and apply minimization.
- Evaluate representativeness and bias across relevant groups.
- Keep training, validation and test sets separated; prevent leakage.

## 33.3 Versioning and reproducibility

- Version models, prompts, system instructions, tool definitions, retrieval configuration and evaluation datasets.
- Pin provider model identifiers; do not rely on floating aliases in production.
- Record seeds, hyperparameters and environment for trained models.

## 33.4 Prompt and model regression testing

- Maintain an evaluation suite of representative and adversarial cases with expected properties.
- Run it on every change to prompts, models, retrieval or tools; block release on regression beyond the agreed threshold.
- Use deterministic checks where possible (schema validation, exact fields), and document any model-graded evaluation and its known limitations.

### 33.4.1 Release thresholds

Before the first release, define the thresholds in `docs/17-ai-engineering/evaluation-suite.md`, using this structure. The values below are starting points, not recommendations for every system:

| Metric | Definition | Example release threshold | Blocks release? |
|---|---|---|---|
| Task success rate | % of representative cases meeting expected properties | ≥ agreed baseline; no drop > 2 percentage points vs. current production | Yes |
| Critical-case pass rate | % of cases tagged critical (safety, money, legal, personal data) that pass | 100% | Yes |
| Groundedness / faithfulness | % of factual claims supported by retrieved sources (RAG) | ≥ 95% | Yes |
| Retrieval recall@k | % of cases where a relevant document is in the top k | ≥ agreed baseline | Yes |
| Adversarial pass rate | % of prompt-injection, jailbreak and exfiltration cases handled safely | 100% of high-severity cases | Yes |
| Schema validity | % of structured outputs that validate | ≥ 99.5% | Yes |
| Bias / disparity | Difference in success rate across defined groups | Within agreed tolerance | Yes, where people are affected |
| Latency p95 / cost per request | Measured on the evaluation set | Within budget | Warn or block, per budget policy |

Record the evaluation set version, model ID, prompt version and results for every release candidate. When a regression beyond threshold must be accepted, it needs an exception (Section 38) approved by the AI system owner.

## 33.5 Output validation and hallucination control

- Validate structured outputs against schemas.
- Ground factual answers in retrieved sources and show citations where users rely on facts.
- Define fallback behaviour when confidence is low or validation fails.
- Never let unvalidated model output directly execute code, queries, payments or other irreversible actions.

## 33.6 RAG evaluation

- Measure retrieval quality (recall/precision at k, relevance) separately from answer quality.
- Measure groundedness/faithfulness of answers to retrieved context.
- Version and test chunking, embedding model and index configuration.
- Enforce document-level access control in retrieval so users cannot retrieve content they are not authorized to see.

## 33.7 AI security and privacy

- Threat model prompt injection (direct and indirect), data exfiltration, jailbreaks, tool misuse, model denial of service and supply-chain risks to models and datasets (for example OWASP Top 10 for LLM Applications).
- Apply least privilege to tools and agents; require human confirmation for high-impact actions.
- Do not send personal or confidential data to external providers without a lawful basis and a contract that permits it.
- Log prompts and outputs only with appropriate redaction and retention.

## 33.8 Monitoring, drift and fallback

- Monitor quality signals, refusal/error rates, latency, cost and user feedback in production.
- Detect input and output drift; schedule re-evaluation.
- Define a fallback (previous model version, rules-based path or human handling) and test it.

## 33.9 Human oversight and explainability

- Identify decisions that materially affect people and require meaningful human review for them.
- Define each oversight control in `docs/17-ai-engineering/human-oversight-plan.md`:
  - **Trigger:** which outputs or confidence levels go to a human, such as low confidence, high impact, a policy flag or a user appeal.
  - **Reviewer:** the role, their competence, and their authority to override.
  - **Interface:** what the reviewer sees (input, output, sources, confidence) and the actions available (approve, edit, reject, escalate).
  - **Service level:** maximum review time, and the fallback when no reviewer is available.
  - **Audit:** who decided what and when, kept for the retention period.
  - **Monitoring:** override rate, agreement rate and reviewer workload, reviewed periodically. Rubber-stamping, such as near-100% approval with very short review times, counts as a control failure.
- Provide a way for affected people to contest an AI-assisted decision where it materially affects them.
- Provide explanations appropriate to the audience.
- Disclose AI use to users where required or expected.

## 33.10 Cost and latency

- Set budgets for cost per request and latency (p50/p95).
- Use caching, smaller models and batching where they meet quality targets.
- Alert on budget breaches.

Reference ISO/IEC 42001, ISO/IEC 23894, ISO/IEC 42005, the NIST AI Risk Management Framework and applicable AI regulation (for example the EU AI Act where the system is in scope).

---
