import { NextRequest, NextResponse } from 'next/server';
import { buildAllSignalHistories } from '@/lib/signals/SignalHistoryBuilder';
import { runWalkForwardValidation } from '@/lib/signals/WalkForwardValidator';
import type { SignalType, SignalWindow } from '@/lib/signals/types';
import type { WalkForwardResult } from '@/lib/signals/WalkForwardValidator';

export interface WalkForwardApiResponse {
  symbol?: string;
  window: SignalWindow;
  results: WalkForwardResult[];
  generatedAt: string;
  limitations: string[];
}

const SIGNAL_WINDOWS = [3, 5, 10] as const;

function parseWindow(value: string | null): SignalWindow | null {
  // Phase 11: 省略/空值維持既有預設 5；明確提供但不在允許值內回 null，
  // 由呼叫端回 422，不再靜默變成 5 掩蓋 typo（與 effectiveness route 一致）。
  if (!value) return 5;
  if (value === '3') return 3;
  if (value === '5') return 5;
  if (value === '10') return 10;
  return null;
}

const STOCK_SIGNAL_TYPES: SignalType[] = [
  'topic_surging',
  'theme_diffusing',
  'strong_alpha_candidate',
  'chip_accumulation_signal',
  'risk_cluster_elevated',
];

/**
 * GET /api/signals/walkforward
 *
 * Query:
 * - symbol: optional stock symbol filter
 * - window: 3 | 5 | 10 (default 5)
 * - days:   lookback window in days (default 180)
 *
 * Returns walk-forward validation results for stock-relevant signal types.
 * Research-only layer — does not affect alphaScore or screen results.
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
  // Phase 18: 省略/空值維持既有預設 180；明確提供但非正整數回 422，
  // 不再讓 parseInt 靜默截斷（'1.5'→1、'10abc'→10）、|| 180 掩蓋
  // 'abc'/'0'，或讓負值直達 buildAllSignalHistories（承接 Phase 17 limit）。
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

    const results = await Promise.all(
      scopedHistories.map((h) => runWalkForwardValidation(h, window)),
    );

    const response: WalkForwardApiResponse = {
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
    console.error('[signals/walkforward] error:', error);
    return NextResponse.json(
      { error: '走勢驗證計算失敗', window, results: [], generatedAt: new Date().toISOString(), limitations: ['走勢驗證計算失敗'] },
      { status: 500 },
    );
  }
}
