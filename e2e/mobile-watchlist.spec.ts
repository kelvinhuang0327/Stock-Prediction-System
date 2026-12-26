import { test, expect } from '@playwright/test';

const PHONE = { width: 390, height: 844 };

test.describe('On a 390px phone', () => {
    test.use({ viewport: PHONE });
    test.setTimeout(90000); // The dev server compiles pages on first use.

    test('the menu opens every page, and closes with Escape and after navigation', async ({ page }) => {
        await page.goto('/');
        const header = page.getByRole('banner');
        const menu = header.getByRole('navigation', { name: '主選單' });
        const open = header.getByRole('button', { name: '開啟選單' });
        // The button does nothing until the page is hydrated.
        await expect(async () => {
            if (!await menu.isVisible()) await open.click({ timeout: 1000 });
            await expect(menu).toBeVisible({ timeout: 1000 });
        }).toPass({ timeout: 60000 });
        await expect(menu.getByRole('link')).toHaveCount(15);
        const [menuBox, headerBox] = [(await menu.boundingBox())!, (await header.boundingBox())!];
        expect([menuBox.x, menuBox.width]).toEqual([headerBox.x, headerBox.width]);
        // Opaque, so the page does not show through the links.
        expect(await menu.evaluate(element => getComputedStyle(element).backgroundColor)).toMatch(/^rgb\(/);

        await page.keyboard.press('Escape');
        await expect(menu).toBeHidden();
        await expect(open).toBeFocused();

        await page.keyboard.press('Enter');
        await menu.getByRole('link', { name: '每週回顧' }).click();
        await expect(page).toHaveURL(/\/report\/weekly$/, { timeout: 60000 });
        await expect(menu).toBeHidden();
        await expect(page.getByRole('heading', { name: '每週回顧', level: 1 })).toBeVisible();
    });

    test('the decision context fits the screen without sideways scrolling', async ({ page }) => {
        // Answered here, so the test writes no snapshots or trades. The values give the longest texts.
        await page.route('**/api/watchlist', route => route.fulfill({
            json: {
                data: [{
                    id: 1, stockId: '2330', name: '台積電', industry: '半導體', entryPrice: 1105.149, quantity: 1500, note: null, tags: null,
                    currentPrice: 1000, changePercent: 0, dailyChange: 0, weeklyChange: 0, volume: 1000, volumeChange: 0,
                    addedAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z', hasQuoteData: true, lastQuoteDate: '2026-03-20',
                    ledger: { tradeCount: 1, realizedProfit: 0, cashDividends: 0 },
                    signalContext: {
                        asOf: '2026-03-20', missedDays: 3, compareDate: '2026-03-13',
                        signal: { direction: '偏多', bucket: 'Watch', days: 12, since: '2026-03-05', before: { date: '2026-03-04', direction: null } },
                        risk: { current: '低', previous: '中', change: '下降', movedBetween: false },
                        score: { current: 71, previous: 52, change: 19 },
                    },
                }],
                last_updated: '2026-03-20', coverage: { total: 1, withQuotes: 1 },
                ledger: { tradeCount: 1, realizedProfit: 0, cashDividends: 0, error: null },
            },
        }));
        // The live price would replace the one above.
        await page.route('**/api/strategy/analyze', route => route.fulfill({ status: 503, json: {} }));
        await page.goto('/watchlist');

        const toggle = page.getByRole('button', { name: '台積電 決策情境' });
        await toggle.click({ timeout: 60000 });
        const card = page.getByRole('region', { name: '台積電 決策情境' });
        await expect(card.getByTestId('decision-headline'))
            .toHaveText('快照只到 2026-03-20：訊號偏多至少連續 12 個交易日，風險下降（中 → 低），現價比成本低 9.51%。');

        const fits = async () => {
            const box = (await card.boundingBox())!;
            expect(box.x).toBeGreaterThanOrEqual(0);
            expect(box.x + box.width).toBeLessThanOrEqual(PHONE.width);
            expect(await card.evaluate(element => element.scrollWidth - element.clientWidth)).toBeLessThanOrEqual(0);
        };
        await fits();
        expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);

        // The table itself still scrolls; the open card stays in place.
        const scrolled = await card.evaluate(element => {
            const scroller = element.closest('table')!.parentElement!;
            scroller.scrollLeft = 200;
            return scroller.scrollLeft;
        });
        expect(scrolled).toBe(200);
        await fits();

        await toggle.click();
        await expect(card).toBeHidden();
    });
});
