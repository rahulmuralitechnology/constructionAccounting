# Requirements — discount sample service

Sample requirements used to demonstrate traceability (framework Section 27). Test display names carry the IDs, for example `[FR-001] ...`.

| ID | Requirement | Verification |
|---|---|---|
| FR-001 | Apply a percentage discount to a price. | Automated test |
| FR-002 | Round discounted prices half-up to 2 decimal places. | Automated test |
| FR-003 | Reject null or negative prices and discounts outside 0–100% with IllegalArgumentException. | Automated test |
| NFR-001 | Line coverage of the source is at least 90% (JaCoCo). | CI coverage gate |
| SEC-001 | No SpotBugs/FindSecBugs errors and no high or critical dependency vulnerabilities (Grype). | CI security gates |
