# CREDÉ Backend — Architecture & Setup

Minimal, modular, strictly typed NestJS + PostgreSQL (Prisma) + Redis backend powering the **CREDÉ** fintech & e-commerce integration platform.

## Key Engineering Guarantees

- **Strict payment boundary**: Rejects raw card numbers, CVVs, PINs, and magnetic-stripe fields (`RejectRawCardDataMiddleware` + `ValidationPipe` whitelist). Only provider-generated tokens/references are stored. No card sharing or credential lending is implemented.
- **Zero floating-point math**: All monetary values, rewards, and ledger entries use `BigInt` integer minor units (INR paise), serialized as strings (`amountMinor`).
- **Immutable double-entry ledger**: Every journal enforces `sum(debits) === sum(credits)` atomically inside a Prisma transaction. Corrections use reversing journals only.
- **Exact reward split**: Default demo campaign uses basis points (`50 bps` = 0.5% total → `20 bps` platform + `30 bps` participant). `platform + participant === total` holds mathematically for every input.
- **Secure auth**: Argon2id hashing, short-lived JWT access tokens, rotating refresh tokens with reuse-detection family revocation, HttpOnly cookies, TOTP MFA (AES-256-GCM encrypted secrets), brute-force lockout, RBAC + MFA guards.
- **Honest shopping platform layer**: Seeds 9 major Indian platforms (Amazon, Flipkart, Myntra, Ajio, Meesho, Nykaa, Tata CLiQ, Croma, Reliance Digital) with validated official HTTPS URLs and honest status badges (`NOT_CONNECTED` / `SIMULATED` in demo mode). Never claims unapproved official partnerships.
- **Standard response envelope**:
  - Success: `{ "success": true, "data": {}, "message": "...", "requestId": "..." }`
  - Error: `{ "success": false, "error": { "code": "...", "message": "..." }, "requestId": "..." }`

## Modules

| Module | Responsibility |
| --- | --- |
| `auth` | Register, email verify, login, MFA (TOTP), refresh rotation, logout/logout-all, password reset/change, waitlist |
| `users` | Profile & KYC verification document references |
| `payments` | Provider abstraction, `SimulatedPaymentProvider`, tokenized methods, intents, confirm, cancel, partial/full refunds |
| `webhooks` | HMAC-SHA256 raw-body verification (`x-crede-timestamp`, `x-crede-signature`), replay window, idempotency |
| `marketplaces` | 9 shopping platforms, honest status, outbound click validation (`POST /marketplaces/:slug/click`), demo catalog & checkout |
| `orders` | Order lifecycle state machine & reconciliation |
| `rewards` | Configurable basis-point campaigns, public calculator config, accrual, refund reversal, eligibility, payout requests |
| `ledger` | Immutable double-entry journals, reversals, automated reconciliation |
| `support` | Visitor & authenticated support tickets + admin triage queue |
| `fraud` | Risk scoring & manual review alert queue |
| `notifications` | Event-driven idempotent in-app notifications |
| `privacy` | Privacy settings, active sessions, login history, consents, data export & deletion requests |
| `dashboard` | Aggregated frontend overview, activity, transactions, rewards, notifications |
| `admin` | RBAC + MFA-gated operations, users, campaigns, platforms, support tickets, risk alerts, audit logs, reconciliation |
| `audit` | Immutable audit & admin action logs |

## Quick Start

```bash
cp .env.example .env
docker compose up -d postgres redis
npx prisma migrate dev --name crede_upgrade
npm run prisma:seed
npm run build
npm run start:prod
```

Swagger UI: `http://localhost:4000/api/docs`

### Demo Accounts (strictly when `DEMO_MODE=true`)
- Customer: `demo.customer@crede.example` / `CredeDemo#2026`
- Admin: `demo.admin@crede.example` / `CredeDemo#2026`

> Note: If upgrading an existing database seeded previously under the old brand, existing user records are preserved; re-running `npm run prisma:seed` upserts all 9 shopping platforms and adds the new demo accounts cleanly.

## Verification Commands

```bash
npx prisma validate
npx prisma generate
npm run typecheck
npm run build
npm test
npm run openapi:export
```
