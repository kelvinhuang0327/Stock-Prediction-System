# Stock洞察平台

台股研究、候選股篩選、回測驗證與每日洞察平台。

原名 "Asset Doubling Prediction System"，現已整合 AI 訊號融合、市場環境偵測、每日快照比較、通知發送層，升級為完整研究輔助平台。

> ⚠️ **免責聲明**：本平台所有分析與提醒均僅供研究參考，不構成任何投資建議或交易指令。

---

## 📋 目錄

- [架構總覽](#架構總覽)
- [核心功能](#核心功能)
- [資料底座](#資料底座)
- [系統運維](#系統運維)
- [快速開始](#快速開始)
- [專案結構](#專案結構)
- [文件索引](#文件索引)
- [v1 Release Notes](#v1-release-notes)
- [v2 路線圖](#v2-路線圖)

---

## 架構總覽

系統採用分層架構，各層職責嚴格分離：

| Layer | 模組 | 說明 |
|-------|------|------|
| L1 | SignalFusionEngine | 多因子 alpha 計算 |
| L2 | StrategyScreenEngine | 候選股篩選與 bucket 分類 |
| L2 | Backtest Engine | 策略回測與 B&H 比較 |
| L3 | MultiAgentResearchEngine | 多 Agent 解釋與風險辯論 |
| L3 | Event / Topic Layer | 新聞、主題、題材脈絡 |
| L3+ | PortfolioImpactEngine | 組合風險與集中度分析 |

---

## 核心功能

### 1. Alpha + 篩選系統（L1 / L2）

- `alphaScore`：融合 technical / chip / fundamental 的多因子評分
- bucket 分類：`Strong` / `Watch` / `Neutral` / `Excluded`
- `confidence` / `riskLevel` 隨分析深度動態更新
- strict validation pipeline — 資料不足時降級輸出，不亂推

### 2. 個股研究頁 `/stocks/[symbol]`

5 大分析維度：

| Tab | 說明 |
|-----|------|
| 綜合分析 | alpha / bucket / confidence |
| 技術指標 | MA / RSI / MACD / KD |
| 回測概覽 | Strategy vs Buy & Hold |
| 研究委員會 | 6 Agent 分析 |
| 持倉脈絡 | 候選池 + watchlist 狀態 |

- Snapshot comparison（昨日 vs 今日變化）
- Backtest summary（自動計算）
- 事件 + 主題脈絡整合

### 3. 多 Agent 研究層（L3）

6 個 deterministic Agent（無 LLM，無幻覺）：

| Agent | 職責 |
|-------|------|
| Technical | 技術結構分析 |
| Market | 市場環境評估 |
| Chip | 籌碼集中度分析 |
| Fundamental | 基本面評估 |
| Catalyst | 事件催化劑偵測 |
| Risk | 反證與風險辯論 |

- 完全 deterministic，不受 LLM 影響
- degraded mode：資料不足時誠實揭露，不推測
- 不影響 `alphaScore`（研究層與量化層隔離）

### 4. 事件 / 主題系統（TrendRadar-style）

**Event Layer**
- RSS + 多來源整合
- 去重（URL / title / 時間窗）
- trust 分級：`official` / `mainstream` / `secondary` / `unknown`

**Topic 系列引擎**

| 模組 | 功能 |
|------|------|
| TopicSurge | 主題升溫偵測 |
| ThemeDiffusion | 題材擴散追蹤 |
| TopicMomentum | 趨勢狀態（spike / rising / cooling） |
| ThemeLinkage | 主題連動分析 |
| SectorGraph | 題材 → 產業 → 個股關聯圖 |
| CrossMarketTheme | 跨板塊傳導 |
| SectorTimeline | 題材生命週期 |

### 5. Event Alerts（研究提醒）

- 模式：`symbol` / `watchlist` / `candidates` / `market`
- Alert types：`new_event` / `topic_surging` / `theme_diffusing` / `low_trust_cluster`
- ❌ 不產生交易訊號，❌ 不影響策略層

### 6. Portfolio Decision Support（L3+）

輸出（`/watchlist` / `/report/daily`）：
- `themeConcentration` / `sectorConcentration`
- `riskClusters` / `regimeExposure`
- Snapshot Comparison（1d / 7d / 30d）
  - 嚴格基準日，不做 fallback 補值
  - `comparisonAvailable=false` 誠實揭露資料不足

### 7. 通知系統

| 管道 | 狀態 |
|------|------|
| LINE（Messaging API 推播） | ✅ 已整合 |
| Webhook | ✅ 已整合 |
| Email（SMTP） | ✅ 已整合 |

- delivery log + retry
- degraded mode（token 缺失時不崩潰）
- 到價提醒：`/api/cron/daily-sync` 同步報價後自動檢查一次，設定頁的 `Check Prices` 可手動檢查。至少一個管道送達後才關閉提醒；沒有送達、沒有報價或報價過舊時保持啟用，原因顯示在自選股頁
- test endpoint：`POST /api/system/test-notify`
- channel status dashboard：`/settings/notifications`

### 8. 自選股交易記錄

`/watchlist` 每檔股票可記買進、賣出、現金股利、股票股利和期初持股（`StockTrade` 資料表）。`Watchlist.entryPrice` 和 `quantity` 由交易算出，有交易後不能直接改。只做記帳，不下單，不給買賣建議。

| 項目 | 算法（移動平均） |
|------|------|
| 成本 | 期初持股＝股數 × 均價；買進＝股數 × 單價＋手續費 |
| 平均成本 | 總成本 ÷ 股數；股票股利只加股數，不加成本 |
| 已實現損益 | 賣出股數 ×（單價 − 當時平均成本）− 手續費 − 交易稅 |
| 未實現損益 | 股數 × 現價 − 總成本，不預扣賣出費用 |
| 累計現金股利 | 金額 − 手續費 − 稅；另外列，不併入已實現損益 |

- 依日期重算，同一天照輸入順序。任何一天賣出超過持股時，該次新增、修改或刪除會被拒絕
- 金額用整數運算，顯示時才四捨五入到 0.01 元
- 費用預設值可改：手續費 0.1425%（整股最低 20 元、零股最低 1 元，未含券商折扣）；賣出稅一般股票 0.3%，ETF／ETN／TDR 0.1%，被動式債券 ETF（代號 B 結尾，外幣計價為 C 結尾）2017-01-01 到 2036-12-31、主動式債券 ETF（D 結尾）2027-01-01 到 2036-12-31 為 0，依交易日期判斷；元以下捨去
- 從自選股移除股票會保留交易，已實現損益和股利仍計入頁首合計，重新加入後持股恢復
- API：`GET`／`POST /api/watchlist/trades`、`PUT`／`DELETE /api/watchlist/trades/:id`、`GET /api/watchlist/trades/export`（CSV）
- 設定頁的 JSON 備份包含交易。還原沒有交易的舊備份時，保留資料庫目前的交易

#### 決策情境

自選股每檔可展開「決策情境」，第一行是一句話結論，下面列依據和日期。只描述已記錄的資料，不預測，不給買賣建議。

- 來源是每日同步寫入的 `DailyWatchlistSnapshot`。強勢候選、值得觀察算偏多，中性算中性，暫避算偏空
- 連續天數以交易日計，休市日的快照不採用。往回遇到缺快照的交易日就停止，顯示「至少 N 個交易日」
- 風險等級和候選分數與 5 個交易日前比較；那天沒有快照就顯示「資料不足」，不用鄰近日期代替。風險等級由候選分數換算，不是股價波動
- 現價和成本的差只在有持股時顯示

#### 每週回顧

`/report/weekly` 用交易、收盤價和大盤指數整理一週（週一到週日，可選其他週）：一句結論、損益和大盤比較、貢獻最多和拖累最多的各三檔、這週的交易和股利、下週注意，可匯出 Markdown。

| 項目 | 算法 |
|------|------|
| 期間損益 | 期末市值 − 期初市值 − 淨投入；淨投入＝買進（含手續費）＋轉入的期初持股（當天市值）− 賣出淨額 − 股利淨額 |
| 報酬率 | 時間加權：每筆交易把這週切成一段，各段漲跌相乘，所以加碼和賣出不影響報酬率，只有費用會讓它變低。不用修正 Dietz，因為週一全部賣出時它會把 1% 放大成約 7% |
| 大盤 | `MarketIndex` 的 `TAIEX` 和「發行量加權股價指數」合併讀取，不含股利 |

- 缺收盤價時用最近一筆並標示日期；缺超過 2 個交易日，或整週都沒有收盤價，顯示「資料不足」，不補 0
- 下週注意只列啟用中的到價提醒和風險「較高」「高」的持股，不是預測
- 交易日曆（`twTradingCalendar.ts`）沒有收錄的長假會被當成缺價，那一週和下一週可能顯示「資料不足」
- API：`GET /api/report/weekly?date=YYYY-MM-DD`，加 `&format=md` 下載 Markdown

---

## 資料底座

| 資料表 | 覆蓋 |
|--------|------|
| StockQuote | 230 檔（229 檔 ≥ 250 天） |
| InstitutionalChip | 1,343 檔（avg 195 天） |
| MarketIndex | 1,001 rows（已正規化） |
| NewsEvent | 81 筆（多來源） |

已解決：
- T86 歷史資料缺口 → 已可回補
- 日期格式混亂 → 已統一
- RSS 單點失敗 → 多來源 fallback

---

## 系統運維

### Cron Jobs

| Job | 說明 |
|-----|------|
| `daily_sync` | 資料同步 |
| `event_sync` | 事件抓取 |
| `daily_alerts` | 研究提醒產生 |
| `portfolio_snapshot_*` | 組合快照 |
| `daily_cleanup` | retention 清理 |

### Retention Policy

| 資料表 | 保留 |
|--------|------|
| Snapshot | 180 天 |
| Alerts | 90 天 |
| Market / Candidate | 60–90 天 |

- hard floor：30 天（不刪最近 30 天）
- 不刪當日資料

### System Health

- `GET /api/system/health` — 整合資料品質、snapshot freshness、通知狀態、sync logs
- `/settings/system` — UI 面板

---

## 快速開始

### 環境需求

- Node.js v18+
- SQLite（預設）

### 安裝

```bash
git clone <repo>
npm install
npx prisma db push
```

### 環境變數

建立 `.env`：

```env
DATABASE_URL="file:./dev.db"
# 通知管道（選填，至少設定一個才收得到到價提醒）
LINE_CHANNEL_ACCESS_TOKEN="your_token_here"   # LINE Developers Console → Messaging API channel → Channel access token
LINE_TO_USER_ID="Uxxxxxxxx"                   # 同一個 channel → Basic settings → Your user ID
NOTIFY_WEBHOOK_URL="https://example.com/hook"
NOTIFY_EMAIL_TO="you@example.com"             # 另需 NOTIFY_SMTP_HOST / NOTIFY_SMTP_USER / NOTIFY_SMTP_PASS
OPENAI_API_KEY="your_key_here"        # 選填：AI 情緒分析
```

LINE Notify 已於 2025-03-31 停止服務，舊的 `LINE_NOTIFY_TOKEN`、`NOTIFY_LINE_TOKEN` 不再使用。LINE 改用 [Messaging API](https://developers.line.biz/en/docs/messaging-api/)：建立 LINE 官方帳號與 Messaging API channel，用自己的 LINE 把該官方帳號加為好友，再填上面兩個變數。

### 升級既有資料庫

更新程式後，資料庫也要升級，否則到價提醒（多了四個欄位）和交易記錄（多了 `StockTrade` 資料表）讀不到資料。

1. 停止正在執行的程式。
2. 備份資料庫檔（路徑以 `.env` 的 `DATABASE_URL` 為準）：`cp dev.db dev.db.bak-$(date +%Y%m%d)`。同一資料夾有 `dev.db-wal` 時也一起複製。
3. 執行 `npm ci`，再依資料庫的建立方式升級：
   - 用 `prisma db push` 建立的：`npx prisma db push`
   - 用 migration 建立的：`npx prisma migrate deploy`
   - 如果指令提示會刪除資料（data loss），停下來，不要加 `--accept-data-loss`。
4. 啟動程式並開啟 `/watchlist`。原有的均價和股數會自動轉成一筆「期初持股」，日期是該檔最後修改日；股數、均價和未實現損益不變，重複開啟不會再轉。均價或股數只填一項的不轉換，原值保留到新增第一筆交易為止。

要回到舊版，停止程式後用備份檔蓋回即可；升級後新增的交易不在備份裡，先匯出 CSV。

不在 Vercel 上執行時，用自己的排程在每個交易日收盤後呼叫：

```bash
curl -H "Authorization: Bearer $CRON_SECRET" -H "x-task-id: daily-sync" http://localhost:3000/api/cron/daily-sync
```

### 啟動

```bash
# 開發伺服器
npm run dev
# 開啟 http://localhost:3000

# 背景監控（建議 CRON 每小時執行）
npm run monitor

# 每日報告
npm run brief

# 回測
npm run backtest
```

---

## 專案結構

```
src/
├── app/                  # Next.js App Router 頁面與 API routes
├── components/           # UI 元件（GlassCard、Charts、Tables）
├── lib/
│   ├── strategies/       # 核心交易邏輯（AssetDoublingStrategy）
│   ├── services/         # 業務服務（Screening、MarketStatus）
│   ├── analysis/         # RuleBasedStockAnalyzer
│   ├── events/           # Event / Topic 引擎
│   ├── portfolio/        # PortfolioImpactEngine
│   ├── report/           # 報告產生
│   ├── notify/           # 通知發送
│   └── prisma-safe.ts    # 型別安全 Prisma accessor
├── types/
│   ├── status.ts         # 共用 status / degraded-state 型別
│   └── api-payloads.ts   # 共用 API response 型別
scripts/                  # 自動化腳本（Watchdog、Briefing、Optimizer）
prisma/                   # Schema 與 migrations
```

---

## 文件索引

| 文件 | 內容 |
|------|------|
| [USER_GUIDE.md](USER_GUIDE.md) | 使用者指南 |
| [docs/ARTIFACT_GOVERNANCE.md](docs/ARTIFACT_GOVERNANCE.md) | 產物治理與研究/產品邊界政策 |
| [docs/DATA_SYNC_GUIDE.md](docs/DATA_SYNC_GUIDE.md) | 資料同步指南 |
| [docs/KELLY_RISK_INTEGRATION.md](docs/KELLY_RISK_INTEGRATION.md) | Kelly 風險整合說明 |
| [docs/autonomous-quickstart.md](docs/autonomous-quickstart.md) | Autonomous 流程快速開始 |
| [docs/autonomous-scheduler.md](docs/autonomous-scheduler.md) | Autonomous 排程說明 |
| [CHANGELOG.md](CHANGELOG.md) | 變更紀錄 |

---

## v1 Release Notes

> **v1 封板時間**：2026-03

### 🎯 v1 系統達成

- ✅ 完整量化核心（L1/L2）
- ✅ 可解釋研究層（L3）— 6 Agent，完全 deterministic
- ✅ 組合決策輔助（L3+）— snapshot comparison、集中度分析
- ✅ 穩定資料與運維基礎（cron / retention / health）
- ✅ 型別與 build 收斂完成（TypeScript 0 errors）

### 🔧 工程品質

- **TypeScript**：全專案 0 errors，移除大量 `any`，建立共用型別基礎（`status.ts`、`api-payloads.ts`）
- **測試**：多模組單元測試覆蓋（event / alert / portfolio / agent / snapshot）
- **Build**：`npm run build` ✅，核心區域 lint ✅

### ⚠️ 已知限制

| 限制 | 說明 |
|------|------|
| CatalystAgent | 仍依賴新聞資料，事件歷史深度 < 90 天 |
| Symbol coverage | 部分個股無 sector mapping 或完整 quote |
| Topic graph | 簡化版，非完整 network graph |
| 根目錄歷史產物 | 根目錄仍有歷史 backtest 輸出與 report JSON（保留溯源用），不代表目前狀態；新產物規則見 [docs/ARTIFACT_GOVERNANCE.md](docs/ARTIFACT_GOVERNANCE.md) |
| 研究腳本邊界 | 根目錄 Python 腳本與 `research/` 為探索性研究，輸出未經 Signal Effectiveness 驗證前不應視為產品訊號 |
| 資料庫快照 | `prisma/dev.db` 為 CI 使用的追蹤快照（有 SHA guard），本機資料庫副本與 WAL/SHM 不應提交 |

---

## v2 路線圖

> v1 是「**會分析**的系統」，v2 是「**知道什麼重要**的系統」

### 🧭 v2 核心目標

1. **哪些訊號真的有用**（Signal → Value）
2. **哪些資訊只是噪音**（Noise → 減少）
3. **如何讓人每天「會用」**而不是「看過就關」

### 🔺 架構升級方向

| 層級 | v1 | v2 |
|------|----|----|
| L1/L2 | alpha / screen | ✅ 不變（穩定核心） |
| L3 | 研究解釋 | → 重要性排序 + relevance filtering |
| L3+ | 組合分析 | → 決策優先級 + 行動提示（非交易） |
| 新增 | ❌ | **L4：Decision Context Layer** |

### 🧠 v2 五大核心模組

#### Phase 1 🥇 Signal Effectiveness Layer（最優先）

> 解決：哪些東西真的有用？

每個訊號附帶：
- `historicalHitRate`：歷史準確率
- `conditionalROI`：條件性報酬
- `regimePerformance`：在不同市場環境下的表現

範例輸出：
```
「AI 伺服器主題擴散」→ 過去 12 次：
  上漲機率：58%  |  超越大盤：+1.8%  |  僅在 Bull regime 有效
```

#### Phase 2 🥈 Relevance Filtering（降噪）

每個輸出加上：
- `relevanceScore`：對該股票 / 組合的重要性
- `dataQuality`：資料品質評級

UI 行為：只顯示 Top N 重要資訊，其餘收進「次要觀察」。

#### Phase 3 🥉 Decision Context Layer（新層）

> 不給買賣建議，而是：「你現在應該注意什麼」

輸出類型：
- ⚠️ 風險升高（Risk Rising）
- 📉 結構轉弱（Structure Weakening）
- 📊 題材過熱（Theme Overcrowded）
- 🔄 Regime 轉換

#### Phase 4 Signal Consistency Tracking（時間維度）

每個 symbol / topic 追蹤：
- 連續幾天出現
- 是否持續升溫 / 突然消失

#### Phase 5 User Behavior Layer

記錄使用者瀏覽行為，自動產生個人化 watchlist / alerts / report。

### 📊 v2 驗證指標

| 類型 | 指標 |
|------|------|
| 系統層 | alert 點擊率、report 閱讀完成率、watchlist 使用頻率 |
| 訊號層 | signal consistency、regime stability、topic persistence |

### 🗺️ v2 開發優先順序

```
Phase 1 → Signal Effectiveness Layer  （決定系統有沒有價值）
Phase 2 → Relevance Filtering         （降噪，提升 UX）
Phase 3 → Decision Context Layer      （讓系統像顧問）
Phase 4 → Signal Consistency Tracking （時間維度）
Phase 5 → User Behavior Layer         （產品化）
```

---

> ⚠️ 本平台所有分析均為研究工具輸出，不構成投資建議。所有模型推估均有明確標示，請自行判斷與承擔風險。
