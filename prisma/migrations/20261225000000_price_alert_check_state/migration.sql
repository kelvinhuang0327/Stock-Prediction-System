-- AlterTable
ALTER TABLE "PriceAlert" ADD COLUMN "lastCheckNote" TEXT;
ALTER TABLE "PriceAlert" ADD COLUMN "lastCheckedAt" DATETIME;
ALTER TABLE "PriceAlert" ADD COLUMN "lastDeliveryError" TEXT;
ALTER TABLE "PriceAlert" ADD COLUMN "sendClaimedAt" DATETIME;
