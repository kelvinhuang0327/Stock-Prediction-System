import { test, expect } from '@playwright/test';

test.describe('Price alerts on the watchlist page', () => {
    test('shows when an alert was last checked and why it was not sent', async ({ page }) => {
        await page.route('**/api/alerts', route => route.fulfill({
            json: [{
                id: 1, symbol: '2330', type: 'above', target: 1000, value: 1000, isActive: true, enabled: true,
                lastCheckedAt: '2026-12-24T07:00:00.000Z',
                lastCheckNote: '條件達成，但通知沒有送出，下次檢查會再試',
                lastDeliveryError: '尚未設定任何通知管道',
            }],
        }));

        await page.goto('/watchlist');

        await expect(page.getByText('價格高於 1000')).toBeVisible({ timeout: 30000 });
        await expect(page.getByText(/上次檢查：2026\/12\/24/)).toBeVisible();
        await expect(page.getByText('上次送出失敗：尚未設定任何通知管道')).toBeVisible();
    });
});
