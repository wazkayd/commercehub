-- CreateEnum
CREATE TYPE "DiscountType" AS ENUM ('PERCENT', 'FIXED');

-- AlterTable
ALTER TABLE "orders" ADD COLUMN     "discount_code" TEXT,
ADD COLUMN     "discount_code_id" UUID,
ADD COLUMN     "discount_minor" INTEGER NOT NULL DEFAULT 0;

-- CreateTable
CREATE TABLE "visits" (
    "id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "visits_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "discount_codes" (
    "id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "description" TEXT,
    "type" "DiscountType" NOT NULL,
    "value" INTEGER NOT NULL,
    "min_subtotal_minor" INTEGER NOT NULL DEFAULT 0,
    "starts_at" TIMESTAMPTZ(3),
    "ends_at" TIMESTAMPTZ(3),
    "usage_limit" INTEGER,
    "times_used" INTEGER NOT NULL DEFAULT 0,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "discount_codes_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "visits_created_at_idx" ON "visits"("created_at");

-- CreateIndex
CREATE UNIQUE INDEX "discount_codes_code_key" ON "discount_codes"("code");

-- AddForeignKey
ALTER TABLE "orders" ADD CONSTRAINT "orders_discount_code_id_fkey" FOREIGN KEY ("discount_code_id") REFERENCES "discount_codes"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Integrity rules the Prisma schema cannot express.

-- An order's total now accounts for a discount, which can never reach the whole subtotal.
ALTER TABLE "orders" DROP CONSTRAINT "orders_amounts_valid";
ALTER TABLE "orders"
  ADD CONSTRAINT "orders_amounts_valid" CHECK (
    "subtotal_minor" > 0
    AND "delivery_minor" >= 0
    AND "discount_minor" >= 0
    AND "discount_minor" < "subtotal_minor"
    AND "total_minor" = "subtotal_minor" - "discount_minor" + "delivery_minor"
  );

ALTER TABLE "discount_codes"
  ADD CONSTRAINT "discount_codes_value_valid" CHECK ("value" > 0 AND ("type" <> 'PERCENT' OR "value" <= 90)),
  ADD CONSTRAINT "discount_codes_minimum_valid" CHECK ("min_subtotal_minor" >= 0),
  ADD CONSTRAINT "discount_codes_usage_valid" CHECK (
    "times_used" >= 0 AND ("usage_limit" IS NULL OR ("usage_limit" > 0 AND "times_used" <= "usage_limit"))
  ),
  ADD CONSTRAINT "discount_codes_code_upper" CHECK ("code" = UPPER("code") AND LENGTH("code") BETWEEN 3 AND 32);
