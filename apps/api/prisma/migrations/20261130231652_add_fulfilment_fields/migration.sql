-- AlterTable
ALTER TABLE "orders" ADD COLUMN     "tracking_number" TEXT;

-- AlterTable
ALTER TABLE "product_variants" ADD COLUMN     "low_stock_threshold" INTEGER NOT NULL DEFAULT 5;

-- AddForeignKey
ALTER TABLE "order_status_history" ADD CONSTRAINT "order_status_history_actor_id_fkey" FOREIGN KEY ("actor_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "product_variants" ADD CONSTRAINT "product_variants_threshold_not_negative" CHECK ("low_stock_threshold" >= 0);
