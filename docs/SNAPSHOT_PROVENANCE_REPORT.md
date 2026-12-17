# 快照溯源抽查報告（S9）：producing commit 比例

盤點日期：2026-12-16，基準 main `e046c59`。
工具：`npm run audit:snapshot-provenance`（全量普查）/
`npm run audit:snapshot-provenance -- --sample 10`（每分類 deterministic
抽樣 10 件供人工複核）。分類邏輯在
`src/lib/governance/SnapshotProvenanceAudit.ts`，附表格驅動測試。

## 結論（分母明示）

分母 = tracked `*.json` 共 246 件（排除 package.json、package-lock.json、
tsconfig.json、vercel.json 四個設定檔）。依
`docs/ARTIFACT_GOVERNANCE.md`「curated snapshot 須附 generating
command、input data date range、commit」的要求量測：

| 分類 | 件數 | 內嵌 producing commit | 其中可驗證* | 有 generatedAt | 有 generator | full（三者齊） | none（皆無） |
| --- | --- | --- | --- | --- | --- | --- | --- |
| curated（根目錄/docs/reports/research/outputs） | 21 | 0（0%） | 0 | 7（33.3%） | 1 | 0 | 13（61.9%） |
| fixture（tests/fixtures） | 214 | 2（0.9%） | 0 | 46（21.5%） | 0 | 0 | 168（78.5%） |
| other（schema/runtime 輸入等） | 11 | 0（0%） | 0 | 1 | 1 | 0 | 10 |
| **合計** | **246** | **2（0.8%）** | **0（0%）** | **54（22.0%）** | **2** | **0** | **191（77.6%）** |

\* 可驗證 = 內嵌 commit 是本 repo git 歷史中存在的物件
（`git cat-file -e <sha>^{commit}`）。

**一句話：目前沒有任何一件 tracked JSON 產物能由檔案內嵌欄位
溯源到 producing commit。** 唯一兩件帶 `commit` 欄位的是
`tests/fixtures/online_validation/p26_phase_chain_registry.json`
（`3411614`）與 `p28_reason_underoutput_track_registry.json`
（`1cf0252`），但兩個 sha 在本 repo 歷史中都不存在——它們是
階段登記表引用的外部/未保留 commit，無法據以重現產物。

## 口徑與防過度宣稱

- **只認檔案內嵌欄位**（commit/gitCommit/producingCommit/
  sourceCommit 且值為 hex sha）。git 歷史的 introducing commit
  不等於 producing commit：產物可能在 commit 前多日產生、或由
  未 commit 的程式版本產生，兩者都無法由 introducing commit 證明。
- **`sha256`/`sourceSha256` 是內容雜湊不是 producing commit**，
  不計入。把內容指紋誤認成程式版本正是本稽核要避免的宣稱。
- generatedAt 認 generatedAt/generated_at/producedAt/createdAt/
  created_at/timestamp 且可解析者；generator 認
  generator/generatedBy/producedBy/command/script。
- 1 件 JSON 無法解析：
  `data/manual/monthly-revenue/p26f3-2-dropzone/SOURCE_MANIFEST_TEMPLATE.json`
  （範本檔，計入分母、分類 none）。
- DB 內的快照模型（DailyCandidateSnapshot 等）不在本報告分母內：
  它們有 snapshotDate + createdAt，但同樣無 producing commit 欄位
  （見 `docs/TIMESTAMP_PROVENANCE_DESIGN.md` 現況表）。

## 抽查樣本（deterministic，每分類 10 件）

`--sample 10` 依路徑排序固定步長抽樣，結果與普查一致：
curated 樣本 10 件 producing commit 0 件；fixture 樣本 10 件
0 件；other 樣本 10 件 0 件。人工複核其中數件
（`comparison_matrix_vs_existing.json`、`final_recommendation.json`、
`kelly_validation_results.json`）確認檔案內確實無 commit/
generatedAt/generator 欄位，與工具分類一致。

## 建議（需 owner 裁定，本報告不改任何產物）

1. **新產物強制內嵌溯源**：產生 curated snapshot 的腳本統一寫入
   `producingCommit`（`git rev-parse HEAD`）、`generatedAt`（帶時區）、
   `generator`（腳本路徑+參數）。可在 ArtifactPathAudit 旁加
   內容檢查，對 diff 新增的 curated JSON 要求三欄齊全（fail closed），
   既有 246 件 grandfathered 不回填捏造。
2. **DB 快照加 producingCommit 欄位**（與 S6 設計階段 4 合併）。
3. 既有產物引用紀律不變：引用數字前確認產出日期與資料範圍
   （`docs/ROOT_ARTIFACT_INVENTORY.md`），不得以 introducing commit
   宣稱可重現。
