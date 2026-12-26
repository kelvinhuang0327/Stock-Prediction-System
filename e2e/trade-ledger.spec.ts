import { test, expect } from '@playwright/test';

// In the test seed and not on the default watchlist.
const STOCK_ID = '1326';
const TRADES_URL = `/api/watchlist/trades?stockId=${STOCK_ID}`;

test.describe('Trade ledger on the watchlist page', () => {
    let addedToWatchlist = false;
    let started = false;

    test.beforeEach(async ({ request }) => {
        // Never touch a database where this stock already has real trades.
        const existing = await (await request.get(TRADES_URL)).json();
        expect(existing.trades, `${STOCK_ID} must have no trades: run e2e on a test database`).toEqual([]);
        started = true;
        const watchlist = await (await request.get('/api/watchlist')).json();
        if (!watchlist.data.some((item: { stockId: string }) => item.stockId === STOCK_ID)) {
            expect((await request.post('/api/watchlist', { data: { stockId: STOCK_ID } })).ok()).toBeTruthy();
            addedToWatchlist = true;
        }
    });

    test.afterEach(async ({ request }) => {
        if (!started) return;
        const { trades } = await (await request.get(TRADES_URL)).json();
        // Newest first, so a sell never outlives its buy.
        for (const trade of [...trades].reverse()) await request.delete(`/api/watchlist/trades/${trade.id}`);
        if (addedToWatchlist) await request.delete(`/api/watchlist/${STOCK_ID}`);
    });

    test('two buys and one sell give the right average cost and realized profit', async ({ page }) => {
        await page.goto('/watchlist');
        const row = page.getByRole('row').filter({ has: page.getByRole('link', { name: STOCK_ID, exact: true }) });
        await row.getByTitle('交易記錄').click({ timeout: 30000 });
        const dialog = page.getByRole('dialog');
        await expect(dialog.getByText(/還沒有交易/)).toBeVisible({ timeout: 30000 });

        const add = async (type: string, date: string, shares: string, price: string) => {
            // Not exact: the label's text also contains the option names.
            await dialog.getByLabel('類型').selectOption(type);
            await dialog.getByLabel('日期', { exact: true }).fill(date);
            await dialog.getByLabel('股數', { exact: true }).fill(shares);
            await dialog.getByLabel('單價', { exact: true }).fill(price);
            await dialog.getByRole('button', { name: '新增', exact: true }).click();
            await expect(dialog.getByRole('cell', { name: date, exact: true })).toBeVisible({ timeout: 30000 });
        };
        const figure = (label: string) => dialog.locator('dl > div').filter({ hasText: label }).locator('dd');

        await add('BUY', '2026-01-05', '1000', '100'); // fee 142
        await add('BUY', '2026-02-05', '1000', '110'); // fee 156
        await add('SELL', '2026-03-05', '500', '120'); // fee 85, tax 180

        // (100,142 + 110,156) / 2,000 = 105.149; 60,000 - 85 - 180 - 500 x 105.149 = 7,160.5
        await expect(figure('持有股數')).toHaveText('1,500');
        await expect(figure('平均成本')).toHaveText('105.149');
        await expect(figure('已實現損益')).toHaveText('+7,160.5');

        await dialog.getByRole('button', { name: '關閉' }).click();
        await expect(row).toContainText('1,500');
        await expect(row).toContainText('105.1');
        await expect(page.getByText('已實現損益', { exact: true }).locator('..')).toContainText('+7,160.5');
    });
});
