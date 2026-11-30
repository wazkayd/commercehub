import {
  MAX_IMAGE_BYTES,
  adminProductQuerySchema,
  categoryInputSchema,
  imageAltTextSchema,
  imageOrderSchema,
  imageUpdateSchema,
  productInputSchema,
  type AdminCategoryList,
} from "@commercehub/contracts";
import { Router, type RequestHandler } from "express";
import multer from "multer";
import { HttpError } from "../../http/errors";
import { parseBody, parseQuery, uuidParam } from "../../http/validate";
import { getAuth } from "../identity/auth.middleware";
import type { CategoryService } from "./category.service";
import type { ProductService } from "./product.service";

interface CatalogueAdminDeps {
  categories: CategoryService;
  products: ProductService;
}

/** Holds one upload in memory, capped at the image size limit, so its bytes can be inspected. */
function singleImageUpload(): RequestHandler {
  const upload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: MAX_IMAGE_BYTES, files: 1, fields: 5 },
  }).single("file");

  return (req, res, next) => {
    upload(req, res, (error: unknown) => {
      if (error instanceof multer.MulterError) {
        const message =
          error.code === "LIMIT_FILE_SIZE"
            ? `Image must be ${MAX_IMAGE_BYTES / 1024 / 1024} MB or smaller`
            : "Upload one image file";
        next(HttpError.validation([{ path: "file", message }]));
        return;
      }
      next(error);
    });
  };
}

/**
 * Catalogue management. Mounted inside the /admin router, so every route here is already
 * behind the ADMIN role guard.
 */
export function createCatalogueAdminRouter(deps: CatalogueAdminDeps): Router {
  const router = Router();
  const { categories, products } = deps;

  // ---- Categories ---------------------------------------------------------

  router.get("/categories", async (_req, res) => {
    const body: AdminCategoryList = { items: await categories.list() };
    res.json(body);
  });

  router.post("/categories", async (req, res) => {
    const category = await categories.create(parseBody(categoryInputSchema, req));
    res.status(201).json({ category });
  });

  router.patch("/categories/:id", async (req, res) => {
    const category = await categories.update(uuidParam(req, "id"), parseBody(categoryInputSchema, req));
    res.json({ category });
  });

  router.delete("/categories/:id", async (req, res) => {
    await categories.remove(uuidParam(req, "id"));
    res.status(204).end();
  });

  // ---- Products -----------------------------------------------------------

  router.get("/products", async (req, res) => {
    res.json(await products.list(parseQuery(adminProductQuerySchema, req)));
  });

  router.post("/products", async (req, res) => {
    const product = await products.create(parseBody(productInputSchema, req), getAuth(req).user.id);
    res.status(201).json({ product });
  });

  router.get("/products/:id", async (req, res) => {
    res.json({ product: await products.get(uuidParam(req, "id")) });
  });

  // PUT, not PATCH: the request carries the product's full desired state, variants included.
  router.put("/products/:id", async (req, res) => {
    const product = await products.update(uuidParam(req, "id"), parseBody(productInputSchema, req), getAuth(req).user.id);
    res.json({ product });
  });

  // ---- Product images -----------------------------------------------------

  router.post("/products/:id/images", singleImageUpload(), async (req, res) => {
    if (!req.file) throw HttpError.validation([{ path: "file", message: "Choose an image to upload" }]);
    const altText = imageAltTextSchema.safeParse((req.body as { altText?: unknown } | undefined)?.altText);
    if (!altText.success) {
      throw HttpError.validation([{ path: "altText", message: altText.error.issues[0]?.message ?? "Describe the image" }]);
    }

    const image = await products.addImage(uuidParam(req, "id"), { bytes: req.file.buffer }, altText.data);
    res.status(201).json({ image });
  });

  router.put("/products/:id/images/order", async (req, res) => {
    const { imageIds } = parseBody(imageOrderSchema, req);
    res.json({ images: await products.reorderImages(uuidParam(req, "id"), imageIds) });
  });

  router.patch("/products/:id/images/:imageId", async (req, res) => {
    const { altText } = parseBody(imageUpdateSchema, req);
    res.json({ image: await products.updateImage(uuidParam(req, "id"), uuidParam(req, "imageId"), altText) });
  });

  router.delete("/products/:id/images/:imageId", async (req, res) => {
    await products.removeImage(uuidParam(req, "id"), uuidParam(req, "imageId"));
    res.status(204).end();
  });

  return router;
}
