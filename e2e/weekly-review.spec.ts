import fs from 'fs';
import { test, expect } from '@playwright/test';

// In the test seed, and not used by the other specs.
const STOCK_ID = '1802';
const TRADES_URL = `/api/watchlist/trades?stockId=${STOCK_ID}`;

test.describe('Weekly review', () => {
    test.setTimeout(90000); // The dev server compiles the page and the API on first use.
    let started = false;

    test.beforeEach(async ({ request }) => {
        // Never touch a database where this stock already has real trades.
        const existing = await (await request.get(TRADES_URL)).json();
        expect(existing.trades, `${STOCK_ID} must have no trades: run e2e on a test database`).toEqual([]);
        started = true;
        for (const trade of [
            { type: 'BUY', tradeDate: '2025-06-02', shares: 1000, price: 30 },
            { type: 'CASH_DIVIDEND', tradeDate: '2025-12-31', amount: 500 },
        ]) {
            expect((await request.post('/api/watchlist/trades', { data: { stockId: STOCK_ID, ...trade } })).ok()).toBeTruthy();
        }
    });

    test.afterEach(async ({ request }) => {
        if (!started) return;
        const { trades } = await (await request.get(TRADES_URL)).json();
        for (const trade of [...trades].reverse()) await request.delete(`/api/watchlist/trades/${trade.id}`);
    });

    test('on a 390px phone: choose a week, read the conclusion, export it', async ({ page }) => {
        await page.setViewportSize({ width: 390, height: 844 });
        await page.goto('/report/weekly');
        const headline = page.getByTestId('weekly-headline');
        await expect(headline).toBeVisible({ timeout: 60000 });

        await page.getByLabel('跳到日期').fill('2026-01-01');
        await expect(page.getByText('2025-12-29 ～ 2026-01-04')).toBeVisible();
        // Closes 35.1 -> 34.75: 34,750 + 500 - 35,100 = 150.
        // (34,550 + 500) / 35,100 x 34,750 / 34,550 = +0.44%; TAIEX 28,556.02 -> 29,349.81 = +2.78%.
        const conclusion = '這週賺 150 元（+0.44%），輸大盤 2.34 個百分點。';
        await expect(headline).toHaveText(conclusion, { timeout: 30000 });
        await expect(page.getByText('2025-12-31 現金股利')).toBeVisible();

        await page.getByRole('button', { name: '上一週' }).click();
        await expect(page.getByText('2025-12-22 ～ 2025-12-28')).toBeVisible();
        await page.getByRole('button', { name: '下一週' }).click();
        await expect(headline).toHaveText(conclusion, { timeout: 30000 });

        const overflow = await page.evaluate(() => [document.documentElement, document.body, document.querySelector('main')!]
            .map(element => element.scrollWidth - element.clientWidth));
        expect(Math.max(...overflow)).toBeLessThanOrEqual(0);

        const downloading = page.waitForEvent('download');
        await page.getByRole('link', { name: '匯出 Markdown' }).click();
        const download = await downloading;
        expect(download.suggestedFilename()).toBe('weekly-review-2025-12-29.md');
        expect(fs.readFileSync(await download.path(), 'utf8')).toContain(conclusion);
    });

    test('opens from the navigation bar', async ({ page }) => {
        await page.goto('/');
        await page.getByRole('banner').getByRole('link', { name: '每週回顧' }).click();
        await expect(page).toHaveURL(/\/report\/weekly$/, { timeout: 60000 });
        await expect(page.getByRole('heading', { name: '每週回顧', level: 1 })).toBeVisible();
    });
});
