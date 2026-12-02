# Meta Ads Operations & Financial Control System (ADS Control)

A centralized internal control system and immutable double-entry financial reconciliation platform designed for multi-account Meta advertising operations, client budget governance, and vendor funding management.

---

## 📌 Executive Summary

Managing high-scale Meta advertising operations across multiple Business Portfolios, Ad Accounts, clients, and funding sources introduces severe tracking and financial reconciliation challenges. In conventional workflows, balances in an ad account can belong to disparate sources:

* **Client Funds** (prepaid advertising budget)
* **Vendor Funding** (credit lines / funding batches)
* **Agency Free Balance** (internal working capital)
* **Unused Client Balance** (unspent campaign budget)
* **Meta Credits** (promotional or compensation credits)
* **Locked Funds** (funds trapped inside restricted or disabled ad accounts)

**ADS Control** solves this by bridging Meta's external advertising telemetry with an immutable double-entry accounting engine. It ensures complete operational visibility, automates 3-way reconciliation, guards against vendor overpayments, and protects leftover client capital.

---

## 🏛️ Core Principles & Non-Negotiables

### 1. The Six Questions Rule
For every single rupee in the system, the platform must deterministically answer:
1. **Source:** Where did this fund originate?
2. **Owner:** Who beneficially owns this money?
3. **Purpose:** Which campaign, client, or operational target is it intended for?
4. **Location:** Which exact Meta Ad Account, Business Portfolio, or bank account holds it?
5. **Status:** Is it `ACTIVE`, `RESERVED`, `CONSUMED`, `REFUNDED`, or `LOCKED`?
6. **History:** What is the immutable trail of ledger transactions and events behind it?

### 2. The Three Truths Architecture
Financial clarity is maintained by never collapsing different perspectives into a single mutable number:
* **Meta Truth (External API):** Real-time spend, billing thresholds, and account status fetched directly from Meta Marketing API v22+.
* **Ledger Truth (Immutable Accounting):** Strict double-entry general ledger transactions where `Debit == Credit` at all times.
* **Business Truth (Beneficial Intent):** Real-time tracking of fund lots, client wallet allocations, vendor receivables, and restriction holds.

### 3. Minor-Unit Integer Math
All currency calculations across the backend and database are conducted in **minor units (`BigInt` paise in INR)** to eliminate floating-point rounding errors.

### 4. Restriction Isolation & Leftover Protection
* When Meta restricts or disables an Ad Account, trapped balances are immediately isolated into a `LOCKED` status tied to the beneficial owner, preventing fund leakage.
* Unused campaign budgets automatically remain client-owned and route through a guided resolution wizard (reallocation or refund).

### 5. Vendor Settlement & Overpayment Guard
Vendor funding repayments are matched against active batches. Repayments exceeding principal balances automatically generate tracked `VendorReceivable` asset accounts and trigger operator alerts.

---

## 🧱 Monorepo Architecture

```
ADS-control/
├── apps/
│   ├── api/                   # NestJS 11+ Modular Monolith (REST API, Swagger, Business Engines)
│   ├── web/                   # React 19 + TypeScript + Vite + Tailwind CSS Operator Console
│   └── browser-extension/     # Chrome Manifest V3 Companion Extension for Meta Ads Top-ups
├── packages/
│   ├── database/              # Prisma ORM 6+ schema (20+ entities), PostgreSQL migrations, seeders
│   └── shared/                # Shared TypeScript contracts, Zod schemas, enums, BigInt money math
├── ADS-CONTROL-BRAIN/         # Deep domain knowledge base, business rules, and entity specs
├── .planning/                 # Project lifecycle roadmaps, state, and milestone execution logs
└── DESIGN.md                  # Enterprise Operator UI design tokens & visual contract
```

---

## 🛠️ Technology Stack

| Layer | Technologies |
|---|---|
| **Frontend** | React 19, TypeScript, Vite 6, Tailwind CSS 3, TanStack Query v5, TanStack Table v8, Lucide React, React Router 7 |
| **Backend** | NestJS 11, TypeScript, Express, Swagger / OpenAPI 3.0, Zod, class-validator, ioredis |
| **Database & ORM** | PostgreSQL (Supabase compatible), Prisma ORM 6/7, BigInt serialization |
| **Companion Extension**| Chrome Extension Manifest V3, TypeScript, Vite, DOM Mutation Observers, Session Pairing |
| **Monorepo Tooling** | `pnpm` workspaces (v12+), Node.js LTS (v24+ / v26+) |

---

## ✨ Key Features & Modules

### 📊 Operator Console (`apps/web`)
* **Executive Dashboard:** Real-time KPI summaries, cashflow distribution, live float tracking, and manual Meta sync trigger.
* **Meta Assets Explorer:** Hierarchical view of connected identities (`Meta Connection` → `Business Portfolio` → `Ad Account`), health indicators, and status isolation controls.
* **Client Control & Wallets:** Client ledger balances, prepaid payment intake with revenue/fee splitting, Ad Account fund lot allocation, and leftover budget wizard.
* **Vendor Hub & Credit Management:** Track vendor funding batches, interest, due dates, repayment workflows, and automatic overpayment receivables.
* **Immutable Financial Ledger:** Chronological double-entry journal stream with Debit/Credit splits, transaction posting modals, and one-click reversal with audit memos.
* **Three-Way Reconciliation Workbench:** Automated comparative engine detecting variances between Meta API facts, Ledger balances, and active Fund Lots.
* **Alert Center & Cryptographic Audit:** Real-time incident triage (`OPEN`, `ACKNOWLEDGED`, `RESOLVED`) and actor-attributed mutation diffs.
* **Meta Funding Assistant:** Controlled top-up management, operator device pairing, and execution review.

### ⚙️ Core Backend Engines (`apps/api`)
* **`LedgerService`:** ACID double-entry posting engine enforcing zero-sum journal entries (`Sum(Debit) == Sum(Credit)`).
* **`FundAllocationService`:** Fund lot creation, FIFO/specific lot consumption, status transitions (`ACTIVE`, `EXHAUSTED`, `LOCKED`, `REFUNDED`).
* **`MetaService`:** Meta Graph API connector (with integrated Mock Provider for isolated local development) for asset discovery and daily spend aggregation.
* **`ReconciliationService`:** Multi-way variance computation and snapshot history generation.
* **`MetaFundingService`:** Tenant-scoped top-up session lifecycles, device challenge pairing, temporary fund reservations, and append-only event logging.

### 🧩 Companion Browser Extension (`apps/browser-extension`)
* Manifest V3 extension ("Ads Control Companion") for secure top-up assistance within Meta Ads Manager (`adsmanager.facebook.com`, `business.facebook.com`).
* Single-use cryptographic challenge pairing with operator accounts.
* URL-first and DOM-verified Ad Account ID cross-checks before injecting or confirming payment payloads.
* Resilient background sync queue and event dispatching.

---

## 🎨 UI Design System

ADS Control adheres to the strict **Meta Business Tooling** design specification defined in [`DESIGN.md`](file:///home/tanishk/Projects/ADS-control/DESIGN.md):
* **Palette:** Crisp `#ffffff` canvas, `#f5f6f7` app background, `#0064e0` Meta blue for primary actions, `#1c1e21` high-contrast ink.
* **Geometry:** Strict **`5px` border radius** across cards, inputs, buttons, and badges. Flat surfaces with `1px #e4e7eb` structural hairlines.
* **Zero Marketing Chrome:** No decorative gradients, frosted glass, pill buttons, or excessive padding. Dense, data-first operator ergonomics.
* **Typography:** `Inter` for interface prose; `JetBrains Mono` strictly reserved for currency amounts, ledger entries, timestamps, and account IDs.

---

## 🚀 Getting Started

### Prerequisites
* **Node.js:** v24.x LTS or higher (tested on Node 24/26)
* **Package Manager:** `pnpm` v12+ (`corepack enable` or `npm install -g pnpm`)
* **Database:** PostgreSQL 15+ (local instance or [Supabase](https://supabase.com))

### 1. Clone & Install Dependencies

```bash
git clone <repository-url>
cd ADS-control
pnpm install
```

### 2. Environment Configuration

#### Backend (`apps/api/.env`)
Copy the template and populate credentials:
```bash
cp apps/api/.env.example apps/api/.env
```

Key environment variables:
```env
PORT=4000
NODE_ENV=development
ADS_CONTROL_WEB_ORIGINS=http://localhost:5173,http://localhost:3000

# Database
DATABASE_URL="postgresql://postgres:password@localhost:5432/ads_control"

# Supabase Auth & Storage
SUPABASE_URL="https://your-supabase-id.supabase.co"
SUPABASE_SERVICE_ROLE_KEY="your-supabase-service-role-key"

# Meta Marketing API
META_APP_ID="your-meta-app-id"
META_APP_SECRET="your-meta-app-secret"
META_BUSINESS_ID="your-meta-business-id"
META_GRAPH_API_VERSION="v22.0"
META_VERIFY_TOKEN="your-verify-token"
META_ACCESS_TOKEN="your-meta-access-token"
```

#### Frontend (`apps/web/.env`)
Copy the template:
```bash
cp apps/web/.env.example apps/web/.env
```

```env
VITE_API_URL=http://localhost:4000
VITE_SUPABASE_URL=https://your-supabase-id.supabase.co
VITE_SUPABASE_ANON_KEY=your-supabase-anon-key
```

### 3. Database Migration & Seeding

For a fresh setup, start PostgreSQL and set `DATABASE_URL` in your terminal to the same development database configured in `apps/api/.env`. From the repository root, initialize the database and build the workspace packages:

```bash
pnpm db:generate
pnpm --filter @ads-control/shared build
pnpm --filter @ads-control/database build
pnpm db:push
pnpm db:seed
```

`pnpm db:seed` creates the default organization.

### 4. Running Locally

From the repository root, with PostgreSQL running and both `.env` files configured, start the API and web console together:

```bash
pnpm dev
```

Keep the terminal open while using the app. Press `Ctrl+C` to stop the dev servers.

Or run individual apps:
```bash
# Start backend API (http://localhost:4000)
pnpm dev:api

# Start frontend console (http://localhost:3000)
pnpm dev:web
```

- [Operator web console](http://localhost:3000)
- [API dashboard](http://localhost:4000)
- [Swagger API documentation](http://localhost:4000/api/docs)

---

## Client portal

- An **Admin** or **Ads Manager** opens **Clients**, selects a client, and expands **Client portal** to create or reset the login. The client uses the same ADS Control sign-in page with the email and password provided by the account team.
- Select an ad account, pick a campaign by name, and click **Share campaign**. Ads Managers can manage portals whose assigned ad accounts they can access. Share credentials after verifying the campaign list.
- The client sees only assigned campaigns, including 7-day and 30-day Meta ad spend, delivery status, impressions, reach, link clicks, and available conversion counts. The wallet balance comes from the ADS Control ledger. Meta needs a connected token with access to read the assigned campaign and its insights.
- Use **Disable login** to revoke current sessions. Resetting the password also ends previous sessions.

For an existing local database created with `db:push`, set the development `DATABASE_URL` in your terminal and run these commands once from the repository root.

```bash
pnpm --filter @ads-control/database exec prisma db execute --schema prisma/schema.prisma --file prisma/migrations/20261202_client_portal/migration.sql
pnpm db:generate
```

For deployments with Prisma migration history, apply the included migration through your regular migration process.

Existing staff with an individual password can continue signing in. On a fresh database or a legacy setup with a single default admin, set `ADS_CONTROL_BOOTSTRAP_ADMIN_EMAIL` and `ADS_CONTROL_BOOTSTRAP_ADMIN_PASSWORD` in `apps/api/.env`. Use an email you control and a unique password of at least 12 bytes, restart the API, and sign in once. Then remove the bootstrap settings and restart the API. Use **Team** to create additional staff credentials.

---

## 🔌 Browser Extension Installation

To build and load the **Ads Control Companion** extension:

```bash
cd apps/browser-extension
pnpm run build
```

1. Open Google Chrome and navigate to `chrome://extensions/`.
2. Toggle on **Developer mode** in the top right.
3. Click **Load unpacked** and select `apps/browser-extension/dist`.
4. Open the extension popup, enter your API URL, and pair using the device challenge token generated in the Web UI under `/meta-funding`.

---

## 📜 Available Scripts

| Command | Purpose |
|---|---|
| `pnpm dev` | Starts all apps concurrently (`apps/api`, `apps/web`) |
| `pnpm dev:api` | Starts the NestJS API with hot-reload watch mode |
| `pnpm dev:web` | Starts the Vite development server for the web console |
| `pnpm build` | Recursively builds all packages and applications |
| `pnpm test` | Runs unit and domain invariant test suites |
| `pnpm lint` | Recursively runs linter checks across all packages |
| `pnpm db:generate` | Generates the Prisma client from schema definition |
| `pnpm db:push` | Pushes schema changes directly to the target database |
| `pnpm db:seed` | Executes database seeder script (`packages/database/src/seed.ts`) |

---

## 🔒 Security & Access Control

The platform enforces Role-Based Access Control (RBAC):
* **`ADMIN`:** Full administrative access across ledger entries, organization settings, team provisioning, device revoking, and financial reversals.
* **`FINANCE`:** Unrestricted access to financial ledger journals, vendor repayments, client wallet intakes, reconciliation runs, and audit logs.
* **`ADS_MANAGER`:** Access restricted to Meta Asset exploration, Ad Account health monitoring, top-up requests, and client performance views.

All API mutations require tenant-scoped organization IDs (`organizationId`) and pass through validation guards before posting.

---

## 📚 Further Documentation

* [`DESIGN.md`](file:///home/tanishk/Projects/ADS-control/DESIGN.md) — Comprehensive visual contract, color tokens, and layout guidelines.
* [`ADS-CONTROL-BRAIN/`](file:///home/tanishk/Projects/ADS-control/ADS-CONTROL-BRAIN/) — Deep domain knowledge base, entity relationships, business logic, and flow diagrams.
* [`.planning/`](file:///home/tanishk/Projects/ADS-control/.planning/) — Milestone roadmaps, architecture decision records, and project phase progress.

---

## 📄 License

Proprietary & Confidential. Internal use only.
