import type { AdminCategory, CategoryInput } from "@commercehub/contracts";
import { HttpError } from "../../http/errors";
import type { PrismaClient } from "../../lib/prisma";
import { isRecordNotFound, isUniqueViolation } from "../../lib/prisma-errors";
import { generateUniqueSlug, slugConflict } from "./slug";

const withCounts = { _count: { select: { products: true, children: true } } } as const;

interface CategoryRow {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  parentId: string | null;
  sortOrder: number;
  _count: { products: number; children: number };
}

function toAdminCategory(row: CategoryRow): AdminCategory {
  return {
    id: row.id,
    name: row.name,
    slug: row.slug,
    description: row.description,
    parentId: row.parentId,
    sortOrder: row.sortOrder,
    productCount: row._count.products,
    childCount: row._count.children,
  };
}

function parentIssue(message: string): HttpError {
  return HttpError.validation([{ path: "parentId", message }]);
}

export function createCategoryService(db: PrismaClient) {
  /** Categories are two levels deep: a parent must exist and must itself be top-level. */
  async function assertValidParent(parentId: string | null, selfId?: string): Promise<void> {
    if (parentId === null) return;
    if (parentId === selfId) throw parentIssue("A category cannot be its own parent");

    const parent = await db.category.findUnique({ where: { id: parentId } });
    if (!parent) throw parentIssue("The parent category no longer exists");
    if (parent.parentId !== null) throw parentIssue("Choose a top-level category as the parent");

    if (selfId) {
      const childCount = await db.category.count({ where: { parentId: selfId } });
      if (childCount > 0) throw parentIssue("A category that has sub-categories cannot become a sub-category");
    }
  }

  return {
    async list(): Promise<AdminCategory[]> {
      const rows = await db.category.findMany({
        include: withCounts,
        orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
      });
      return rows.map(toAdminCategory);
    },

    async create(input: CategoryInput): Promise<AdminCategory> {
      await assertValidParent(input.parentId);
      const slug =
        input.slug ??
        (await generateUniqueSlug(input.name, async (candidate) =>
          Boolean(await db.category.findUnique({ where: { slug: candidate }, select: { id: true } })),
        ));

      try {
        const row = await db.category.create({
          data: {
            name: input.name,
            slug,
            description: input.description,
            parentId: input.parentId,
            sortOrder: input.sortOrder,
          },
          include: withCounts,
        });
        return toAdminCategory(row);
      } catch (error) {
        if (isUniqueViolation(error)) throw slugConflict();
        throw error;
      }
    },

    /** Leaving `slug` out keeps the current one: renaming must not silently break existing links. */
    async update(id: string, input: CategoryInput): Promise<AdminCategory> {
      await assertValidParent(input.parentId, id);

      try {
        const row = await db.category.update({
          where: { id },
          data: {
            name: input.name,
            ...(input.slug ? { slug: input.slug } : {}),
            description: input.description,
            parentId: input.parentId,
            sortOrder: input.sortOrder,
          },
          include: withCounts,
        });
        return toAdminCategory(row);
      } catch (error) {
        if (isRecordNotFound(error)) throw HttpError.notFound("Category not found");
        if (isUniqueViolation(error)) throw slugConflict();
        throw error;
      }
    },

    /** Refuses while anything depends on the category, and says what. Nothing is cascaded away. */
    async remove(id: string): Promise<void> {
      const category = await db.category.findUnique({ where: { id }, include: withCounts });
      if (!category) throw HttpError.notFound("Category not found");

      const { products, children } = category._count;
      if (products > 0) {
        throw new HttpError(
          "CONFLICT",
          `Move or archive the ${products === 1 ? "1 product" : `${products} products`} in this category before deleting it`,
        );
      }
      if (children > 0) {
        throw new HttpError("CONFLICT", "Delete or move this category's sub-categories first");
      }

      // A product or sub-category added between the check and the delete is still caught:
      // both foreign keys are ON DELETE RESTRICT.
      await db.category.deleteMany({ where: { id } });
    },
  };
}

export type CategoryService = ReturnType<typeof createCategoryService>;
