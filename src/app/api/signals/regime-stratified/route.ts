import { NextRequest, NextResponse } from 'next/server';
import { buildAllSignalHistories } from '@/lib/signals/SignalHistoryBuilder';
import { computeAllRegimeStratified } from '@/lib/signals/RegimeStratifiedEngine';
import type { SignalType, SignalWindow } from '@/lib/signals/types';
import type { RegimeStratifiedResult } from '@/lib/signals/RegimeStratifiedEngine';

export interface RegimeStratifiedApiResponse {
  symbol?: string;
  window: SignalWindow;
  results: RegimeStratifiedResult[];
  generatedAt: string;
  limitations: string[];
}

const STOCK_SIGNAL_TYPES: SignalType[] = [
  'topic_surging',
  'theme_diffusing',
  'strong_alpha_candidate',
  'chip_accumulation_signal',
  'risk_cluster_elevated',
];

const SIGNAL_WINDOWS = [3, 5, 10] as const;

function parseWindow(value: string | null): SignalWindow | null {
  // Phase 12: 省略/空值維持既有預設 5；明確提供但不在允許值內回 null，
  // 由呼叫端回 422，不再靜默變成 5 掩蓋 typo（與 effectiveness/walkforward 一致）。
  if (!value) return 5;
  if (value === '3') return 3;
  if (value === '5') return 5;
  if (value === '10') return 10;
  return null;
}

/**
 * GET /api/signals/regime-stratified
 *
 * Query:
 * - symbol: optional stock symbol filter
 * - window: 3 | 5 | 10 (default 5)
 * - days:   lookback window in days (default 180)
 *
 * Research-only. Does not affect alphaScore or screen results.
 */
export async function GET(req: NextRequest) {
  const q = req.nextUrl.searchParams;
  const symbol = (q.get('symbol') ?? '').trim().toUpperCase();
  const window = parseWindow(q.get('window'));
  if (window === null) {
    return NextResponse.json(
      {
        error: `window 必須為 ${SIGNAL_WINDOWS.join(' | ')} 之一`,
        field: 'window',
        allowed: SIGNAL_WINDOWS,
      },
      { status: 422 },
    );
  }
  // Phase 19: 省略/空值維持既有預設 180；明確提供但非正整數回 422，
  // 不再讓 parseInt 靜默截斷（'1.5'→1、'10abc'→10）、|| 180 掩蓋
  // 'abc'/'0'，或讓負值直達 buildAllSignalHistories（承接 Phase 18 walkforward days）。
  const rawDays = q.get('days');
  const days = !rawDays ? 180 : /^\d+$/.test(rawDays) ? Number(rawDays) : null;
  if (days === null || days === 0) {
    return NextResponse.json(
      { error: 'days 必須為正整數', field: 'days' },
      { status: 422 },
    );
  }

  try {
    const histories = await buildAllSignalHistories(days);

    const scopedHistories = histories
      .filter((h) => (STOCK_SIGNAL_TYPES as string[]).includes(h.signalType))
      .map((h) => {
        if (!symbol) return h;
        const filtered = h.observations.filter((o) => o.symbol === symbol);
        return {
          ...h,
          observations: filtered,
          limitations:
            filtered.length === 0
              ? [...h.limitations, `symbol=${symbol} 無對應訊號觀察`]
              : h.limitations,
        };
      });

    const results = await computeAllRegimeStratified(scopedHistories, window, days);

    const response: RegimeStratifiedApiResponse = {
      ...(symbol ? { symbol } : {}),
      window,
      results,
      generatedAt: new Date().toISOString(),
      limitations: [...new Set(results.flatMap((r) => r.limitations))],
    };

    return NextResponse.json(response, {
      headers: { 'Cache-Control': 'public, s-maxage=300, stale-while-revalidate=120' },
    });
  } catch (error) {
    console.error('[signals/regime-stratified] error:', error);
    return NextResponse.json(
      {
        error: '環境分層計算失敗',
        window,
        results: [],
        generatedAt: new Date().toISOString(),
        limitations: ['環境分層計算失敗'],
      },
      { status: 500 },
    );
  }
}
