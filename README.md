# Transaction Management Engine

A Node.js + Express backend service implementing ACID money transfers with double-entry bookkeeping, Redis-backed idempotency, pessimistic row locking (deadlock-safe), and the transactional outbox pattern in PostgreSQL.

## Features

- **ACID Transfers & Deadlock Prevention:** Uses sorted `SELECT ... FOR UPDATE` row locking on accounts before updating balances.
- **Double-Entry Ledger:** Every transfer atomically creates a `DEBIT` and `CREDIT` record in `ledger_entries`.
- **Idempotency (Redis + PostgreSQL Fallback):** Requires `x-idempotency-key` header on `POST /api/v1/transfers` to prevent duplicate transfers and cache responses in Redis, with a PostgreSQL unique constraint fallback.
- **Transactional Outbox Worker:** Background worker (`outbox.worker.js`) polls `outbox_events` using `FOR UPDATE SKIP LOCKED` with per-event `SAVEPOINT` isolation, exponential backoff retries (up to 3 attempts), and HTTP Webhook delivery (with optional `X-Webhook-Signature` HMAC-SHA256 header and local console fallback when `OUTBOX_WEBHOOK_URL` is unset).
- **Accounts & History APIs:** Create/list accounts, view account ledger entries, and inspect transfer history.

## Tech Stack

- **Runtime:** Node.js (Express 5)
- **Database:** PostgreSQL (`pg`)
- **Cache / Locking:** Redis (`ioredis`)

## Project Structure

```text
Transaction-Management/
├── .gitignore
├── README.md
└── backend/
    ├── .env.example
    ├── package.json
    ├── server.js
    └── src/
        ├── app.js
        ├── config/
        │   ├── db.js
        │   ├── redis.js
        │   └── schema.sql
        ├── controllers/
        │   ├── account.controller.js
        │   └── transfer.controller.js
        ├── db/
        │   ├── initSchema.js
        │   └── seed.js
        ├── middlewares/
        │   └── idempotency.middleware.js
        ├── routes/
        │   ├── account.routes.js
        │   └── transfer.routes.js
        ├── services/
        │   ├── account.service.js
        │   └── transfer.service.js
        └── workers/
            └── outbox.worker.js
```

## Setup & Running Locally

1. **Install dependencies:**
   ```bash
   cd backend
   npm install
   ```

2. **Configure environment variables:**
   Copy `.env.example` to `.env` inside `backend/` and fill in your PostgreSQL and Redis credentials:
   ```bash
   cp .env.example .env
   ```

3. **Initialize database schema & seed sample data:**
   Make sure PostgreSQL (with database `finledger_db`) and Redis are running, then run:
   ```bash
   npm run db:init
   npm run db:seed
   ```

4. **Start the API server:**
   ```bash
   npm run dev
   ```

5. **Start the Outbox Worker (in a separate terminal):**
   ```bash
   npm run worker
   ```
   - Set `OUTBOX_WEBHOOK_URL` (and optionally `OUTBOX_WEBHOOK_SECRET`) in `backend/.env` to deliver real HTTP `POST` webhooks with an `X-Event-Id` header and `X-Webhook-Signature` (`sha256=...`) signature. If `OUTBOX_WEBHOOK_URL` is left blank, the worker logs simulated deliveries locally.

## API Endpoints

> **Note:** Monetary amounts are stored and transferred in the smallest currency unit (e.g., paise for INR: `₹100 = 10000`).

### Health
- `GET /health` — Service health check

### Accounts
- `GET /api/v1/accounts` — List all accounts with owner details and balances
- `POST /api/v1/accounts` — Create a new user/account (`{ name, email, accountNumber?, initialBalance?, currency? }`)
- `GET /api/v1/accounts/:id` — Get single account details
- `GET /api/v1/accounts/:id/ledger` — Get account details and recent ledger entries (`?limit=50`)

### Transfers
- `GET /api/v1/transfers` — List transactions (`?accountId=<uuid>&limit=50`)
- `GET /api/v1/transfers/:id` — Get a transaction with its `DEBIT`/`CREDIT` ledger entries
- `POST /api/v1/transfers` — Transfer money between accounts
  - **Required Header:** `x-idempotency-key: <unique-key>`
  - **Body:**
    ```json
    {
      "fromAccountId": "<sender-account-uuid>",
      "toAccountId": "<receiver-account-uuid>",
      "amount": 50000
    }
    ```
