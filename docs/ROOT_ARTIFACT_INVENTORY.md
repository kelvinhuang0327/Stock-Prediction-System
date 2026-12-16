# Root Artifact Inventory（根目錄歷史產物清冊）

盤點日期：2026-12-16，基準 main `7e2d4df`。範圍：repo 根目錄全部 37 個
tracked 檔案。**本清冊零刪除、零搬移**：只分類與標註引用關係，任何清理
都需另開 reviewed PR（見 `docs/ARTIFACT_GOVERNANCE.md`）。

分類統計：設定/建置 17、文件 6、歷史產出 JSON 8、一次性腳本 6。
歷史產物（JSON + 一次性腳本 + 歷史稽核文件）共 15 個、約 53 KB，
體積不是問題；風險在於誤引用過期結果、以及誤刪仍被讀取的檔案。

## 設定 / 建置（17，產品基礎設施，勿動）

| 檔案 | 分類 | 備註 |
| --- | --- | --- |
| `.dockerignore` | 設定 | |
| `.gitignore` | 設定 | |
| `Dockerfile` | 設定 | |
| `docker-compose.yml` | 設定 | |
| `eslint.config.mjs` | 設定 | |
| `jest.config.js` | 設定 | |
| `jest.setup.js` | 設定 | |
| `next.config.ts` | 設定 | |
| `package.json` | 設定 | |
| `package-lock.json` | 設定 | 約 540 KB，根目錄最大檔案 |
| `playwright.config.ts` | 設定 | |
| `postcss.config.mjs` | 設定 | |
| `prisma.config.ts` | 設定 | |
| `pw-no-webserver.config.ts` | 設定 | |
| `tailwind.config.js` | 設定 | |
| `tsconfig.json` | 設定 | |
| `vercel.json` | 設定 | |

## 文件（6）

| 檔案 | 分類 | 備註 |
| --- | --- | --- |
| `AGENTS.md` | 文件 | agent 規則（含 /fable-method） |
| `CHANGELOG.md` | 文件 | |
| `CLAUDE.md` | 文件 | |
| `README.md` | 文件 | |
| `SYSTEM_AUDIT_2026-04-24.md` | 歷史文件 | 2026-04-24 稽核快照，約 34 KB；無程式引用，引用其結論前先確認是否仍成立 |
| `USER_GUIDE.md` | 文件 | |

## 歷史產出 JSON（8）

除 `sandbox_discoveries.json` 外，其餘 7 個在 `src/`、`scripts/`、
`tests/`、`e2e/` 中**無任何引用**（2026-12-16 grep 查核）：它們是
一次性分析的輸出快照，不是產品輸入。引用其數字前必須確認產出日期與
資料範圍，不得當作現行結果。

| 檔案 | 分類 | 備註 |
| --- | --- | --- |
| `comparison_matrix_vs_existing.json` | 歷史產出 | 無引用 |
| `final_recommendation.json` | 歷史產出 | 無引用；名稱易被誤認為現行建議 |
| `kelly_backtest_comparison.json` | 歷史產出 | 無引用 |
| `kelly_validation_results.json` | 歷史產出 | 無引用 |
| `monte_carlo_report_1000_plus.json` | 歷史產出 | 無引用 |
| `sandbox_discoveries.json` | **執行期資料相依** | `src/app/api/strategy/sandbox/route.ts` 以 `path.join(process.cwd(), 'sandbox_discoveries.json')` 讀取；**刪除或搬移會直接壞掉該 API** |
| `task_result_176.json` | 歷史產出 | 無引用；task 編號式命名，無上下文 |
| `walk_forward_results.json` | 歷史產出 | 無引用；僅 73 bytes |

## 一次性腳本（6）

皆為直接操作 Prisma / screening service 的 ad-hoc 腳本，不在
`package.json` scripts 中、無測試覆蓋。執行前注意副作用（部分會觸發
資料同步）。新的一次性腳本應放 `scripts/` 並在檔頭註明用途與副作用，
不要再放根目錄。

| 檔案 | 分類 | 備註 |
| --- | --- | --- |
| `check_coverage.js` | 一次性腳本 | 查 StockQuote 覆蓋 |
| `check_sync.js` | 一次性腳本 | 查同步狀態 |
| `find_gems.js` | 一次性腳本 | 呼叫 strategyScreeningService |
| `find_potential.js` | 一次性腳本 | Prisma 查詢 |
| `test-screen.ts` | 一次性腳本 | screening 手動測試 |
| `trigger_syncs.js` | 一次性腳本 | 觸發同步；`scripts/generate_data_quality.py` 有提及 |

## 後續處置建議（需 owner 裁定，本清冊不執行）

1. `sandbox_discoveries.json`：若要整理根目錄，先把 sandbox route 的
   路徑改到 `data/` 或 `outputs/` 並附測試，再搬檔；順序不可顛倒。
2. 7 個無引用 JSON 與 6 個一次性腳本：可整批搬到 `archive/root-2026/`
   保留 provenance，或確認無保留價值後刪除；兩者都屬另開 PR 的決定。
3. `SYSTEM_AUDIT_2026-04-24.md`：可移至 `docs/reports/` 與其他稽核
   報告並列。

## 完整性守門

`src/lib/governance/__tests__/RootArtifactInventory.test.ts` 驗證本清冊
涵蓋根目錄每一個 tracked 檔案、且清冊中每個檔案都存在。新增根目錄
檔案時 CI 會失敗，直到在此分類登記——目的是讓根目錄不再無聲累積
未分類產物。
