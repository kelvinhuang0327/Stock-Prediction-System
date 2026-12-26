-- CreateTable
CREATE TABLE "StockTrade" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "stockId" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "tradeDate" TEXT NOT NULL,
    "shares" INTEGER NOT NULL DEFAULT 0,
    "price" REAL,
    "amount" REAL,
    "fee" REAL NOT NULL DEFAULT 0,
    "tax" REAL NOT NULL DEFAULT 0,
    "note" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "StockTrade_stockId_fkey" FOREIGN KEY ("stockId") REFERENCES "Stock" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateIndex
CREATE INDEX "StockTrade_stockId_tradeDate_idx" ON "StockTrade"("stockId", "tradeDate");
