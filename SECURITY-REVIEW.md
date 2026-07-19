# Security Vulnerability Review

**Date:** 2026-07-13
**Reviewer:** Claude Code (automated analysis)
**Scope:** Full codebase — server/ and src/

---

## Summary

| Severity | Count |
|---|---|
| Critical | 2 |
| High | 7 |
| Medium | 6 |
| Low | 6 |
| **Total** | **21** |

---

## Critical

### CRIT-1 — Weak Password Hashing (No Per-User Salt)
**File:** `server/auth.js:13`

```js
return crypto.createHash('sha256').update(plain + JWT_SECRET).digest('hex');
```

Passwords are hashed with raw SHA-256 using the JWT secret as a shared salt. SHA-256 runs at billions of iterations/second on commodity hardware. If `data.db` is leaked, all passwords can be cracked near-instantly. The salt is global — a single rainbow table pre-computed against `JWT_SECRET` cracks every account at once.

**Fix:** Replace with `bcrypt` (cost factor 12+), `scrypt`, or `argon2id`. Each generates its own per-user random salt.
```js
const bcrypt = require('bcrypt');
const hash = await bcrypt.hash(plain, 12);
const valid = await bcrypt.compare(plain, storedHash);
```

---

### CRIT-2 — Known Fallback JWT Secret
**File:** `server/auth.js:9`

```js
const JWT_SECRET = process.env.JWT_SECRET || 'local-dev-secret-change-me';
```

If `JWT_SECRET` is not set, the app silently uses a publicly known string. Any attacker can forge a valid JWT for any user — including admins — with no credentials required.

**Fix:** Remove the fallback entirely. Fail hard at startup if the variable is missing:
```js
const JWT_SECRET = process.env.JWT_SECRET;
if (!JWT_SECRET) { console.error('FATAL: JWT_SECRET not set'); process.exit(1); }
```
Generate a strong secret: `node -e "console.log(require('crypto').randomBytes(64).toString('hex'))"`

---

## High

### HIGH-1 — No Authorisation on Entity CRUD
**File:** `server/entities.js:8`

`requireAuth` is applied as blanket middleware but there are zero ownership or role-based checks. Every authenticated user can list, read, update, and delete records belonging to all other users — including performance plans, FTE allocations, and objectives company-wide.

**Fix:** Add an `owner_id` or `created_by` field at creation time. Enforce that `PUT` and `DELETE` operations only act on records belonging to `req.user.sub` (unless the caller has an admin role). Implement RBAC middleware.

---

### HIGH-2 — Open User Registration
**File:** `server/auth.js:20`

`/api/auth/register` is fully public — no authentication, no invite token, no domain restriction, no admin approval. Anyone who can reach the server can create an account and access all company data.

**Fix:** Gate registration behind an existing admin session, implement an invite-token flow, or lock registration after the first admin account is created.

---

### HIGH-3 — JWT Stored in localStorage (XSS-Stealable)
**File:** `src/api/apiClient.js:64,69`

```js
localStorage.setItem('local_access_token', token);
```

Any XSS payload or compromised npm package can read `localStorage` and exfiltrate the 7-day token. The attacker can then use it from another machine.

**Fix:** Store the token in an `httpOnly`, `Secure`, `SameSite=Strict` cookie set by the server. JavaScript cannot read `httpOnly` cookies.

---

### HIGH-4 — No Rate Limiting / Brute-Force Protection on Login
**File:** `server/index.js` (no rate limiting middleware installed)

The `/api/auth/login` endpoint accepts unlimited requests with no throttling, lockout, or CAPTCHA. Trivial to credential-stuff or brute-force, especially given the weak password hashing (CRIT-1).

**Fix:** Add `express-rate-limit`:
```js
const rateLimit = require('express-rate-limit');
app.use('/api/auth/login', rateLimit({ windowMs: 15 * 60 * 1000, max: 20 }));
```

---

### HIGH-5 — Unvalidated Prompts Forwarded to LLM (Prompt Injection / Cost Abuse)
**File:** `server/llm.js:11`

The `POST /api/llm/invoke` endpoint forwards the caller's `prompt` field verbatim to the Anthropic API with no length cap, content filtering, or per-user quota. Enables prompt injection attacks and unlimited API cost abuse by any authenticated user.

**Fix:** Enforce a prompt max length (e.g. 4 000 chars). Add a per-user/per-IP rate limit on this endpoint. Whitelist the allowed `response_json_schema` shapes.

---

### HIGH-6 — `xlsx` 0.18.5 ReDoS Vulnerability (CVE-2023-30533)
**File:** `package.json`

The `xlsx` package at 0.18.x has a ReDoS vulnerability (CVSS 7.5). A crafted file causes catastrophic regex backtracking, blocking the Node.js event loop. The SheetJS CE package is abandoned with no fix in this version line.

**Fix:** Migrate to `exceljs` (actively maintained, drop-in for most use cases).

---

### HIGH-7 — No HTTPS
**File:** `server/index.js:43`

The server binds to plain HTTP. All network traffic — login credentials, JWT tokens, and employee performance data — transmits unencrypted. Any attacker on the same network can passively eavesdrop or perform a MITM attack.

**Fix:** Terminate TLS at a reverse proxy (nginx, Caddy, or Azure Application Gateway) in front of this Express server.

---

## Medium

### MED-1 — Admin Cleanup Endpoint Accessible to All Authenticated Users
**File:** `server/index.js:22`

`/api/admin/cleanup-orphaned-actuals` is protected by `requireAuth` but not by a role check. Any employee can trigger mass deletes across the `FTEActual` table.

**Fix:** Add an `requireAdmin` middleware that checks `req.user.role === 'admin'`.

---

### MED-2 — Mass Assignment (No Field Whitelist)
**File:** `server/entities.js:40,53`

The full request body is passed directly to `store.create()` and `store.update()` with no schema validation or field whitelisting. An attacker can inject arbitrary fields into stored records.

**Fix:** Define explicit input schemas (e.g. using `zod`) for each entity type. Validate and strip unknown fields before writing to the DB.

---

### MED-3 — Filter Accepts Arbitrary Field Names with Loose Equality
**File:** `server/db.js:72`, `server/entities.js:23`

The `/filter` endpoint takes arbitrary query parameter key names with no validation, and uses loose `==` equality. Property lookups on `__proto__` could interact with prototype pollution. Loose equality causes `0 == false` and `"" == false`, returning unintended records.

**Fix:** Validate filter keys against a whitelist of allowed field names per entity. Replace `==` with `===`.

---

### MED-4 — CORS Origin Hardcoded to localhost
**File:** `server/index.js:12`

```js
app.use(cors({ origin: 'http://localhost:5173', credentials: true }));
```

Hardcoded to the Vite dev server. Operators may "fix" this in production by setting `origin: '*'` with `credentials: true`, which is an invalid combination that browsers block — or by disabling CORS entirely.

**Fix:** Load from an environment variable:
```js
const CORS_ORIGIN = process.env.CORS_ORIGIN || 'http://localhost:5173';
app.use(cors({ origin: CORS_ORIGIN, credentials: true }));
```

---

### MED-5 — No Security Headers (`helmet` Not Installed)
**File:** `server/index.js`

No `Content-Security-Policy`, `X-Frame-Options`, `X-Content-Type-Options`, `Strict-Transport-Security`, or `Referrer-Policy` headers are sent. Leaves the app open to clickjacking and MIME sniffing.

**Fix:** Install and enable `helmet`:
```js
const helmet = require('helmet');
app.use(helmet());
```

---

### MED-6 — No Password Minimum Length or Complexity Requirements
**File:** `server/auth.js:20`, `src/pages/Login.jsx`

Registration accepts any non-empty string as a password. A user can register with password `"a"`. No minimum length, no complexity rules, no server-side enforcement.

**Fix:** Enforce a minimum length of 12 characters server-side. Reject registration if the password is too short.

---

## Low

### LOW-1 — Database File Inside Source Directory
**File:** `server/db.js:7`

`data.db` is written into `server/` alongside source code. If the directory is ever inadvertently served as static files, the entire database (including hashed passwords) is downloadable.

**Fix:** Store the DB outside the web root via a `DATA_DIR` environment variable. Add `server/*.db` to `.gitignore`.

---

### LOW-2 — No Pagination on List Endpoints
**File:** `server/entities.js:18`

`GET /api/entities/:name` returns all rows with no limit. As data grows this causes high memory usage and slow responses.

**Fix:** Add optional `?limit=` and `?offset=` query parameters with a sensible server-side default maximum.

---

### LOW-3 — No Token Refresh or Server-Side Revocation
**File:** `server/auth.js:10`

Tokens expire after 7 days with no refresh mechanism and no server-side denylist. A stolen token remains valid for its full lifetime even after the victim changes their password.

**Fix:** Implement a server-side token denylist (stored in DB) checked on each `requireAuth` call. Or use short-lived access tokens (15 min) + long-lived refresh token in an `httpOnly` cookie.

---

### LOW-4 — Logout Is Client-Side Only
**File:** `server/auth.js:55`

The server logout endpoint is a no-op. Any copy of the token (from XSS, browser history, a compromised device) remains valid until expiry.

**Fix:** Add a `jti` (JWT ID) claim to tokens and denylist it on logout.

---

### LOW-5 — Error Messages Leak Internal Details
**File:** `server/llm.js:67`

```js
apiReq.on('error', (e) => res.status(502).json({ error: e.message }));
```

Raw Node.js network error messages are returned to the client, potentially leaking internal hostnames, IPs, or network topology.

**Fix:** Return a generic message to the client; log details server-side.

---

### LOW-6 — Console Logs in Production
**File:** `server/index.js:44`

`console.log` discloses server bind address and API key configuration status. In a production environment this leaks configuration info to log aggregators.

**Fix:** Use a structured logger (`pino`, `winston`) with configurable log levels.

---

## Recommended Fix Order

| Priority | Finding | Effort |
|---|---|---|
| 1 | CRIT-1 — Switch to bcrypt | Low |
| 2 | CRIT-2 — Hard-fail on missing JWT secret | Trivial |
| 3 | HIGH-4 — Add express-rate-limit | Trivial |
| 4 | MED-5 — Install helmet | Trivial |
| 5 | HIGH-2 — Lock down registration | Low |
| 6 | HIGH-1 — Add ownership/role checks on entities | Medium |
| 7 | MED-1 — Admin endpoint role check | Low |
| 8 | HIGH-3 — Move JWT to httpOnly cookie | Medium |
| 9 | HIGH-5 — Rate-limit and validate LLM endpoint | Low |
| 10 | MED-4 — CORS origin from env var | Trivial |
| 11 | MED-2 — Field whitelisting on create/update | Medium |
| 12 | MED-6 — Password minimum length | Low |
| 13 | HIGH-6 — Replace xlsx with exceljs | Medium |
| 14 | HIGH-7 — TLS via reverse proxy | Medium |
| 15 | LOW-1 — Move data.db outside source dir | Low |
| 16 | LOW-3 + LOW-4 — Token revocation on logout | Medium |
| 17 | MED-3 — Filter field whitelist + strict equality | Low |
| 18 | LOW-2 — Pagination on list endpoints | Low |
| 19 | LOW-5 + LOW-6 — Error handling + structured logging | Low |
