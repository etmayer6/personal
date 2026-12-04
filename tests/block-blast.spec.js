const { test, expect } = require('@playwright/test');

test('Block Blast rewards and celebrates a perfect clear', async ({ page }) => {
    const consoleErrors = [];
    page.on('pageerror', error => consoleErrors.push(error.message));
    page.on('console', message => {
        if (message.type() === 'error') consoleErrors.push(message.text());
    });

    await page.setViewportSize({ width: 1280, height: 960 });
    await page.goto('/block-blast/');
    await page.waitForFunction(() => typeof window.__blockblast_debug_line_clear === 'function');
    await page.evaluate(() => window.__blockblast_debug_line_clear());
    await page.keyboard.press('Digit1');

    const canvas = page.locator('#blockblast-canvas');
    const box = await canvas.boundingBox();
    await page.mouse.click(
        box.x + box.width * (130 + 7 * 87.5 + 43.75) / 960,
        box.y + box.height * (68 + 43.75) / 1060,
    );

    await expect(page.getByRole('status').first()).toContainText('Perfect clear! +500 bonus');
    const state = await page.evaluate(() => window.render_game_to_text());
    expect(state).toMatch(/score=6\d\d/);
    expect(state).toContain('perfectClears=1');
    expect(state).toMatch(/perfectFlash=0\.[1-9]/);
    await expect(page.locator('#block-blast-root').getByText('Perfect', { exact: true }).locator('..')).toHaveText(/Perfect\s*1/);
    await page.screenshot({ path: 'test-results/block-blast-perfect-clear.png', fullPage: true });
    expect(consoleErrors).toEqual([]);

    await page.getByRole('button', { name: 'New Game' }).click();
    const restarted = await page.evaluate(() => window.render_game_to_text());
    expect(restarted).toContain('score=0');
    expect(restarted).toContain('perfectClears=0');
});
