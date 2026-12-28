# LedgerWorks — Installation & Client-Side Deployment Guide

Developer and systems-engineering handbook for deploying **LedgerWorks** on client on-premise infrastructure (Docker Compose stack) and rolling out **Windows Desktop Offline** workstations.

_(Looking for business-user training? See the [Customer User Manual](../user-manual/README.md).)_

> **Live Native Windows Production:** For the active Windows host (zero-downtime blue-green slots, `deploy-live`, daily encrypted Git backups, and one-click restore), see:
>
> - [Live Windows Production & Blue-Green Deployment](../windows-live-deployment.md)
> - [Backup & Recovery Guide](../backup-and-recovery.md)
> - [AI & MCP Integration Guide](../ai-mcp-integration.md)
> - [Developer Architecture & API Map](../developer-architecture-and-api.md)

---

## Primary Deliverable (Print-Ready PDF)

- **[LedgerWorks-Installation-and-Deployment-Guide.pdf](LedgerWorks-Installation-and-Deployment-Guide.pdf)** — Complete technical handbook with **12 deployment chapters**, **3 architecture/network/backup SVG diagrams**, **8 operational screenshots**, and **3 engineering appendices**.

---

## Companion Markdown Deliverables

| Document                                        | File                                                                         | Purpose                                                                    |
| :---------------------------------------------- | :--------------------------------------------------------------------------- | :------------------------------------------------------------------------- |
| **Compiled Deployment Guide (Markdown)**        | [installation-and-deployment-guide.md](installation-and-deployment-guide.md) | All 12 chapters combined into a single searchable Markdown manual.         |
| **Appendix A: Environment Variable Reference**  | [env-reference.md](env-reference.md)                                         | Every server, database, SMTP, remote-access, backup, and desktop variable. |
| **Appendix B: CLI, Docker & Scripts Reference** | [cli-and-scripts-reference.md](cli-and-scripts-reference.md)                 | Quick-reference command cheat sheet.                                       |
| **Appendix C: Client-Site Go-Live Checklist**   | [go-live-checklist.md](go-live-checklist.md)                                 | Printable handover and engineering sign-off checklist.                     |

---

## Chapter Directory

1. [Chapter 1: Architecture & Deployment Prerequisites](chapters/01-architecture-prerequisites.md)
2. [Chapter 2: Server Preparation & Environment Configuration](chapters/02-server-prep-env-config.md)
3. [Chapter 3: Building, Starting & Verifying the Server Stack](chapters/03-build-start-verify.md)
4. [Chapter 4: HTTPS, Caddy Reverse Proxy & Client CA Trust](chapters/04-https-caddy-ca-trust.md)
5. [Chapter 5: Bootstrapping Users, Company Access & MFA](chapters/05-bootstrap-users-roles-mfa.md)
6. [Chapter 6: Remote Access (Tailscale / Headscale, Cloudflare Tunnel & ngrok)](chapters/06-remote-access-tailscale-cloudflare.md)
7. [Chapter 7: Building & Deploying the Windows Desktop Client](chapters/07-windows-desktop-deployment.md)
8. [Chapter 8: Publishing Windows Desktop Auto-Updates](chapters/08-desktop-auto-updates.md)
9. [Chapter 9: Backups, Automated Cron & Disaster Recovery](chapters/09-backups-cron-disaster-recovery.md)
10. [Chapter 10: Safe Upgrades & Ongoing Maintenance](chapters/10-upgrades-maintenance.md)
11. [Chapter 11: Security Hardening & Compliance Controls](chapters/11-security-hardening-compliance.md)
12. [Chapter 12: Deployment Troubleshooting Runbook](chapters/12-troubleshooting-runbook.md)
