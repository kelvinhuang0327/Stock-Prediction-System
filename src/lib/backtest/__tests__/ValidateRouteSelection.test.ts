/**
 * Phase 7: 未知 strategy/costs 明確錯誤，不靜默 fallback。
 * 省略欄位維持既有預設（asset_doubling / discounted）。
 */
import {
  resolveValidateSelection,
  VALIDATE_STRATEGY_KEYS,
  VALIDATE_COST_MODELS,
} from '../ValidateRouteSelection';

describe('resolveValidateSelection', () => {
  it('省略兩欄位 → 既有預設 asset_doubling / discounted', () => {
    expect(resolveValidateSelection(undefined, undefined)).toEqual({
      ok: true,
      strategyKey: 'asset_doubling',
      costModel: 'discounted',
    });
  });

  it.each(VALIDATE_STRATEGY_KEYS)('已知 strategy %s 原樣通過', (key) => {
    const result = resolveValidateSelection(key, undefined);
    expect(result).toEqual({
      ok: true,
      strategyKey: key,
      costModel: 'discounted',
    });
  });

  it.each(VALIDATE_COST_MODELS)('已知 costs %s 原樣通過', (model) => {
    const result = resolveValidateSelection(undefined, model);
    expect(result).toEqual({
      ok: true,
      strategyKey: 'asset_doubling',
      costModel: model,
    });
  });

  it('未知 strategy（typo）→ 錯誤，不 fallback asset_doubling', () => {
    const result = resolveValidateSelection('ma-corss', undefined);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.field).toBe('strategy');
      expect(result.allowed).toEqual([...VALIDATE_STRATEGY_KEYS]);
    }
  });

  it('未知 costs → 錯誤，不 fallback discounted', () => {
    const result = resolveValidateSelection(undefined, 'free');
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.field).toBe('costs');
      expect(result.allowed).toEqual([...VALIDATE_COST_MODELS]);
    }
  });

  it.each([null, 42, true, {}, []])(
    '非字串 strategy %p → 錯誤',
    (value) => {
      const result = resolveValidateSelection(value, undefined);
      expect(result.ok).toBe(false);
      if (!result.ok) expect(result.field).toBe('strategy');
    },
  );

  it.each([null, 0, false, {}, []])('非字串 costs %p → 錯誤', (value) => {
    const result = resolveValidateSelection(undefined, value);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.field).toBe('costs');
  });

  it('大小寫不同視為未知（不做正規化猜測）', () => {
    expect(resolveValidateSelection('RSI', undefined).ok).toBe(false);
    expect(resolveValidateSelection(undefined, 'FULL').ok).toBe(false);
  });

  it('兩欄位皆未知時先回 strategy 錯誤', () => {
    const result = resolveValidateSelection('nope', 'nope');
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.field).toBe('strategy');
  });
});
