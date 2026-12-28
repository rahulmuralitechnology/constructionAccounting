# Plan a new product from one prompt

**When:** you want Claude Code to build a new application and want requirements, architecture and a plan approved first.

Paste into Claude Code at the root of the (connected) project, replacing the description:

```text
Use the greenfield-planning skill for this product:

<describe the product: what it does, who uses it, features, preferred stack, quality level>

Ask me only the questions whose answers change the design (tenancy, personal or payment data,
hosting, compliance, scale), all at once. Then write docs/product-brief.md, docs/requirements.yml
(with a profile, risks and evidence contracts), ADRs in docs/adr/, docs/architecture.md and
docs/plan.yml. Validate with engineering-framework/scripts/requirements_model.py and
engineering-framework/scripts/plan.py validate --plan docs/plan.yml --requirements docs/requirements.yml.
Open one pull request with everything marked DRAFT, listing the assumptions and the C4 tasks.
Write no application code. Stop and wait for my approval.
```

**You decide:** the answers to its questions, and approving the plan by merging its pull request.
