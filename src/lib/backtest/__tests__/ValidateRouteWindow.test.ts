/** @jest-environment node */
/**
 * Phase 6: validate route 日期界限與 500/422 分類
 * resolveValidateWindow 純函式測試（不碰 DB）。
 */
import { resolveValidateWindow } from '../ValidateRouteWindow';

describe('resolveValidateWindow — 日期界限錨定 asOfDate', () => {
  it('歷史 asOfDate：startDate 以 asOfDate 起算而非現在', () => {
    const r = resolveValidateWindow(12, '2024-06-15');
    expect(r).toEqual({
      ok: true,
      asOfDate: '2024-06-15',
      asOfDb: '20240615',
      startDateDb: '20230615',
      months: 12,
    });
  });

  it('月末 clamp：2026-05-31 往前 3 個月 → 20260228（非溢位 0303）', () => {
    const r = resolveValidateWindow(3, '2026-05-31');
    expect(r.ok && r.startDateDb).toBe('20260228');
  });

  it('閏年：2024-05-31 往前 3 個月 → 20240229', () => {
    const r = resolveValidateWindow(3, '2024-05-31');
    expect(r.ok && r.startDateDb).toBe('20240229');
  });

  it('跨年：2026-01-31 往前 3 個月 → 20251031', () => {
    const r = resolveValidateWindow(3, '2026-01-31');
    expect(r.ok && r.startDateDb).toBe('20251031');
  });

  it('startDateDb 恆 <= asOfDb', () => {
    const r = resolveValidateWindow(24, '2020-02-29');
    expect(r.ok && r.startDateDb <= r.asOfDb).toBe(true);
    expect(r.ok && r.startDateDb).toBe('20180228');
  });
});

describe('resolveValidateWindow — months 分類', () => {
  it('undefined → 預設 12', () => {
    const r = resolveValidateWindow(undefined, '2026-06-15');
    expect(r.ok && r.months).toBe(12);
  });

  it('有限數字超出範圍維持既有 clamp 3-24', () => {
    expect(resolveValidateWindow(1, '2026-06-15')).toMatchObject({ ok: true, months: 3 });
    expect(resolveValidateWindow(99, '2026-06-15')).toMatchObject({ ok: true, months: 24 });
    expect(resolveValidateWindow(6.9, '2026-06-15')).toMatchObject({ ok: true, months: 6 });
  });

  it.each([NaN, Infinity, -Infinity, '12', 'abc', null, true, {}, []])(
    'months=%p → 輸入錯誤（route 回 422，不再 500）',
    (bad) => {
      const r = resolveValidateWindow(bad, '2026-06-15');
      expect(r.ok).toBe(false);
      expect(!r.ok && r.field).toBe('months');
    },
  );
});

describe('resolveValidateWindow — asOfDate 分類', () => {
  it.each(['2026/06/15', 'not-a-date', '20260615', 20260615, true, {}])(
    'asOfDate=%p 格式錯誤 → 輸入錯誤',
    (bad) => {
      const r = resolveValidateWindow(12, bad);
      expect(r.ok).toBe(false);
      expect(!r.ok && r.field).toBe('asOfDate');
    },
  );

  it.each(['2026-02-30', '2026-13-01', '2026-00-10', '2026-04-31'])(
    'asOfDate=%s 格式正確但日曆不存在 → 輸入錯誤',
    (bad) => {
      const r = resolveValidateWindow(12, bad);
      expect(r.ok).toBe(false);
      expect(!r.ok && r.field).toBe('asOfDate');
    },
  );

  it('undefined/null/空字串 → 預設今日（YYYY-MM-DD）且窗一致', () => {
    for (const input of [undefined, null, '']) {
      const r = resolveValidateWindow(12, input);
      expect(r.ok).toBe(true);
      if (r.ok) {
        expect(r.asOfDate).toMatch(/^\d{4}-\d{2}-\d{2}$/);
        expect(r.startDateDb < r.asOfDb).toBe(true);
      }
    }
  });
});
