const { test, expect } = require('@playwright/test');

test('Groggy Climbs lets climbers shake out on a rest pocket', async ({ page }, testInfo) => {
    const pageErrors = [];
    const consoleErrors = [];
    page.on('pageerror', error => pageErrors.push(error.message));
    page.on('console', message => {
        if (message.type() === 'error') consoleErrors.push(message.text());
    });

    await page.goto('/groggy-climbs/?test=1');
    await page.keyboard.press('w');
    await page.keyboard.down('s');
    await page.evaluate(() => window.__groggyTestLand('rest'));
    const resting = await page.evaluate(() => JSON.parse(window.render_game_to_text()));
    expect(resting.resting).toBe(true);
    expect(resting.lastHold).toBe('Rest pocket');
    expect(resting.holds.some(hold => hold.kind === 'rest')).toBe(true);
    const chalkBefore = resting.chalk;

    await page.evaluate(() => window.advanceTime(500));
    const recovering = await page.evaluate(() => JSON.parse(window.render_game_to_text()));
    expect(recovering.resting).toBe(true);
    expect(recovering.restProgress).toBeGreaterThan(0.5);
    expect(recovering.chalk).toBeGreaterThan(chalkBefore + 10);
    await page.locator('.climb-machine').screenshot({ path: testInfo.outputPath('groggy-rest-pocket.png') });

    await page.keyboard.up('s');
    await page.evaluate(() => window.advanceTime(17));
    const released = await page.evaluate(() => JSON.parse(window.render_game_to_text()));
    expect(released.resting).toBe(false);
    expect(released.player.vy).toBeGreaterThan(0);
    await expect(page.locator('#climb-status')).toContainText('Shook out');
    expect(pageErrors).toEqual([]);
    expect(consoleErrors).toEqual([]);
});
