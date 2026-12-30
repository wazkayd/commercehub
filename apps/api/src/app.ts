import { randomBytes, randomUUID } from "node:crypto";
import path from "node:path";
import cookieParser from "cookie-parser";
import cors from "cors";
import express, { type Express } from "express";
import helmet from "helmet";
import { pinoHttp } from "pino-http";
import type { Env } from "./config/env";
import { verifyRequestOrigin } from "./http/csrf";
import { errorHandler, notFoundHandler } from "./http/error-handler";
import { createCredentialLimiter, type RateLimitOptions } from "./http/rate-limit";
import type { Logger } from "./lib/logger";
import type { PrismaClient } from "./lib/prisma";
import { cartCookieConfig, cartOwner, clearCartCookie, createCartRouter, readGuestCartToken } from "./modules/cart/cart.routes";
import { createCartService, type CartService } from "./modules/cart/cart.service";
import { createCatalogueAdminRouter } from "./modules/catalogue/catalogue.admin.routes";
import { createCategoryService, type CategoryService } from "./modules/catalogue/category.service";
import { createDatabaseStorage, createLocalDiskStorage, type ImageStorage } from "./modules/catalogue/image-storage";
import { createProductService, type ProductService } from "./modules/catalogue/product.service";
import { createStorefrontRouter } from "./modules/catalogue/storefront.routes";
import { createStorefrontService } from "./modules/catalogue/storefront.service";
import { createEngagementRouter } from "./modules/engagement/engagement.routes";
import { createEngagementService, type EngagementService } from "./modules/engagement/engagement.service";
import { createHealthRouter, type DatabasePing } from "./modules/health/health.routes";
import { authenticate } from "./modules/identity/auth.middleware";
import { findOrCreateDemoViewer, refuseDemoWrites } from "./modules/identity/demo-viewer";
import { createAdminRouter, createAuthRouter } from "./modules/identity/identity.routes";
import { createIdentityService } from "./modules/identity/identity.service";
import { sessionCookieConfig } from "./modules/identity/session-cookie";
import { createSessionService } from "./modules/identity/session.service";
import { rateLimit } from "express-rate-limit";
import { createAnalyticsService } from "./modules/analytics/analytics.service";
import { createDiscountService } from "./modules/marketing/discount.service";
import { createMerchantAdminRouter } from "./modules/merchant/merchant.routes";
import { createMerchantService } from "./modules/merchant/merchant.service";
import { createInventoryService, type InventoryService } from "./modules/inventory/inventory.service";
import { createFulfilmentAdminRouter, createOrderHistoryRouter } from "./modules/orders/fulfilment.routes";
import { createFulfilmentService, type FulfilmentService } from "./modules/orders/fulfilment.service";
import { createOrderRouter, createSimulatedPaymentRouter, createWebhookRouter } from "./modules/orders/order.routes";
import { createOrderService, type OrderService } from "./modules/orders/order.service";
import type { PaymentProvider } from "./modules/payments/payment-provider";
import { createPaystackProvider } from "./modules/payments/paystack.provider";
import { createSimulatedProvider, type SimulatedProvider } from "./modules/payments/simulated.provider";

export interface AppDependencies {
  env: Pick<
    Env,
    | "CORS_ORIGINS"
    | "NODE_ENV"
    | "SESSION_TTL_DAYS"
    | "TRUST_PROXY"
    | "STORE_CURRENCY"
    | "DEMO_ACCESS"
    | "MEDIA_STORAGE"
    | "MEDIA_STORAGE_DIR"
    | "MEDIA_BASE_URL"
    | "WEB_BASE_URL"
    | "STORE_TIME_ZONE"
    | "PAYSTACK_SECRET_KEY"
  >;
  logger: Logger;
  db: PrismaClient;
  /** Overridable so tests can script payment outcomes. */
  paymentProvider?: PaymentProvider;
  /** Overridable so tests can observe or fail file writes. */
  imageStorage?: ImageStorage;
  /** Overridable so tests can simulate a database outage. */
  pingDatabase?: DatabasePing;
  /** Overridable so tests can exercise throttling without thousands of requests. */
  credentialRateLimit?: RateLimitOptions;
  /** Overridable clock, so tests can move time forward to expire sessions. */
  now?: () => Date;
}

const REQUEST_ID_PATTERN = /^[\w-]{8,64}$/;
const DEFAULT_CREDENTIAL_RATE_LIMIT: RateLimitOptions = { windowMs: 15 * 60 * 1000, limit: 10 };

/**
 * Builds the Express application. All infrastructure is injected, so tests exercise the
 * real HTTP stack against a test database without a listening port.
 */
export function createApp(deps: AppDependencies): Express {
  return buildApp(deps).app;
}

/** The services behind the HTTP routes, for background jobs and the demo seed script. */
export interface AppServices {
  orders: OrderService;
  carts: CartService;
  fulfilment: FulfilmentService;
  inventory: InventoryService;
  categories: CategoryService;
  products: ProductService;
  engagement: EngagementService;
}

/** As `createApp`, but also exposes the services that background jobs need. */
export function buildApp(deps: AppDependencies): { app: Express; orders: OrderService; services: AppServices } {
  const { env, db } = deps;
  const app = express();

  app.disable("x-powered-by");
  app.set("trust proxy", env.TRUST_PROXY);

  app.use(
    pinoHttp({
      logger: deps.logger,
      // Honour an upstream request id only if it looks like one; otherwise mint our own.
      genReqId: (req, res) => {
        const incoming = req.headers["x-request-id"];
        const id = typeof incoming === "string" && REQUEST_ID_PATTERN.test(incoming) ? incoming : randomUUID();
        res.setHeader("x-request-id", id);
        return id;
      },
      // Health probes run every few seconds; logging each success is noise.
      autoLogging: { ignore: (req) => req.url?.startsWith("/health") ?? false },
    }),
  );

  app.use(helmet());
  app.use(cors({ origin: env.CORS_ORIGINS, credentials: true }));

  const pingDatabase: DatabasePing =
    deps.pingDatabase ??
    (async () => {
      await db.$queryRaw`SELECT 1`;
    });
  app.use("/health", createHealthRouter({ pingDatabase }));

  // Product images. Filenames are random and never reused, so browsers and any CDN in front
  // may cache them indefinitely. With object storage this route would go away and
  // MEDIA_BASE_URL would point at the bucket instead.
  const databaseStorage = env.MEDIA_STORAGE === "database" ? createDatabaseStorage(db) : null;
  if (databaseStorage) {
    app.get("/media/*key", async (req, res, next) => {
      const { key } = req.params as { key: string[] };
      const image = await databaseStorage.get(key.join("/"));
      if (!image) return next();
      res.set({ "Content-Type": image.contentType, "Cache-Control": "public, max-age=31536000, immutable" });
      res.end(image.bytes);
    });
  } else {
    app.use(
      "/media",
      express.static(path.resolve(env.MEDIA_STORAGE_DIR), {
        index: false,
        dotfiles: "deny",
        fallthrough: false,
        immutable: true,
        maxAge: "365d",
      }),
    );
  }

  // No real key configured: use the stand-in provider. Configuration forbids that in production.
  const paymentProvider =
    deps.paymentProvider ??
    (env.PAYSTACK_SECRET_KEY
      ? createPaystackProvider(env.PAYSTACK_SECRET_KEY)
      : createSimulatedProvider({ webBaseUrl: env.WEB_BASE_URL, signingSecret: randomBytes(32).toString("hex") }));
  const discounts = createDiscountService(db, { currency: env.STORE_CURRENCY, now: deps.now });
  const credentialLimiter = createCredentialLimiter(deps.credentialRateLimit ?? DEFAULT_CREDENTIAL_RATE_LIMIT);
  const orders = createOrderService(db, {
    discounts,
    currency: env.STORE_CURRENCY,
    provider: paymentProvider,
    callbackUrl: `${env.WEB_BASE_URL}/checkout/complete`,
    logger: deps.logger,
    now: deps.now,
  });

  // Before the origin check and JSON parser: webhooks come from the provider's servers and
  // must be verified against their exact raw bytes.
  app.use("/webhooks", createWebhookRouter(orders, paymentProvider));

  app.use(verifyRequestOrigin(env.CORS_ORIGINS));
  app.use(express.json({ limit: "100kb" }));
  app.use(cookieParser());

  const cookie = sessionCookieConfig(env.NODE_ENV);
  const sessions = createSessionService(db, { ttlDays: env.SESSION_TTL_DAYS, now: deps.now });
  const identity = createIdentityService(db);

  const cartCookie = cartCookieConfig(env.NODE_ENV);
  const carts = createCartService(db, { currency: env.STORE_CURRENCY, mediaBaseUrl: env.MEDIA_BASE_URL });

  app.use(authenticate(sessions, cookie));
  // Before every router: the demo account is read-only everywhere, not only in the workspace.
  app.use(refuseDemoWrites);

  app.use(
    "/auth",
    createAuthRouter({
      identity,
      sessions,
      cookie,
      credentialLimiter,
      demoViewer: env.DEMO_ACCESS ? () => findOrCreateDemoViewer(db) : undefined,
      // Signing in adopts whatever the visitor put in their cart beforehand.
      onSignedIn: async (req, res, userId) => {
        const guestToken = readGuestCartToken(req, cartCookie);
        if (!guestToken) return;
        // Orders first: they are found by the same token the cart merge is about to retire.
        await orders.adoptGuestOrders(guestToken, userId);
        await carts.mergeGuestCart(guestToken, userId);
        clearCartCookie(res, cartCookie);
      },
    }),
  );
  const storage = deps.imageStorage ?? databaseStorage ?? createLocalDiskStorage(env.MEDIA_STORAGE_DIR);
  const categories = createCategoryService(db);
  const products = createProductService(db, {
    currency: env.STORE_CURRENCY,
    mediaBaseUrl: env.MEDIA_BASE_URL,
    storage,
  });
  const fulfilment = createFulfilmentService(db, { now: deps.now });
  const inventory = createInventoryService(db, { mediaBaseUrl: env.MEDIA_BASE_URL });
  const visitLimiter = rateLimit({
    windowMs: 60 * 60 * 1000,
    limit: 30,
    standardHeaders: false,
    legacyHeaders: false,
    // Over the limit: answer as usual, but do not count the visit.
    handler: (_req, res) => void res.status(204).end(),
  });
  const merchant = createMerchantService(db, {
    currency: env.STORE_CURRENCY,
    timeZone: env.STORE_TIME_ZONE,
    paymentMode: paymentProvider.name === "paystack" ? "paystack_test" : "simulated",
  });
  const analytics = createAnalyticsService(db, { currency: env.STORE_CURRENCY, timeZone: env.STORE_TIME_ZONE, now: deps.now });
  app.use(
    "/admin",
    createAdminRouter([
      createCatalogueAdminRouter({ categories, products }),
      createFulfilmentAdminRouter(fulfilment, inventory, analytics),
      createMerchantAdminRouter({ merchant, discounts, currency: env.STORE_CURRENCY, credentialLimiter }),
    ]),
  );

  // One request per browser session, sent by the storefront. Limited per address so the
  // visit count cannot be inflated cheaply; anything over the limit is simply not counted.
  app.post("/visits", visitLimiter, async (_req, res) => {
    await analytics.recordVisit();
    res.status(204).end();
  });

  const storefront = createStorefrontService(db, { currency: env.STORE_CURRENCY, mediaBaseUrl: env.MEDIA_BASE_URL });
  // Before the storefront router, so "/products/:slug/reviews" is matched here.
  const engagement = createEngagementService(db, storefront);
  app.use(createEngagementRouter(engagement));
  app.use(createStorefrontRouter(storefront));
  app.use("/cart", createCartRouter(carts, cartCookie));
  // Registered before the order router so "/orders" (the list) is not read as an order reference.
  app.use(createOrderHistoryRouter(fulfilment));
  app.use(createOrderRouter(orders, (req) => cartOwner(req, cartCookie)));
  if ("decide" in paymentProvider) {
    app.use("/simulated-payments", createSimulatedPaymentRouter(paymentProvider as SimulatedProvider));
  }

  app.use(notFoundHandler);
  app.use(errorHandler);

  return { app, orders, services: { orders, carts, fulfilment, inventory, categories, products, engagement } };
}
