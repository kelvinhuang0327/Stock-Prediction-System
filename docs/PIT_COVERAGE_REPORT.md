# PIT Audit 覆蓋率報表

盤點日期：2026-12-16，基準 main `7e2d4df`。
工具本體與規則見 `docs/POINT_IN_TIME_AUDIT.md`；本文件回答「哪些回測
入口真的被 PIT 查核守住、哪些沒有」。

## 結論（分母明示）

分母 = 下表 7 個回測 / walk-forward 入口（人工盤點
`src/app/api/**/backtest|walkforward`、`src/lib/backtest/`、
`src/lib/services/DoublingBacktestService.ts`、
`src/lib/signals/WalkForwardValidator.ts`）。

| 狀態 | 數量 | 比例 |
| --- | --- | --- |
| enforce（預設 fail closed） | 2 / 7 | 28.6% |
| report-only / 僅日期層閘門 | 2 / 7 | 28.6% |
| uncovered（無 PIT 查核） | 3 / 7 | 42.9% |

也就是說：核心引擎已守住，但**多數入口尚未被 PIT 查核覆蓋**，
這些路徑的回測結果不能宣稱已排除 look-ahead bias。

## 入口清冊

| 入口 | 狀態 | 證據 / 備註 |
| --- | --- | --- |
| `src/lib/backtest/StrategyBacktestEngine.ts`（runBacktest + buyAndHoldBenchmark） | enforce | `pitAuditMode` 預設 `'enforce'`，`'report'` 為明確 opt-out；僅 bar 日期粒度 |
| `src/app/api/backtest/validate/route.ts` | enforce | 委派 StrategyBacktestEngine，回應附 `pitAudit` |
| `src/app/api/stocks/backtest/route.ts` | report-only | 自有 runBacktest 實作；只用 AsOfDataGate `resolveAsOfDate`（查詢層日期截斷），無逐特徵 PIT |
| `src/lib/backtest/BacktestRunner.ts` | report-only | `fetchPointInTimeData` 為 as-of 取數命名，結果未經 PointInTimeAudit |
| `src/lib/services/DoublingBacktestService.ts` | uncovered | 無 PointInTimeAudit / AsOfDataGate 引用（`/api/strategy/backtest` 後端） |
| `src/lib/signals/WalkForwardValidator.ts` | uncovered | 無 PointInTimeAudit / AsOfDataGate 引用（`/api/signals/walkforward` 後端） |
| `src/lib/backtest/WalkForwardEngine.ts` | uncovered | T-05B skeleton，candidate snapshot 未經 PIT 查核 |

查核方式：逐檔 grep `PointInTimeAudit` / `pitAudit` / `AsOfDataGate`
（2026-12-16）。此清冊的機器可讀版本在
`src/lib/backtest/PitCoverageReport.ts` 的 `PIT_ENTRY_POINT_COVERAGE`，
且有 anti-staleness 測試對照 tracked tree：把 PIT 接進新入口（或移除）
會讓測試失敗，直到同步更新清冊與本文件——覆蓋率宣稱不許悄悄過期。

## 執行期覆蓋率（每次回測）

入口覆蓋之外，單次查核本身也有覆蓋率問題：沒有列特徵的紀錄是
「無從查核」，不是「通過」。`summarizePitCoverage()`（同上模組）聚合
多份 `PitAuditReport`，輸出：

- `recordCoverageRate` = 可查核紀錄 / 全部紀錄（無特徵、或
  predictionTime 不可解析者不算可查核；分母為 0 時回 `null`，不假裝 100%）
- `unprovenRecords`：無特徵、PIT 未證明的紀錄數
- `violationsByKind`：違規依種類計數（future_feature、
  missing_feature_timestamp 等）

誤報率量測（enforce 預設化的依據）見 `docs/POINT_IN_TIME_AUDIT.md`
「enforce 預設化的誤報率量測」：真實 DB 129,151 根 bar 誤報 0%。

## 限制與下一步建議

- PIT 查核驗證時間戳**一致性**，不驗證時間戳**真實性**；覆蓋率再高
  也不證明上游 `availableAt` 填得正確。
- bar 日期粒度抓不到盤中洩漏（同日收盤價用於同日盤中預測）。
- 建議優先序（需 owner 裁定，本報表不改任何回測語意）：
  1. `src/app/api/stocks/backtest/route.ts` 是使用者可達的回測 API，
     卻繞過核心引擎自有實作；接上 PIT 或改委派 StrategyBacktestEngine
     收益最大。
  2. `DoublingBacktestService`、`WalkForwardValidator` 同為 API 後端，
     次之。
  3. `WalkForwardEngine` 仍是 skeleton，正式化時再接。
