import { isTaiwanTradingDay } from '@/lib/market/twTradingCalendar';
import {
    buildCostGap, buildSignalContext, describeBasis, describeHeadline, type DailySignal, type SignalContext,
} from '../decisionContext';

const LABEL = { 'Strong Candidate': '強勢候選', Watch: '值得觀察', Neutral: '中性', Avoid: '暫避' };
const BUCKET: Record<string, string | null> = {
    S: 'Strong Candidate', W: 'Watch', N: 'Neutral', A: 'Avoid', I: 'Insufficient Data', '?': null,
};
const RISK: Record<string, string> = { S: 'low', W: 'low', N: 'moderate', A: 'high', I: 'high' };
const SCORE: Record<string, number> = { S: 80, W: 60, N: 45, A: 20, I: 5 };

const day = (date: string, code: string, extra: Partial<DailySignal> = {}): DailySignal => ({
    date, bucket: BUCKET[code], alphaScore: SCORE[code] ?? null, riskLevel: RISK[code] ?? null, ...extra,
});
/** One letter per weekday ending on `last`; "." leaves that day out. */
function weekdays(last: string, codes: string): DailySignal[] {
    const days: DailySignal[] = [];
    const date = new Date(`${last}T00:00:00Z`);
    for (const code of [...codes].reverse()) {
        while ([0, 6].includes(date.getUTCDay())) date.setUTCDate(date.getUTCDate() - 1);
        if (code !== '.') days.push(day(date.toISOString().slice(0, 10), code));
        date.setUTCDate(date.getUTCDate() - 1);
    }
    return days;
}

// 2026-03-02（一）到 03-20（五）沒有國定假日
const FRIDAY = '2026-03-20';

describe('buildSignalContext：方向與連續天數', () => {
    it.each<[string, DailySignal[], string, { direction: string; days: number; since: string; before: { date: string; direction: string | null } } | null, string]>([
        ['連續同方向（強勢候選和值得觀察都算偏多）', weekdays(FRIDAY, 'NWWSWS'), FRIDAY,
            { direction: '偏多', days: 5, since: '2026-03-16', before: { date: '2026-03-13', direction: '中性' } }, '訊號偏多已連續 5 個交易日'],
        ['今天剛反轉', weekdays(FRIDAY, 'WWWWWN'), FRIDAY,
            { direction: '中性', days: 1, since: FRIDAY, before: { date: '2026-03-19', direction: '偏多' } }, '2026-03-20 剛由偏多轉為中性'],
        ['中間缺一天：停在缺口，不跨過去', weekdays(FRIDAY, 'WWW.WW'), FRIDAY,
            { direction: '偏多', days: 2, since: '2026-03-19', before: { date: '2026-03-18', direction: null } }, '訊號偏多至少連續 2 個交易日'],
        ['缺口就在前一天，不猜是不是反轉', weekdays(FRIDAY, 'WWWW.N'), FRIDAY,
            { direction: '中性', days: 1, since: FRIDAY, before: { date: '2026-03-19', direction: null } }, '訊號中性，持續天數資料不足'],
        ['中間一天資料不足，當成缺口', weekdays(FRIDAY, 'AAAIAA'), FRIDAY,
            { direction: '偏空', days: 2, since: '2026-03-19', before: { date: '2026-03-18', direction: null } }, '訊號偏空至少連續 2 個交易日'],
        ['只有一天', weekdays(FRIDAY, 'W'), FRIDAY,
            { direction: '偏多', days: 1, since: FRIDAY, before: { date: '2026-03-19', direction: null } }, '訊號偏多，持續天數資料不足'],
        ['記錄用完還是同方向', weekdays(FRIDAY, 'WWWWWWW'), FRIDAY,
            { direction: '偏多', days: 7, since: '2026-03-12', before: { date: '2026-03-11', direction: null } }, '訊號偏多至少連續 7 個交易日'],
        ['完全沒有', [], FRIDAY, null, '訊號歷史資料不足'],
        ['最新一天是資料不足', weekdays(FRIDAY, 'WWI'), FRIDAY, null, '訊號資料不足'],
        ['最新一天沒有算出訊號', weekdays(FRIDAY, 'WW?'), FRIDAY, null, '訊號資料不足'],
        // 03-07、03-08 是週末，有人手動建了快照
        ['跨週末不中斷也不增加', [day('2026-03-05', 'N'), day('2026-03-06', 'W'), day('2026-03-07', 'A'), day('2026-03-08', 'A'), day('2026-03-09', 'W')], '2026-03-09',
            { direction: '偏多', days: 2, since: '2026-03-06', before: { date: '2026-03-05', direction: '中性' } }, '訊號偏多已連續 2 個交易日'],
        // 2026-05-01（五）勞動節，排程照跑，寫入前一天的舊資料
        ['跨平日休市不中斷也不增加', [day('2026-04-29', 'N'), day('2026-04-30', 'W'), day('2026-05-01', 'W'), day('2026-05-04', 'W')], '2026-05-04',
            { direction: '偏多', days: 2, since: '2026-04-30', before: { date: '2026-04-29', direction: '中性' } }, '訊號偏多已連續 2 個交易日'],
        ['休市日沒有快照也不算缺口', [day('2026-04-29', 'N'), day('2026-04-30', 'W'), day('2026-05-04', 'W')], '2026-05-04',
            { direction: '偏多', days: 2, since: '2026-04-30', before: { date: '2026-04-29', direction: '中性' } }, '訊號偏多已連續 2 個交易日'],
        ['休市日的假反轉不採用', [day('2026-04-29', 'W'), day('2026-04-30', 'W'), day('2026-05-01', 'A')], '2026-05-01',
            { direction: '偏多', days: 2, since: '2026-04-29', before: { date: '2026-04-28', direction: null } }, '訊號偏多至少連續 2 個交易日'],
        ['不看今天以後的快照', weekdays(FRIDAY, 'NWWA'), '2026-03-19',
            { direction: '偏多', days: 2, since: '2026-03-18', before: { date: '2026-03-17', direction: '中性' } }, '訊號偏多已連續 2 個交易日'],
    ])('%s', (_name, history, today, expected, phrase) => {
        const context = buildSignalContext(history, today);
        if (expected) expect(context.signal).toMatchObject(expected);
        else expect(context.signal).toBeNull();
        // 輸入順序不影響結果
        expect(buildSignalContext([...history].reverse(), today)).toEqual(context);
        expect(describeHeadline(context, null, null).startsWith(phrase)).toBe(true);
    });

    it('跨農曆年連假：天數只算交易日', () => {
        // 平日全部有快照，含連假期間照跑的排程；預期天數由交易日曆數出，日曆更新也成立
        const history = weekdays('2026-03-04', 'W'.repeat(20));
        const open = history.filter(({ date }) => isTaiwanTradingDay(new Date(`${date}T12:00:00+08:00`)));
        expect(open.length).toBeLessThan(history.length);
        expect(buildSignalContext(history, '2026-03-04').signal?.days).toBe(open.length);
    });
});

describe('buildSignalContext：和 5 個交易日前比', () => {
    it.each<[string, string, SignalContext['risk'], SignalContext['score'], string, string]>([
        ['上升', 'WWWNNA', { previous: '低', current: '高', change: '上升', movedBetween: false }, { previous: 60, current: 20, change: -40 },
            '風險上升（低 → 高）', '60 → 20，差 -40（2026-03-13 → 2026-03-20）'],
        ['下降', 'ANNNNW', { previous: '高', current: '低', change: '下降', movedBetween: false }, { previous: 20, current: 60, change: 40 },
            '風險下降（高 → 低）', '20 → 60，差 +40（2026-03-13 → 2026-03-20）'],
        ['不變', 'WWWWWW', { previous: '低', current: '低', change: '不變', movedBetween: false }, { previous: 60, current: 60, change: 0 },
            '風險維持低', '60 → 60，差 0（2026-03-13 → 2026-03-20）'],
        ['頭尾相同但期間動過', 'NNANNN', { previous: '中', current: '中', change: '不變', movedBetween: true }, { previous: 45, current: 45, change: 0 },
            '風險維持中', '45 → 45，差 0（2026-03-13 → 2026-03-20）'],
        ['那天缺快照，不用鄰近日期代替', 'A.WWWWW', { previous: null, current: '低', change: null, movedBetween: false }, { previous: null, current: 60, change: null },
            '風險變化資料不足', '目前 60，變化資料不足（2026-03-13 沒有可用的快照）'],
        ['那天資料不足，它的分數和風險不採用', 'IWWWWW', { previous: null, current: '低', change: null, movedBetween: false }, { previous: null, current: 60, change: null },
            '風險變化資料不足', '目前 60，變化資料不足（2026-03-13 沒有可用的快照）'],
        ['最新一天資料不足', 'WWWWWI', null, null, '風險變化資料不足', '資料不足'],
    ])('%s', (_name, codes, risk, score, phrase, scoreRow) => {
        const context = buildSignalContext(weekdays(FRIDAY, codes), FRIDAY);
        expect(context.compareDate).toBe('2026-03-13');
        expect(context.risk).toEqual(risk);
        expect(context.score).toEqual(score);
        expect(describeHeadline(context, null, null)).toContain(phrase);
        const rows = describeBasis(context, null, { bucketLabel: LABEL, priceDate: null });
        expect(rows.find(row => row.label.startsWith('候選分數'))!.value).toBe(scoreRow);
        expect(rows.find(row => row.label.startsWith('風險等級'))!.value.includes('期間曾變動')).toBe(risk?.movedBetween ?? false);
    });

    it('5 天是交易日：跨過週末和平日休市', () => {
        // 05-01 休市，05-08 往回 5 個交易日是 04-30
        expect(buildSignalContext([day('2026-05-08', 'W')], '2026-05-08').compareDate).toBe('2026-04-30');
    });
});

describe('資料日期', () => {
    it.each<[string, string, number, string]>([
        ['當天已有快照', '2026-03-20', 0, '2026-03-20 的每日快照'],
        ['當天還沒跑排程', '2026-03-23', 0, '2026-03-20 的每日快照'],
        ['週末', '2026-03-22', 0, '2026-03-20 的每日快照'],
        ['停了三個交易日', '2026-03-26', 3, '2026-03-20 的每日快照，之後 3 個交易日沒有快照'],
    ])('%s', (_name, today, missedDays, text) => {
        const context = buildSignalContext(weekdays(FRIDAY, 'WWWWWW'), today);
        expect(context.missedDays).toBe(missedDays);
        expect(describeBasis(context, null, { bucketLabel: LABEL, priceDate: null }).at(-1)).toEqual({ label: '資料日期', value: text });
        expect(describeHeadline(context, null, null).startsWith('快照只到 2026-03-20：')).toBe(missedDays > 0);
    });
});

describe('收盤價停了，快照還在寫', () => {
    const context = buildSignalContext(weekdays(FRIDAY, 'WWWWWW'), FRIDAY);
    it.each<[string, string | null, string]>([
        ['當天收盤價', '2026-03-20', '訊號偏多'],
        ['同步時當天收盤價還沒公布', '2026-03-19', '訊號偏多'],
        ['停了兩個交易日', '2026-03-18', '收盤價只到 2026-03-18：訊號偏多'],
        ['不知道日期', null, '訊號偏多'],
    ])('%s', (_name, priceDate, start) => {
        expect(describeHeadline(context, null, priceDate).startsWith(start)).toBe(true);
    });
    it('兩者都停時都寫出來', () => {
        const stopped = buildSignalContext(weekdays(FRIDAY, 'WWWWWW'), '2026-03-26');
        expect(describeHeadline(stopped, null, '2026-03-10')).toMatch(/^快照只到 2026-03-20，收盤價只到 2026-03-10：/);
    });
});

describe('現價和成本', () => {
    const context = buildSignalContext(weekdays(FRIDAY, 'NWWWWW'), FRIDAY);
    it.each<[string, Parameters<typeof buildCostGap>[0], string | null, string | null]>([
        ['賺', { held: true, price: 120, avgCost: 100 }, '現價比成本高 20.00%', '現價 120（2026-03-20 收盤），平均成本 100，每股差 +20.00（+20.00%）'],
        ['賠', { held: true, price: 90, avgCost: 105.149 }, '現價比成本低 14.41%', '現價 90（2026-03-20 收盤），平均成本 105.15，每股差 -15.15（-14.41%）'],
        ['打平', { held: true, price: 100, avgCost: 100 }, '現價等於成本', '現價 100（2026-03-20 收盤），平均成本 100，每股差 0.00（0.00%）'],
        ['成本為 0', { held: true, price: 50, avgCost: 0 }, '現價 50，持股成本為 0', '現價 50（2026-03-20 收盤），平均成本 0，每股差 +50.00（成本為 0，不計算百分比）'],
        ['沒持股', { held: false, price: 120, avgCost: undefined }, null, null],
        ['已賣光，成本是空的', { held: false, price: 120, avgCost: null }, null, null],
        ['沒有報價', { held: true, price: 0, avgCost: 100 }, null, null],
    ])('%s', (_name, input, phrase, row) => {
        const gap = buildCostGap(input);
        expect(describeHeadline(context, gap, null)).toBe(`訊號偏多已連續 5 個交易日，風險下降（中 → 低）${phrase ? `，${phrase}` : ''}。`);
        const basis = describeBasis(context, gap, { bucketLabel: LABEL, priceDate: FRIDAY });
        expect(basis.find(item => item.label === '現價和成本')?.value ?? null).toBe(row);
    });

    it('沒有任何快照或讀取失敗時，只說資料不足和成本', () => {
        const gap = buildCostGap({ held: true, price: 120, avgCost: 100 });
        const labels = (value: SignalContext | null) => describeBasis(value, gap, { bucketLabel: LABEL, priceDate: null }).map(row => row.value);
        expect(describeHeadline(buildSignalContext([], FRIDAY), gap, null)).toBe('訊號歷史資料不足，現價比成本高 20.00%。');
        expect(describeHeadline(null, null, null)).toBe('訊號歷史資料不足。');
        expect(labels(buildSignalContext([], FRIDAY)).at(-1)).toBe('還沒有每日快照；每日同步執行後開始累積');
        expect(labels(null).at(-1)).toBe('讀不到每日快照');
    });

    it('文字只描述記錄，不預測也不建議買賣', () => {
        for (const codes of ['WWWWWW', 'WWWWWA', 'AAAAAS', 'I', '']) {
            const current = buildSignalContext(weekdays(FRIDAY, codes), FRIDAY);
            const gap = buildCostGap({ held: true, price: 90, avgCost: 100 });
            const text = [describeHeadline(current, gap, null), ...describeBasis(current, gap, { bucketLabel: LABEL, priceDate: null }).map(row => row.value)].join();
            expect(text).not.toMatch(/買|賣|建議|預計|將會|可望|加碼|停損|停利/);
        }
    });
});
