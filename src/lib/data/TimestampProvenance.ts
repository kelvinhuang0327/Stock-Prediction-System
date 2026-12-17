/**
 * TimestampProvenance.ts — S6 時間戳來源強化（設計見
 * docs/TIMESTAMP_PROVENANCE_DESIGN.md）。
 *
 * PIT 查核（PointInTimeAudit）只能驗證「申報的時間戳 <= 預測時間」，
 * 不能驗證時間戳本身是否屬實。本模組把每個資料點的時間拆成三段，
 * 讓「來源時間」與「擷取延遲」可被分別申報、量測與稽核：
 *
 *   observedAt   事件/期間結束時間（例：月營收所屬月份結束、交易日收盤）
 *   publishedAt  來源公開發布時間（例：公告時間、T86 約 17:30 TWN 上線）
 *   ingestedAt   本系統實際擷取寫入時間（DB createdAt / ingestedAt）
 *
 *   publicationLag = publishedAt - observedAt   （來源端的發布延遲）
 *   captureDelay   = ingestedAt  - publishedAt  （本系統的擷取延遲）
 *   effectiveAvailableAt = max(publishedAt, ingestedAt)
 *     —— 回測要重現「當下系統真的知道什麼」，必須用較晚者；
 *        只用 publishedAt 會高估歷史上系統實際可得的資訊。
 *
 * 純函式、唯讀：不讀 DB、不改任何同步/評分語意。缺欄位不猜：
 * grade 明示證據等級，effectiveAvailableAt 無法證明時回 null（fail closed）。
 */

export type TimestampProvenanceGrade =
  /** publishedAt 為來源明示的發布時間（公告/上線時刻）。 */
  | 'explicit_published'
  /** publishedAt 由規則推定（例：次月 10 日、T86 17:30），須附規則與信心。 */
  | 'inferred_published'
  /** 只有 ingestedAt（createdAt）：只能證明「寫入後可得」，證明不了發布時間。 */
  | 'ingestion_only'
  /** 連 ingestedAt 都沒有：時間上無從證明。 */
  | 'missing';

export type TimestampAnomalyKind =
  | 'published_before_observed'
  | 'ingested_before_published'
  | 'invalid_timestamp'
  | 'ambiguous_timestamp';

export interface TimestampProvenanceInput {
  observedAt?: string | number | Date | null;
  publishedAt?: string | number | Date | null;
  /** publishedAt 是否為規則推定而非來源明示。 */
  publishedAtInferred?: boolean;
  ingestedAt?: string | number | Date | null;
}

export interface TimestampProvenance {
  grade: TimestampProvenanceGrade;
  /** max(publishedAt, ingestedAt) 的 epoch ms；無法證明時 null。 */
  effectiveAvailableAtMs: number | null;
  publicationLagMs: number | null;
  captureDelayMs: number | null;
  anomalies: TimestampAnomalyKind[];
}

/**
 * 解析時間戳為 epoch ms。與 PointInTimeAudit 相同紀律：
 * 無時區的 datetime 視為 ambiguous（不猜時區）；僅日期以 UTC 日界計；
 * 無法解析或溢位日期（2026-02-31）視為 invalid。
 */
export function parseProvenanceTimestamp(
  value: string | number | Date | null | undefined,
): { ms: number } | { anomaly: 'invalid_timestamp' | 'ambiguous_timestamp' } | null {
  if (value === null || value === undefined || value === '') return null;
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? { anomaly: 'invalid_timestamp' } : { ms: value.getTime() };
  }
  if (typeof value === 'number') {
    return Number.isFinite(value) ? { ms: value } : { anomaly: 'invalid_timestamp' };
  }
  const text = value.trim();
  const dateOnly = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text) ?? /^(\d{4})(\d{2})(\d{2})$/.exec(text);
  if (dateOnly) {
    const [, y, m, d] = dateOnly;
    const ms = Date.UTC(Number(y), Number(m) - 1, Number(d));
    const back = new Date(ms);
    if (
      back.getUTCFullYear() !== Number(y) ||
      back.getUTCMonth() !== Number(m) - 1 ||
      back.getUTCDate() !== Number(d)
    ) {
      return { anomaly: 'invalid_timestamp' };
    }
    return { ms };
  }
  if (/^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}/.test(text) && !/(Z|[+-]\d{2}:?\d{2})$/i.test(text)) {
    return { anomaly: 'ambiguous_timestamp' };
  }
  const ms = Date.parse(text);
  return Number.isNaN(ms) ? { anomaly: 'invalid_timestamp' } : { ms };
}

export function assessTimestampProvenance(input: TimestampProvenanceInput): TimestampProvenance {
  const anomalies: TimestampAnomalyKind[] = [];
  const take = (v: TimestampProvenanceInput['observedAt']): number | null => {
    const parsed = parseProvenanceTimestamp(v);
    if (parsed === null) return null;
    if ('anomaly' in parsed) {
      if (!anomalies.includes(parsed.anomaly)) anomalies.push(parsed.anomaly);
      return null;
    }
    return parsed.ms;
  };

  const observedMs = take(input.observedAt);
  const publishedMs = take(input.publishedAt);
  const ingestedMs = take(input.ingestedAt);

  if (observedMs !== null && publishedMs !== null && publishedMs < observedMs) {
    anomalies.push('published_before_observed');
  }
  if (publishedMs !== null && ingestedMs !== null && ingestedMs < publishedMs) {
    // 擷取早於發布：不是回填申報錯誤就是時鐘/時區錯誤，captureDelay 不可信。
    anomalies.push('ingested_before_published');
  }

  const grade: TimestampProvenanceGrade =
    publishedMs !== null
      ? input.publishedAtInferred
        ? 'inferred_published'
        : 'explicit_published'
      : ingestedMs !== null
        ? 'ingestion_only'
        : 'missing';

  const candidates = [publishedMs, ingestedMs].filter((v): v is number => v !== null);
  return {
    grade,
    effectiveAvailableAtMs: candidates.length ? Math.max(...candidates) : null,
    publicationLagMs:
      observedMs !== null && publishedMs !== null ? publishedMs - observedMs : null,
    captureDelayMs:
      publishedMs !== null && ingestedMs !== null ? ingestedMs - publishedMs : null,
    anomalies,
  };
}

/**
 * 回填策略分類（S6 設計文件的可執行版本）：對既有列決定怎麼補
 * publishedAt，永遠不捏造精確時間——推定值必須標 inferred，
 * 無規則可依者維持 unknown 並在 PIT 上 fail closed。
 */
export type BackfillAction =
  | 'keep_explicit'
  | 'infer_by_rule_marked'
  | 'ingestion_only_fail_closed_for_publication'
  | 'unknown_fail_closed';

export function classifyBackfill(input: {
  hasExplicitPublishedAt: boolean;
  hasInferenceRule: boolean;
  hasIngestedAt: boolean;
}): BackfillAction {
  if (input.hasExplicitPublishedAt) return 'keep_explicit';
  if (input.hasInferenceRule) return 'infer_by_rule_marked';
  if (input.hasIngestedAt) return 'ingestion_only_fail_closed_for_publication';
  return 'unknown_fail_closed';
}

/**
 * 現況登記表：市場資料模型目前的時間戳欄位與證據等級。
 * anti-staleness 測試對照 prisma/schema.prisma：欄位改名/新增
 * published 欄位而未更新本表，測試會失敗——等級宣稱不許悄悄過期。
 */
export interface DataSourceTimestampProfile {
  model: string;
  observedField: string | null;
  publishedField: string | null;
  ingestedField: string | null;
  grade: TimestampProvenanceGrade;
  note: string;
}

export const DATA_SOURCE_TIMESTAMP_PROFILES: readonly DataSourceTimestampProfile[] = [
  {
    model: 'StockQuote',
    observedField: 'date',
    publishedField: null,
    ingestedField: 'createdAt',
    grade: 'ingestion_only',
    note: '日粒度交易日 + 寫入時間；收盤後何時可得未申報，同日盤中洩漏抓不到。',
  },
  {
    model: 'StockMetrics',
    observedField: 'date',
    publishedField: null,
    ingestedField: 'createdAt',
    grade: 'ingestion_only',
    note: 'PE/PB/殖利率隨收盤計算，發布時刻未申報。',
  },
  {
    model: 'MarketIndex',
    observedField: 'date',
    publishedField: null,
    ingestedField: 'createdAt',
    grade: 'ingestion_only',
    note: '同 StockQuote。',
  },
  {
    model: 'InstitutionalChip',
    observedField: 'date',
    publishedField: 'availableAt',
    ingestedField: 'createdAt',
    grade: 'inferred_published',
    note: 'availableAt 為 T86 約 17:30 TWN 上線的規則推定值，非逐筆來源時刻。',
  },
  {
    model: 'MonthlyRevenue',
    observedField: null,
    publishedField: 'releaseDate',
    ingestedField: 'createdAt',
    grade: 'inferred_published',
    note: 'releaseDate 附 releaseDateSource/releaseDateConfidence；EXPLICIT 者可升 explicit，逐列而定。',
  },
  {
    model: 'FinancialReport',
    observedField: null,
    publishedField: null,
    ingestedField: 'createdAt',
    grade: 'ingestion_only',
    note: '季報無公告日欄位：最高風險缺口，公告延遲完全未申報。',
  },
  {
    model: 'NewsEvent',
    observedField: null,
    publishedField: 'publishedAt',
    ingestedField: 'ingestedAt',
    grade: 'explicit_published',
    note: '唯一同時具來源發布時間與擷取時間者；captureDelay 可直接量測。',
  },
  {
    model: 'Prediction',
    observedField: 'date',
    publishedField: null,
    ingestedField: 'createdAt',
    grade: 'ingestion_only',
    note: '預測產生時刻即 createdAt；date 為日粒度標籤。',
  },
  {
    model: 'DailyCandidateSnapshot',
    observedField: 'snapshotDate',
    publishedField: null,
    ingestedField: 'createdAt',
    grade: 'ingestion_only',
    note: '快照日 + 寫入時間；無 producing commit 欄位（見 S9 報告）。',
  },
  {
    model: 'DailyMarketSnapshot',
    observedField: 'snapshotDate',
    publishedField: null,
    ingestedField: 'createdAt',
    grade: 'ingestion_only',
    note: '同 DailyCandidateSnapshot。',
  },
  {
    model: 'DailyWatchlistSnapshot',
    observedField: 'snapshotDate',
    publishedField: null,
    ingestedField: 'createdAt',
    grade: 'ingestion_only',
    note: '同 DailyCandidateSnapshot。',
  },
  {
    model: 'PortfolioImpactSnapshot',
    observedField: 'snapshotDate',
    publishedField: null,
    ingestedField: 'createdAt',
    grade: 'ingestion_only',
    note: '另有 updatedAt：同日重算會覆寫，原始產出時刻不可考。',
  },
  {
    model: 'AutonomousResearchSnapshot',
    observedField: 'snapshotDate',
    publishedField: null,
    ingestedField: 'createdAt',
    grade: 'ingestion_only',
    note: '另有 updatedAt；無 producing commit 欄位（見 S9 報告）。',
  },
] as const;

export function summarizeTimestampProfiles(
  profiles: readonly DataSourceTimestampProfile[] = DATA_SOURCE_TIMESTAMP_PROFILES,
): Record<TimestampProvenanceGrade, number> & { total: number } {
  const counts: Record<TimestampProvenanceGrade, number> & { total: number } = {
    explicit_published: 0,
    inferred_published: 0,
    ingestion_only: 0,
    missing: 0,
    total: profiles.length,
  };
  for (const p of profiles) counts[p.grade] += 1;
  return counts;
}
