# PR #123 根因 RCA 與 ESLint 10.17 影響盤點（S2 + S3）

日期：2026-12-16。範圍：唯讀盤點與文件化；未更動 PR #123、未 rebase、未重跑 CI。
證據等級分三級：**已確認**（connector 直接回傳或本機檔案可查）、
**推斷**（由已確認事實推得，未取得 log 證明）、**待驗證**（需 log 或實跑才能定案）。

## S2：PR #123 為何全紅

### 已確認事實

- PR #123「build(deps): bump the npm group with 2 updates」仍 open，
  head `7fad20a`（`dependabot/npm_and_yarn/npm-bba96ec625`），
  base 為 main `7e2d4df`，`mergeable_state: blocked`，1 個 commit。
- 只改 2 個檔案：`package.json`（+1/−1，lucide-react `^1.90.0` → `^1.91.0`）
  與 `package-lock.json`（+15/−641）。eslint 由 lock 內 10.16.0 → 10.17.0
  （`package.json` 本就是 `^10`，不需改）。
- lock 的刪除遠多於新增：移除 `@types/esrecurse`、移除巢狀的
  `@typescript-eslint/parser` 與 `@typescript-eslint/type-utils` 底下
  `@typescript/native`（typescript 7.1.0-dev）及其各平台 optional 套件，
  `@types/estree` 1.0.8 → 1.0.11，`@types/react-dom` 由 `dev` 改為 `devOptional`。
  這是 dependabot 以其 npm 版本重新解析 lock 的典型修剪形狀。
- 12 個 check 中 7 個 failure、3 個 success、2 個 skipped（2026-12-15 10:13 UTC 那一輪）：
  - failure：`lint`、`test-node`、`test-python`、`build`、`e2e`、
    `onlineValidation (4846/4846)`、`research + simulation (275/275)`，
    耗時約 6–21 秒。
  - success：`Dirty-File Bleed-Through Guard`、`labeler`、`notify-pr`。
- 對照 `.github/workflows/ci.yml` 與 `test-gate.yml`：7 個 failure job
  **全部**在早期步驟跑 `npm ci`（checkout → setup-node（cache: npm）→ `npm ci` → 才進各自的 lint/test/build）；
  3 個 success job 都不跑 `npm ci`。

### 推斷（未取得 log 前不得當定案）

- **最可能根因：`npm ci` 階段就失敗**，7 個 job 根本沒跑到 lint/test/build。
  理由：(1) 失敗集合與「有跑 npm ci」完全重合、成功集合與「沒跑」完全重合；
  (2) 6–21 秒不足以完成安裝後再跑 Jest/Playwright/build；
  (3) eslint/lucide 的版本變更不可能讓 `test-python` 的 pytest 本身失敗，
  但它同樣在約 21 秒內紅掉——共同步驟只有 checkout/setup-node/`npm ci`。
- `npm ci` 失敗的具體形狀（lock 與 `package.json` 不同步的 `EUSAGE`、
  peer 相依驗證、或被修剪的 optional 巢狀套件在 npm 10/11 驗證下缺失）
  **待驗證**：GitHub connector 只提供 check 結論、不提供 Actions log，
  本文件無法也不應捏造錯誤訊息。

### 排除與未排除

- 已排除（推斷等級）：ESLint 10.17 新規則把 lint 弄紅——若只有 lint 紅，
  其餘 6 個 job 不會在數秒內一起紅；且見下方 S3，10.17 沒有新增規則。
- 未排除：setup-node 的 npm cache 還原失敗、registry 暫時性錯誤。
  兩者同樣落在共同步驟，需 log 區分；但同一分鐘 7 個 job 全中、
  且之後未重跑，暫時性錯誤的可能性低於 lock 本身問題。

### 驗證與處置（需 Kelvin 裁定，本文件不執行）

1. 開任一 failure job 的 log，看第一個失敗步驟與錯誤碼：
   若為 `npm ci` 的 `EUSAGE`/lock 同步錯誤，根因即定案。
2. 定案後二選一：`@dependabot rebase` 讓它以最新 main 重生 lock；
   或關閉 #123、人工分開升級 lucide-react 與 eslint（各跑一次 `npm ci` 驗證）。
3. 在 log 確認前，不要為了讓它變綠而改 workflow 或放寬 gate。

## S3：ESLint 10.17 變更對本 repo 的影響

來源：PR #123 內附的 eslint v10.17.0 release notes（已確認）。

### 結論先行

10.17 **沒有新增規則**。3 個 Features 都是既有行為的擴充，
其餘為 bug fix 與文件。本 repo `eslint.config.mjs` 明確啟用的只有
`react-hooks/set-state-in-effect`、`react-hooks/exhaustive-deps`、
`@typescript-eslint/no-unused-vars`，其餘來自 `eslint-config-next`
的 core-web-vitals 與 typescript preset。

| 10.17 變更 | 對本 repo 影響 | 證據 |
| --- | --- | --- |
| suppressions file 的規則跳過 autofix | 無：repo 沒有 `eslint-suppressions.json` | 已確認（本機檔案不存在） |
| `func-name-matching` 處理 astral 字母 | 無：config 未啟用此規則；且只影響 astral 字元命名 | 已確認（config）／推斷（preset 未啟用） |
| `no-proto` 新增回報 destructuring 中的 `__proto__` | 預期無：config 未啟用；`src`/`tests` 內 grep 無 `__proto__` | 已確認（grep）／推斷（preset） |
| `constructor-super`、`arrow-body-style`、`capitalized-comments`、`no-invalid-this`、`no-shadow`、`one-var`、`eqeqeq`、`logical-assignment-operators`、`no-useless-escape`、`no-unused-vars` 的 autofix/訊息修正 | 只在對應規則啟用且跑 `--fix` 時改變行為；CI 的 lint 步驟不帶 `--fix`（`npx eslint src tests --ext ...`），不影響紅綠 | 已確認（workflow 內容） |
| `eslint-scope` 升 9.1.3、`@types/estree` 升 1.0.11 | 傳遞相依更新；`@types/esrecurse` 隨之被修剪。這是 lock 形狀變化的一部分，與 S2 的 `npm ci` 疑點相關，但不是規則影響 | 已確認（lock diff） |
| cache validity 納入 `--no-inline-config`/`--quiet` | CI 未用 eslint cache，無影響 | 已確認（workflow 無 `--cache`） |

### 待驗證

- preset 實際啟用的完整規則清單需 `eslint --print-config` 實跑才能列全；
  本次唯讀盤點未執行 repo 程式，故「preset 未啟用 `no-proto`/`func-name-matching`」
  標為推斷。升級落地後第一次 lint 若出現這兩條規則的回報，即推翻此推斷，
  屆時再逐條處置，不要預先關規則。
- lucide-react 1.90 → 1.91 只新增 3 個 icon（big-wave、house-crack-ground、volcano），
  無移除或改名，依 release notes 判斷為相容更新（推斷，未實跑 build）。
