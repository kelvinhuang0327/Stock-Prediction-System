import { test, expect } from '@playwright/test';

// The app always starts in its dark theme; the device setting must not change its colours.
for (const colorScheme of ['light', 'dark'] as const) {
    test(`theme colours apply on a device set to ${colorScheme}`, async ({ page }) => {
        test.setTimeout(90000); // The dev server compiles the page on first use.
        await page.emulateMedia({ colorScheme });
        await page.goto('/calendar');
        await expect(page.locator('html')).toHaveClass(/dark/);

        // Each class has to give the colour of its theme variable, not an inherited or empty one.
        const styles = await page.evaluate(() => {
            const read = (property: 'color' | 'backgroundColor', className: string, inline: string) => {
                const probe = document.createElement('div');
                probe.className = className;
                probe.style.setProperty(property === 'color' ? 'color' : 'background-color', inline);
                document.body.append(probe);
                const value = getComputedStyle(probe)[property];
                probe.remove();
                return value;
            };
            return ([
                ['backgroundColor', 'bg-card', '--card'],
                ['backgroundColor', 'bg-primary', '--primary'],
                ['color', 'text-primary', '--primary'],
                ['color', 'text-muted-foreground', '--muted-foreground'],
            ] as const).map(([property, className, variable]) => ({
                className: className as string,
                actual: read(property, className, ''),
                expected: read(property, '', `hsl(var(${variable}))`),
            })).concat({
                // A light device used to drop every dark: style and leave pale cards under white text.
                className: 'bg-white dark:bg-black',
                actual: read('backgroundColor', 'bg-white dark:bg-black', ''),
                expected: 'rgb(0, 0, 0)',
            });
        });
        for (const { className, actual, expected } of styles) expect(actual, className).toBe(expected);
    });
}
