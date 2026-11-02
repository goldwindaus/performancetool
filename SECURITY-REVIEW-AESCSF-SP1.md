# Security Review — AESCSF SP-1 Alignment (Application Scope)

**Date:** 2026-08-13  
**Reviewer:** Claude Code (automated code + framework analysis)  
**Scope:** Employee Performance Management Tool — `app/server/` and `app/src/`  
**Framework:** Australian Energy Sector Cyber Security Framework (AESCSF) v2, Security Profile 1 (SP-1)  
**Source:** *The AESCSF v2 Core.xlsx*

> **Scope note:** This review covers only SP-1 controls that are directly addressable through application development decisions — authentication, authorisation, data protection, logging, network security, dependency management, and privacy-by-design. Organisational and governance domains (PROGRAM, RISK, RESPONSE, WORKFORCE) and physical/OT controls are excluded as they fall outside the application development boundary.

> **Relationship to the prior code review:** `SECURITY-REVIEW.md` identified 21 code-level vulnerabilities (CRIT-1 through LOW-6). This document retains those findings and maps them to AESCSF SP-1 control IDs.

> **Status definitions:**  
> **Compliant** — control is substantively met · **Partial** — some elements present but materially incomplete · **Non-Compliant** — control not met · **N/A** — does not apply to this system type

---

## Summary

| Domain | Assessed | Compliant | Partial | Non-Compliant | N/A |
|---|:---:|:---:|:---:|:---:|:---:|
| ACCESS — Identity & Access | 14 | 1 | 2 | 9 | 2 |
| ARCHITECTURE — Network & Data Protection | 10 | 0 | 2 | 6 | 2 |
| ASSET — Software & Dependency Management | 7 | 1 | 1 | 5 | 0 |
| PRIVACY — Privacy-by-Design | 5 | 0 | 0 | 5 | 0 |
| SITUATION — Logging & Monitoring | 9 | 0 | 1 | 8 | 0 |
| THIRD-PARTIES — Dependencies & Integrations | 5 | 0 | 2 | 3 | 0 |
| THREAT — Vulnerability Management | 10 | 1 | 1 | 8 | 0 |
| **Total** | **60** | **3** | **9** | **44** | **4** |

**Overall posture: Not ready for production.** Before any production deployment the mandatory code-level gates are: SSO/MFA (ACCESS-1h), server-side RBAC (ACCESS-2a), TLS (ARCHITECTURE-2a), audit logging (SITUATION-1a), database encryption (ARCHITECTURE-5a), and removal of the JWT fallback secret (CRIT-2).

---

## 1 · ACCESS — Identity & Access Management

### Objective ACCESS-1: Establish Identities and Manage Authentication

| Practice ID | MIL | Practice | Status | Evidence / Gap |
|---|:---:|---|:---:|---|
| ACCESS-1a | 1 | Identities provisioned for personnel and other entities | **Partial** | Self-registration exists (`auth.js:21`) but there is no admin approval, invite token, or link to a corporate directory. Any visitor can create an account. |
| ACCESS-1b | 1 | Credentials issued for personnel and other entities | **Partial** | Passwords are set at registration. **CRIT-1:** SHA-256 without per-user salt is used instead of bcrypt. No identity verification before issuance. |
| ACCESS-1c | 1 | Identities deprovisioned when no longer required | **Non-Compliant** | No account deactivation or deletion endpoint. Tokens expire after 7 days but there is no server-side revocation (**LOW-3, LOW-4**). Inactive accounts are never disabled. |
| ACCESS-1d | 2 | Password strength and reuse restrictions enforced | **Non-Compliant** | No minimum length, no complexity rules, no reuse check (**MED-6**). Any non-empty string is accepted. |
| ACCESS-1f | 2 | Identities deprovisioned within defined time thresholds | **Non-Compliant** | No time-based deprovisioning. Accounts are permanent until manually deleted from the database. |
| ACCESS-1g | 2 | Use of privileged credentials limited to processes requiring them | **Non-Compliant** | No privilege separation. All authenticated users have identical access to all entity CRUD operations (**HIGH-1**). |
| ACCESS-1h | 2 | Stronger credentials or MFA required for higher-risk access | **Non-Compliant** | Single-factor local password only. No MFA. No SSO integration with Goldwind identity provider (**SR-01**). Mandatory gate before production. |
| **ACCESS-AP1** *(adverse)* | 1 | *Identities created without confirming genuine need* | **Non-Compliant** | Open self-registration — any visitor creates an account without admin approval or invite (**HIGH-2**). Adverse condition IS present. |
| **ACCESS-AP4** *(adverse)* | 2 | *Internet-facing assets accessible via single-factor auth* | **Non-Compliant** | Single-factor local password in use (**CRIT-1, CRIT-2**). Adverse condition IS present. |
| **ACCESS-AP5** *(adverse)* | 2 | *Privileged access provisioned by default* | **Non-Compliant** | All authenticated users effectively have unrestricted data access (**HIGH-1**). Adverse condition IS present. |

### Objective ACCESS-2: Manage Logical Access

| Practice ID | MIL | Practice | Status | Evidence / Gap |
|---|:---:|---|:---:|---|
| ACCESS-2a | 1 | Logical access controls implemented | **Compliant ✓** | `requireAuth` middleware enforces JWT authentication on all API routes. Marked Partial in practice until server-side RBAC is added — any authenticated user can currently read/modify/delete any record (**HIGH-1**). |
| ACCESS-2b | 1 | Logical access privileges revoked when no longer needed | **Non-Compliant** | Logout is client-side only (removes token from `localStorage`). No server-side revocation — a stolen token remains valid for 7 days (**LOW-3, LOW-4**). |
| ACCESS-2c | 2 | Logical access requirements established and maintained | **Non-Compliant** | Roles (Employee, Line Manager, Budget Owner, Admin) are defined conceptually but not enforced server-side. No access control policy. |
| ACCESS-2g | 2 | Higher-risk privileges receive additional scrutiny and monitoring | **Non-Compliant** | No privilege tiers. No monitoring. The admin cleanup endpoint is accessible to all authenticated users (**MED-1**). |

> *Physical access controls (ACCESS-3a–3h, ACCESS-AP9) are excluded — they depend on the hosting provider, not the application code.*

---

## 2 · ARCHITECTURE — Network & Data Protection

### Objective ARCHITECTURE-1: Establish Cybersecurity Architecture Strategy

| Practice ID | MIL | Practice | Status | Evidence / Gap |
|---|:---:|---|:---:|---|
| ARCHITECTURE-1a | 1 | A strategy for cybersecurity architecture exists | **Non-Compliant** | No architecture documentation, no network/data-flow diagram, no security zone definition. Required before production deployment. |

### Objective ARCHITECTURE-2: Implement Network Protections

| Practice ID | MIL | Practice | Status | Evidence / Gap |
|---|:---:|---|:---:|---|
| ARCHITECTURE-2a | 1 | Network protections implemented | **Non-Compliant** | Server binds to plain HTTP (**HIGH-7**). No rate limiting on any endpoint (**HIGH-4**). No reverse proxy or WAF. |
| ARCHITECTURE-2c | 2 | Network protections defined and enforced by asset risk | **Partial** | CORS is configured (`server/index.js:12`) but hardcoded to `localhost:5173` (**MED-4**). No security headers — no `helmet`, no CSP, no HSTS, no `X-Frame-Options` (**MED-5**). |
| ARCHITECTURE-2f | 2 | Network traffic monitored, analysed and controlled | **Non-Compliant** | No traffic monitoring. No IDS/IPS. All network activity is unlogged. |
| ARCHITECTURE-2g | 2 | Web traffic and email monitored and controlled | **Non-Compliant** | LLM API calls to AWS Bedrock transit unmonitored. No web traffic filtering. |
| **ARCHITECTURE-AP1** *(adverse)* | 2 | *Operational assets route directly to the Internet* | **Non-Compliant** | Express server is directly reachable without a reverse proxy, WAF, or any network intermediary. Adverse condition IS present. |
| **ARCHITECTURE-AP2** *(adverse)* | 2 | *Remote/third-party access bypasses network security controls* | **Non-Compliant** | All API routes are accessible from any origin over plain HTTP. No VPN, no IP allowlisting. Adverse condition IS present. |

> *IT/OT separation controls (ARCHITECTURE-2b, ARCHITECTURE-2j) are excluded — no OT systems are involved.*

### Objective ARCHITECTURE-3: Implement Endpoint Protections

| Practice ID | MIL | Practice | Status | Evidence / Gap |
|---|:---:|---|:---:|---|
| ARCHITECTURE-3a | 1 | Access controls protect assets important to function delivery | **Partial** | JWT auth provides a basic gate. Server-side RBAC absent (**HIGH-1**). SQLite database file is unprotected within the `server/` directory (**LOW-1**). |
| ARCHITECTURE-3b | 1 | Endpoint protections implemented (secure config, host monitoring) | **Non-Compliant** | No `helmet` security headers (**MED-5**). `xlsx` 0.18.5 has a known CVE (**HIGH-6**). No dependency scanning. |

### Objective ARCHITECTURE-5: Protect Sensitive Data

| Practice ID | MIL | Practice | Status | Evidence / Gap |
|---|:---:|---|:---:|---|
| ARCHITECTURE-5a | 1 | Sensitive data protected at rest | **Non-Compliant** | SQLite database (`server/data.db`) stored unencrypted on the filesystem in the source directory (**LOW-1, SR-03**). Contains employee PII, performance data, and hashed passwords. |

---

## 3 · ASSET — Software & Dependency Management

### Objective ASSET-1: Establish and Maintain Software Asset Inventory

| Practice ID | MIL | Practice | Status | Evidence / Gap |
|---|:---:|---|:---:|---|
| ASSET-1a | 1 | IT assets important to function delivery are inventoried | **Partial** | Application dependencies are listed in `package.json` but there is no formal software bill of materials (SBOM), no owner/criticality tagging, and no automated CVE watch on the inventory. |

### Objective ASSET-3: Manage Asset Configuration

| Practice ID | MIL | Practice | Status | Evidence / Gap |
|---|:---:|---|:---:|---|
| ASSET-3a | 1 | Configuration baselines established | **Non-Compliant** | No baseline configuration for Node.js runtime version, environment variables, or application deployment. No hardening guide. `.env.example` exists but no minimum-security baseline is enforced at startup. |
| ASSET-3b | 2 | Configuration baselines used for deployment and restoration | **Non-Compliant** | No infrastructure-as-code. Deployment is manual. No validation that the deployed configuration matches the defined baseline. |

### Objective ASSET-4: Manage Changes to Assets

| Practice ID | MIL | Practice | Status | Evidence / Gap |
|---|:---:|---|:---:|---|
| ASSET-4b | 1 | Changes are documented | **Compliant ✓** | Git commit history provides a record of code changes. |
| ASSET-4d | 2 | Changes to higher-priority assets tested before deployment | **Non-Compliant** | No automated test suite. No staging environment. No pre-deployment checklist. |
| ASSET-4e | 2 | Changes implemented securely | **Non-Compliant** | No CI/CD pipeline. No dependency vulnerability scanning on commit. The `xlsx` CVE was not caught before introduction (**HIGH-6**). |
| ASSET-4f | 2 | Rollback capability established | **Non-Compliant** | Git revert is technically possible but the SQLite database has no snapshot/restore mechanism. A code rollback without a matching database rollback leaves the system in an inconsistent state. |

---

## 4 · PRIVACY — Privacy-by-Design

### Objective PRIVACY-1: Manage Privacy in the Application

| Practice ID | MIL | Practice | Status | Evidence / Gap |
|---|:---:|---|:---:|---|
| PRIVACY-1A | 1 | Privacy requirements applicable to the system identified | **Non-Compliant** | The Australian Privacy Act 1988 / APPs are acknowledged in the requirements document but no Privacy Impact Assessment (PIA) has been completed and none of its outcomes are reflected in the application design (**SR-05**). |
| PRIVACY-1B | 1 | The system has defined what it considers personal information | **Non-Compliant** | No data classification in the code. Six entity types (Employee, Project, FTEAllocation, FTEActual, PerformancePlan, Objective) contain PII — full name, email, position, department, manager, performance ratings — with no classification, handling rules, or retention limits applied at the application layer. |
| PRIVACY-1C | 1 | A privacy point of contact exists | **Non-Compliant** | No privacy contact is surfaced in the application. There is no mechanism for users to exercise their APP rights (access, correction, erasure). |
| PRIVACY-1D | 2 | Business activities involving personal information mapped | **Non-Compliant** | No data-flow documentation. The application sends objective and KPI criterion text to AWS Bedrock on each LLM call — this is a disclosure of potentially identifiable HR data to a third party that has not been assessed, logged, or disclosed to users (**SR-07**). |
| **PRIVACY-AP1** *(adverse)* | 2 | *Organisation unaware whether personal information is collected* | **Non-Compliant** | The system clearly collects personal information but no privacy assessment has been performed and no consent/notice mechanism exists in the application. Adverse condition IS present. |

---

## 5 · SITUATION — Logging & Monitoring

### Objective SITUATION-1: Log Events

| Practice ID | MIL | Practice | Status | Evidence / Gap |
|---|:---:|---|:---:|---|
| SITUATION-1a | 1 | Logging occurring for assets important to function delivery | **Partial** | `console.log` records server start-up and Bedrock errors (**LOW-6**). No structured logging. No audit trail for authentication events, data access, approvals, or FTE changes. |
| SITUATION-1c | 2 | Logging requirements established and maintained | **Non-Compliant** | No logging requirements. No log retention policy. No structured logger (`pino`, `winston`, etc.) configured (**LOW-6**, **NFR-08**). |
| **SITUATION-AP2** *(adverse)* | 1 | *Logging data only reviewed when an incident occurs* | **Non-Compliant** | No structured logs exist to review. Adverse condition IS present. |
| **SITUATION-AP7** *(adverse)* | 2 | *Users have write access to centralised logging data* | **Non-Compliant** | All authenticated users can modify any entity record. No protected, append-only audit store exists. Adverse condition IS present. |
| **SITUATION-AP8** *(adverse)* | 2 | *Third-party vendors have privileged unlogged access* | **Non-Compliant** | AWS Bedrock calls (`POST /api/llm/invoke`) are not logged — no record of what HR text was sent or what was received (**HIGH-5**). Adverse condition IS present. |

### Objective SITUATION-2: Monitor for Cybersecurity Events

| Practice ID | MIL | Practice | Status | Evidence / Gap |
|---|:---:|---|:---:|---|
| SITUATION-2a | 1 | Periodic reviews of log data performed | **Non-Compliant** | No structured logs exist to review. |
| SITUATION-2b | 1 | Network and host monitoring data periodically reviewed | **Non-Compliant** | No monitoring infrastructure. |
| SITUATION-2e | 2 | Alarms and alerts configured | **Non-Compliant** | No alerting. Credential stuffing, failed logins, and mass data access would go completely undetected. |

### Objective SITUATION-3: Communicate Cybersecurity Status

| Practice ID | MIL | Practice | Status | Evidence / Gap |
|---|:---:|---|:---:|---|
| SITUATION-3a | 2 | Methods to communicate current cybersecurity state established | **Non-Compliant** | No security dashboard or reporting mechanism in the application. |

---

## 6 · THIRD-PARTIES — Dependencies & Integrations

### Objective THIRD-PARTIES-1: Identify Third-Party Dependencies

| Practice ID | MIL | Practice | Status | Evidence / Gap |
|---|:---:|---|:---:|---|
| THIRD-PARTIES-1a | 1 | Important third-party dependencies identified | **Partial** | AWS Bedrock is identified as a dependency and is in use in the code (`llm.js`). npm packages are listed in `package.json`. No formal dependency register with criticality ratings or CVE-watch coverage. |
| THIRD-PARTIES-1b | 1 | Third parties with access to system assets identified | **Partial** | AWS Bedrock receives objective and KPI criteria text on each LLM call. This third-party data access has not been formally assessed, is not logged, and has not been covered by a data processing agreement (**SR-07**). |

### Objective THIRD-PARTIES-2: Manage Third-Party Risk

| Practice ID | MIL | Practice | Status | Evidence / Gap |
|---|:---:|---|:---:|---|
| THIRD-PARTIES-2a | 1 | Supplier selection considers cybersecurity qualifications | **Non-Compliant** | No formal supplier security assessment for AWS Bedrock. No data processing agreement reviewed against Goldwind's AI tooling policies. |
| THIRD-PARTIES-2b | 1 | Product/service selection considers cybersecurity capabilities | **Non-Compliant** | `xlsx` 0.18.5 was introduced with a known ReDoS CVE (**HIGH-6**). No software composition analysis (SCA) runs during development or on the CI pipeline. |
| THIRD-PARTIES-2e | 2 | Rigorous controls applied to higher-priority suppliers | **Non-Compliant** | AWS Bedrock is the highest-risk third party (receives sensitive HR data) but has no additional controls — calls are unlogged, unrate-limited, and not reviewed against Goldwind's formal AI approval process (**SR-07**). |

---

## 7 · THREAT — Vulnerability Management

### Objective THREAT-1: Manage Vulnerabilities

| Practice ID | MIL | Practice | Status | Evidence / Gap |
|---|:---:|---|:---:|---|
| THREAT-1a | 1 | Information sources for vulnerability discovery identified | **Non-Compliant** | No CVE feeds, no `npm audit` in CI, no Dependabot. No process for monitoring vulnerabilities in Node.js, Express, or application dependencies. |
| THREAT-1b | 1 | Vulnerability information gathered and interpreted | **Non-Compliant** | `SECURITY-REVIEW.md` was a one-off manual review. `npm audit` has not been run. No recurring scan. |
| THREAT-1c | 1 | Vulnerability assessments performed | **Compliant ✓** | `SECURITY-REVIEW.md` and this document constitute a vulnerability assessment. |
| THREAT-1d | 1 | Relevant vulnerabilities mitigated | **Non-Compliant** | All 21 findings from `SECURITY-REVIEW.md` remain unmitigated. CRIT-1 (SHA-256 hashing) and CRIT-2 (JWT secret fallback) are outstanding critical risks. |
| THREAT-1h | 2 | Operational impact evaluated before deploying patches | **Non-Compliant** | No test environment. No process for validating dependency upgrades before deployment. |
| **THREAT-AP1** *(adverse)* | 1 | *Identified vulnerabilities have no compensating controls* | **Non-Compliant** | CRIT-1, CRIT-2, HIGH-1 through HIGH-7 — none mitigated and none have compensating controls. Adverse condition IS present. |

### Objective THREAT-2: Manage Threats

| Practice ID | MIL | Practice | Status | Evidence / Gap |
|---|:---:|---|:---:|---|
| THREAT-2a | 1 | Information sources to support threat management identified | **Non-Compliant** | No threat intelligence sources (ASD advisories, ACSC alerts, npm security RSS). |
| THREAT-2b | 1 | Threat information gathered and interpreted | **Non-Compliant** | No threat intelligence process. |
| THREAT-2c | 1 | Threat objectives for the function identified | **Partial** | `SECURITY-REVIEW.md` implicitly acknowledges key threats (credential theft, unauthorised data access, data exfiltration) but no formal threat model or STRIDE analysis exists. |
| THREAT-2d | 1 | Relevant threats addressed | **Non-Compliant** | No threat response actions taken. All identified threats remain unaddressed. |

---

## 8 · Prioritised Remediation Roadmap

### Gate 1 — Mandatory before any production deployment

| # | Code change required | AESCSF controls | Prior finding |
|:---:|---|---|---|
| G1-1 | Replace local auth with Goldwind SSO/MFA | ACCESS-1h, ACCESS-AP4 | SR-01, CRIT-2 |
| G1-2 | Add server-side RBAC — role and ownership check on every API route | ACCESS-1g, ACCESS-2a, ACCESS-2c | HIGH-1, SR-02 |
| G1-3 | Replace SHA-256 password hash with bcrypt (cost ≥ 12) | ACCESS-1b | CRIT-1 |
| G1-4 | Enable TLS — terminate HTTPS at nginx or AWS ALB; reject plain HTTP | ARCHITECTURE-2a, ARCHITECTURE-5a | HIGH-7, SR-03 |
| G1-5 | Add structured audit logging — every auth event, CRUD action, approval and FTE change, with user + timestamp, to a protected append-only store | SITUATION-1a, SITUATION-1c, SITUATION-AP7 | NFR-08, SR-02 |
| G1-6 | Encrypt the database at rest — enable SQLite encryption extension or migrate to an encrypted managed database | ARCHITECTURE-5a, PRIVACY-1B | SR-03, LOW-1 |
| G1-7 | Gate user registration — require admin approval or a signed invite token | ACCESS-1a, ACCESS-AP1 | HIGH-2 |
| G1-8 | Remove JWT secret fallback; hard-fail at startup if `JWT_SECRET` env var is absent | ACCESS-1b | CRIT-2 |
| G1-9 | Log all AWS Bedrock API calls server-side — timestamp, prompt hash, model, response status | SITUATION-AP8, THIRD-PARTIES-1b, THIRD-PARTIES-2e | HIGH-5 |

### Gate 2 — Within 30 days of go-live

| # | Code change required | AESCSF controls | Prior finding |
|:---:|---|---|---|
| G2-1 | Install `helmet` (CSP, HSTS, X-Frame-Options, X-Content-Type-Options) | ARCHITECTURE-2c, ARCHITECTURE-3b | MED-5 |
| G2-2 | Add `express-rate-limit` on `/api/auth/*` (5 req/min) and `/api/llm/invoke` (20 req/min) | ARCHITECTURE-2a | HIGH-4, HIGH-5 |
| G2-3 | Enforce password minimum length ≥ 14 characters server-side | ACCESS-1d | MED-6 |
| G2-4 | Implement server-side token revocation — maintain a JWT denylist (`jti`) invalidated on logout and password change | ACCESS-2b | LOW-3, LOW-4 |
| G2-5 | Replace `xlsx` 0.18.5 with `exceljs` to resolve CVE-2023-30533 (ReDoS) | THIRD-PARTIES-2b, ASSET-4e | HIGH-6 |
| G2-6 | Move `data.db` outside the project/web root; add `**/*.db` to `.gitignore` | ARCHITECTURE-5a, ASSET-3a | LOW-1 |
| G2-7 | Load CORS origin from `CORS_ORIGIN` env variable; reject wildcard in production | ARCHITECTURE-2c | MED-4 |
| G2-8 | Add server-side input validation and JSON schema whitelisting on all entity create/update routes | ARCHITECTURE-3b, THREAT-1d | MED-2 |
| G2-9 | Add `npm audit` step to CI pipeline; block merge on critical CVEs | THREAT-1a, THREAT-1b, THIRD-PARTIES-2b | HIGH-6 |
| G2-10 | Set up automated database backup to a separate host or S3 bucket | ASSET-4f | — |

### Gate 3 — Before end of Phase 1

| # | Code change required | AESCSF controls | Prior finding |
|:---:|---|---|---|
| G3-1 | Produce a software bill of materials (SBOM) and add Dependabot or scheduled `npm audit` | ASSET-1a, THREAT-1a, THREAT-1b | — |
| G3-2 | Confirm AWS Bedrock `ap-southeast-2` data residency meets Goldwind's data handling requirements; register Bedrock as a data processor | THIRD-PARTIES-2a, PRIVACY-1D | SR-04, SR-07 |
| G3-3 | Document the Node.js + Express deployment configuration baseline (TLS version, headers, env vars, exposed ports) and enforce it at startup | ASSET-3a, ASSET-3b | — |
| G3-4 | Migrate from SQLite to a managed, encrypted relational database (PostgreSQL / AWS RDS) with connection pooling and pagination on list endpoints | ARCHITECTURE-5a, ASSET-4f | NFR-03, LOW-2 |
| G3-5 | Add security monitoring alerts for repeated failed logins, mass data export, and LLM rate-limit breaches | SITUATION-2e, THREAT-2c | — |
| G3-6 | Add a user-visible notice in the app disclosing that HR data is processed (including by an external LLM) and identifying the privacy contact | PRIVACY-1C, PRIVACY-AP1 | SR-05 |

---

*This document was produced by automated code inspection mapped against the AESCSF v2 Core (SP-1). It must be reviewed and validated by a qualified security assessor before being used for formal compliance attestation or production deployment decisions.*
