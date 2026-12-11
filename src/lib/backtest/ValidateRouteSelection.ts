/**
 * ValidateRouteSelection.ts — /api/backtest/validate strategy/costs 選擇分類
 *
 * Phase 7: 未知 strategy/costs 不再靜默 fallback。
 *
 * 先前行為（缺陷）：
 * 1. 未知 strategy（如 typo 'ma-corss'）以 `?? AssetDoublingAdapter`
 *    靜默改跑 asset_doubling，呼叫端無從得知跑的不是自己指定的策略。
 * 2. 未知 costs（如 'free'）落入 ternary 尾端靜默改用 discounted，
 *    且 costAnalysis.model 仍回顯未知字串，揭露與實際成本不一致。
 *
 * 本模組為純函式：不碰 DB、不改策略/成本/回測語意，僅分類輸入。
 * 省略欄位（undefined）維持既有預設：strategy=asset_doubling、
 * costs=discounted；有提供但不在允許清單（含非字串/null）為輸入錯誤，
 * 供 route 回 422 並列出允許值。
 */

export const VALIDATE_STRATEGY_KEYS = [
  'asset_doubling',
  'ma_cross',
  'rsi',
] as const;
export type ValidateStrategyKey = (typeof VALIDATE_STRATEGY_KEYS)[number];

export const VALIDATE_COST_MODELS = ['full', 'discounted', 'none'] as const;
export type ValidateCostModel = (typeof VALIDATE_COST_MODELS)[number];

export const VALIDATE_STRATEGY_DEFAULT: ValidateStrategyKey = 'asset_doubling';
export const VALIDATE_COSTS_DEFAULT: ValidateCostModel = 'discounted';

export type ValidateSelectionResult =
  | {
      ok: true;
      strategyKey: ValidateStrategyKey;
      costModel: ValidateCostModel;
    }
  | {
      ok: false;
      field: 'strategy' | 'costs';
      message: string;
      allowed: readonly string[];
    };

/**
 * 解析 validate route 的 strategy/costs 選擇。
 * 輸入錯誤回 { ok: false } 供 route 回 422，不 throw、不 fallback。
 */
export function resolveValidateSelection(
  strategyRaw: unknown,
  costsRaw: unknown,
): ValidateSelectionResult {
  let strategyKey = VALIDATE_STRATEGY_DEFAULT;
  if (strategyRaw !== undefined) {
    if (
      typeof strategyRaw !== 'string' ||
      !(VALIDATE_STRATEGY_KEYS as readonly string[]).includes(strategyRaw)
    ) {
      return {
        ok: false,
        field: 'strategy',
        message: `strategy 必須為 ${VALIDATE_STRATEGY_KEYS.join(' | ')} 之一`,
        allowed: VALIDATE_STRATEGY_KEYS,
      };
    }
    strategyKey = strategyRaw as ValidateStrategyKey;
  }

  let costModel = VALIDATE_COSTS_DEFAULT;
  if (costsRaw !== undefined) {
    if (
      typeof costsRaw !== 'string' ||
      !(VALIDATE_COST_MODELS as readonly string[]).includes(costsRaw)
    ) {
      return {
        ok: false,
        field: 'costs',
        message: `costs 必須為 ${VALIDATE_COST_MODELS.join(' | ')} 之一`,
        allowed: VALIDATE_COST_MODELS,
      };
    }
    costModel = costsRaw as ValidateCostModel;
  }

  return { ok: true, strategyKey, costModel };
}
