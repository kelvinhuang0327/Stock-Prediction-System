import type { Prisma, StockTrade } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import {
    calculateLedger,
    derivedHoldings,
    LedgerError,
    parseTrade,
    sumMoney,
    toTaipeiDate,
    type TradeFields,
} from '@/lib/portfolio/tradeLedger';

type Tx = Prisma.TransactionClient;

export const LEDGER_NOT_READY = '資料庫尚未升級，交易記錄無法使用。請先備份資料庫，再依 README「升級既有資料庫」執行升級。';

/** True when the StockTrade table does not exist yet (code updated, database not). */
export function isLedgerTableMissing(error: unknown): boolean {
    return (error as { code?: string } | null)?.code === 'P2021';
}

/**
 * Turn holdings entered before the ledger existed into one OPENING trade each.
 * Only stocks without any trade qualify, so a second run adds nothing. Watchlist is not
 * touched: replaying the opening trade gives the same shares and average cost.
 * The trade is dated on the row's last edit, the latest day those numbers were known to hold.
 */
async function convertOpenings(tx: Tx, stockId?: string): Promise<void> {
    const rows = await tx.watchlist.findMany({
        where: { stockId, quantity: { gt: 0 }, entryPrice: { gt: 0 }, stock: { trades: { none: {} } } },
        select: { stockId: true, quantity: true, entryPrice: true, updatedAt: true },
    });
    if (rows.length === 0) return;
    const today = toTaipeiDate(new Date());
    await tx.stockTrade.createMany({
        data: rows.map(row => {
            const lastEdit = toTaipeiDate(row.updatedAt);
            return {
                stockId: row.stockId,
                type: 'OPENING',
                tradeDate: lastEdit < today ? lastEdit : today,
                shares: row.quantity!,
                price: row.entryPrice,
                note: '由原有均價和股數轉入',
            };
        }),
    });
}

/** Replay the stock's trades and store the result in its watchlist row, if it has one. */
async function syncWatchlist(tx: Tx, stockId: string) {
    const holdings = derivedHoldings(calculateLedger(await tx.stockTrade.findMany({ where: { stockId } })));
    await tx.watchlist.updateMany({ where: { stockId }, data: holdings });
    return holdings;
}

/**
 * Run a watchlist write, then make the row and the ledger agree in the same transaction:
 * a stock with trades takes its holdings from them, otherwise new holdings become an opening trade.
 */
export async function writeWatchlistRow<T extends object>(
    stockId: string,
    write: (tx: Tx, hasTrades: boolean) => Promise<T>,
): Promise<T> {
    return prisma.$transaction(async tx => {
        const hasTrades = (await tx.stockTrade.count({ where: { stockId } })) > 0;
        const row = await write(tx, hasTrades);
        if (hasTrades) return { ...row, ...await syncWatchlist(tx, stockId) };
        await convertOpenings(tx, stockId);
        return row;
    });
}

/** Add, change or delete a trade. Rolls back with LedgerError when the remaining trades do not add up. */
async function changeTrades<T>(stockId: string, change: (tx: Tx) => Promise<T>): Promise<T> {
    return prisma.$transaction(async tx => {
        await convertOpenings(tx, stockId);
        const result = await change(tx);
        await syncWatchlist(tx, stockId);
        return result;
    });
}

export function createTrade(stockId: string, trade: TradeFields): Promise<StockTrade> {
    return changeTrades(stockId, tx => tx.stockTrade.create({ data: { stockId, ...trade } }));
}

export function updateTrade(existing: Pick<StockTrade, 'id' | 'stockId'>, trade: TradeFields): Promise<StockTrade> {
    return changeTrades(existing.stockId, tx => tx.stockTrade.update({ where: { id: existing.id }, data: trade }));
}

export function deleteTrade(existing: Pick<StockTrade, 'id' | 'stockId'>): Promise<StockTrade> {
    return changeTrades(existing.stockId, tx => tx.stockTrade.delete({ where: { id: existing.id } }));
}

/** Trades grouped by stock, after converting holdings that are not in the ledger yet. */
export async function loadTrades(stockId?: string): Promise<Map<string, StockTrade[]>> {
    const pending = await prisma.watchlist.count({
        where: { stockId, quantity: { gt: 0 }, entryPrice: { gt: 0 }, stock: { trades: { none: {} } } },
    });
    if (pending > 0) await prisma.$transaction(tx => convertOpenings(tx, stockId));

    const byStock = new Map<string, StockTrade[]>();
    const trades = await prisma.stockTrade.findMany({
        where: { stockId },
        orderBy: [{ stockId: 'asc' }, { tradeDate: 'asc' }, { id: 'asc' }],
    });
    for (const trade of trades) {
        const list = byStock.get(trade.stockId);
        if (list) list.push(trade);
        else byStock.set(trade.stockId, [trade]);
    }
    return byStock;
}

export interface StockLedgerSummary {
    tradeCount: number;
    realizedProfit: number;
    cashDividends: number;
}

export interface PortfolioLedger {
    byStock: Map<string, StockLedgerSummary>;
    /** Includes stocks that left the watchlist. */
    totals: StockLedgerSummary;
    error: string | null;
}

/** Realized profit and dividends for the watchlist page. Reports a problem instead of throwing. */
export async function loadPortfolioLedger(): Promise<PortfolioLedger> {
    const byStock = new Map<string, StockLedgerSummary>();
    const errors: string[] = [];
    try {
        for (const [stockId, trades] of await loadTrades()) {
            try {
                const { realizedProfit, cashDividends } = calculateLedger(trades);
                byStock.set(stockId, { tradeCount: trades.length, realizedProfit, cashDividends });
            } catch (error) {
                if (!(error instanceof LedgerError)) throw error;
                errors.push(`${stockId}：${error.message}`);
            }
        }
    } catch (error) {
        if (!isLedgerTableMissing(error)) console.error('Trade ledger read error:', error);
        errors.push(isLedgerTableMissing(error) ? LEDGER_NOT_READY : '交易記錄讀取失敗');
    }
    const all = [...byStock.values()];
    return {
        byStock,
        totals: {
            tradeCount: all.reduce((sum, s) => sum + s.tradeCount, 0),
            realizedProfit: sumMoney(all.map(s => s.realizedProfit)),
            cashDividends: sumMoney(all.map(s => s.cashDividends)),
        },
        error: errors.length > 0 ? errors.join('；') : null,
    };
}

/**
 * Restore step, run after the watchlist rows are written. A backup with trades replaces the ledger;
 * one from before the ledger keeps the current trades, because it cannot bring them back.
 */
export async function restoreTrades(tx: Tx, trades: unknown): Promise<{ restored: number; skipped: number; kept: number }> {
    const outcome = { restored: 0, skipped: 0, kept: 0 };
    if (Array.isArray(trades)) {
        const today = toTaipeiDate(new Date());
        const known = new Set((await tx.stock.findMany({ select: { id: true } })).map(s => s.id));
        const data: Prisma.StockTradeCreateManyInput[] = [];
        const inEntryOrder = [...trades].sort((a, b) => (Number(a?.id) || 0) - (Number(b?.id) || 0));
        for (const raw of inEntryOrder) {
            if (!known.has(raw?.stockId)) {
                outcome.skipped++;
                continue;
            }
            const parsed = parseTrade(raw, today);
            if ('error' in parsed) throw new LedgerError(`備份中 ${raw.stockId} 的交易有誤：${parsed.error}`);
            data.push({ stockId: raw.stockId, ...parsed.trade });
        }
        await tx.stockTrade.deleteMany();
        await tx.stockTrade.createMany({ data });
        outcome.restored = data.length;
    } else {
        outcome.kept = await tx.stockTrade.count();
    }

    for (const { stockId } of await tx.stockTrade.groupBy({ by: ['stockId'] })) await syncWatchlist(tx, stockId);
    await convertOpenings(tx);
    return outcome;
}
