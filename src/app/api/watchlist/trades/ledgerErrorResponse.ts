import { NextResponse } from 'next/server';
import { LedgerError } from '@/lib/portfolio/tradeLedger';
import { isLedgerTableMissing, LEDGER_NOT_READY } from '@/lib/services/TradeLedgerService';

export function ledgerErrorResponse(error: unknown, context: string) {
    if (error instanceof LedgerError) return NextResponse.json({ error: error.message }, { status: 409 });
    if (isLedgerTableMissing(error)) return NextResponse.json({ error: LEDGER_NOT_READY }, { status: 503 });
    console.error(`${context} error:`, error);
    return NextResponse.json({ error: '交易記錄處理失敗，請稍後再試' }, { status: 500 });
}
