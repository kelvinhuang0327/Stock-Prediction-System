"use client";

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Download, Pencil, Trash2, X } from 'lucide-react';
import {
    calculateLedger,
    defaultFeeAndTax,
    LedgerError,
    parseTrade,
    toTaipeiDate,
    TRADE_TYPE_LABEL,
    TRADE_TYPES,
    type LedgerTrade,
    type TradeType,
} from '@/lib/portfolio/tradeLedger';
import type { PortfolioItem } from '@/types/watchlist';

interface Props {
    stock: PortfolioItem;
    /** Latest price shown in the table, used for unrealized profit. */
    price: number;
    onClose: () => void;
    /** Called after every saved change so the page can reload holdings. */
    onChanged: () => void;
}

/** Inputs are kept as typed text. fee / tax null means "use the suggested value". */
interface TradeForm {
    id: number | null;
    type: TradeType;
    tradeDate: string;
    shares: string;
    price: string;
    amount: string;
    fee: string | null;
    tax: string | null;
    note: string;
}

const emptyForm = (tradeDate = toTaipeiDate(new Date())): TradeForm => ({
    id: null, type: 'BUY', tradeDate, shares: '', price: '', amount: '', fee: null, tax: null, note: '',
});

const text = (value: number | null | undefined) => (value == null ? '' : String(value));
const numberOrNull = (value: string) => (value.trim() === '' ? null : Number(value));
const format = (value: number | null, digits = 2) =>
    value == null ? '-' : value.toLocaleString('en-US', { maximumFractionDigits: digits });
const signed = (value: number | null) => (value == null ? '-' : `${value > 0 ? '+' : ''}${format(value)}`);
const profitColor = (value: number | null) => (!value ? '' : value > 0 ? 'text-red-600' : 'text-green-600');

async function request(url: string, init?: RequestInit) {
    const response = await fetch(url, init);
    const body = await response.json().catch(() => null);
    if (!response.ok) throw new Error(body?.error ?? '連線失敗，請稍後再試');
    return body;
}

export function TradeLedgerDialog({ stock, price, onClose, onChanged }: Props) {
    const [trades, setTrades] = useState<LedgerTrade[] | null>(null);
    const [form, setForm] = useState<TradeForm>(emptyForm);
    const [error, setError] = useState<string | null>(null);
    const [saving, setSaving] = useState(false);

    const load = useCallback(async () => {
        const body = await request(`/api/watchlist/trades?stockId=${encodeURIComponent(stock.symbol)}`);
        return body.trades as LedgerTrade[];
    }, [stock.symbol]);

    useEffect(() => {
        let cancelled = false;
        load().then(
            loaded => { if (!cancelled) setTrades(loaded); },
            (e: Error) => { if (!cancelled) setError(e.message); },
        );
        return () => { cancelled = true; };
    }, [load]);

    const { ledger, ledgerError } = useMemo(() => {
        try {
            return { ledger: calculateLedger(trades ?? [], price), ledgerError: null };
        } catch (e) {
            if (!(e instanceof LedgerError)) throw e;
            return { ledger: null, ledgerError: e.message };
        }
    }, [trades, price]);

    const isCash = form.type === 'CASH_DIVIDEND';
    const hasPrice = form.type === 'OPENING' || form.type === 'BUY' || form.type === 'SELL';
    const hasFee = form.type === 'BUY' || form.type === 'SELL' || isCash;
    const hasTax = form.type === 'SELL' || isCash;
    const suggested = defaultFeeAndTax({
        type: form.type,
        stockId: stock.symbol,
        tradeDate: form.tradeDate,
        shares: Number(form.shares),
        price: numberOrNull(form.price),
    });
    const fee = form.fee ?? String(suggested.fee);
    const tax = form.tax ?? String(suggested.tax);
    const canSuggest = form.type === 'BUY' || form.type === 'SELL';

    const set = (patch: Partial<TradeForm>) => {
        setError(null);
        setForm(current => ({ ...current, ...patch }));
    };

    /** Run one request, then reload the list and the page. Returns whether it was saved. */
    const save = async (url: string, init: RequestInit) => {
        setSaving(true);
        setError(null);
        try {
            await request(url, init);
            onChanged();
            setTrades(await load());
            return true;
        } catch (e) {
            setError((e as Error).message);
            return false;
        } finally {
            setSaving(false);
        }
    };

    const handleSubmit = async (event: React.FormEvent) => {
        event.preventDefault();
        const parsed = parseTrade({
            type: form.type,
            tradeDate: form.tradeDate,
            shares: isCash ? null : numberOrNull(form.shares),
            price: hasPrice ? numberOrNull(form.price) : null,
            amount: isCash ? numberOrNull(form.amount) : null,
            fee: hasFee ? numberOrNull(fee) : null,
            tax: hasTax ? numberOrNull(tax) : null,
            note: form.note,
        }, toTaipeiDate(new Date()));
        if ('error' in parsed) {
            setError(parsed.error);
            return;
        }
        const saved = await save(form.id === null ? '/api/watchlist/trades' : `/api/watchlist/trades/${form.id}`, {
            method: form.id === null ? 'POST' : 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ stockId: stock.symbol, ...parsed.trade }),
        });
        if (saved) setForm(emptyForm(form.tradeDate));
    };

    const handleEdit = (trade: LedgerTrade) => {
        setError(null);
        setForm({
            id: trade.id,
            type: trade.type as TradeType,
            tradeDate: trade.tradeDate,
            shares: trade.shares ? String(trade.shares) : '',
            price: text(trade.price),
            amount: text(trade.amount),
            fee: String(trade.fee),
            tax: String(trade.tax),
            note: trade.note ?? '',
        });
    };

    const handleDelete = async (trade: LedgerTrade) => {
        if (!confirm(`刪除 ${trade.tradeDate} 的${TRADE_TYPE_LABEL[trade.type as TradeType] ?? '交易'}？刪除後無法復原。`)) return;
        const deleted = await save(`/api/watchlist/trades/${trade.id}`, { method: 'DELETE' });
        if (deleted && form.id === trade.id) setForm(emptyForm());
    };

    return (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50" onClick={onClose}>
            <div
                role="dialog"
                aria-modal="true"
                aria-label={`${stock.name} 交易記錄`}
                className="bg-card rounded-xl shadow-xl border max-w-4xl w-full mx-4 max-h-[90vh] flex flex-col"
                onClick={(e) => e.stopPropagation()}
            >
                <div className="p-4 border-b flex items-center justify-between gap-3">
                    <h3 className="text-lg font-bold">
                        {stock.name} <span className="font-mono text-sm text-muted-foreground">{stock.symbol}</span> 交易記錄
                    </h3>
                    <div className="flex items-center gap-2">
                        {!!trades?.length && (
                            <a
                                href={`/api/watchlist/trades/export?stockId=${encodeURIComponent(stock.symbol)}`}
                                download
                                className="flex items-center gap-1 text-sm border rounded-md px-3 py-1 hover:bg-accent transition-colors"
                            >
                                <Download className="w-4 h-4" /> 匯出 CSV
                            </a>
                        )}
                        <button onClick={onClose} aria-label="關閉" className="p-1 hover:bg-accent rounded-full transition-colors">
                            <X className="w-5 h-5" />
                        </button>
                    </div>
                </div>

                <div className="p-4 space-y-4 overflow-y-auto">
                    {ledger && (
                        <dl className="grid grid-cols-2 md:grid-cols-5 gap-3 text-sm">
                            <Figure label="持有股數" value={format(ledger.shares)} />
                            <Figure label="平均成本" value={format(ledger.avgCost, 4)} />
                            <Figure label="未實現損益" value={signed(ledger.unrealizedProfit)} color={profitColor(ledger.unrealizedProfit)} />
                            <Figure label="已實現損益" value={signed(ledger.realizedProfit)} color={profitColor(ledger.realizedProfit)} />
                            <Figure label="現金股利" value={format(ledger.cashDividends)} />
                        </dl>
                    )}
                    {ledgerError && <p role="alert" className="text-sm text-destructive">交易加總有誤：{ledgerError}</p>}

                    {trades?.length === 0 && (
                        <p className="text-sm text-muted-foreground">
                            還沒有交易。已經持有這檔股票時，先新增一筆「期初持股」。
                            {(stock.quantity || stock.avgCost)
                                ? ` 原本填的資料不完整（均價 ${stock.avgCost ?? '未填'}、股數 ${stock.quantity ?? '未填'}），無法自動轉入；新增交易後會改用交易計算的結果。`
                                : ''}
                        </p>
                    )}
                    {!!trades?.length && (
                        <div className="overflow-x-auto border rounded-lg">
                            <table className="w-full text-sm">
                                <thead className="bg-muted/30 text-muted-foreground">
                                    <tr>
                                        {['日期', '類型', '股數', '單價／金額', '手續費', '交易稅', '已實現損益', '交易後均價', '備註', ''].map((title, i) => (
                                            <th key={i} className={`p-2 font-medium whitespace-nowrap ${i >= 2 && i <= 7 ? 'text-right' : 'text-left'}`}>{title}</th>
                                        ))}
                                    </tr>
                                </thead>
                                <tbody>
                                    {trades.map((trade, index) => {
                                        const step = ledger?.steps[index];
                                        const label = TRADE_TYPE_LABEL[trade.type as TradeType] ?? trade.type;
                                        return (
                                            <tr key={trade.id} className={`border-t ${form.id === trade.id ? 'bg-primary/5' : ''}`}>
                                                <td className="p-2 font-mono whitespace-nowrap">{trade.tradeDate}</td>
                                                <td className="p-2 whitespace-nowrap">{label}</td>
                                                <td className="p-2 text-right font-mono">{trade.shares ? format(trade.shares) : '-'}</td>
                                                <td className="p-2 text-right font-mono">{format(trade.price ?? trade.amount, 4)}</td>
                                                <td className="p-2 text-right font-mono">{format(trade.fee)}</td>
                                                <td className="p-2 text-right font-mono">{format(trade.tax)}</td>
                                                <td className={`p-2 text-right font-mono ${profitColor(step?.realizedProfit ?? null)}`}>{signed(step?.realizedProfit ?? null)}</td>
                                                <td className="p-2 text-right font-mono">{format(step?.avgCostAfter ?? null, 4)}</td>
                                                <td className="p-2 max-w-[160px] truncate" title={trade.note ?? ''}>{trade.note}</td>
                                                <td className="p-2 whitespace-nowrap text-right">
                                                    <button type="button" disabled={saving} onClick={() => handleEdit(trade)} aria-label={`修改 ${trade.tradeDate} ${label}`} className="p-1 hover:bg-accent rounded disabled:opacity-50">
                                                        <Pencil className="w-4 h-4" />
                                                    </button>
                                                    <button type="button" disabled={saving} onClick={() => handleDelete(trade)} aria-label={`刪除 ${trade.tradeDate} ${label}`} className="p-1 hover:bg-destructive/10 hover:text-destructive rounded disabled:opacity-50">
                                                        <Trash2 className="w-4 h-4" />
                                                    </button>
                                                </td>
                                            </tr>
                                        );
                                    })}
                                </tbody>
                            </table>
                        </div>
                    )}
                    {trades === null && !error && <p className="text-sm text-muted-foreground">載入中...</p>}

                    <form onSubmit={handleSubmit} noValidate className="border rounded-lg p-4 space-y-3">
                        <h4 className="font-bold text-sm">{form.id === null ? '新增交易' : '修改交易'}</h4>
                        <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                            <Field label="類型">
                                <select value={form.type} onChange={e => set({ type: e.target.value as TradeType, fee: null, tax: null })} className={INPUT}>
                                    {TRADE_TYPES.map(type => <option key={type} value={type}>{TRADE_TYPE_LABEL[type]}</option>)}
                                </select>
                            </Field>
                            <Field label="日期">
                                <input type="date" max={toTaipeiDate(new Date())} value={form.tradeDate} onChange={e => set({ tradeDate: e.target.value })} className={INPUT} />
                            </Field>
                            {!isCash && (
                                <Field label="股數">
                                    <input type="number" min="1" step="1" value={form.shares} onChange={e => set({ shares: e.target.value })} className={INPUT} />
                                </Field>
                            )}
                            {hasPrice && (
                                <Field label={form.type === 'OPENING' ? '均價' : '單價'}>
                                    <input type="number" min="0" step="any" value={form.price} onChange={e => set({ price: e.target.value })} className={INPUT} />
                                </Field>
                            )}
                            {isCash && (
                                <Field label="股利金額">
                                    <input type="number" min="0" step="any" value={form.amount} onChange={e => set({ amount: e.target.value })} className={INPUT} />
                                </Field>
                            )}
                            {hasFee && (
                                <Field label="手續費">
                                    <input type="number" min="0" step="any" value={fee} onChange={e => set({ fee: e.target.value })} className={INPUT} />
                                </Field>
                            )}
                            {hasTax && (
                                <Field label={isCash ? '稅／補充保費' : '交易稅'}>
                                    <input type="number" min="0" step="any" value={tax} onChange={e => set({ tax: e.target.value })} className={INPUT} />
                                </Field>
                            )}
                            <Field label="備註">
                                <input type="text" maxLength={500} value={form.note} onChange={e => set({ note: e.target.value })} className={INPUT} />
                            </Field>
                        </div>
                        {canSuggest && (
                            <p className="text-xs text-muted-foreground">
                                手續費和稅依公定費率帶出，未含券商折扣，可以直接改。
                                {(form.fee !== null || form.tax !== null) && (
                                    <button type="button" onClick={() => set({ fee: null, tax: null })} className="ml-2 underline">重新帶出</button>
                                )}
                            </p>
                        )}
                        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
                        <div className="flex items-center gap-2">
                            <button type="submit" disabled={saving || trades === null} className="bg-primary text-primary-foreground px-4 py-2 rounded-md hover:bg-primary/90 transition-colors disabled:opacity-50">
                                {form.id === null ? '新增' : '儲存修改'}
                            </button>
                            {form.id !== null && (
                                <button type="button" onClick={() => { setError(null); setForm(emptyForm()); }} className="border px-4 py-2 rounded-md hover:bg-accent transition-colors">
                                    取消修改
                                </button>
                            )}
                        </div>
                    </form>
                </div>
            </div>
        </div>
    );
}

const INPUT = 'w-full p-2 border rounded-md bg-background text-sm';

function Field({ label, children }: { label: string; children: React.ReactNode }) {
    return (
        <label className="block text-sm">
            <span className="block mb-1 text-muted-foreground">{label}</span>
            {children}
        </label>
    );
}

function Figure({ label, value, color = '' }: { label: string; value: string; color?: string }) {
    return (
        <div className="bg-muted/30 rounded-lg p-3">
            <dt className="text-xs text-muted-foreground">{label}</dt>
            <dd className={`font-mono font-bold ${color}`}>{value}</dd>
        </div>
    );
}
