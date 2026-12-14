# AGENTS.md

給 Codex／Claude Code 等 coding agent 的規則。提示詞寫「須使用 /fable-method」時，指的就是下面這一節。

## /fable-method

1. 一個 PR 修掉整類問題，不只修單一案例。
2. 用表格驅動測試涵蓋整類案例。
3. CI 綠燈是唯一的驗收標準。
4. 不開只有文件、只有釘選雜湊或只有逐項 verifier 的 PR。

最小文件治理、最大實作，不新增沒有意義的檢核。

## 指令（與 `.github/workflows/ci.yml`、`test-gate.yml` 相同；Node 22，Python 3.12）

- 安裝：`npm ci`
- 測試資料庫：`scripts/ci/build-test-db.sh prisma/dev.test.db`（由 `prisma/migrations` + `prisma/fixtures/test_seed.sql` 建立）
- Lint：`npx eslint src tests --ext .js,.jsx,.ts,.tsx`
- Jest：`DATABASE_URL=file:./prisma/dev.test.db npm run test:coverage -- --runInBand`
- Test gate：`npx jest src/lib/onlineValidation/__tests__ --no-coverage --forceExit`，`src/lib/research/__tests__`、`src/lib/simulation/__tests__` 同法
- Python：`pip install pytest numpy pandas`，`scripts/ci/build-test-db.sh prisma/dev.db` 後跑 `pytest tests/ -v --tb=short`
- Build：`npm run build`
- E2E：PR 只跑 Chromium：`scripts/ci/build-test-db.sh prisma/dev.test.db`，`npx playwright install --with-deps chromium`，再 `DATABASE_URL=file:./prisma/dev.test.db npm run test:e2e -- --project=chromium`；push 時才跑 `chromium firefox webkit` 三個 project；Playwright 以 `npm run dev` 起站，不需 `npm run build`

## 必知事項

- Jest 與 pytest job 結束後 CI 檢查 `git status --porcelain` 必須為空：測試不可修改或新增任何追蹤中的檔案。
- 所有 `*.db` 都不進版控；測試 DB 一律用 `build-test-db.sh` 現場建立。
- 改 `prisma/schema.prisma` 必須附 migration（`npx prisma migrate dev --name <change>`），否則 `build-test-db.sh` 失敗。
- Dirty-File guard 擋下 commit 中的 `logs/`、`runtime/agent_orchestrator/pids/`、`data/manual/`（`p29b-dropzone` 除外）、`prisma/dev.db`。
- `runtime/` 是機器本地狀態，只有 `runtime/agent_orchestrator/` 下三個手寫輸入檔被追蹤。
