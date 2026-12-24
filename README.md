# Cadence

A self-hosted operations, finance, and community platform built for band boosters, school activity programs, and community organizations.

Cadence brings together student accounts and financial ledgers, multi-student family accounts, an optional organizational Master Account with automatic payment mirroring, asset and music library management, events calendar, volunteer coordination, fundraising campaigns, document management, and a public no-login payment & donation portal with scannable QR codes.

---

## Features

### Student Accounts & Financial Ledger
- **Individual Student & Family Tracking:** Lists every student individually in the **Student Directory**—even when siblings share a parent account—with an omni-searchbar across student name, parent, email, phone, section, school level (`HS`/`MS`), and graduation year.
- **Double-Entry Master Account Mirroring:** Optionally mirrors student payments to an organizational Master Ledger (`system_master_account`) with customizable credit/debit categories and cash-flow charts.
- **Fiscal Year Controls:** Automatically derives fiscal years from transaction dates (configurable fiscal year start date) with manual fiscal year override support across single transactions, edits, batch credits/debits, and fee assessments.
- **Inactive Account Management:** Toggle students inactive/active, filter inactive accounts in the directory, and choose whether inactive accounts are included in Fiscal Year Cash Flow totals.
- **Account Review Flagging & Quick Notes:** Flag accounts for follow-up with reasons, pin quick notes, and track accounts missing email addresses.

### Public Payment & Donation Portal (No Login Required)
- **Public Payment Routes (`/pay`, `/donate`):** Visitors can scan a generic QR code or open a public URL from the login screen or admin dashboard to submit payments without signing in.
- **User-Selectable Student Payments:** Active students are searchable by name, section, school level, and class year without exposing private balances or family contact info.
- **General Donations:** Dedicated **Make a Donation** mode with quick-amount presets and designations. Donations are never automatically credited to any student account; when Square checkout is active, they record directly to the Master Account (if enabled) under `Donation` and are logged in the Audit Log.
- **Square Payments API or External Link:** Supports direct in-app card checkout via Square Web Payments SDK (Sandbox & Production) or redirect links (PayPal, Square Links, SchoolPay, etc.), plus downloadable QR PNGs and printable branded QR posters.

### Admin Tools & Operations
- **CSV Balance Reconciliation:** Upload a CSV of student names and external balances to detect cent-exact discrepancies against live ledger balances, bulk-flag discrepant accounts for review, and jump directly to each student's dashboard.
- **Fee Assessment & Batch Transactions:** Assess fees or post batch credits/debits across filtered groups or multi-selected students, and bulk import users or transactions from CSV.
- **Senior Closeout & Write-Offs:** Graduate middle-school cohorts, close out graduating senior classes, and write off uncollectible balances.
- **Rate-Limited Email Queue:** Sends individual statements, overdue reminders, and batch notices through a background queue paced strictly under 25 emails/minute.
- **Reports & Optional Natural-Language Queries:** Interactive financial summaries, CSV exports, and strictly read-only natural-language report generation (automatically hidden unless a Gemini API key is configured in Settings or environment variables).
- **Automated Backups & Audit Trail:** Weekly scheduled SQLite backups, on-demand backup/restore/upload from the UI, system health checks, full audit logging, and optional ICS calendar feed integration.

---

## Tech Stack

- **Frontend:** React 19, TypeScript, Tailwind CSS v4, Vite, Lucide Icons, Recharts
- **Backend:** Node.js, Express, `sql.js` (SQLite), `bcryptjs`, `multer`, `nodemailer`, `qrcode`
- **Optional Integrations:** Square Payments API, SMTP email server, Google Gemini (`@google/genai`) for read-only natural-language reporting, ICS calendar feeds

---

## Quick Start

### Option 1: Local Development

**Prerequisites:** Node.js 20+ and npm

```bash
# 1. Clone the repository
git clone <your-repo-url>
cd <your-repo-directory>

# 2. Install dependencies
npm install

# 3. Copy environment template (optional)
cp .env.example .env

# 4. Start the development server (runs on port 3000)
npm run dev
```

Open [http://localhost:3000](http://localhost:3000) in your browser.

### Option 2: Production Build (Node.js)

```bash
npm install
npm run build
npm start
```

### Option 3: Docker Compose (Recommended for Self-Hosting)

```bash
docker compose up -d --build
```

See [`DOCKER_GUIDE.md`](./DOCKER_GUIDE.md) for persistent volumes, custom ports, reverse proxy HTTPS setup (Caddy / Nginx), and upgrade instructions.

---

## Initial Administrator Sign-In

On a fresh database, Cadence seeds an initial administrator account:

- **Email:** `admin@example.com`
- **Password:** `123admin!`

You will be prompted to change this temporary password immediately upon first login.

---

## Configuration

Most organization settings are managed directly in-app under **Settings** (stored in SQLite):
- **Organization Branding:** Title, logo upload, typography, theme preset (`Classic Ledger`, `Google Workspace`, `Apple Cupertino`), color palette, fiscal year start, and school year start.
- **Payments:** Choose between an external **Payment URL** or **Square Payments API** (`Application ID`, `Location ID`, `Access Token`, Sandbox/Production mode, currency).
- **Email (SMTP):** SMTP host, port, TLS/SSL, credentials, sender identity, and customizable reminder templates.
- **Calendar:** Optional public ICS calendar feed URL.
- **Natural-Language Reporting (Optional):** Enter a Gemini API key in **Settings** (or set `GEMINI_API_KEY` in `.env`) to enable read-only natural-language reports. If no key is configured, the feature stays hidden.

### Environment Variables (`.env`)

| Variable | Required | Description |
| :--- | :---: | :--- |
| `PORT` | No | Server port (defaults to `3000`) |
| `HOST_PORT` | No | External port mapping when using Docker Compose (defaults to `3000`) |
| `GEMINI_API_KEY` | No | Optional server-side Gemini API key for natural-language reporting |
| `APP_URL` | No | Public base URL where the app is hosted |

---

## Persistent Data Directories

| Directory | Contents |
| :--- | :--- |
| `data/` | SQLite database (`ledger.sqlite`) |
| `uploads/` | Uploaded organization logos and transaction receipt files |
| `backups/` | Automated weekly and manual SQLite backup snapshots |

---

## Project Structure

```text
├── server.ts                 # Production Express entry point (serves API + built SPA)
├── server/
│   ├── api.ts                # REST API routes (auth, ledger, payments, reconciliation, backups)
│   ├── db.ts                 # SQLite (sql.js) schema, migrations, and persistence
│   ├── emailQueue.ts         # Rate-limited (<25/min) SMTP dispatch worker
│   ├── nlReport.ts           # Read-only natural-language report engine
│   ├── calendar.ts           # ICS calendar feed parser & cache
│   └── scheduler.ts          # Weekly automated SQLite backup scheduler
├── src/
│   ├── App.tsx               # App shell, navigation history, and public /pay routing
│   ├── components/           # Dashboards, Directory, Ledgers, Admin Tools, Public Payment Portal
│   ├── components/modals/    # Transaction, Batch, Fee Assessment, QR, Square, CSV Import modals
│   ├── services/api.ts       # Typed frontend API client
│   ├── types/ledger.ts       # Shared TypeScript interfaces
│   └── utils/                # Formatting, fiscal/school year, QR generation, reconciliation helpers
├── Dockerfile
├── docker-compose.yml
└── DOCKER_GUIDE.md
```

---

## Available Scripts

| Command | Description |
| :--- | :--- |
| `npm run dev` | Start Vite dev server with embedded Express API middleware on port `3000` |
| `npm run build` | Build frontend (`dist/`) and bundle backend (`server.js`) for production |
| `npm start` | Run the production server (`node server.js`) |
| `npm run lint` | Run TypeScript type-checking (`tsc --noEmit`) |
| `npm run clean` | Remove build artifacts (`dist/` and `server.js`) |
