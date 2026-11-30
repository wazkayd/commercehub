# CommerceHub

A single-merchant e-commerce platform: a customer storefront, a merchant workspace and a REST API.
It is a portfolio project. Products are fictional and payments run in provider test mode only.

**Status:** Foundation, identity, catalogue management, the public storefront and the cart are complete. Checkout, payments and orders are not built yet.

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
npm run db:seed      # create the merchant administrator from SEED_ADMIN_* in apps/api/.env
npm run dev          # API on :4000, web on :3000
```

The storefront is at `http://localhost:3000` and the merchant workspace at `/admin`.
Sign in to the workspace with the `SEED_ADMIN_EMAIL` and `SEED_ADMIN_PASSWORD` values from `apps/api/.env`.

API tests use a separate `commercehub_test` database, created automatically on the same server.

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

## Identity and access

| Concern | Approach |
|---|---|
| Passwords | Argon2id. Sign-in gives one answer for a wrong password and an unknown email. |
| Sessions | Opaque random token in an HttpOnly, SameSite=Lax cookie. Only its SHA-256 hash is stored. Seven-day sliding expiry; sign-out deletes the session on the server. |
| Roles | `CUSTOMER` and `ADMIN`, read from the database on every request. Registration always creates a customer; administrators come from the seed script. |
| Admin routes | One guard on the whole `/admin` API router: 401 when signed out, 403 for customers. The web workspace asks the API before rendering. |
| CSRF | SameSite cookies plus an `Origin` / `Sec-Fetch-Site` check on every state-changing request. |
| Same-origin API | The browser calls `/api/*` on the web origin, which Next.js forwards to the API, so the session cookie is always first-party. |
| Abuse | Failed sign-in and registration attempts are rate-limited per address. |

## Catalogue

| Concern | Approach |
|---|---|
| Structure | Categories are two levels deep. A product has one or more variants; price, SKU and stock live on the variant. |
| Money | Integer kobo everywhere. Typed amounts are parsed with string arithmetic, never floats. |
| Integrity | Database CHECK constraints: price above zero, compare-at above price, stock never negative. |
| Stock | Every change is a row in an append-only inventory ledger with the actor and reason. Opening stock is the first entry. |
| Removal | Products are archived and variants retired, never deleted, so future order history stays valid. Categories with products cannot be deleted. |
| Images | Type is detected from the file's bytes, not its name. Stored under random keys behind a storage interface (local disk now, object storage later). Alt text is required. |
| Web addresses | Slugs are derived from names, kept stable on rename, and unique. |

## Storefront

| Concern | Approach |
|---|---|
| Visibility | Only active products with at least one active variant are public. Drafts and archived products answer 404, the same as products that do not exist. |
| Listing | Search, category, price, sale and in-stock filters, four sort orders and pagination, all held in the URL so any view can be shared or reloaded. |
| Query | Filters and sorting use per-product aggregates (lowest price, total stock) in one parameterised SQL query. |
| Stock | The public sees an availability level and an order limit, never the exact count. |
| Not found | A missing product renders the not-found page with a `noindex` tag. Because pages stream, the HTTP status is 200; this is the documented Next.js behaviour. |

## Cart

| Concern | Approach |
|---|---|
| Ownership | A guest cart is tied to an HttpOnly cookie token (only its hash is stored). A signed-in customer's cart belongs to the account and follows them across devices. |
| Sign-in | The guest cart merges into the account cart on sign-in or registration, with quantities capped at the per-item limit. |
| Prices | The client sends a variant id and a quantity, never a price. Every response recomputes totals from the catalogue. |
| Limits | Stock and a ten-per-item limit are enforced on every add and update, and hold under simultaneous requests. |
| Catalogue drift | Each line reports whether it is still buyable and whether its price changed since the customer saw it. "Update cart" reconciles the cart with the catalogue. |
| Isolation | No cart id appears in any URL; a visitor can only reach their own cart's lines. |

Stock is not reserved while an item sits in a cart. It is claimed at checkout.

## Conventions

- The server is authoritative for prices, totals, stock, roles and payment state.
- Every error response uses the envelope in `packages/contracts/src/errors.ts`.
- Configuration is validated at startup (`apps/api/src/config/env.ts`); secrets live only in untracked `.env` files.
- Logs redact credentials, cookies and payment signatures.
