# CommerceHub

A single-merchant e-commerce platform: a customer storefront, a merchant workspace and a REST API.
It is a portfolio project. Products are fictional and payments run in provider test mode only.

**Status:** Foundation complete. Identity, catalogue, cart, checkout and orders are not built yet.

## Stack

| Area | Choice |
|---|---|
| Web | Next.js 16 (App Router), React 19, TypeScript, CSS Modules |
| API | Node.js, Express 5, TypeScript, Zod |
| Data | PostgreSQL 17, Prisma 7 |
| Tests | Vitest, React Testing Library, Supertest |
| Tooling | npm workspaces, Docker Compose, GitHub Actions |

## Layout

```text
apps/
  api/          REST API (modular monolith)
  web/          Storefront at /, merchant workspace at /admin
packages/
  contracts/    Zod schemas for API requests and responses, shared by api and web
```

## Run it locally

Requirements: Node.js 22 or newer, Docker Desktop.

```bash
npm install
cp apps/api/.env.example apps/api/.env
npm run db:up        # PostgreSQL in Docker, on host port 5433
npm run db:deploy    # apply migrations
npm run db:generate  # generate the Prisma client
npm run dev          # API on :4000, web on :3000
```

Check the API:

- `GET http://localhost:4000/health/live` reports that the process is up.
- `GET http://localhost:4000/health/ready` reports whether the database is reachable (200 or 503).

## Scripts

| Command | What it does |
|---|---|
| `npm run dev` | Start API and web in watch mode |
| `npm run lint` | ESLint in every workspace |
| `npm run typecheck` | TypeScript in every workspace |
| `npm run test` | Unit and integration tests |
| `npm run build` | Production builds |
| `npm run db:migrate` | Create and apply a migration during development |
| `npm run db:down` | Stop the local database |

## Decisions

| Decision | Choice |
|---|---|
| Merchant model | Single merchant |
| Currency | NGN only, stored as integer kobo |
| Checkout | Guest checkout, with optional account |
| Variants | Simple variants: one option set per product, each with its own SKU and stock |
| Payments | Paystack test mode |
| In scope beyond the base spec | Sale pricing, wishlist, verified-purchase reviews, Buy Now |

## Conventions

- The server is authoritative for prices, totals, stock, roles and payment state.
- Every error response uses the envelope in `packages/contracts/src/errors.ts`.
- Configuration is validated at startup (`apps/api/src/config/env.ts`); secrets live only in untracked `.env` files.
- Logs redact credentials, cookies and payment signatures.
