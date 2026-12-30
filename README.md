# CommerceHub

A single-merchant e-commerce platform: a customer storefront, a merchant workspace and a REST API.
It is a portfolio project. Products are fictional and payments run in provider test mode only.

**Live demo:** https://commercehub-store.vercel.app (free hosting: the first visit after a quiet spell takes up to a minute to wake)

**Merchant workspace:** on the [sign-in page](https://commercehub-store.vercel.app/sign-in), choose **View the merchant demo**. No account is needed. The demo is read-only, and customers' personal details are masked.

| Storefront | Merchant workspace |
|---|---|
| ![Storefront home page with a hero banner and featured products](docs/screenshots/storefront-home.png) | ![Merchant dashboard with revenue, orders, conversion and a revenue trend chart](docs/screenshots/admin-dashboard.png) |
| ![Shop page listing best-selling products](docs/screenshots/storefront-shop.png) | ![Orders list with customers, statuses and totals](docs/screenshots/admin-orders.png) |
| ![Product page for a desk lamp with price, key features and add to cart](docs/screenshots/storefront-product.png) | ![Analytics page comparing visits, checkouts and paid orders](docs/screenshots/admin-analytics.png) |

The merchant workspace needs an administrator sign-in, so the screenshots above show it. Retake them with `node e2e/scripts/readme-screenshots.mjs` against a local store.

**Status:** All product capabilities are built and covered by unit, integration and end-to-end tests, with demo data and a reset. The storefront and merchant workspace follow the project's design mockup. It can be deployed on free hosting by following [DEPLOYMENT.md](DEPLOYMENT.md). Not done yet: page caching and image resizing.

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

To fill the store with demo products, customers, a month of orders and reviews, run `npm run demo:seed` on an empty store instead of `db:seed`. `npm run demo:reset -- --confirm-wipe` deletes **everything** and seeds again; it refuses to run in production unless `ALLOW_DEMO_RESET=true`. Demo customers (for example `ada@commercehub.test`) share the `DEMO_CUSTOMER_PASSWORD` from `apps/api/.env`.

The storefront is at `http://localhost:3000` and the merchant workspace at `/admin`.
Sign in to the workspace with the `SEED_ADMIN_EMAIL` and `SEED_ADMIN_PASSWORD` values from `apps/api/.env`.

API tests use a separate `commercehub_test` database, created automatically on the same server.

Check the API:

- `GET http://localhost:4000/health/live` reports that the process is up.
- `GET http://localhost:4000/health/ready` reports whether the database is reachable (200 or 503).

## Deploy it

[DEPLOYMENT.md](DEPLOYMENT.md) walks through a free public deployment: the web app on Vercel, the API on Render (from `render.yaml`) and PostgreSQL on Neon. Product images are kept on local disk by default; `MEDIA_STORAGE=database` keeps them in PostgreSQL instead, for hosts whose disk does not survive a restart. When the API is not answering (a free API sleeps when idle), the site says so and loads by itself once it is up.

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

## Testing

| Layer | What it covers | Run it |
|---|---|---|
| Unit and component | Money and slug helpers, URL state, forms, the cart, the chart, each admin screen's logic | `npm run test` |
| API integration | Every endpoint against a real PostgreSQL test database: validation, authorization, stock and payment integrity, concurrency | `npm run test` |
| End to end | The real web app and API in a browser: browsing, menus, guest purchase, declined payment, discount codes, accounts, wishlist, reviews, fulfilment, inventory, product creation, customers, reports and settings | `npm run e2e` |
| Accessibility | Automated WCAG 2.1 A and AA scan of 25 screens, plus a keyboard-only journey | part of `npm run e2e` |
| Mobile | No horizontal scrolling, working filters and a full purchase at phone size | part of `npm run e2e` |

End-to-end tests start their own API (port 4100) and a production build of the web app (port 3200) against a separate `commercehub_e2e` database that is wiped and reseeded on every run, so they never touch development data and can run while `npm run dev` is up. To drive a browser you already have instead of downloading one, set `PW_CHANNEL=msedge` or `PW_CHANNEL=chrome`. Otherwise run `npx playwright install chromium` once.

Automated accessibility checks find only some problems. They do not replace testing with a keyboard and a screen reader.

## Decisions

| Decision | Choice |
|---|---|
| Merchant model | Single merchant |
| Currency | NGN only, stored as integer kobo |
| Checkout | Guest checkout, with optional account |
| Variants | Simple variants: one option set per product, each with its own SKU and stock |
| Payments | Paystack test mode |
| In scope beyond the base spec | Sale pricing, wishlist, verified-purchase reviews, Buy Now, discount codes, sales reports with CSV export, visit counting |
| Photography | Licensed photographs stored in the repository, with sources in [ATTRIBUTION.md](ATTRIBUTION.md) |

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

## Checkout and payments

| Concern | Approach |
|---|---|
| What the browser sends | Contact details, address and a delivery choice. Never items, prices or totals: the order is built from the server-side cart and the catalogue. |
| Stock | Reserved when the order is placed, with one conditional `UPDATE ... WHERE stock_on_hand >= quantity` per line inside a transaction. Two buyers cannot both take the last unit. |
| Duplicate submits | Each checkout attempt carries an idempotency key. A repeated or simultaneous submit returns the same order. |
| Proof of payment | Only the provider's server-side verify call or a signed webhook can mark an order paid. The browser returning from the payment page proves nothing. |
| Webhooks | HMAC-SHA512 signature checked against the raw body in constant time. Each event is recorded once; redeliveries are acknowledged and ignored. |
| Settlement | One code path, safe to run any number of times and concurrently: it claims the payment row with a conditional update before changing anything. |
| Unpaid orders | Held for 15 minutes, then cancelled and their stock released. The provider is asked first, so a payment whose webhook was lost is honoured. |
| Edge cases | A wrong amount, or a payment that arrives after the stock was resold, is flagged `REFUND_DUE` instead of being fulfilled. |
| Delivery | Flat rates in `packages/contracts/src/checkout.ts`: Standard ₦2,500 (free from ₦100,000), Express ₦5,000. |

### Payment providers

With `PAYSTACK_SECRET_KEY` empty, the API uses a **simulated provider**: checkout leads to a local stand-in payment page where you approve or decline. Nothing leaves your machine.

To use **Paystack test mode**, put a test secret key (`sk_test_...`) in `apps/api/.env` and restart the API. Live keys are refused at startup. For webhooks, point Paystack at `https://<your-public-api>/webhooks/payments/paystack`; locally that needs a tunnel. Without a webhook the order is still confirmed when the customer returns, through the verify call.

The Paystack adapter is covered by tests against recorded response shapes. It has not yet been exercised against Paystack's live test API.

## Fulfilment and inventory

| Concern | Approach |
|---|---|
| Status moves | One table of allowed merchant moves (`packages/contracts/src/fulfilment.ts`): Paid → Processing → Shipped → Delivered, with cancellation possible until shipping. Nobody can mark an order paid by hand. |
| Concurrency | A move is a conditional update on the status the merchant was looking at. Two simultaneous moves on one order cannot both succeed. |
| Cancelling a paid order | Requires a reason, returns the items to stock with ledger entries, and marks the payment `REFUND_DUE`. Issuing the refund is a manual step at the provider. |
| History | Every status change records who made it and when. Customers see the timeline without internal notes or staff names. |
| Stock adjustments | Restock, damage or correction, each with the actor and reason. A removal is a conditional update and cannot take stock below zero, even under simultaneous requests. |
| Ledger | Append-only. The running balance shown in stock history is computed from the entries with a window function, so it cannot drift from them. |
| Low stock | Each item has its own threshold; the inventory list can be filtered to items at or below it. |

## Merchant insights

| Concern | Approach |
|---|---|
| Source | Every figure is computed from orders and payments on request. Nothing is estimated or seeded. |
| Revenue | Counted on the day the payment was confirmed, and only while that payment stands. Unpaid, failed and refunded orders add nothing. |
| Periods | Last 7, 30 or 90 days, each compared with the same number of days before it. |
| Days | Cut at midnight in the store's time zone (`STORE_TIME_ZONE`, default `Africa/Lagos`), not UTC. |
| Conversion | Paid orders divided by visits. A visit is one browser session, counted by a single request that carries no data; only the time is stored. With no visits the figure is shown as unknown, never estimated. |
| Checkout completion | Share of started checkouts whose payment completed, on the Analytics page. |
| Chart | Daily revenue for this period and the previous one on a shared axis. The two lines differ in colour and stroke, with a legend, a keyboard-accessible readout and a table view of the same data. Colours validated for chart use, including colour-blind separation. |

## Discount codes

| Concern | Approach |
|---|---|
| Who decides | The browser sends only the code. The server decides whether it applies and how much it takes off, and charges that amount. |
| Rules | Percentage (up to 90%) or fixed amount, with optional minimum spend, start and end dates and a usage limit. A discount never leaves less than ₦100 to pay for the items; delivery is charged separately. |
| Usage limit | A use is taken when the order is placed, with one conditional `UPDATE` inside the order's transaction, so two orders racing for the last use cannot both get it. |
| Abandoned orders | If the order is never paid for, its use of the code is returned along with its stock. |
| History | An order stores the code as typed and the amount taken off, so deleting a code never changes what past orders say. |
| Refusals | Each has its own message (not valid, not active yet, expired, limit reached, minimum spend). A code that does not exist and one that is switched off get the same answer. |

## Customers, analytics and reports

| Area | Approach |
|---|---|
| Customers | Registered customers with paid orders, total spent and last order, searchable by name or email. Guests are not listed: they have no account. |
| Analytics | Visits, checkouts started and paid orders side by side, with the previous period for comparison. |
| Reports | Sales for any date range of up to a year, by day, by product and by top-level category, cut at midnight in the store's time zone. |
| CSV exports | Orders, sales by product and the current stock list. A cell that a spreadsheet would run as a formula is neutralised, so a customer's name or address cannot plant one. |
| Settings | An administrator can change their name and password. Changing the password signs out the account's other sessions. Store configuration is shown but not editable. |

## Photographs

The demo catalogue uses real photographs from Pexels, stored in the repository under `apps/api/src/demo/photos` and `apps/web/public/images` rather than hot-linked. Every file's photographer, source and changes are listed in [ATTRIBUTION.md](ATTRIBUTION.md) and in a machine-readable `manifest.json`. Selection rules: no prominent third-party logos, no recognisable branded products, no people. CommerceHub is fictional, and nothing in these photographs implies endorsement.

Product descriptions follow two light conventions: the first paragraph is the summary shown on cards, and lines starting with `- ` are shown as the product's key features.

## Wishlist, reviews and Buy Now

| Feature | Approach |
|---|---|
| Wishlist | Per signed-in customer, with a heart on every product card. One request tells a page which products are saved, however many cards it shows. Saving and removing are idempotent. A visitor who is not signed in is sent to sign in and returned to the product. |
| Reviews | Only a customer with a **delivered** order containing the product can review it, checked on the server on every write. One review per customer per product, replaceable and deletable by its author. |
| Ratings | Products show stars only once a real review exists. The average on cards, the product page and the review list all come from the same rows. |
| Reviewer privacy | Shown as first name and last initial. Emails and full names never leave the server. |
| Review text | Stored as written and rendered as text, never as markup. |
| Buy Now | Adds the chosen version to the cart, with the usual server-side stock and price checks, and goes straight to checkout. Checkout covers the whole cart. |

There is no review moderation screen yet: a merchant cannot hide or remove a review.

## Conventions

- The server is authoritative for prices, totals, stock, roles and payment state.
- Every error response uses the envelope in `packages/contracts/src/errors.ts`.
- Configuration is validated at startup (`apps/api/src/config/env.ts`); secrets live only in untracked `.env` files.
- Logs redact credentials, cookies and payment signatures.
