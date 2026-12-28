# Security Policy

## Supported Versions

Only the latest state of the default branch **`production`** receives security updates.

| Branch / Release                  | Supported |
| --------------------------------- | --------- |
| `production`                      | Yes       |
| Older snapshots / backup branches | No        |

## Reporting a Vulnerability

Please **do not** open a public GitHub issue for security vulnerabilities.

1. Use **GitHub Private Vulnerability Reporting** (`Security` tab -> `Report a vulnerability`) on `rahulmuralitechnology/constructionAccounting`, or
2. Contact the repository owner directly through the organization's private channel.

Include:

- Affected component/file path (and line numbers if known).
- Clear reproduction steps or proof-of-concept.
- Potential impact (e.g., tenant isolation, authentication, data integrity).

## Response Expectations

- **Acknowledgement:** within 3 business days.
- **Triage & severity assessment:** within 7 business days.
- **Fix & disclosure:** coordinated privately on a remediation branch before public disclosure.

## Secrets & Sensitive Data

Never commit passwords, API tokens, private keys, `.env` files, or backup encryption keys to this repository. Automated Gitleaks secret scanning runs on every pull request.
