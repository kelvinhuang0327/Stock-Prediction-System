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

- 預設 `pitAuditMode: 'report'`：報告附在 `result.metadata.pitAudit`，
  有違規時加一條 warning，**不改變**交易、指標或預測/評分語意；
  `/api/backtest/validate` 回應亦附 `pitAudit` 欄位。
- `pitAuditMode: 'enforce'`：fail closed，在任何訊號評估前 throw
  `PointInTimeViolationError`（附完整 report）。
- bar 日期為日粒度，此整合只能證明「沒有未來日期的資料洩漏進訊號」，
  無法證明盤中可用時間或公告延遲。

## 限制（誠實聲明）

- 本工具驗證的是**時間戳的一致性**，不是時間戳的真實性：若上游把 `availableAt` 填錯
  （例如填事件日而非公告日），工具無從得知。時間戳來源仍需資料契約把關。
- 僅日期的特徵以日粒度放行同日使用；盤中預測若用到同日收盤價，僅日期格式抓不到，
  必須提供完整時間戳才查得出來。
- 通過 PIT 查核只代表「沒有用到未來資料」，不代表策略有效、不構成投資建議。
