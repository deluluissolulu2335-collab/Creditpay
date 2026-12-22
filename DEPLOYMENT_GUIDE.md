# CREDÉ — Production Deployment Guide

This guide covers two reliable deployment options plus the required pre-launch security & database checklist.

---

## Pre-Launch: Generate Strong Secrets

Run this with Node.js 22 to generate fresh cryptographic secrets (never reuse dev values):

```powershell
node -e "console.log('JWT_ACCESS_SECRET=' + require('crypto').randomBytes(32).toString('hex'))"
node -e "console.log('ENCRYPTION_KEY_HEX=' + require('crypto').randomBytes(32).toString('hex'))"
node -e "console.log('WEBHOOK_SECRET=' + require('crypto').randomBytes(24).toString('hex'))"
```

Note: `backend/src/config/env.ts` **fails fast** if `NODE_ENV=production` and `DEMO_MODE=true` — production cannot accidentally boot in demo mode.

---

## Option A: Unified Docker Compose Stack (Single Server / VPS)

Serves **both** the CREDÉ 3D frontend (`/`) and the NestJS API (`/api/v1`, `/health`, `/api/docs`) from the **same origin** via Nginx (zero CORS friction, seamless `HttpOnly` cookies).

1. Start all services:
   ```powershell
   cd backend
   docker compose up -d --build
   ```
2. Push schema migrations & seed the 9 shopping platforms:
   ```powershell
   docker compose exec api npx prisma migrate deploy
   docker compose exec api npm run prisma:seed
   ```
3. Verify:
   - App: `http://localhost:8080`
   - Health: `http://localhost:8080/health`
   - Readiness: `http://localhost:8080/health/ready`
   - Swagger: `http://localhost:8080/api/docs`
4. Terminate HTTPS with Caddy, Cloudflare Tunnel, or Nginx + Certbot on your domain.

---

## Option B: Managed Cloud PaaS (Recommended Low-Ops)

### 1. Database (PostgreSQL 16)
Create a database on **Neon**, **Supabase**, or **Render PostgreSQL** and copy the SSL connection string into `DATABASE_URL`.

### 2. Backend API → Render (Blueprint included: `backend/render.yaml`)
1. Push this repo to GitHub.
2. In Render, click **New → Blueprint** and select `backend/render.yaml`.
3. Provide `DATABASE_URL`, `CORS_ORIGINS` (your exact HTTPS frontend domain), and `ENCRYPTION_KEY_HEX` (64 hex chars).
4. Render builds `dist/main.js`, runs `npx prisma migrate deploy`, starts the API, and monitors `/health`.

### 3. Frontend (`crede-web/`) → Vercel or Cloudflare Pages
1. Import the repo in **Vercel** with Root Directory set to `crede-web` (uses `crede-web/vercel.json` security headers).
2. If the frontend and backend live on **different domains**, set the API base before loading `crede-api.js`:
   ```html
   <script>window.CREDE_API_BASE = 'https://your-api.onrender.com/api/v1';</script>
   ```
   *(If served from the same origin via Nginx/Cloudflare route `/api/*`, `crede-api.js` auto-detects `${origin}/api/v1` with zero edits.)*

---

## Production Safety Checklist

- [ ] `NODE_ENV=production`, `DEMO_MODE=false`, `COOKIE_SECURE=true`
- [ ] Real PostgreSQL backups enabled + restore tested
- [ ] `ENCRYPTION_KEY_HEX` and `JWT_ACCESS_SECRET` stored strictly in secret manager
- [ ] Licensed payment provider SDK & real webhook secret configured (replace `SimulatedPaymentProvider`)
- [ ] Admin account MFA enabled (`POST /api/v1/auth/mfa/setup` → `enable`)
- [ ] Uptime monitor pinging `/health` and `/health/ready`
- [ ] All CI checks green (`prisma validate`, `typecheck`, `build`, `jest`)
- [ ] Rollback plan: keep previous container image tag / Render deploy ID to revert in one click

---

## Important Business & Regulatory Note

Before accepting real money or onboarding live retail partners:
- Complete payment-aggregator/gateway onboarding and KYC/AML compliance.
- Obtain official brand & API approvals for each shopping platform (Amazon, Flipkart, Myntra, Ajio, Meesho, Nykaa, Tata CLiQ, Croma, Reliance Digital).
- Never store or facilitate sharing of raw card numbers, CVVs, PINs, or OTPs.
