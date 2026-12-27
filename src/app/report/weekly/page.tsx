"use client";

import { useState, type ReactNode } from 'react';
import { CalendarDays, ChevronLeft, ChevronRight, Download, RefreshCw } from 'lucide-react';
import { Disclaimer } from '@/components/ui/disclaimer';
import { GlassCard } from '@/components/ui/glass-card';
import { LoadingSpinner } from '@/components/ui/loading';
import { useApiData } from '@/hooks/useApiData';
import { addDays, formatAmount, formatPct, formatSigned, weekOf, type DatedPrice, type StockReview } from '@/lib/portfolio/periodReview';
import { sumMoney, toTaipeiDate } from '@/lib/portfolio/tradeLedger';
import { tradeTypeLabel } from '@/lib/portfolio/weeklyReviewMarkdown';
import type { WeeklyReview } from '@/types/weekly-review';

/** Taiwan convention: red is a gain, green is a loss. */
const tone = (value: number) => (value > 0 ? 'text-red-600 dark:text-red-400' : value < 0 ? 'text-green-600 dark:text-green-400' : '');

/** useApiData reports the raw response body. */
function errorMessage(body: string): string {
  try {
    const parsed: unknown = JSON.parse(body);
    const message = (parsed as { error?: unknown } | null)?.error;
    if (typeof message === 'string') return message;
  } catch {
    // Not JSON, e.g. a network error message.
  }
  return '讀取失敗，請稍後再試';
}

export default function WeeklyReviewPage() {
  const [date, setDate] = useState<string | null>(null);
  const query = date ? `?date=${date}` : '';
  const { data: review, loading, error, refetch } = useApiData<WeeklyReview>(`/api/report/weekly${query}`);

  const week = date ? weekOf(date) : review;
  const today = toTaipeiDate(new Date());
  const shown = !loading && !error ? review : null;

  return (
    <div className="max-w-4xl mx-auto py-4 space-y-4">
      <div className="space-y-3">
        <h1 className="text-2xl font-bold flex items-center gap-2">
          <CalendarDays className="h-6 w-6 text-primary" />
          每週回顧
        </h1>
        <div className="flex flex-wrap items-center gap-2">
          <WeekButton label="上一週" disabled={!week} onClick={() => week && setDate(addDays(week.start, -7))}>
            <ChevronLeft className="h-4 w-4" />
          </WeekButton>
          <span className="text-sm font-mono">{week ? `${week.start} ～ ${week.end}` : '—'}</span>
          <WeekButton label="下一週" disabled={!week || week.end >= today} onClick={() => week && setDate(addDays(week.start, 7))}>
            <ChevronRight className="h-4 w-4" />
          </WeekButton>
        </div>
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <label className="flex items-center gap-2">
            跳到日期
            <input
              type="date"
              max={today}
              value={date ?? review?.start ?? ''}
              onChange={event => { if (event.target.value) setDate(event.target.value); }}
              className="h-9 rounded-md border border-input bg-background px-2"
            />
          </label>
          {shown && (
            <a
              href={`/api/report/weekly?date=${shown.start}&format=md`}
              download
              className="flex items-center gap-2 border h-9 px-3 rounded-md hover:bg-accent transition-colors"
            >
              <Download className="w-4 h-4" /> 匯出 Markdown
            </a>
          )}
        </div>
      </div>

      {loading && (
        <div className="flex items-center justify-center min-h-[200px]">
          <LoadingSpinner />
          <span className="ml-3 text-muted-foreground">正在整理這週的損益...</span>
        </div>
      )}

      {!loading && error && (
        <GlassCard className="p-6 space-y-3">
          <p role="alert" className="break-words">{errorMessage(error)}</p>
          <button onClick={refetch} className="px-4 py-2 rounded-lg bg-primary/10 text-primary hover:bg-primary/20 transition-colors">
            <RefreshCw className="h-4 w-4 inline mr-2" />重試
          </button>
        </GlassCard>
      )}

      {shown && <ReviewSections review={shown} />}
    </div>
  );
}

function ReviewSections({ review }: { review: WeeklyReview }) {
  const { totals, benchmark } = review;
  const problems = review.stocks.filter(s => s.problem);
  const known = review.stocks.filter(s => s.profit !== null);

  return (
    <>
      <GlassCard className="p-5">
        <p data-testid="weekly-headline" className="text-lg font-bold break-words">{review.headline}</p>
        {problems.length > 0 && (
          <div className="mt-3 text-sm space-y-1">
            {problems.map(s => <p key={s.stockId} className="break-words">{s.name}（{s.stockId}）：{s.problem}</p>)}
            {known.length > 0 && (
              <p>其餘 {known.length} 檔可以計算，合計 {formatSigned(sumMoney(known.map(s => s.profit!)))} 元，不是總損益。</p>
            )}
          </div>
        )}
      </GlassCard>

      {review.status !== 'pending' && review.status !== 'empty' && (
        <Section title="損益和大盤比較">
          <dl className="grid grid-cols-2 md:grid-cols-4 gap-x-4 gap-y-3">
            <Figure label="期間損益" value={totals?.profit} signed />
            <Figure label="已實現" value={totals?.realizedProfit} signed />
            <Figure label="現金股利" value={totals?.cashDividends} signed />
            <Figure label="未實現變化" value={totals?.unrealizedChange} signed />
            <Figure label="期初市值" value={totals?.beginValue} />
            <Figure label="期末市值" value={totals?.endValue} hint={`到 ${review.asOf}`} />
            <Figure label="淨投入" value={totals?.netInvested} hint="買進－賣出－股利" />
            <div className="hidden md:block" />
            <Figure label="我的報酬率" value={review.returnPct} pct />
            <Figure label="加權指數" value={benchmark?.returnPct} pct hint={benchmark ? `${range(benchmark.from, benchmark.to)}` : undefined} />
            <Figure label="差距（百分點）" value={review.excessPct} signed />
          </dl>
        </Section>
      )}

      {known.length > 0 && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <Contributions title="貢獻最多" stocks={review.top} empty="沒有賺錢的股票" />
          <Contributions title="拖累最多" stocks={review.bottom} empty="沒有賠錢的股票" />
        </div>
      )}

      {review.status !== 'pending' && (
        <Section title="這週的交易和股利">
          {review.trades.length === 0 ? <Empty>這週沒有交易或股利</Empty> : (
            <ul className="divide-y divide-border/40">
              {review.trades.map(t => (
                <li key={t.id} className="py-2 flex justify-between gap-3 text-sm">
                  <div className="min-w-0">
                    <div className="font-medium break-words">{t.name} {t.stockId}</div>
                    <div className="text-muted-foreground">
                      {t.tradeDate} {tradeTypeLabel(t.type)}
                      {t.shares > 0 && ` ${formatAmount(t.shares)} 股`}
                      {t.price !== null && ` @ ${formatAmount(t.price)}`}
                    </div>
                  </div>
                  <div className="text-right shrink-0 font-mono">
                    {t.cash !== null && <div>{formatSigned(t.cash)}</div>}
                    {t.realizedProfit !== null && <div className={`text-xs ${tone(t.realizedProfit)}`}>已實現 {formatSigned(t.realizedProfit)}</div>}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </Section>
      )}

      <Section title="下週注意" hint="依目前的到價提醒和基本面風險欄位，不是預測，也不是買賣建議。">
        {review.attention.length === 0 ? <Empty>目前沒有啟用中的提醒，也沒有風險偏高的持股</Empty> : (
          <ul className="space-y-2">
            {review.attention.map(a => (
              <li key={a.stockId} className="text-sm break-words">
                <span className="font-medium">{a.name} {a.stockId}</span>
                {!a.held && <span className="text-muted-foreground">（未持有）</span>}
                {a.reasons.map(reason => <div key={reason} className="text-muted-foreground">{reason}</div>)}
              </li>
            ))}
          </ul>
        )}
        {review.unknownRisk.length > 0 && (
          <p className="text-xs text-muted-foreground mt-3 break-words">沒有基本面風險資料：{review.unknownRisk.join('、')}</p>
        )}
      </Section>

      <Section title="資料說明">
        <ul className="list-disc pl-5 space-y-1 text-sm text-muted-foreground break-words">
          {review.notes.map(note => <li key={note}>{note}</li>)}
          <li>期間損益＝期末市值－期初市值－淨投入。報酬率用時間加權，排除加碼和賣出的影響。</li>
          <li>加權指數不含股利。你的股利算在登錄的日期，不是除息日。</li>
        </ul>
      </Section>
      <Disclaimer warning="本頁只整理你登錄的交易和資料庫裡的價格，不構成投資建議。" source="StockTrade + StockQuote + MarketIndex" />
    </>
  );
}

const range = (from: DatedPrice, to: DatedPrice) => `${from.date} → ${to.date}`;

function WeekButton({ label, disabled, onClick, children }: { label: string; disabled: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      aria-label={label}
      disabled={disabled}
      onClick={onClick}
      className="h-9 w-9 inline-flex items-center justify-center rounded-md border hover:bg-accent transition-colors disabled:opacity-40"
    >
      {children}
    </button>
  );
}

function Section({ title, hint, children }: { title: string; hint?: string; children: ReactNode }) {
  return (
    <GlassCard className="p-5 min-w-0">
      <h2 className="font-semibold">{title}</h2>
      {hint && <p className="text-xs text-muted-foreground mt-1">{hint}</p>}
      <div className="mt-3">{children}</div>
    </GlassCard>
  );
}

const Empty = ({ children }: { children: ReactNode }) => <p className="text-sm text-muted-foreground">{children}</p>;

function Figure({ label, value, signed, pct, hint }: { label: string; value: number | null | undefined; signed?: boolean; pct?: boolean; hint?: string }) {
  const text = value == null ? '資料不足' : pct ? formatPct(value) : signed ? formatSigned(value) : formatAmount(value);
  return (
    <div className="min-w-0">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className={`font-mono font-bold break-words ${value != null && (signed || pct) ? tone(value) : ''}`}>{text}</dd>
      {hint && <dd className="text-[10px] text-muted-foreground">{hint}</dd>}
    </div>
  );
}

function Contributions({ title, stocks, empty }: { title: string; stocks: StockReview[]; empty: string }) {
  return (
    <Section title={title}>
      {stocks.length === 0 ? <Empty>{empty}</Empty> : (
        <ul className="space-y-2">
          {stocks.map(s => (
            <li key={s.stockId} className="flex justify-between gap-3 text-sm">
              <div className="min-w-0">
                <div className="font-medium break-words">{s.name} {s.stockId}</div>
                <div className="text-xs text-muted-foreground">
                  {s.beginPrice ? `${formatAmount(s.beginPrice.price)}（${s.beginPrice.date}）` : '期初沒有持股'}
                  {' → '}
                  {s.endPrice ? `${formatAmount(s.endPrice.price)}（${s.endPrice.date}）` : '期末沒有持股'}
                </div>
              </div>
              <span className={`font-mono font-bold shrink-0 ${tone(s.profit!)}`}>{formatSigned(s.profit!)}</span>
            </li>
          ))}
        </ul>
      )}
    </Section>
  );
}
