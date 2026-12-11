/**
 * /api/backtest/validate - 標準化回測驗證 API
 *
 * 使用 StrategyBacktestEngine 進行含交易成本的回測，
 * 並自動執行 benchmark 對照與防自欺驗證。
 *
 * POST body:
 * {
 *   stockId: string,
 *   strategy: 'asset_doubling' | 'ma_cross' | 'rsi',
 *   months: number (3-24),
 *   costs?: 'full' | 'discounted' | 'none'
 * }
 */

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import {
  runBacktest,
  buyAndHoldBenchmark,
  compareWithBenchmark,
  type PriceBar,
  type BacktestConfig,
  DEFAULT_CONFIG,
} from '@/lib/backtest/StrategyBacktestEngine';
import {
  AssetDoublingAdapter,
  SimpleMABenchmark,
  RSIBenchmark,
} from '@/lib/backtest/AssetDoublingAdapter';
import {
  TW_STOCK_COSTS,
  TW_STOCK_COSTS_DISCOUNTED,
} from '@/lib/backtest/TradingCostModel';
import {
  validateBacktestResult,
} from '@/lib/backtest/AntiDeceptionValidator';
import { resolveValidateWindow } from '@/lib/backtest/ValidateRouteWindow';
import { resolveValidateSelection } from '@/lib/backtest/ValidateRouteSelection';

const STRATEGIES = {
  asset_doubling: AssetDoublingAdapter,
  ma_cross: SimpleMABenchmark,
  rsi: RSIBenchmark,
};

export async function POST(request: NextRequest) {
  // Phase 6: 無效 JSON / 非物件 body 為客戶端錯誤 (400)，不落入 500。
  let body: Record<string, unknown>;
  try {
    const parsed: unknown = await request.json();
    if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return NextResponse.json(
        { error: 'Request body 必須為 JSON 物件' },
        { status: 400 }
      );
    }
    body = parsed as Record<string, unknown>;
  } catch {
    return NextResponse.json(
      { error: 'Invalid JSON body' },
      { status: 400 }
    );
  }

  try {
    const {
      stockId,
      strategy: strategyRaw,
      months,
      costs: costsRaw,
      asOfDate: asOfDateRaw,
    } = body;

    if (typeof stockId !== 'string' || !stockId) {
      return NextResponse.json(
        { error: '請提供股票代號 (stockId)' },
        { status: 400 }
      );
    }

    // Phase 7: 未知 strategy/costs 回 422 並列出允許值，不再靜默
    // fallback 到 asset_doubling / discounted；省略欄位維持既有預設。
    const selection = resolveValidateSelection(strategyRaw, costsRaw);
    if (!selection.ok) {
      return NextResponse.json(
        {
          error: selection.message,
          field: selection.field,
          allowed: selection.allowed,
        },
        { status: 422 }
      );
    }
    const { strategyKey, costModel } = selection;

    // P0-03: as-of gate — cap data queries to asOfDate.
    // Phase 6: 查詢窗以 asOfDate 為錨（非現在）；months/asOfDate
    // 輸入錯誤回 422，不再 throw 落入 500。
    const window = resolveValidateWindow(months, asOfDateRaw);
    if (!window.ok) {
      return NextResponse.json(
        { error: window.message, field: window.field },
        { status: 422 }
      );
    }
    const { asOfDate, asOfDb, startDateDb: startDateStr } = window;

    // Fetch historical data (point-in-time, chronological), capped at asOfDate
    const quotes = await prisma.stockQuote.findMany({
      where: {
        stockId,
        date: { gte: startDateStr, lte: asOfDb },
      },
      orderBy: { date: 'asc' },
    });

    if (!quotes || quotes.length < 30) {
      return NextResponse.json({
        error: '歷史資料不足',
        detail: `股票 ${stockId} 僅有 ${quotes?.length ?? 0} 筆報價，需至少 30 筆`,
        source: 'database',
        suggestion: '請先同步該股票的歷史資料',
      }, { status: 404 });
    }

    // Convert to PriceBar format
    const data: PriceBar[] = quotes.map((q) => ({
      date: q.date,
      open: q.open,
      high: q.high,
      low: q.low,
      close: q.close,
      volume: q.volume,
    }));

    // Select cost model
    const tradingCosts =
      costModel === 'none' ? { buyCommission: 0, sellCommission: 0, sellTax: 0, slippagePct: 0 } :
      costModel === 'full' ? TW_STOCK_COSTS :
      TW_STOCK_COSTS_DISCOUNTED;

    const config: BacktestConfig = {
      ...DEFAULT_CONFIG,
      costs: tradingCosts,
    };

    // Select strategy（strategyKey 已驗證，不 fallback）
    const strategy = STRATEGIES[strategyKey];

    // === Run backtest ===
    const strategyResult = runBacktest(strategy, data, config);

    // === Run benchmark ===
    const benchmarkResult = buyAndHoldBenchmark(data, config);

    // === Compare ===
    const comparison = compareWithBenchmark(strategyResult, benchmarkResult);

    // === Anti-deception validation ===
    const validation = validateBacktestResult(strategyResult);

    return NextResponse.json({
      success: true,
      stockId,
      strategy: {
        name: strategy.name,
        version: strategy.version,
        description: strategy.description,
      },
      period: strategyResult.period,
      dataPoints: data.length,

      // P0-03: as-of gate fields
      asOfDate,
      asOfGateStatus: 'ACTIVE',
      asOfGateNote: 'P0-03: stockQuote queries gated with date <= asOfDate. Historical data only.',

      // Strategy results
      strategyMetrics: strategyResult.metrics,
      strategyWarnings: strategyResult.warnings,

      // PIT signal-validity audit (enforce by default; passing report here)
      pitAudit: strategyResult.metadata.pitAudit,

      // Benchmark results
      benchmarkMetrics: benchmarkResult.metrics,

      // Comparison
      alpha: comparison.alpha,
      excessSharpe: comparison.excessSharpe,
      verdict: comparison.verdict,

      // Validation
      validation: {
        passed: validation.passed,
        trustScore: validation.trustScore,
        summary: validation.summary,
        warnings: validation.warnings,
      },

      // Equity curves for charting
      equityCurves: {
        strategy: strategyResult.equityCurve,
        benchmark: benchmarkResult.equityCurve,
      },

      // Trade details
      trades: strategyResult.trades.map(t => ({
        ...t,
        grossReturn: `${(t.grossReturn * 100).toFixed(2)}%`,
        netReturn: `${(t.netReturn * 100).toFixed(2)}%`,
      })),

      // Cost transparency
      costAnalysis: {
        model: costModel,
        roundTripCostPct: `${((tradingCosts.buyCommission + tradingCosts.sellCommission + tradingCosts.sellTax + 2 * tradingCosts.slippagePct) * 100).toFixed(3)}%`,
        totalCosts: strategyResult.metadata.totalTradingCosts,
        avgCostPerTrade: strategyResult.metadata.avgCostPerTrade,
        costDrag: `${(strategyResult.metrics.costDrag * 100).toFixed(2)}%`,
      },

      // Disclaimers
      disclaimers: [
        '⚠️ 過去績效不保證未來報酬',
        '⚠️ 回測結果基於歷史資料模擬，實際交易可能因市場條件、流動性、滑價等因素而有差異',
        '⚠️ 本系統所有分析均為模型推估，不構成投資建議',
        `⚠️ 交易成本模型: ${costModel === 'none' ? '未計入（僅供對照）' : costModel === 'full' ? '全額手續費' : '6折手續費'}`,
        `⚠️ 回測期間: ${strategyResult.period.start} ~ ${strategyResult.period.end} (${data.length} 個交易日)`,
      ],

      source: 'database',
      timestamp: new Date().toISOString(),
    });

  } catch (error) {
    console.error('Backtest validation error:', error);
    return NextResponse.json(
      {
        error: '回測驗證失敗',
        detail: error instanceof Error ? error.message : '未知錯誤',
      },
      { status: 500 }
    );
  }
}
