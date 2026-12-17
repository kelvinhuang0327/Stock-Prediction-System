# Point-in-Time (PIT) / 資料洩漏查核

回測可信度的最低門檻：**預測當下用到的每個特徵，必須在預測時間之前就已經可得知**。
若特徵的時間戳晚於預測時間，就是 look-ahead bias / data leakage，回測績效會被高估且不可重現於實盤。

## 與既有機制的關係

| 機制 | 層級 | 查什麼 |
| --- | --- | --- |
| `src/lib/data/AsOfDataGate.ts` | 查詢層（日期） | DB 查詢只讀 `date <= asOfDate` 的列 |
| `src/lib/onlineValidation/p29e/LeakageGatePlaceholder.ts` | 結構層 | 輸出不得含 outcome / future-labeled 欄位（明言不查 PIT 時間戳） |
| `src/lib/backtest/PointInTimeAudit.ts`（本工具） | 特徵層（時間戳） | 每個特徵的 `availableAt <= predictionTime` |

三者互補：查詢層擋未來列、結構層擋未來欄位、本工具擋「欄位合法但值在預測當下還不存在」的特徵。

## 規則（fail closed）

對每筆預測紀錄、每個特徵，必須能證明：

```
feature.availableAt <= prediction.predictionTime
```

- 特徵時間戳**晚於**預測時間 → `future_feature` 違規（附超出毫秒數）。
- 特徵**沒有**時間戳 → `missing_feature_timestamp` 違規（無法證明即不通過）。
- 時間戳**無法解析** → `invalid_*` 違規；`2026-02-31` 這類溢位日期也會被拒。
- 日期時間**未帶時區**（如 `2026-05-11T09:00:00`）→ `ambiguous_*` 違規：
  無 offset 就無法確定該瞬間，寧可擋下也不猜時區。
- 預測紀錄未列任何特徵 → 警告（`warnings`），不算通過證明，只是無從查核。

### 特徵時間戳欄位優先序

`availableAt` > `publishedAt` > `observedAt` > `timestamp`

`availableAt`（值變得可得知的時間）是 PIT 正確欄位，且具權威性：
例如月營收 5/8 就已結算（`observedAt`），但 5/12 才公告（`availableAt`），
5/11 的預測使用它即屬洩漏，即使 `observedAt` 早於預測時間。

### 接受的時間格式

- ISO 8601 日期時間，**必須帶時區**：`2026-05-11T09:00:00+08:00`、`2026-05-11T01:00:00Z`
  （以瞬間比較，跨時區正確）。
- 僅日期：`2026-05-11` 或 `20260511`，以「日」為粒度比較——同日通過、隔日違規。
  注意：僅日期無法證明同一天內的先後順序，能提供完整時間戳時應優先提供。
- Epoch 毫秒（數字）。

## 用法

### CLI（獨立執行，唯讀）

```bash
npm run audit:pit -- records.json   # 讀檔案
cat records.json | npm run audit:pit -- -   # 讀 stdin
```

輸入為 JSON 陣列（或 `{"records": [...]}` / `{"predictions": [...]}`）：

```json
[
  {
    "id": "bt-2026-05-11-2330",
    "symbol": "2330",
    "predictionTime": "2026-05-11T09:00:00+08:00",
    "features": [
      { "name": "close", "availableAt": "2026-05-08T13:30:00+08:00" },
      { "name": "monthlyRevenue", "observedAt": "2026-04-30", "availableAt": "2026-05-08T16:00:00+08:00" }
    ]
  }
]
```

輸出為 JSON 報告（`passed` / `checkedRecords` / `checkedFeatures` / `violations` / `warnings`）。
Exit code：`0` = 通過、`1` = 有違規、`2` = 用法錯誤或輸入不可讀，可直接串進 CI / 回測前置檢查。

### 程式內使用

```ts
import { auditPointInTime, assertPointInTime } from '@/lib/backtest/PointInTimeAudit';

const report = auditPointInTime(records); // 不 throw，回傳報告
assertPointInTime(records);               // 有違規時 throw PointInTimeViolationError（附 report）
```

### 回測流程整合（StrategyBacktestEngine）

`runBacktest`（含 MA crossover benchmark）與 `buyAndHoldBenchmark` 每次執行都會
自動查核：每根 bar 產生一筆紀錄，`predictionTime` 為該 bar 日期，
`history_latest_bar` 與 `indicators` 兩個特徵的 `availableAt` 為該 bar 的
history window（`history[0..i]`）中最新 bar 日期。若輸入未排序、history 含
未來日期的 bar，會被標記 `future_feature`。

- 預設 `pitAuditMode: 'enforce'`（省略欄位亦同）：fail closed，在任何訊號
  評估前 throw `PointInTimeViolationError`（附完整 report）；
  `buyAndHoldBenchmark` 套用同一閘門。通過時報告附在
  `result.metadata.pitAudit`，`/api/backtest/validate` 回應亦附 `pitAudit` 欄位。
- `pitAuditMode: 'report'` 為明確 opt-out：報告附在 metadata、有違規時加一條
  warning，**不改變**交易、指標或預測/評分語意。
- bar 日期為日粒度，此整合只能證明「沒有未來日期的資料洩漏進訊號」，
  無法證明盤中可用時間或公告延遲。

### enforce 預設化的誤報率量測（2026-12-10）

改預設前以 `scripts/measure-pit-false-positives.ts`
（`npm run audit:pit-false-positives`）量測「合法輸入被誤擋」的比例：

| 語料 | 規模 | 誤報（false positive） | 漏報（false negative） |
| --- | --- | --- | --- |
| 真實 DB（`prisma/dev.db` StockQuote，逐檔日期升冪＝route 查詢形狀） | 1,357 檔、129,151 根 bar | **0（0%）** | —（無標記違規語料） |
| 合成合法語料（ISO／YYYYMMDD／混合格式、閏日、同日重複、帶時區 datetime、單根、空） | 8 組 | **0（0%）** | — |
| 合成違規語料（未來日期 bar、降冪、無效日期、無時區 datetime、不可解析日期） | 5 組 | — | **0（5/5 全抓到）** |

DB 內 129,151 筆日期全為合法 ISO 日期、無同檔同日重複；日期升冪輸入在
數學上不可能觸發 `future_feature`（history 最新日期即當根日期），故誤報
只可能來自無效／歧義日期格式，而量測為零，證據支持改為預設 enforce。

注意：DB 原始儲存順序有 1,355/1,357 檔非時序；若呼叫端不排序就直接傳入，
訊號 history 真的含未來 bar，enforce 會擋下（屬真陽性，非誤報），
需要舊行為時明確傳 `pitAuditMode: 'report'`。量測工具可重跑：
無參數跑合成語料，傳入 JSON（標記陣列或「檔名→日期陣列」物件）量測自有語料，
誤報率超過 `--max-false-positive-rate`（預設 0）時 exit 1。

## 邊界：能證明什麼、不能證明什麼（S5，2026-12-16）

一句話：本工具證明的是「**申報出來的特徵，其申報時間戳不晚於預測時間**」。
它不驗證時間戳是否屬實、不驗證特徵清單是否完整、也不驗證值本身是否被事後修訂。
把「PIT 通過」讀成「回測無洩漏」是過度宣稱；正確讀法是下表左欄成立、右欄仍需其他機制。

| 能證明（fail closed） | 不能證明（需其他機制） |
| --- | --- |
| 每個已列特徵的 `availableAt`（或依優先序取的時間戳）`<= predictionTime`，以瞬間比較、跨時區正確 | 時間戳的**真實性**：上游把公告日填成事件日，工具無從得知；需資料契約與來源稽核 |
| 無時間戳、無法解析、無時區 datetime、溢位日期（如 `2026-02-31`）一律違規，不猜、不放行 | 特徵清單的**完整性**：沒列進紀錄的特徵（全域變數、快取、外部檔案、模型權重裡的未來資訊）查不到；紀錄未列任何特徵只給 warning，不是通過證明 |
| 未來特徵被抓出並附超出毫秒數 | **衍生特徵的血統**：指標由哪段 window 算出、是否用了置中移動平均或全期正規化，工具只看你申報的那個時間戳；`StrategyBacktestEngine` 整合以 history 最新 bar 日期申報，證明的是「window 內無未來日期」，不證明指標公式本身無前視 |
| 日粒度格式同日通過、隔日違規 | **同日內的先後**：僅日期無法區分盤中預測用到同日收盤價；要抓必須提供完整時間戳。等號（`availableAt == predictionTime`）視為通過，實盤下單延遲不在查核範圍 |
| 回測整合預設 enforce，違規在訊號評估前 throw | **事後修訂與重述**：財報重編、除權息調整後的價格、事後補登的公告，若 `availableAt` 填原始公告日而值是修訂後版本，工具看不出來；需版本化資料（as-of 快照） |
| | **存活者偏差與樣本選擇**：用今天還上市的股票回測過去、挑表現好的區間或參數，都不是時間戳問題，PIT 不處理；需 walk-forward 與樣本外驗證 |
| | **標籤洩漏**：訓練標籤用了預測時點之後的報酬是監督式學習的正常定義，但特徵工程若間接編碼標籤（如以未來報酬分桶），時間戳仍可合法；需特徵審查 |
| | **策略有效性**：通過只代表沒用到未來資料，不代表有 alpha、不構成投資建議 |

### 使用時的紀律

- 申報 `availableAt` 時填「值變得可得知的時間」（公告/發布時間），不是事件發生時間；
  兩者不同時以公告為準（見上方月營收例）。
- 新增資料來源時，先確認它能提供可信的 `availableAt`，再接進回測；
  提供不了的來源，PIT 查核對它形同不存在，不要因為「查核通過」就假設它沒洩漏。
- `pitAuditMode: 'report'` 是明確 opt-out，只應用於已知舊行為的相容場景，
  並在結果解讀時註明該次回測未經 enforce。
