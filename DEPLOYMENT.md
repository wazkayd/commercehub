# Deploying CommerceHub

A public showcase on free hosting. Three services, each doing the one thing it is good at:

| Part | Host | Why |
|---|---|---|
| Web app (`apps/web`) | [Vercel](https://vercel.com), Hobby plan | Built for Next.js; always on. |
| API (`apps/api`) | [Render](https://render.com), Free plan | Runs a long-lived Node server from `render.yaml`. |
| PostgreSQL | [Neon](https://neon.com), Free plan | Does not expire. Render's free database is deleted after 30 days. |

Browsers only ever talk to the web app. It forwards `/api/*` to the API, so the session cookie stays first-party and the API's address is never shown to visitors.

## What free hosting costs you

- **The API sleeps** after 15 minutes without a request and takes up to a minute to wake. The site explains this to the first visitor with a notice and loads by itself when the API answers. Changing `plan: free` to `plan: starter` in `render.yaml` (about $7 a month) removes the sleep; nothing else changes.
- **Render's disk is wiped on every restart**, so product images are stored in PostgreSQL (`MEDIA_STORAGE=database`). The demo's images are about 3 MB against Neon's 1 GB allowance.
- **The database pauses** after 5 idle minutes and resumes in about a second.

## Before you start

- This is a showcase. Payments are simulated (`ALLOW_SIMULATED_PAYMENTS=true`), and the API refuses a live Paystack key. Do not put real customer data in it.
- `DEMO_ACCESS=true` puts a **View the merchant demo** button on the sign-in page. It signs a visitor in, with no password, to a shared account that can read the merchant workspace and change nothing anywhere. That account sees names, emails, phone numbers and street addresses masked, and cannot search by them. Remove the variable to switch the demo off; your own admin account is unaffected either way.
- Secrets live only in the hosts' dashboards. Nothing in this guide is committed to the repository.
- Whoever has the administrator password can change every product and order in the demo. Share it deliberately, and see "Resetting the demo" below.

## 1. Database (Neon)

1. Create a project. Choose the region closest to the API: **AWS Europe (Frankfurt)**.
2. Open **Connect** and copy the connection string with **connection pooling turned off**. Migrations need a direct connection. It starts with `postgresql://`.

Keep that string for step 3. It contains the database password, so treat it as a secret.

## 2. Web app (Vercel), first pass

1. **Add New → Project**, and import the `commercehub` repository.
2. Set **Root Directory** to `apps/web`. Leave the framework (Next.js) and build settings as detected.
3. Deploy. The site will show "The store's server is starting up": expected, because there is no API yet.
4. Note the site's address, for example `https://commercehub-abc.vercel.app`.

## 3. API (Render)

1. **New → Blueprint**, and pick the `commercehub` repository. Render reads `render.yaml`.
2. Fill in the four values it asks for:

   | Variable | Value |
   |---|---|
   | `DATABASE_URL` | The Neon connection string from step 1. |
   | `WEB_BASE_URL` | The Vercel address from step 2, without a trailing slash. |
   | `CORS_ORIGINS` | The same address. |
   | `SEED_ADMIN_EMAIL` | The email the administrator signs in with. It is only a sign-in name: no email is sent to it. |

3. Apply. The first build applies the migrations and fills the empty store with the demo catalogue, customers, orders and photographs. Later builds leave existing data alone.
4. Note the API's address, for example `https://commercehub-api.onrender.com`, and check that `https://<that address>/health/ready` answers `{"status":"ready",...}`.

Render generates `SEED_ADMIN_PASSWORD` and `DEMO_CUSTOMER_PASSWORD`. Read them under the service's **Environment** tab when you need to sign in.

## 4. Web app, second pass

1. In the Vercel project: **Settings → Environment Variables**, add `API_URL` with the Render address from step 3 (no trailing slash).
2. **Deployments → Redeploy** the latest deployment. The forwarding rule is fixed when the site is built, so a redeploy is required.

The store is now live. Sign in to `/admin` with `SEED_ADMIN_EMAIL` and the generated `SEED_ADMIN_PASSWORD`.

## 5. Check the visitor address

Sign-in throttling and visit counting work per visitor address, which the API reads from the `X-Forwarded-For` header. `TRUST_PROXY` says how many proxies to trust in that header, and `render.yaml` sets it to `4`, the count observed on the live deployment.

To confirm it still holds: open the Render service's **Logs**, visit a page on the site, and find a request line. Count the addresses in its `x-forwarded-for` header. `TRUST_PROXY` should equal that count; if it differs, change it under **Environment** and save.

Too low, and all visitors share one throttle (sign-ins may be refused too early). Too high, and someone calling the API's own address directly could dodge throttling by forging the header.

## After that

- **Updates:** merging to `main` redeploys both the web app and the API. Migrations run during the API build.
- **Changing the administrator password:** use **Settings** in the merchant workspace. The `SEED_ADMIN_PASSWORD` variable is only used when the account is first created.
- **Resetting the demo:** this deletes every product, order, customer and image, then seeds again. Set `ALLOW_DEMO_RESET=true` on the Render service, then from your own machine run the reset with the production settings in your terminal session only:

  ```powershell
  $env:DATABASE_URL = "<Neon connection string>"; $env:NODE_ENV = "production"; $env:ALLOW_DEMO_RESET = "true"; $env:MEDIA_STORAGE = "database"; $env:SEED_ADMIN_EMAIL = "<admin email>"; $env:SEED_ADMIN_PASSWORD = "<admin password>"; $env:DEMO_CUSTOMER_PASSWORD = "<demo customer password>"; npm run demo:reset -- --confirm-wipe
  ```

  Close that terminal afterwards so the values do not linger. Never put them in a file inside the repository.
- **Real Paystack test payments:** add `PAYSTACK_SECRET_KEY` (a `sk_test_...` key) on Render and remove `ALLOW_SIMULATED_PAYMENTS`. Live keys are refused.

## Not done yet

- **Page caching.** Every page asks the API each time, so a sleeping API delays the first visit. Caching the public catalogue pages would let them appear at once.
- **Image resizing.** Photographs are served at their stored size (about 120 KB each for the demo set).
