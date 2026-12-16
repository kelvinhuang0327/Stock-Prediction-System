# 時間戳來源強化設計（S6）

盤點日期：2026-12-16，基準 main `e046c59`。
可執行對應物：`src/lib/data/TimestampProvenance.ts`（分類/延遲計算/回填
策略/現況登記表，附表格驅動測試與 schema anti-staleness 測試）。
本文件是設計，不含 schema migration；落地需 owner 裁定後另開 PR。

## 問題

PIT 查核（`docs/POINT_IN_TIME_AUDIT.md`）證明「申報的時間戳不晚於
預測時間」，但不證明時間戳屬實。現況多數資料模型只有交易日
（`date`，日粒度）+ 寫入時間（`createdAt`）：

- 無法區分「來源何時發布」與「本系統何時擷取」——回測用 `date`
  申報 `availableAt` 等於假設資料在當日一開始就可得。
- 擷取延遲（cron 排程、同步失敗重跑）不可量測，歷史上系統實際
  知道什麼無從重現。
- 季報（FinancialReport）連公告日欄位都沒有，是最高風險缺口。

## 三段時間模型

每個資料點申報三個時刻（皆帶時區的完整時間戳，日粒度僅作過渡）：

| 時刻 | 意義 | 例 |
| --- | --- | --- |
| `observedAt` | 事件/期間結束 | 交易日收盤、月營收所屬月份結束 |
| `publishedAt` | 來源公開發布 | 公告時間、T86 約 17:30 TWN 上線 |
| `ingestedAt` | 本系統實際擷取寫入 | DB `createdAt`/`ingestedAt` |

衍生量（`assessTimestampProvenance` 計算）：

- `publicationLag = publishedAt - observedAt`（來源端發布延遲）
- `captureDelay = ingestedAt - publishedAt`（本系統擷取延遲）
- `effectiveAvailableAt = max(publishedAt, ingestedAt)`——PIT 申報
  必須用這個值。只用 `publishedAt` 會高估歷史上系統實際可得資訊
  （例：公告週五、同步週一才跑，週末預測在歷史上用不到）。

證據等級（grade）：`explicit_published`（來源明示）>
`inferred_published`（規則推定，須附規則+信心）>
`ingestion_only`（只有寫入時間）> `missing`。
異常偵測：`published < observed`、`ingested < published`
（回填申報或時鐘/時區錯誤）、無時區 datetime、溢位日期——
一律標記不猜測，與 PIT fail-closed 紀律一致。

## 現況（分母 = 登記的 13 個市場資料/快照模型）

登記表在 `DATA_SOURCE_TIMESTAMP_PROFILES`，測試對照
`prisma/schema.prisma` 防過期。

| 等級 | 數量 | 模型 |
| --- | --- | --- |
| explicit_published | 1 / 13（7.7%） | NewsEvent（publishedAt + ingestedAt，唯一可量 captureDelay） |
| inferred_published | 2 / 13（15.4%） | InstitutionalChip（availableAt≈T86 17:30 規則值）、MonthlyRevenue（releaseDate + source/confidence） |
| ingestion_only | 10 / 13（76.9%） | StockQuote、StockMetrics、MarketIndex、FinancialReport、Prediction、DailyCandidateSnapshot、DailyMarketSnapshot、DailyWatchlistSnapshot、PortfolioImpactSnapshot、AutonomousResearchSnapshot |
| missing | 0 / 13 | — |

## 目標欄位（per model，migration 另開 PR）

統一命名：新增 `publishedAt DateTime?` + `publishedAtSource String?`
（`EXPLICIT` / 規則名如 `INFERRED_T86_1730_TWN`）+
`publishedAtConfidence String?`，沿用 MonthlyRevenue 既有
releaseDate 三欄位的模式推廣，不另創格式。`ingestedAt` 沿用
既有 `createdAt`（NewsEvent 已有 ingestedAt 者不動）。

優先序（風險 = 公告延遲長度 × 被回測使用程度）：

1. **FinancialReport**：季報公告延遲以週計且完全未申報。先補
   `publishedAt`（MOPS 公告日，EXPLICIT）；補不到的歷史列
   `publishedAtSource = UNKNOWN`，PIT 申報 fail closed。
2. **StockQuote / StockMetrics / MarketIndex**：收盤價發布時刻
   規則明確（收盤 13:30 TWN + 盤後資料上線），以
   `INFERRED_CLOSE_1330_TWN` 推定即可把日粒度提升為時刻粒度，
   抓得到「同日盤中用同日收盤價」。
3. **快照模型**（Daily*Snapshot 等）：加 `producingCommit String?`
   與 S9 報告的結論銜接（見 `docs/SNAPSHOT_PROVENANCE_REPORT.md`）；
   `updatedAt` 覆寫問題以「同日重算新增列或保留 firstCreatedAt」
   處理，待裁定。
4. InstitutionalChip / MonthlyRevenue：已是 inferred，補
   captureDelay 量測（createdAt - availableAt/releaseDate）進
   同步健康報告即可，不需改 schema。

## 回填策略（不捏造精確時間）

`classifyBackfill` 為可執行版本，四種處置：

| 情況 | 處置 |
| --- | --- |
| 有來源明示發布時間 | `keep_explicit`：原樣保留 |
| 有可稽核推定規則（T86 17:30、次月 10 日、收盤 13:30） | `infer_by_rule_marked`：填推定值 + source 標規則名 + confidence；推定值取保守端（窗口結束而非開始） |
| 只有 ingestedAt | `ingestion_only_fail_closed_for_publication`：publishedAt 留空；PIT 以 ingestedAt 申報（保守但屬實），不得回推發布時間 |
| 皆無 | `unknown_fail_closed`：標 UNKNOWN，回測使用該資料須明確 opt-out 並註明 |

禁止事項：用 `date` 的午夜時刻冒充 publishedAt；用回填執行當下
的時間冒充 ingestedAt；推定值不標 source 就寫入。

## 擷取延遲量測與告警（落地後）

- 每日同步後彙總各來源 captureDelay 的 p50/p95 與
  `ingested_before_published` 異常數，進既有同步健康報告。
- captureDelay 超過來源 SLA（例：T86 應於 17:30 後 2 小時內入庫）
  時告警——這同時是「cron 在資料上線前觸發」類問題的偵測器。
- 回測 PIT 申報改用 `effectiveAvailableAt` 後，enforce 模式可能
  新增真陽性違規（歷史同步延遲造成的）；上線前先以 report 模式
  量測影響筆數，再裁定切換時機（比照 PIT enforce 預設化的
  誤報率量測流程）。

## 分階段落地（每階段獨立 PR、CI 綠才合併）

1. 本 PR：分類器 + 登記表 + 設計文件（零 schema 變更、零語意變更）。
2. FinancialReport publishedAt 欄位 + 同步寫入 + 歷史列 UNKNOWN 標記。
3. StockQuote 等三模型 inferred publishedAt + PIT 申報改用
   effectiveAvailableAt（先 report 量測、後 enforce）。
4. 快照 producingCommit + captureDelay 健康彙總。

階段 2–4 涉及 schema migration 與回測語意，需 owner 逐階段裁定。
