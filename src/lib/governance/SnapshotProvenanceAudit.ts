/**
 * SnapshotProvenanceAudit.ts — S9 快照溯源抽查（報告見
 * docs/SNAPSHOT_PROVENANCE_REPORT.md）。
 *
 * ARTIFACT_GOVERNANCE.md 要求 curated snapshot 附「generating
 * command/script、input data date range、commit」以便重現，但此前
 * 沒有工具量測既有產物實際做到的比例。本模組對已解析的 JSON
 * 產物做唯讀分類：
 *
 *   embeddedCommit    檔案內含 producing commit（commit/gitCommit/
 *                     producingCommit/sourceCommit 且值為 hex sha）
 *   embeddedGeneratedAt 檔案內含產出時間（generatedAt/generated_at/…）
 *   embeddedGenerator 檔案內含產出者（generator/generatedBy/command/…）
 *
 * 注意：sha256/sourceSha256 是內容雜湊，不是 producing commit，
 * 不計入 embeddedCommit——把內容指紋誤認成程式版本正是本稽核
 * 要避免的過度宣稱。git 歷史的 introducing commit 也不等於
 * producing commit（產物可能在 commit 前多日產生、或由未 commit
 * 的程式版本產生），故只認檔案內嵌欄位。
 *
 * 純函式：不讀檔、不跑 git；CLI 在 scripts/audit-snapshot-provenance.ts。
 */

export type SnapshotProvenanceLevel = 'full' | 'partial' | 'none';

export interface SnapshotProvenance {
  level: SnapshotProvenanceLevel;
  embeddedCommit: string | null;
  embeddedGeneratedAt: string | null;
  embeddedGenerator: string | null;
}

const COMMIT_KEYS = ['producingCommit', 'gitCommit', 'sourceCommit', 'commit'] as const;
const GENERATED_AT_KEYS = [
  'generatedAt',
  'generated_at',
  'producedAt',
  'createdAt',
  'created_at',
  'timestamp',
] as const;
const GENERATOR_KEYS = ['generator', 'generatedBy', 'producedBy', 'command', 'script'] as const;

const SHA_RE = /^[0-9a-f]{7,40}$/i;

/** 遞迴搜尋（深度上限防病態巢狀），回傳第一個符合 predicate 的字串值。 */
function findStringValue(
  node: unknown,
  keys: readonly string[],
  predicate: (v: string) => boolean,
  depth = 0,
): string | null {
  if (depth > 6 || node === null || typeof node !== 'object') return null;
  if (Array.isArray(node)) {
    for (const item of node.slice(0, 20)) {
      const hit = findStringValue(item, keys, predicate, depth + 1);
      if (hit !== null) return hit;
    }
    return null;
  }
  const record = node as Record<string, unknown>;
  for (const key of keys) {
    const v = record[key];
    if (typeof v === 'string' && predicate(v)) return v;
  }
  for (const v of Object.values(record)) {
    const hit = findStringValue(v, keys, predicate, depth + 1);
    if (hit !== null) return hit;
  }
  return null;
}

export function classifySnapshotProvenance(content: unknown): SnapshotProvenance {
  const embeddedCommit = findStringValue(content, COMMIT_KEYS, (v) => SHA_RE.test(v.trim()));
  const embeddedGeneratedAt = findStringValue(
    content,
    GENERATED_AT_KEYS,
    (v) => !Number.isNaN(Date.parse(v)),
  );
  const embeddedGenerator = findStringValue(content, GENERATOR_KEYS, (v) => v.trim().length > 0);
  const present = [embeddedCommit, embeddedGeneratedAt, embeddedGenerator].filter(
    (v) => v !== null,
  ).length;
  return {
    level: present === 3 ? 'full' : present === 0 ? 'none' : 'partial',
    embeddedCommit,
    embeddedGeneratedAt,
    embeddedGenerator,
  };
}

export interface SnapshotProvenanceSummary {
  total: number;
  full: number;
  partial: number;
  none: number;
  withEmbeddedCommit: number;
  withGeneratedAt: number;
  withGenerator: number;
  /** withEmbeddedCommit / total；分母 0 時 null，不假裝 100%。 */
  producingCommitRate: number | null;
}

export function summarizeSnapshotProvenance(
  items: readonly SnapshotProvenance[],
): SnapshotProvenanceSummary {
  const count = (fn: (p: SnapshotProvenance) => boolean) => items.filter(fn).length;
  const withEmbeddedCommit = count((p) => p.embeddedCommit !== null);
  return {
    total: items.length,
    full: count((p) => p.level === 'full'),
    partial: count((p) => p.level === 'partial'),
    none: count((p) => p.level === 'none'),
    withEmbeddedCommit,
    withGeneratedAt: count((p) => p.embeddedGeneratedAt !== null),
    withGenerator: count((p) => p.embeddedGenerator !== null),
    producingCommitRate: items.length === 0 ? null : withEmbeddedCommit / items.length,
  };
}

/**
 * 產物分類（分母定義，報告與 CLI 共用同一份，避免口徑漂移）：
 * - curated：根目錄 JSON、docs/reports/、research/、outputs/ 的產出快照
 * - fixture：tests/fixtures/ 的測試語料（溯源要求較低，另列）
 * - other：其餘 tracked JSON（設定、schema、runtime 輸入等）
 * package.json / package-lock.json 不是產物快照，一律排除（回 null）。
 */
export type SnapshotArtifactClass = 'curated' | 'fixture' | 'other';

export function classifyArtifactPath(path: string): SnapshotArtifactClass | null {
  const p = path.replace(/\\/g, '/');
  if (!p.endsWith('.json')) return null;
  if (['package.json', 'package-lock.json', 'tsconfig.json', 'vercel.json'].includes(p)) {
    return null;
  }
  if (p.startsWith('tests/fixtures/')) return 'fixture';
  if (
    !p.includes('/') ||
    p.startsWith('docs/reports/') ||
    p.startsWith('research/') ||
    p.startsWith('outputs/')
  ) {
    return 'curated';
  }
  return 'other';
}
