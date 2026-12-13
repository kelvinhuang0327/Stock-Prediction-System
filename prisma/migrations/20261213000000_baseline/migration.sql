-- CreateTable
CREATE TABLE "Stock" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "name" TEXT NOT NULL,
    "shortName" TEXT,
    "industry" TEXT,
    "listingDate" TEXT,
    "capital" REAL,
    "shares" REAL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL
);

-- CreateTable
CREATE TABLE "Watchlist" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "stockId" TEXT NOT NULL,
    "entryPrice" REAL,
    "quantity" INTEGER,
    "addedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    "note" TEXT,
    "tags" TEXT,
    CONSTRAINT "Watchlist_stockId_fkey" FOREIGN KEY ("stockId") REFERENCES "Stock" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "StockQuote" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "stockId" TEXT NOT NULL,
    "date" TEXT NOT NULL,
    "open" REAL NOT NULL,
    "high" REAL NOT NULL,
    "low" REAL NOT NULL,
    "close" REAL NOT NULL,
    "volume" REAL NOT NULL,
    "tradeValue" REAL NOT NULL,
    "change" REAL NOT NULL,
    "transactions" INTEGER NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "StockQuote_stockId_fkey" FOREIGN KEY ("stockId") REFERENCES "Stock" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "StockMetrics" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "stockId" TEXT NOT NULL,
    "date" TEXT NOT NULL,
    "pe" REAL,
    "pb" REAL,
    "dividendYield" REAL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "StockMetrics_stockId_fkey" FOREIGN KEY ("stockId") REFERENCES "Stock" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "MarketIndex" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "name" TEXT NOT NULL,
    "date" TEXT NOT NULL,
    "value" REAL NOT NULL,
    "change" REAL NOT NULL,
    "changePercent" REAL NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- CreateTable
CREATE TABLE "SyncLog" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "endpoint" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "records" INTEGER NOT NULL,
    "duration" INTEGER NOT NULL,
    "error" TEXT,
    "metadata" TEXT,
    "syncedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- CreateTable
CREATE TABLE "NewsEvent" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "title" TEXT NOT NULL,
    "summary" TEXT,
    "source" TEXT NOT NULL,
    "trustLevel" TEXT NOT NULL,
    "publishedAt" DATETIME NOT NULL,
    "relatedSymbols" TEXT NOT NULL,
    "relatedThemes" TEXT NOT NULL,
    "rawUrl" TEXT,
    "titleHash" TEXT NOT NULL,
    "ingestedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- CreateTable
CREATE TABLE "Prediction" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "stockId" TEXT NOT NULL,
    "date" TEXT NOT NULL,
    "targetDate" TEXT NOT NULL,
    "technicalScore" REAL NOT NULL,
    "newsScore" REAL NOT NULL,
    "totalScore" REAL NOT NULL,
    "signal" TEXT NOT NULL,
    "confidence" REAL NOT NULL,
    "factors" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "Prediction_stockId_fkey" FOREIGN KEY ("stockId") REFERENCES "Stock" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "InstitutionalChip" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "stockId" TEXT NOT NULL,
    "date" TEXT NOT NULL,
    "foreignBuy" REAL NOT NULL,
    "trustBuy" REAL NOT NULL,
    "dealerBuy" REAL NOT NULL,
    "totalBuy" REAL NOT NULL,
    "holders400" REAL,
    "holders1000" REAL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "availableAt" DATETIME,
    CONSTRAINT "InstitutionalChip_stockId_fkey" FOREIGN KEY ("stockId") REFERENCES "Stock" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "MonthlyRevenue" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "stockId" TEXT NOT NULL,
    "year" INTEGER NOT NULL,
    "month" INTEGER NOT NULL,
    "revenue" REAL NOT NULL,
    "yoyGrowth" REAL,
    "momGrowth" REAL,
    "releaseDate" DATETIME,
    "releaseDateSource" TEXT,
    "releaseDateConfidence" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "MonthlyRevenue_stockId_fkey" FOREIGN KEY ("stockId") REFERENCES "Stock" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "FinancialReport" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "stockId" TEXT NOT NULL,
    "year" INTEGER NOT NULL,
    "quarter" INTEGER NOT NULL,
    "eps" REAL NOT NULL,
    "netIncome" REAL NOT NULL,
    "grossMargin" REAL,
    "operatingMargin" REAL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "FinancialReport_stockId_fkey" FOREIGN KEY ("stockId") REFERENCES "Stock" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "PriceAlert" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "symbol" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "target" REAL NOT NULL,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "triggered" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    "user" TEXT
);

-- CreateTable
CREATE TABLE "DoublingFeatures" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "stockId" TEXT NOT NULL,
    "stockName" TEXT NOT NULL,
    "doublingStartDate" TEXT NOT NULL,
    "doublingEndDate" TEXT NOT NULL,
    "doublingDays" INTEGER NOT NULL,
    "startPrice" REAL NOT NULL,
    "peakPrice" REAL NOT NULL,
    "maxGain" REAL NOT NULL,
    "preRevenueYoY" REAL,
    "preChipConcentration" REAL,
    "preForeignHolding" REAL,
    "preTrustHolding" REAL,
    "preVolatility" REAL,
    "preMomentum" REAL,
    "featureVector" TEXT,
    "detectedBy" TEXT,
    "notes" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- CreateTable
CREATE TABLE "StrategySignal" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "stockId" TEXT NOT NULL,
    "date" TEXT NOT NULL,
    "strategyName" TEXT NOT NULL,
    "isSignal" BOOLEAN NOT NULL,
    "score" REAL,
    "label" TEXT,
    "reason" TEXT,
    "metadata" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- CreateTable
CREATE TABLE "DailyMarketSnapshot" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "snapshotDate" TEXT NOT NULL,
    "regime" TEXT NOT NULL,
    "regimeConfidence" REAL NOT NULL,
    "marketSummary" TEXT,
    "limitations" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- CreateTable
CREATE TABLE "DailyCandidateSnapshot" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "snapshotDate" TEXT NOT NULL,
    "symbol" TEXT NOT NULL,
    "name" TEXT,
    "alphaScore" REAL NOT NULL,
    "recommendationBucket" TEXT NOT NULL,
    "confidence" REAL NOT NULL,
    "screenBucket" TEXT NOT NULL,
    "whyIncluded" TEXT,
    "topFactors" TEXT,
    "keyRisks" TEXT,
    "dataCoverage" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- CreateTable
CREATE TABLE "DailyWatchlistSnapshot" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "snapshotDate" TEXT NOT NULL,
    "symbol" TEXT NOT NULL,
    "name" TEXT,
    "alphaScore" REAL,
    "recommendationBucket" TEXT,
    "price" REAL,
    "priceChangePercent" REAL,
    "riskLevel" TEXT,
    "dataCoverage" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- CreateTable
CREATE TABLE "NotificationDeliveryLog" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "channel" TEXT NOT NULL,
    "target" TEXT NOT NULL,
    "payloadType" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "errorMessage" TEXT,
    "sentAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "retryCount" INTEGER NOT NULL DEFAULT 0,
    "alertCount" INTEGER NOT NULL DEFAULT 0,
    "reportDate" TEXT,
    "metadata" TEXT
);

-- CreateTable
CREATE TABLE "PortfolioImpactSnapshot" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "snapshotDate" TEXT NOT NULL,
    "scope" TEXT NOT NULL,
    "symbols" TEXT,
    "themeConcentration" TEXT,
    "sectorConcentration" TEXT,
    "riskClusters" TEXT,
    "regimeExposure" TEXT,
    "summary" TEXT,
    "limitations" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL
);

-- CreateTable
CREATE TABLE "ResearchParameterSet" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "version" TEXT NOT NULL,
    "parameters" TEXT NOT NULL,
    "description" TEXT,
    "activatedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "deactivatedAt" DATETIME,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- CreateTable
CREATE TABLE "ExperimentRun" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "experimentId" TEXT NOT NULL,
    "parameterSetId" INTEGER,
    "status" TEXT NOT NULL,
    "previousStatus" TEXT NOT NULL,
    "evidenceLevel" TEXT NOT NULL,
    "findings" TEXT,
    "metrics" TEXT,
    "blockers" TEXT,
    "coverageSnapshot" TEXT,
    "startedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "completedAt" DATETIME,
    "durationMs" INTEGER,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ExperimentRun_parameterSetId_fkey" FOREIGN KEY ("parameterSetId") REFERENCES "ResearchParameterSet" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "SignalEffectivenessResult" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "experimentRunId" INTEGER,
    "signalType" TEXT NOT NULL,
    "window" INTEGER NOT NULL,
    "sampleSize" INTEGER NOT NULL,
    "hitRate" REAL NOT NULL,
    "avgReturn" REAL NOT NULL,
    "excessReturn" REAL NOT NULL,
    "excessHitRate" REAL,
    "volatility" REAL NOT NULL,
    "stabilityScore" REAL NOT NULL,
    "classification" TEXT NOT NULL,
    "brierLikeScore" REAL,
    "regimeBreakdown" TEXT,
    "persistence" TEXT,
    "limitations" TEXT,
    "evaluatedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "SignalEffectivenessResult_experimentRunId_fkey" FOREIGN KEY ("experimentRunId") REFERENCES "ExperimentRun" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "WalkForwardResult" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "experimentRunId" INTEGER,
    "signalType" TEXT NOT NULL,
    "window" INTEGER NOT NULL,
    "hasSufficientData" BOOLEAN NOT NULL,
    "firstHalf" TEXT NOT NULL,
    "secondHalf" TEXT NOT NULL,
    "consistencyLabel" TEXT NOT NULL,
    "hitRateDeviation" REAL NOT NULL,
    "classificationMatch" BOOLEAN NOT NULL,
    "excessReturnSignMatch" BOOLEAN NOT NULL,
    "limitations" TEXT,
    "evaluatedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "WalkForwardResult_experimentRunId_fkey" FOREIGN KEY ("experimentRunId") REFERENCES "ExperimentRun" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "RegimeStratifiedResult" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "experimentRunId" INTEGER,
    "signalType" TEXT NOT NULL,
    "window" INTEGER NOT NULL,
    "sampleSize" INTEGER NOT NULL,
    "overall" TEXT NOT NULL,
    "regimeBreakdown" TEXT NOT NULL,
    "consistencyLabel" TEXT NOT NULL,
    "dominantRegime" TEXT,
    "fragileRegimes" TEXT,
    "unknownRegimeFraction" REAL NOT NULL,
    "hasSufficientRegimeData" BOOLEAN NOT NULL,
    "limitations" TEXT,
    "evaluatedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "RegimeStratifiedResult_experimentRunId_fkey" FOREIGN KEY ("experimentRunId") REFERENCES "ExperimentRun" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "JobRunLog" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "jobName" TEXT NOT NULL,
    "scheduledFor" DATETIME NOT NULL,
    "startedAt" DATETIME,
    "finishedAt" DATETIME,
    "status" TEXT NOT NULL,
    "runMode" TEXT NOT NULL DEFAULT 'live_run',
    "triggerSource" TEXT NOT NULL,
    "idempotencyKey" TEXT NOT NULL,
    "summary" TEXT,
    "errorMessage" TEXT,
    "metadata" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL
);

-- CreateTable
CREATE TABLE "JobAlert" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "jobName" TEXT NOT NULL,
    "severity" TEXT NOT NULL,
    "message" TEXT NOT NULL,
    "alertKey" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "firstDetectedAt" DATETIME NOT NULL,
    "lastDetectedAt" DATETIME NOT NULL,
    "resolvedAt" DATETIME,
    "occurrenceCount" INTEGER NOT NULL DEFAULT 1,
    "latestJobRunLogId" INTEGER,
    "metadata" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL
);

-- CreateTable
CREATE TABLE "RecommendationHistory" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "recommendationKey" TEXT NOT NULL,
    "recommendationType" TEXT NOT NULL,
    "targetJob" TEXT NOT NULL,
    "targetFamily" TEXT,
    "severity" TEXT NOT NULL,
    "rationale" TEXT NOT NULL,
    "suggestedAction" TEXT NOT NULL,
    "confidence" REAL NOT NULL,
    "status" TEXT NOT NULL,
    "firstDetectedAt" DATETIME NOT NULL,
    "lastDetectedAt" DATETIME NOT NULL,
    "resolvedAt" DATETIME,
    "occurrenceCount" INTEGER NOT NULL DEFAULT 1,
    "metadata" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL
);

-- CreateTable
CREATE TABLE "AutonomousResearchSnapshot" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "snapshotDate" TEXT NOT NULL,
    "marketState" TEXT NOT NULL,
    "sectorStrength" TEXT,
    "candidateStocks" TEXT,
    "riskSignals" TEXT,
    "topInsights" TEXT,
    "dataCoverage" TEXT NOT NULL,
    "limitations" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL
);

-- CreateTable
CREATE TABLE "StrategyProposal" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "snapshotId" INTEGER NOT NULL,
    "symbol" TEXT NOT NULL,
    "setupType" TEXT NOT NULL,
    "thesis" TEXT NOT NULL,
    "entryCondition" TEXT NOT NULL,
    "invalidationCondition" TEXT NOT NULL,
    "stopLossRule" TEXT NOT NULL,
    "takeProfitRule" TEXT NOT NULL,
    "positionSizing" REAL NOT NULL,
    "conviction" TEXT NOT NULL,
    "supportingSignals" TEXT NOT NULL,
    "riskFactors" TEXT NOT NULL,
    "researchSnapshotId" INTEGER,
    "state" TEXT NOT NULL,
    "decisionMeta" TEXT,
    "ctoDecision" TEXT,
    "ctoDecisionReason" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "StrategyProposal_snapshotId_fkey" FOREIGN KEY ("snapshotId") REFERENCES "AutonomousResearchSnapshot" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "SimulatedTrade" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "proposalId" INTEGER NOT NULL,
    "snapshotId" INTEGER NOT NULL,
    "symbol" TEXT NOT NULL,
    "setupType" TEXT NOT NULL,
    "triggerTime" DATETIME,
    "entryDate" TEXT NOT NULL,
    "entryPrice" REAL NOT NULL,
    "simulatedFillPrice" REAL NOT NULL,
    "slippageModel" TEXT NOT NULL,
    "quantity" INTEGER NOT NULL,
    "marketContext" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "exitTime" DATETIME,
    "exitPrice" REAL,
    "pnlPct" REAL,
    "pnlAmount" REAL,
    "mfePct" REAL,
    "maePct" REAL,
    "holdingDays" INTEGER,
    "exitReason" TEXT,
    "stopHit" BOOLEAN,
    "targetHit" BOOLEAN,
    "triggerScore" REAL,
    "tradeMode" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "SimulatedTrade_proposalId_fkey" FOREIGN KEY ("proposalId") REFERENCES "StrategyProposal" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "SimulatedTrade_snapshotId_fkey" FOREIGN KEY ("snapshotId") REFERENCES "AutonomousResearchSnapshot" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "TradeReviewReport" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "tradeId" INTEGER NOT NULL,
    "snapshotId" INTEGER NOT NULL,
    "triggerType" TEXT NOT NULL,
    "preTrade" TEXT NOT NULL,
    "result" TEXT NOT NULL,
    "analysis" TEXT NOT NULL,
    "issues" TEXT NOT NULL,
    "recommendations" TEXT NOT NULL,
    "generatedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "TradeReviewReport_tradeId_fkey" FOREIGN KEY ("tradeId") REFERENCES "SimulatedTrade" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "TradeReviewReport_snapshotId_fkey" FOREIGN KEY ("snapshotId") REFERENCES "AutonomousResearchSnapshot" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "TradeJournalEntry" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "tradeId" INTEGER NOT NULL,
    "snapshotId" INTEGER NOT NULL,
    "decisionReasoning" TEXT NOT NULL,
    "executionDetail" TEXT NOT NULL,
    "lifecycle" TEXT NOT NULL,
    "researchSnapshot" TEXT,
    "pnlPct" REAL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "TradeJournalEntry_tradeId_fkey" FOREIGN KEY ("tradeId") REFERENCES "SimulatedTrade" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "TradeJournalEntry_snapshotId_fkey" FOREIGN KEY ("snapshotId") REFERENCES "AutonomousResearchSnapshot" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "StrategyLearningInsight" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "generatedAt" TEXT NOT NULL,
    "summary" TEXT NOT NULL,
    "successPatterns" TEXT,
    "failurePatterns" TEXT,
    "adjustmentSuggestions" TEXT,
    "sourceCount" INTEGER NOT NULL,
    "limitations" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL
);

-- CreateTable
CREATE TABLE "CtoReviewRun" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "runId" TEXT NOT NULL,
    "frequencyMode" TEXT NOT NULL,
    "startedAt" DATETIME NOT NULL,
    "completedAt" DATETIME NOT NULL,
    "durationSeconds" INTEGER NOT NULL,
    "candidateCount" INTEGER NOT NULL,
    "acceptedCount" INTEGER NOT NULL,
    "rejectedCount" INTEGER NOT NULL,
    "deferredCount" INTEGER NOT NULL,
    "reflectedCount" INTEGER NOT NULL,
    "summary" TEXT NOT NULL,
    "reportJson" TEXT NOT NULL,
    "isManual" BOOLEAN NOT NULL,
    "runIntent" TEXT,
    "parentRunId" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- CreateTable
CREATE TABLE "CtoIntentSignal" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "runId" TEXT NOT NULL,
    "runIntent" TEXT NOT NULL,
    "outcome" TEXT NOT NULL,
    "candidateCount" INTEGER NOT NULL,
    "acceptedCount" INTEGER NOT NULL,
    "rejectedCount" INTEGER NOT NULL,
    "deferredCount" INTEGER NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "CtoIntentSignal_runId_fkey" FOREIGN KEY ("runId") REFERENCES "CtoReviewRun" ("runId") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "CtoBacklogItem" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "findingId" TEXT NOT NULL,
    "ctoRunId" TEXT,
    "source" TEXT NOT NULL,
    "severity" TEXT NOT NULL,
    "impactScore" REAL NOT NULL,
    "urgency" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "suggestedAction" TEXT,
    "proposalId" INTEGER,
    "status" TEXT NOT NULL DEFAULT 'open',
    "priorityScore" REAL NOT NULL,
    "priorityLevel" TEXT NOT NULL,
    "agingBonus" INTEGER NOT NULL DEFAULT 0,
    "rank" INTEGER,
    "lastSelectedAt" DATETIME,
    "selectionCount" INTEGER NOT NULL DEFAULT 0,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL
);

-- CreateTable
CREATE TABLE "AdaptivePolicyState" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "resubmitMergeRate" REAL NOT NULL,
    "compareApproveRate" REAL NOT NULL,
    "forceLearningRate" REAL NOT NULL,
    "overallAcceptRate" REAL NOT NULL,
    "categoryPriorityBoosts" TEXT NOT NULL,
    "suggestions" TEXT NOT NULL,
    "policyConfidence" TEXT NOT NULL,
    "runsAnalyzed" INTEGER NOT NULL,
    "computedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- CreateTable
CREATE TABLE "ExecutionPolicyState" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "mode" TEXT NOT NULL,
    "consecutiveCategory" TEXT,
    "consecutiveCategoryCount" INTEGER NOT NULL DEFAULT 0,
    "updatedAt" DATETIME NOT NULL
);

-- CreateTable
CREATE TABLE "PolicyChangeHistory" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "policyKey" TEXT NOT NULL,
    "changedAt" DATETIME NOT NULL,
    "changedBy" TEXT NOT NULL,
    "oldValue" TEXT,
    "newValue" TEXT NOT NULL,
    "changedFields" TEXT NOT NULL,
    "reason" TEXT,
    "guardrailCount" INTEGER NOT NULL DEFAULT 0,
    "guardrailSummary" TEXT,
    "requiresConfirmation" BOOLEAN NOT NULL DEFAULT false,
    "guardrailDetails" TEXT,
    "highestGuardrailSeverity" TEXT,
    "metadata" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL
);

-- CreateTable
CREATE TABLE "OptimizationInsightRecord" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "insightType" TEXT NOT NULL,
    "sourceTaskId" TEXT NOT NULL,
    "evidence" TEXT NOT NULL,
    "confidence" REAL NOT NULL,
    "severity" TEXT NOT NULL,
    "affectedScope" TEXT,
    "regimeContext" TEXT,
    "expiresAt" DATETIME NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL
);

-- CreateTable
CREATE TABLE "ClassifierThresholds" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "coldWinRateMin" REAL NOT NULL DEFAULT 0.4,
    "saturationDeltaMax" REAL NOT NULL DEFAULT 0.03,
    "coldMinTrades" INTEGER NOT NULL DEFAULT 5,
    "weightWinRate" REAL NOT NULL DEFAULT 1.0,
    "weightTrendDelta" REAL NOT NULL DEFAULT 1.5,
    "weightDataCoverage" REAL NOT NULL DEFAULT 0.5,
    "totalClassifications" INTEGER NOT NULL DEFAULT 0,
    "correctClassifications" INTEGER NOT NULL DEFAULT 0,
    "lastCalibratedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL
);

-- CreateTable
CREATE TABLE "ClassifierCalibrationLog" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "classifiedAt" DATETIME NOT NULL,
    "state" TEXT NOT NULL,
    "confidenceScore" REAL NOT NULL,
    "confidenceLabel" TEXT NOT NULL,
    "reason" TEXT,
    "featuresJson" TEXT,
    "thresholdsJson" TEXT,
    "outcomeVerifiedAt" DATETIME,
    "outcomeState" TEXT,
    "isCorrect" BOOLEAN,
    "fpFnType" TEXT,
    "thresholdAdjusted" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- CreateTable
CREATE TABLE "OrchestratorSetting" (
    "key" TEXT NOT NULL PRIMARY KEY,
    "value" TEXT NOT NULL,
    "updatedAt" DATETIME NOT NULL
);

-- CreateTable
CREATE TABLE "MarketRegimeResult" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "date" TEXT NOT NULL,
    "regimeLabel" TEXT NOT NULL,
    "confidence" REAL NOT NULL,
    "taiexClose" REAL,
    "taiexMa50" REAL,
    "taiexMa200" REAL,
    "taiexReturn1d" REAL,
    "taiexReturn20d" REAL,
    "taiexVolatility20d" REAL,
    "marketBreadthProxy" REAL,
    "evidenceJson" TEXT,
    "missingFeaturesJson" TEXT,
    "pitSafetyJson" TEXT,
    "source" TEXT NOT NULL,
    "version" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL
);

-- CreateIndex
CREATE UNIQUE INDEX "Watchlist_stockId_key" ON "Watchlist"("stockId");

-- CreateIndex
CREATE INDEX "StockQuote_stockId_idx" ON "StockQuote"("stockId");

-- CreateIndex
CREATE INDEX "StockQuote_date_idx" ON "StockQuote"("date");

-- CreateIndex
CREATE UNIQUE INDEX "StockQuote_stockId_date_key" ON "StockQuote"("stockId", "date");

-- CreateIndex
CREATE UNIQUE INDEX "StockMetrics_stockId_date_key" ON "StockMetrics"("stockId", "date");

-- CreateIndex
CREATE UNIQUE INDEX "MarketIndex_name_date_key" ON "MarketIndex"("name", "date");

-- CreateIndex
CREATE INDEX "SyncLog_endpoint_syncedAt_idx" ON "SyncLog"("endpoint", "syncedAt");

-- CreateIndex
CREATE INDEX "NewsEvent_publishedAt_idx" ON "NewsEvent"("publishedAt");

-- CreateIndex
CREATE INDEX "NewsEvent_titleHash_idx" ON "NewsEvent"("titleHash");

-- CreateIndex
CREATE INDEX "NewsEvent_source_idx" ON "NewsEvent"("source");

-- CreateIndex
CREATE INDEX "Prediction_date_idx" ON "Prediction"("date");

-- CreateIndex
CREATE UNIQUE INDEX "Prediction_stockId_date_targetDate_key" ON "Prediction"("stockId", "date", "targetDate");

-- CreateIndex
CREATE INDEX "InstitutionalChip_date_idx" ON "InstitutionalChip"("date");

-- CreateIndex
CREATE INDEX "InstitutionalChip_availableAt_idx" ON "InstitutionalChip"("availableAt");

-- CreateIndex
CREATE UNIQUE INDEX "InstitutionalChip_stockId_date_key" ON "InstitutionalChip"("stockId", "date");

-- CreateIndex
CREATE UNIQUE INDEX "MonthlyRevenue_stockId_year_month_key" ON "MonthlyRevenue"("stockId", "year", "month");

-- CreateIndex
CREATE UNIQUE INDEX "FinancialReport_stockId_year_quarter_key" ON "FinancialReport"("stockId", "year", "quarter");

-- CreateIndex
CREATE INDEX "DoublingFeatures_doublingEndDate_idx" ON "DoublingFeatures"("doublingEndDate");

-- CreateIndex
CREATE INDEX "DoublingFeatures_maxGain_idx" ON "DoublingFeatures"("maxGain");

-- CreateIndex
CREATE UNIQUE INDEX "DoublingFeatures_stockId_doublingStartDate_key" ON "DoublingFeatures"("stockId", "doublingStartDate");

-- CreateIndex
CREATE INDEX "StrategySignal_date_idx" ON "StrategySignal"("date");

-- CreateIndex
CREATE INDEX "StrategySignal_isSignal_idx" ON "StrategySignal"("isSignal");

-- CreateIndex
CREATE UNIQUE INDEX "StrategySignal_stockId_date_strategyName_key" ON "StrategySignal"("stockId", "date", "strategyName");

-- CreateIndex
CREATE INDEX "DailyMarketSnapshot_snapshotDate_idx" ON "DailyMarketSnapshot"("snapshotDate");

-- CreateIndex
CREATE UNIQUE INDEX "DailyMarketSnapshot_snapshotDate_key" ON "DailyMarketSnapshot"("snapshotDate");

-- CreateIndex
CREATE INDEX "DailyCandidateSnapshot_snapshotDate_idx" ON "DailyCandidateSnapshot"("snapshotDate");

-- CreateIndex
CREATE INDEX "DailyCandidateSnapshot_symbol_idx" ON "DailyCandidateSnapshot"("symbol");

-- CreateIndex
CREATE UNIQUE INDEX "DailyCandidateSnapshot_snapshotDate_symbol_key" ON "DailyCandidateSnapshot"("snapshotDate", "symbol");

-- CreateIndex
CREATE INDEX "DailyWatchlistSnapshot_snapshotDate_idx" ON "DailyWatchlistSnapshot"("snapshotDate");

-- CreateIndex
CREATE INDEX "DailyWatchlistSnapshot_symbol_idx" ON "DailyWatchlistSnapshot"("symbol");

-- CreateIndex
CREATE UNIQUE INDEX "DailyWatchlistSnapshot_snapshotDate_symbol_key" ON "DailyWatchlistSnapshot"("snapshotDate", "symbol");

-- CreateIndex
CREATE INDEX "NotificationDeliveryLog_sentAt_idx" ON "NotificationDeliveryLog"("sentAt");

-- CreateIndex
CREATE INDEX "NotificationDeliveryLog_channel_idx" ON "NotificationDeliveryLog"("channel");

-- CreateIndex
CREATE INDEX "NotificationDeliveryLog_status_idx" ON "NotificationDeliveryLog"("status");

-- CreateIndex
CREATE INDEX "NotificationDeliveryLog_reportDate_idx" ON "NotificationDeliveryLog"("reportDate");

-- CreateIndex
CREATE INDEX "PortfolioImpactSnapshot_scope_snapshotDate_idx" ON "PortfolioImpactSnapshot"("scope", "snapshotDate");

-- CreateIndex
CREATE UNIQUE INDEX "PortfolioImpactSnapshot_snapshotDate_scope_key" ON "PortfolioImpactSnapshot"("snapshotDate", "scope");

-- CreateIndex
CREATE UNIQUE INDEX "ResearchParameterSet_version_key" ON "ResearchParameterSet"("version");

-- CreateIndex
CREATE INDEX "ExperimentRun_experimentId_idx" ON "ExperimentRun"("experimentId");

-- CreateIndex
CREATE INDEX "ExperimentRun_status_idx" ON "ExperimentRun"("status");

-- CreateIndex
CREATE INDEX "ExperimentRun_startedAt_idx" ON "ExperimentRun"("startedAt");

-- CreateIndex
CREATE INDEX "SignalEffectivenessResult_signalType_idx" ON "SignalEffectivenessResult"("signalType");

-- CreateIndex
CREATE INDEX "SignalEffectivenessResult_evaluatedAt_idx" ON "SignalEffectivenessResult"("evaluatedAt");

-- CreateIndex
CREATE INDEX "SignalEffectivenessResult_experimentRunId_idx" ON "SignalEffectivenessResult"("experimentRunId");

-- CreateIndex
CREATE INDEX "WalkForwardResult_signalType_idx" ON "WalkForwardResult"("signalType");

-- CreateIndex
CREATE INDEX "WalkForwardResult_evaluatedAt_idx" ON "WalkForwardResult"("evaluatedAt");

-- CreateIndex
CREATE INDEX "RegimeStratifiedResult_signalType_idx" ON "RegimeStratifiedResult"("signalType");

-- CreateIndex
CREATE INDEX "RegimeStratifiedResult_evaluatedAt_idx" ON "RegimeStratifiedResult"("evaluatedAt");

-- CreateIndex
CREATE UNIQUE INDEX "JobRunLog_idempotencyKey_key" ON "JobRunLog"("idempotencyKey");

-- CreateIndex
CREATE INDEX "JobRunLog_jobName_scheduledFor_idx" ON "JobRunLog"("jobName", "scheduledFor");

-- CreateIndex
CREATE INDEX "JobRunLog_jobName_status_idx" ON "JobRunLog"("jobName", "status");

-- CreateIndex
CREATE INDEX "JobRunLog_jobName_startedAt_idx" ON "JobRunLog"("jobName", "startedAt");

-- CreateIndex
CREATE UNIQUE INDEX "JobAlert_alertKey_key" ON "JobAlert"("alertKey");

-- CreateIndex
CREATE INDEX "JobAlert_jobName_status_idx" ON "JobAlert"("jobName", "status");

-- CreateIndex
CREATE INDEX "JobAlert_status_lastDetectedAt_idx" ON "JobAlert"("status", "lastDetectedAt");

-- CreateIndex
CREATE INDEX "JobAlert_latestJobRunLogId_idx" ON "JobAlert"("latestJobRunLogId");

-- CreateIndex
CREATE UNIQUE INDEX "RecommendationHistory_recommendationKey_key" ON "RecommendationHistory"("recommendationKey");

-- CreateIndex
CREATE INDEX "RecommendationHistory_targetJob_status_idx" ON "RecommendationHistory"("targetJob", "status");

-- CreateIndex
CREATE INDEX "RecommendationHistory_recommendationType_status_idx" ON "RecommendationHistory"("recommendationType", "status");

-- CreateIndex
CREATE INDEX "RecommendationHistory_status_lastDetectedAt_idx" ON "RecommendationHistory"("status", "lastDetectedAt");

-- CreateIndex
CREATE UNIQUE INDEX "AutonomousResearchSnapshot_snapshotDate_key" ON "AutonomousResearchSnapshot"("snapshotDate");

-- CreateIndex
CREATE INDEX "StrategyProposal_snapshotId_idx" ON "StrategyProposal"("snapshotId");

-- CreateIndex
CREATE INDEX "StrategyProposal_symbol_idx" ON "StrategyProposal"("symbol");

-- CreateIndex
CREATE INDEX "StrategyProposal_state_idx" ON "StrategyProposal"("state");

-- CreateIndex
CREATE INDEX "StrategyProposal_ctoDecision_idx" ON "StrategyProposal"("ctoDecision");

-- CreateIndex
CREATE UNIQUE INDEX "SimulatedTrade_proposalId_key" ON "SimulatedTrade"("proposalId");

-- CreateIndex
CREATE INDEX "SimulatedTrade_snapshotId_idx" ON "SimulatedTrade"("snapshotId");

-- CreateIndex
CREATE INDEX "SimulatedTrade_symbol_idx" ON "SimulatedTrade"("symbol");

-- CreateIndex
CREATE INDEX "SimulatedTrade_status_idx" ON "SimulatedTrade"("status");

-- CreateIndex
CREATE INDEX "SimulatedTrade_tradeMode_idx" ON "SimulatedTrade"("tradeMode");

-- CreateIndex
CREATE UNIQUE INDEX "TradeReviewReport_tradeId_key" ON "TradeReviewReport"("tradeId");

-- CreateIndex
CREATE INDEX "TradeReviewReport_snapshotId_idx" ON "TradeReviewReport"("snapshotId");

-- CreateIndex
CREATE UNIQUE INDEX "TradeJournalEntry_tradeId_key" ON "TradeJournalEntry"("tradeId");

-- CreateIndex
CREATE INDEX "TradeJournalEntry_snapshotId_idx" ON "TradeJournalEntry"("snapshotId");

-- CreateIndex
CREATE UNIQUE INDEX "StrategyLearningInsight_generatedAt_key" ON "StrategyLearningInsight"("generatedAt");

-- CreateIndex
CREATE UNIQUE INDEX "CtoReviewRun_runId_key" ON "CtoReviewRun"("runId");

-- CreateIndex
CREATE INDEX "CtoReviewRun_createdAt_idx" ON "CtoReviewRun"("createdAt");

-- CreateIndex
CREATE INDEX "CtoIntentSignal_runId_idx" ON "CtoIntentSignal"("runId");

-- CreateIndex
CREATE UNIQUE INDEX "CtoBacklogItem_findingId_key" ON "CtoBacklogItem"("findingId");

-- CreateIndex
CREATE INDEX "CtoBacklogItem_status_idx" ON "CtoBacklogItem"("status");

-- CreateIndex
CREATE INDEX "CtoBacklogItem_priorityScore_idx" ON "CtoBacklogItem"("priorityScore");

-- CreateIndex
CREATE INDEX "CtoBacklogItem_ctoRunId_idx" ON "CtoBacklogItem"("ctoRunId");

-- CreateIndex
CREATE INDEX "AdaptivePolicyState_computedAt_idx" ON "AdaptivePolicyState"("computedAt");

-- CreateIndex
CREATE INDEX "PolicyChangeHistory_policyKey_changedAt_idx" ON "PolicyChangeHistory"("policyKey", "changedAt");

-- CreateIndex
CREATE INDEX "PolicyChangeHistory_changedAt_idx" ON "PolicyChangeHistory"("changedAt");

-- CreateIndex
CREATE INDEX "OptimizationInsightRecord_insightType_idx" ON "OptimizationInsightRecord"("insightType");

-- CreateIndex
CREATE INDEX "OptimizationInsightRecord_expiresAt_idx" ON "OptimizationInsightRecord"("expiresAt");

-- CreateIndex
CREATE UNIQUE INDEX "OptimizationInsightRecord_sourceTaskId_insightType_key" ON "OptimizationInsightRecord"("sourceTaskId", "insightType");

-- CreateIndex
CREATE INDEX "ClassifierCalibrationLog_classifiedAt_idx" ON "ClassifierCalibrationLog"("classifiedAt");

-- CreateIndex
CREATE INDEX "ClassifierCalibrationLog_state_idx" ON "ClassifierCalibrationLog"("state");

-- CreateIndex
CREATE INDEX "MarketRegimeResult_date_idx" ON "MarketRegimeResult"("date");

-- CreateIndex
CREATE INDEX "MarketRegimeResult_regimeLabel_idx" ON "MarketRegimeResult"("regimeLabel");

-- CreateIndex
CREATE INDEX "MarketRegimeResult_source_idx" ON "MarketRegimeResult"("source");

-- CreateIndex
CREATE INDEX "MarketRegimeResult_version_idx" ON "MarketRegimeResult"("version");

-- CreateIndex
CREATE UNIQUE INDEX "MarketRegimeResult_date_source_version_key" ON "MarketRegimeResult"("date", "source", "version");
