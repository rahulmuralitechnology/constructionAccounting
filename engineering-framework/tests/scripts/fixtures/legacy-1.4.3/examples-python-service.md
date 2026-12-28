# Requirements — invoice sample service

Sample requirements used to demonstrate traceability (framework Section 27). The traceability script reads the IDs in the first column.

| ID | Requirement | Verification |
|---|---|---|
| FR-001 | Calculate the subtotal of invoice lines as quantity × unit price. | Automated test |
| FR-002 | Apply a tax rate (percentage) to the subtotal, rounded half-up to 2 decimals. | Automated test |
| FR-003 | Reject negative quantities, negative prices and tax rates outside 0–100%. | Automated test |
| FR-004 | Use exact decimal arithmetic for money; never binary floating point. | Automated test |
| NFR-001 | Line and branch coverage of the service package is at least 90%. | CI coverage gate |
| SEC-001 | No known vulnerable dependencies (pip-audit) and no high-severity SAST findings (Bandit). | CI security gate |
