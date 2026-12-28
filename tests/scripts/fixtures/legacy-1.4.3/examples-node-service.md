# Requirements — slug sample service

Sample requirements used to demonstrate traceability (framework Section 27). Test titles carry the IDs, for example `[FR-001] ...`.

| ID      | Requirement                                                 | Verification     |
| ------- | ----------------------------------------------------------- | ---------------- |
| FR-001  | Convert a title to a lowercase, hyphen-separated URL slug.  | Automated test   |
| FR-002  | Remove diacritics and characters outside a–z and 0–9.       | Automated test   |
| FR-003  | Limit slugs to a maximum length without ending in a hyphen. | Automated test   |
| FR-004  | Reject non-string input with a TypeError.                   | Automated test   |
| NFR-001 | Line coverage of the source is at least 90%.                | CI coverage gate |
| SEC-001 | No critical or high vulnerabilities reported by npm audit.  | CI security gate |
