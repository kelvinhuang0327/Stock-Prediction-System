'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { Trash2, Bell, Briefcase, ChevronDown } from 'lucide-react';
import { DecisionContextCard } from '@/components/watchlist/DecisionContextCard';
import { WatchlistRowViewModel, SortConfig, ScreeningResult } from '@/types/watchlist';

interface Props {
    rows: WatchlistRowViewModel[];
    totalCount: number;
    searchQuery: string;
    sortConfig: SortConfig;
    onSearchChange: (q: string) => void;
    onSort: (key: string) => void;
    onEditHoldings: (symbol: string) => void;
    onSetAlert: (symbol: string) => void;
    onRemove: (symbol: string) => void;
}

export function WatchlistTable({
    rows, totalCount, searchQuery, sortConfig,
    onSearchChange, onSort, onEditHoldings, onSetAlert, onRemove,
}: Props) {
    const sortIndicator = (key: string) =>
        sortConfig.key === key ? (sortConfig.dir === 'asc' ? ' ↑' : ' ↓') : '';

    return (
        <div className="bg-card rounded-xl shadow-sm border overflow-hidden">
            {/* Search header */}
            <div className="p-4 border-b bg-muted/30 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <h3 className="font-bold text-lg">自選股列表 ({totalCount})</h3>
                <div className="relative">
                    <input
                        type="search"
                        placeholder="搜尋代號或名稱..."
                        value={searchQuery}
                        onChange={(e) => onSearchChange(e.target.value)}
                        className="flex h-8 w-full sm:w-[200px] rounded-md border border-input bg-transparent px-3 py-1 text-sm shadow-sm pl-3 placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
                    />
                </div>
            </div>

            {/* A size container, so an open card can be as wide as the visible part of the table. */}
            <div className="overflow-x-auto [container-type:inline-size]">
                <table className="w-full text-sm">
                    <thead className="bg-muted/10">
                        <tr>
                            <SortableTh onClick={() => onSort('symbol')}>代號{sortIndicator('symbol')}</SortableTh>
                            <Th>股名</Th>
                            <SortableTh align="right" onClick={() => onSort('price')}>成交價{sortIndicator('price')}</SortableTh>
                            <SortableTh align="right" onClick={() => onSort('changePercent')}>漲跌幅{sortIndicator('changePercent')}</SortableTh>
                            <SortableTh align="right" className="hidden lg:table-cell" onClick={() => onSort('volume')}>成交量{sortIndicator('volume')}</SortableTh>
                            <Th align="right" className="hidden lg:table-cell">週漲跌</Th>
                            <Th align="right" className="hidden lg:table-cell">量變化</Th>
                            <SortableTh align="center" className="bg-red-50/50 dark:bg-red-950/30" onClick={() => onSort('score')}>策略評分{sortIndicator('score')}</SortableTh>
                            <SortableTh align="center" className="bg-purple-50/50 dark:bg-purple-950/30 hidden md:table-cell" onClick={() => onSort('alphaScore')}>Alpha{sortIndicator('alphaScore')}</SortableTh>
                            <Th className="bg-red-50/50 dark:bg-red-950/30">策略訊號</Th>
                            <Th className="hidden md:table-cell">分析摘要</Th>
                            <Th className="hidden lg:table-cell">基本面</Th>
                            <Th className="hidden lg:table-cell">持倉脈絡</Th>
                            <Th align="right" className="hidden lg:table-cell">持有成本</Th>
                            <Th align="right" className="bg-primary/5">庫存股數</Th>
                            <Th align="right" className="bg-primary/5">損益試算</Th>
                            <Th align="right" className="bg-primary/5">報酬率</Th>
                            <Th align="right">操作</Th>
                        </tr>
                    </thead>
                    <tbody>
                        {rows.map(row => (
                            <WatchlistRow
                                key={row.symbol}
                                row={row}
                                onEditHoldings={() => onEditHoldings(row.symbol)}
                                onSetAlert={() => onSetAlert(row.symbol)}
                                onRemove={() => onRemove(row.symbol)}
                            />
                        ))}
                    </tbody>
                </table>
                {totalCount === 0 && (
                    <div className="p-8 text-center text-muted-foreground">
                        您的自選股列表是空的，點擊上方「加入股票」按鈕開始追蹤股票
                    </div>
                )}
            </div>
        </div>
    );
}

/** All columns, including the ones hidden on small screens. */
const COLUMN_COUNT = 18;

// ─── Row ────────────────────────────────────────────────────────

function WatchlistRow({ row, onEditHoldings, onSetAlert, onRemove }: {
    row: WatchlistRowViewModel;
    onEditHoldings: () => void;
    onSetAlert: () => void;
    onRemove: () => void;
}) {
    const isPositive = row.change >= 0;
    const colorClass = isPositive ? 'text-red-600' : 'text-green-600';
    const plColorClass = row.profitLoss >= 0 ? 'text-red-600' : 'text-green-600';
    const analysis = row.analysis;
    const [isOpen, setIsOpen] = useState(false);
    const contextId = `decision-context-${row.symbol}`;

    return (
        <>
        <tr className="border-b border-border last:border-0 hover:bg-muted/20 transition-colors">
            <td className="p-4 font-medium font-mono">
              <Link href={`/stocks/${row.symbol}`} className="text-primary hover:underline">{row.symbol}</Link>
              <button
                  type="button"
                  aria-expanded={isOpen}
                  aria-controls={contextId}
                  aria-label={`${row.name} 決策情境`}
                  onClick={() => setIsOpen(open => !open)}
                  className="mt-1 flex items-center gap-0.5 whitespace-nowrap rounded py-1 font-sans text-xs text-muted-foreground hover:text-foreground"
              >
                  決策情境
                  <ChevronDown aria-hidden className={`h-3 w-3 transition-transform ${isOpen ? 'rotate-180' : ''}`} />
              </button>
            </td>
            <td className="p-4 font-medium">{row.name}</td>
            <td className={`p-4 text-right font-bold font-mono ${colorClass}`}>{row.price}</td>
            <td className={`p-4 text-right font-medium ${colorClass}`}>
                {row.changePercent > 0 ? '+' : ''}{row.changePercent.toFixed(2)}%
            </td>
            {/* Volume */}
            <td className="p-4 text-right font-mono text-xs text-muted-foreground hidden lg:table-cell">
                {row.volume ? row.volume.toLocaleString() : '-'}
            </td>
            {/* Weekly change (DB) */}
            <td className="p-4 text-right font-mono text-xs hidden lg:table-cell">
                {row.weeklyChange !== null ? (
                    <span className={row.weeklyChange > 0 ? 'text-red-500' : row.weeklyChange < 0 ? 'text-green-500' : 'text-muted-foreground'}>
                        {row.weeklyChange > 0 ? '+' : ''}{row.weeklyChange.toFixed(2)}%
                    </span>
                ) : (
                    <span className="text-muted-foreground/40" title="尚未同步行情資料">—</span>
                )}
            </td>
            {/* Volume change (DB) */}
            <td className="p-4 text-right font-mono text-xs hidden lg:table-cell">
                {row.volumeChange !== null ? (
                    <span className={row.volumeChange > 50 ? 'text-amber-500 font-medium' : 'text-muted-foreground'}>
                        {row.volumeChange > 0 ? '+' : ''}{row.volumeChange.toFixed(0)}%
                    </span>
                ) : (
                    <span className="text-muted-foreground/40" title="尚未同步行情資料">—</span>
                )}
            </td>
            {/* Score */}
            <td className="p-4 text-center bg-red-50/20 dark:bg-red-950/15">
                <ScoreCell analysis={analysis} />
            </td>
            {/* Alpha Score */}
            <td className="p-4 text-center bg-purple-50/20 dark:bg-purple-950/15 hidden md:table-cell">
                <AlphaScoreCell alphaScore={row.alphaScore} bucket={row.recommendationBucket} />
            </td>
            {/* Signal */}
            <td className="p-4 bg-red-50/20 dark:bg-red-950/15">
                <SignalCell analysis={analysis} />
            </td>
            {/* Reason */}
            <td className="p-4 hidden md:table-cell">
                {analysis ? (
                    <div className="space-y-0.5">
                        {analysis.recommendation && (
                            <span className={`text-[10px] font-bold px-1.5 py-0.5 rounded inline-block ${
                                analysis.recommendation === '偏多' ? 'bg-red-100 text-red-700 dark:bg-red-950/40 dark:text-red-400' :
                                analysis.recommendation === '偏空' ? 'bg-green-100 text-green-700 dark:bg-green-950/40 dark:text-green-400' :
                                analysis.recommendation === '資料不足' ? 'bg-gray-100 text-gray-500 dark:bg-gray-800 dark:text-gray-400' :
                                'bg-amber-50 text-amber-700 dark:bg-amber-950/40 dark:text-amber-400'
                            }`}>
                                {analysis.recommendation}
                            </span>
                        )}
                        <div className="text-[10px] text-muted-foreground max-w-[160px] truncate" title={analysis.summary || analysis.reason}>
                            {analysis.summary || analysis.reason || '—'}
                        </div>
                    </div>
                ) : (
                    <span className="text-xs text-muted-foreground">—</span>
                )}
            </td>
            {/* Fundamental cue */}
            <td className="p-4 hidden lg:table-cell">
                <FundamentalCell analysis={analysis} />
            </td>
            {/* Portfolio context */}
            <td className="p-4 hidden lg:table-cell">
                {row.portfolioImpact ? (
                    <div className="space-y-1 max-w-[260px]">
                        <div className="flex flex-wrap gap-1">
                            <span className="text-[10px] px-1.5 py-0.5 rounded bg-primary/10 text-primary">
                                {row.portfolioImpact.topicContext.topics[0]?.stage ?? 'unknown'}
                            </span>
                            <span className="text-[10px] px-1.5 py-0.5 rounded bg-muted/40 text-muted-foreground">
                                {row.portfolioImpact.topicContext.topics[0]?.role ?? 'unclear'}
                            </span>
                            <span className="text-[10px] px-1.5 py-0.5 rounded bg-muted/40 text-muted-foreground">
                                {row.portfolioImpact.regimeContext.regime}
                            </span>
                        </div>
                        <p className="text-[10px] text-muted-foreground line-clamp-2" title={row.portfolioImpact.narrative}>
                            {row.portfolioImpact.narrative}
                        </p>
                    </div>
                ) : (
                    <span className="text-xs text-muted-foreground">資料不足</span>
                )}
            </td>
            {/* Portfolio columns */}
            <td className="p-4 text-right font-mono hidden lg:table-cell">
                {row.avgCost?.toFixed(1) || '-'}
            </td>
            <td className="p-4 text-right font-mono bg-primary/5">
                {row.quantity?.toLocaleString() || '-'}
            </td>
            <td className={`p-4 text-right font-mono font-bold bg-primary/5 ${row.hasHoldings ? plColorClass : ''}`}>
                {row.hasHoldings ? (row.profitLoss > 0 ? '+' : '') + row.profitLoss.toLocaleString() : '-'}
            </td>
            <td className={`p-4 text-right font-mono font-bold bg-primary/5 ${row.hasHoldings ? plColorClass : ''}`}>
                {row.hasHoldings ? (row.profitLossPercent > 0 ? '+' : '') + row.profitLossPercent.toFixed(2) + '%' : '-'}
            </td>
            {/* Actions */}
            <td className="p-4 text-right">
                <div className="flex items-center justify-end gap-2">
                    <button
                        onClick={onEditHoldings}
                        className={`p-2 rounded-full transition-colors ${row.hasHoldings ? 'text-primary hover:bg-primary/10' : 'text-muted-foreground hover:bg-accent hover:text-foreground'}`}
                        title="交易記錄"
                    >
                        <Briefcase className="w-4 h-4" />
                    </button>
                    <button
                        onClick={onSetAlert}
                        className="p-2 hover:bg-accent rounded-full text-muted-foreground hover:text-foreground transition-colors"
                        title="設定警示"
                    >
                        <Bell className="w-4 h-4" />
                    </button>
                    <button
                        onClick={onRemove}
                        className="p-2 hover:bg-destructive/10 hover:text-destructive rounded-full text-muted-foreground transition-colors"
                        title="移除"
                    >
                        <Trash2 className="w-4 h-4" />
                    </button>
                </div>
            </td>
        </tr>
        {isOpen && (
            <tr id={contextId} className="border-b border-border last:border-0 bg-muted/20">
                <td colSpan={COLUMN_COUNT} className="p-0">
                    <div className="sticky left-0 w-[100cqw]">
                        <DecisionContextCard row={row} bucketLabel={BUCKET_LABEL} />
                    </div>
                </td>
            </tr>
        )}
        </>
    );
}

// ─── Sub-cells ──────────────────────────────────────────────────

function ScoreCell({ analysis }: { analysis: ScreeningResult | null }) {
    if (!analysis) {
        return (
            <div className="flex justify-center">
                <div className="w-5 h-5 border-2 border-red-200 border-t-red-500 animate-spin rounded-full" />
            </div>
        );
    }
    const score = analysis.calculatedScore || 0;
    const hasLimitedData = analysis.technicalScore === 0;
    return (
        <div className="flex flex-col items-center">
            <span className={`text-lg font-black ${hasLimitedData ? 'text-muted-foreground' : score >= 80 ? 'text-red-600' : 'text-amber-600'}`}>
                {score}
            </span>
            <div className="flex gap-0.5 mt-1">
                {[1, 2, 3, 4, 5].map(i => (
                    <div
                        key={i}
                        className={`w-1.5 h-1.5 rounded-full ${i <= (score / 20) ? 'bg-red-500' : 'bg-gray-200'}`}
                    />
                ))}
            </div>
            {hasLimitedData && <span className="text-[8px] text-amber-500 mt-0.5">資料不足</span>}
        </div>
    );
}

function SignalCell({ analysis }: { analysis: ScreeningResult | null }) {
    if (!analysis) {
        return <span className="text-xs text-muted-foreground animate-pulse">分析中...</span>;
    }
    const score = analysis.calculatedScore || 0;
    return (
        <div className="flex flex-col gap-1">
            <span className={`text-xs font-bold px-2 py-0.5 rounded-full inline-block w-fit ${
                score >= 90 ? 'bg-red-600 text-white' :
                score >= 70 ? 'bg-amber-100 text-amber-700' :
                'bg-gray-100 text-gray-600'
            }`}>
                {score >= 90 ? '極限進攻' : score >= 70 ? '可以追蹤' : '暫緩觀察'}
            </span>
            <span className="text-[10px] text-muted-foreground truncate max-w-[120px]">
                {analysis.riskLevel === 'High' ? '⚠️ 高波動警告' : '✅ 波動穩定'}
            </span>
        </div>
    );
}

function FundamentalCell({ analysis }: { analysis: ScreeningResult | null }) {
    if (!analysis) {
        return <span className="text-xs text-muted-foreground">基本面：分析資料不足</span>;
    }
    if (analysis.revenueYoY == null) {
        return <span className="text-xs text-amber-600">基本面：營收資料不足</span>;
    }

    const revenueSign = analysis.revenueYoY > 0 ? '+' : '';
    const epsText = analysis.eps == null ? '資料不足' : analysis.eps.toFixed(2);
    return (
        <span className="text-xs text-muted-foreground">
            基本面：營收 YoY {revenueSign}{analysis.revenueYoY.toFixed(1)}% / EPS {epsText}
        </span>
    );
}

const BUCKET_STYLE: Record<string, string> = {
    'Strong Candidate': 'bg-red-600 text-white',
    'Watch': 'bg-amber-100 text-amber-700 dark:bg-amber-900/40 dark:text-amber-300',
    'Neutral': 'bg-gray-100 text-gray-600 dark:bg-gray-800 dark:text-gray-400',
    'Avoid': 'bg-green-100 text-green-700 dark:bg-green-900/40 dark:text-green-400',
    'Insufficient Data': 'bg-gray-50 text-gray-400 dark:bg-gray-900 dark:text-gray-500',
};
const BUCKET_LABEL: Record<string, string> = {
    'Strong Candidate': '強勢候選',
    'Watch': '值得觀察',
    'Neutral': '中性',
    'Avoid': '暫避',
    'Insufficient Data': '資料不足',
};

function AlphaScoreCell({ alphaScore, bucket }: { alphaScore?: number; bucket?: string }) {
    if (alphaScore == null) {
        return (
            <div className="flex justify-center">
                <div className="w-4 h-4 border-2 border-purple-200 border-t-purple-500 animate-spin rounded-full" />
            </div>
        );
    }
    const style = bucket ? BUCKET_STYLE[bucket] || 'bg-gray-100 text-gray-500' : 'bg-gray-100 text-gray-500';
    const label = bucket ? BUCKET_LABEL[bucket] || bucket : '—';
    return (
        <div className="flex flex-col items-center gap-0.5">
            <span className={`text-sm font-bold ${alphaScore >= 75 ? 'text-purple-600' : alphaScore >= 55 ? 'text-amber-600' : 'text-muted-foreground'}`}>
                {alphaScore}
            </span>
            <span className={`text-[9px] font-medium px-1.5 py-0.5 rounded ${style}`}>
                {label}
            </span>
        </div>
    );
}

// ─── Table primitives ───────────────────────────────────────────

function Th({ children, align = 'left', className = '' }: { children?: React.ReactNode; align?: string; className?: string }) {
    return (
        <th className={`text-${align} p-4 font-medium text-muted-foreground ${className}`}>
            {children}
        </th>
    );
}

function SortableTh({ children, align = 'left', className = '', onClick }: { children?: React.ReactNode; align?: string; className?: string; onClick: () => void }) {
    return (
        <th
            className={`text-${align} p-4 font-medium text-muted-foreground cursor-pointer hover:text-foreground ${className}`}
            onClick={onClick}
        >
            {children}
        </th>
    );
}
