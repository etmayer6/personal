const { test, expect } = require('@playwright/test');
const fs = require('node:fs');
const path = require('node:path');

test('meal plans reflect selected ingredients, pantry additions, and survive reload', async ({ page }) => {
    await page.goto('/meal-planner/');
    await expect(page.locator('#receipt-file')).toHaveCount(0);
    await page.getByRole('checkbox', { name: 'chicken breast', exact: true }).uncheck();
    await page.locator('#planner-notes').fill('oil, salt, pepper');
    await page.locator('#analyze-receipt').click();
    const wraps = page.locator('.recipe-card').filter({ hasText: 'Creamy lime chicken wraps' });
    await expect(wraps).toContainText('Need: chicken breast');
    await expect(wraps).toContainText('Need: garlic');
    await expect(page.locator('#result-stats')).toContainText('Receipt lines12');
    await expect(page.locator('#ingredient-count')).toHaveText('11 available');
    await page.locator('#planner-notes').fill('oil, salt, pepper, garlic');
    await page.locator('#analyze-receipt').click();
    await expect(wraps).not.toContainText('Need: garlic');
    await expect(wraps).toContainText('Need: chicken breast');
    await page.reload();
    await expect(page.getByRole('checkbox', { name: 'chicken breast', exact: true })).not.toBeChecked();
    await expect(page.locator('#planner-notes')).toHaveValue('oil, salt, pepper, garlic');
    await expect(wraps).toContainText('Need: chicken breast');
    await page.locator('#plan-style').selectOption('vegetarian');
    await page.locator('#analyze-receipt').click();
    await expect(page.locator('#recipe-list')).not.toContainText('chicken');
    await expect(page.locator('#recipe-list')).not.toContainText('salmon');
});

test('meal planner combines shopping gaps and keeps each saved plan at desktop and mobile widths', async ({ browser }, testInfo) => {
    for (const viewport of [{ name: 'desktop', width: 1280, height: 900 }, { name: 'mobile', width: 390, height: 844 }]) {
        const context = await browser.newContext({ viewport });
        const page = await context.newPage();
        await page.goto('/meal-planner/');
        await page.locator('#planner-notes').fill('');
        await page.locator('#analyze-receipt').click();
        const bowls = page.locator('.recipe-card').filter({ hasText: 'Chicken fajita rice bowls' });
        const wraps = page.locator('.recipe-card').filter({ hasText: 'Creamy lime chicken wraps' });
        await bowls.locator('.recipe-plan-button').click();
        await wraps.locator('.recipe-plan-button').click();
        await expect(page.locator('#meal-plan-count')).toHaveText('2 of 3 selected');
        await expect(page.locator('.shopping-list li')).toHaveText(['cilantro', 'oil', 'salt', 'pepper', 'garlic']);
        await expect(bowls.locator('.recipe-plan-button')).toHaveAttribute('aria-pressed', 'true');
        await expect(bowls.locator('.recipe-plan-button')).toHaveAttribute('aria-label', 'Remove Chicken fajita rice bowls from plan');
        await page.reload();
        await expect(page.locator('#meal-plan-count')).toHaveText('2 of 3 selected');
        await page.locator('.saved-entry').filter({ hasText: 'Neighborhood Grocer' }).click();
        await expect(page.locator('#meal-plan-count')).toHaveText('0 of 3 selected');
        await page.locator('.saved-entry').filter({ hasText: 'Fresh Market' }).first().click();
        await expect(page.locator('#meal-plan-count')).toHaveText('2 of 3 selected');
        await expect(page.locator('.shopping-list li')).toHaveCount(5);
        expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(viewport.width + 1);
        await page.locator('.meal-plan').screenshot({ path: testInfo.outputPath(`meal-plan-${viewport.name}.png`) });
        await context.close();
    }
});

test('Garage Bay updates the car, build sheet, and saved configuration', async ({ page }) => {
    await page.goto('/garage/');
    await expect(page.locator('.finding-card')).toHaveCount(4);
    await page.getByRole('button', { name: 'Signal orange' }).click();
    await expect(page.locator('#paint-label')).toHaveText('Signal orange');
    await expect(page.locator('#build-code')).toContainText('SIGNAL');
    await page.getByRole('button', { name: 'Track mesh' }).click();
    await expect(page.locator('#deck-code')).toHaveText('20 TRACK');
    await page.getByLabel('Lower stance').check();
    await expect(page.locator('#spec-grid')).toContainText('132 mm');
    await page.getByRole('button', { name: 'Side' }).click();
    await expect(page.locator('#viewport-label')).toHaveText('Profile / side');
    await page.getByRole('button', { name: /Save build/ }).click();
    await expect(page.locator('#save-state')).toHaveText('Saved in this browser');
    await expect(page.locator('body')).toHaveAttribute('data-demo-state', 'ready');
});

test('Skywatch labels fictional fallback and recovers to a validated live snapshot', async ({ page }) => {
    let live = false;
    await page.route('**/flight-radar/live.json*', route => route.fulfill({
        status: live ? 200 : 503,
        contentType: 'application/json',
        body: JSON.stringify(live ? {
            provider: 'ADSB.lol',
            updatedAt: new Date().toISOString(),
            ac: [{ hex: 'abc123', flight: 'TEST123', lat: 42.03, lon: -93.63, alt_baro: 18000, gs: 312, track: 82 }]
        } : { error: 'unavailable' })
    }));
    await page.goto('/flight-radar/');
    await expect(page.locator('#feed-status')).toContainText('showing fictional aircraft');
    await expect(page.locator('#feed-age')).toContainText('No live snapshot');
    await expect(page.locator('#map-title')).toHaveText('Fictional practice aircraft over Iowa');
    await expect(page.locator('#refresh-button')).toBeEnabled();
    live = true;
    await page.locator('#refresh-button').click();
    await expect(page.locator('#feed-status')).toHaveText('Live snapshot');
    await expect(page.locator('#feed-age')).toContainText('Received');
    await expect(page.locator('#selected-status')).toContainText('TEST123');
    live = false;
    await page.locator('#refresh-button').click();
    await expect(page.locator('#feed-status')).toContainText('last received');
    await expect(page.locator('#feed-age')).toContainText('stale fallback');
    await expect(page.locator('#selected-status')).toContainText('TEST123');
});

test('Skywatch marks an old snapshot before using practice aircraft', async ({ page }) => {
    let fresh = false;
    await page.route('**/flight-radar/live.json*', route => route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
            provider: 'ADSB.lol',
            updatedAt: new Date(Date.now() - (fresh ? 0 : 60 * 60 * 1000)).toISOString(),
            ac: [{ hex: 'old123', flight: 'OLD123', lat: 42.03, lon: -93.63, alt_baro: 18000, gs: 312, track: 82 }]
        })
    }));
    await page.goto('/flight-radar/');
    await expect(page.locator('#feed-status')).toContainText('Snapshot is stale');
    await expect(page.locator('#feed-age')).toContainText('stale fallback');
    await expect(page.locator('#map-title')).toHaveText('Fictional practice aircraft over Iowa');
    fresh = true;
    await page.locator('#refresh-button').click();
    await expect(page.locator('#feed-status')).toHaveText('Live snapshot');
    await expect(page.locator('#feed-age')).toContainText('Received');
    await expect(page.locator('#map-title')).toHaveText('Aircraft snapshot over Iowa');
});

test('Skywatch plots aircraft from the refreshed ADS-B snapshot', async ({ page }) => {
    const snapshot = JSON.parse(fs.readFileSync(path.join(__dirname, '../flight-radar/live.json'), 'utf8'));
    await page.route('**/flight-radar/live.json*', route => route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ ...snapshot, updatedAt: new Date().toISOString() })
    }));
    await page.goto('/flight-radar/');
    await expect(page.locator('#feed-status')).toHaveText('Live snapshot');
    expect(await page.locator('.aircraft-marker').count()).toBeGreaterThan(0);
    await expect(page.locator('#map-title')).toHaveText('Aircraft snapshot over Iowa');
});

test('Games hub remembers favorites, last played game, and best score', async ({ page }) => {
    await page.goto('/games/');
    const flightCard = page.locator('[data-game-slug="flight-sim"]');
    await expect(flightCard.locator('.site-game-card-status')).toHaveText('New to the arcade');
    await flightCard.locator('.site-game-favorite').click();
    await expect(flightCard.locator('.site-game-favorite')).toHaveAttribute('aria-pressed', 'true');

    await page.goto('/tower-defense/');
    await page.evaluate(() => window.EthanSiteState.recordGameSnapshot('tower-defense', { score: 1234 }));
    await page.goto('/games/');

    await expect(page.locator('#games-activity')).toContainText('Continue Signal Grove Defense');
    await expect(page.locator('[data-game-slug="tower-defense"] .site-game-card-status')).toContainText('Played');
    await expect(page.locator('[data-game-slug="tower-defense"] .site-game-card-status')).toContainText('Best 1,234');
    await expect(flightCard.locator('.site-game-favorite')).toHaveAttribute('aria-pressed', 'true');
});

test('project filters stay inside the interactive workbench', async ({ page }) => {
    await page.goto('/projects/');
    await expect(page.locator('.feature-card')).toHaveCount(3);
    await page.getByRole('button', { name: 'Explore', exact: true }).click();
    await expect(page.locator('[data-project-filter-status]')).toHaveText('3 explore projects ready.');
    await expect(page.locator('.feature-card')).toHaveCount(3);
    await expect(page.locator('.archive-grid:not(.archive-grid-reference) .archive-card:visible')).toHaveCount(3);
    await expect(page.locator('.archive-grid-reference .archive-card')).toHaveCount(7);
    await page.getByRole('button', { name: 'Everything', exact: true }).click();
        await expect(page.locator('[data-project-filter-status]')).toHaveText('All 17 interactive doors are open.');
});

test('project filter survives a surprise detour at desktop and mobile widths', async ({ browser }) => {
    for (const viewport of [{ name: 'desktop', width: 1440, height: 900 }, { name: 'mobile', width: 390, height: 844 }]) {
        const context = await browser.newContext({ viewport, reducedMotion: 'reduce' });
        await context.addInitScript(() => {
            Math.random = () => 0;
        });
        const page = await context.newPage();

        await page.goto('/projects/');
        await page.getByRole('button', { name: 'Play', exact: true }).click();
        await expect(page).toHaveURL(/\/projects\/\?kind=play$/);
        await page.getByRole('button', { name: /Surprise me/ }).click();
        await expect(page).not.toHaveURL(/\/projects\//);

        await page.goBack();
        await expect(page).toHaveURL(/\/projects\/\?kind=play$/);
        await expect(page.locator('[data-project-filter-status]')).toHaveText('10 play projects ready.');
        await expect(page.locator('.archive-grid:not(.archive-grid-reference) .archive-card:visible')).toHaveCount(10);
        await expect(page.locator('html')).toHaveJSProperty('scrollWidth', viewport.width);
        await context.close();
    }
});

test('Travel Map leads into the full photo journal at desktop and mobile widths', async ({ browser }) => {
    for (const viewport of [{ width: 1440, height: 900 }, { width: 390, height: 844 }]) {
        const context = await browser.newContext({ viewport, reducedMotion: 'reduce' });
        const page = await context.newPage();

        await page.goto('/travel/');
        const journalLink = page.getByRole('link', { name: /Open the full photo journal/ });
        await expect(journalLink).toBeVisible();
        await expect(journalLink).toHaveAttribute('href', '../photos/');
        await journalLink.click();
        await expect(page).toHaveURL(/\/photos\/$/);
        await expect(page.getByRole('button', { name: 'Curated journal' })).toHaveAttribute('aria-pressed', 'true');
        await expect(page.locator('.photo-card').first()).toBeVisible();
        expect(await page.locator('html').evaluate(element => element.scrollWidth)).toBeLessThanOrEqual(viewport.width + 1);
        await context.close();
    }
});

test('shared project pages keep Projects marked as the current section', async ({ page }) => {
    for (const route of ['/flight-radar/', '/plant-to-ape/']) {
        await page.goto(route);
        await expect(page.locator('nav a[aria-current="page"]')).toHaveText('Projects');
    }
});

test('Signal Grove Defense supports placement, waves, upgrades, pause, and reset', async ({ page }) => {
    await page.goto('/tower-defense/');
    await expect(page.locator('#tower-defense-root')).toBeVisible();
    await expect(page.locator('#tower-overlay')).toHaveAttribute('data-visible', 'false');
    expect(JSON.parse(await page.evaluate(() => window.render_game_to_text())).mode).toBe('playing');

    const canvas = page.locator('#tower-defense-canvas');
    const bounds = await canvas.boundingBox();
    const clickGridCell = async (col, row) => {
        const x = 48 + col * 54 + 27;
        const y = 57 + row * 54 + 27;
        await page.mouse.click(bounds.x + bounds.width * x / 960, bounds.y + bounds.height * y / 600);
    };

    await clickGridCell(1, 3);
    const placed = await page.evaluate(() => JSON.parse(window.render_game_to_text()));
    expect(placed.mode).toBe('playing');
    expect(placed.towers).toHaveLength(1);
    expect(placed.towers[0].type).toBe('pulse');
    expect(placed.credits).toBe(165);

    await page.locator('#tower-wave-btn').click();
    await page.evaluate(() => window.advanceTime(2400));
    const waveLive = await page.evaluate(() => JSON.parse(window.render_game_to_text()));
    expect(waveLive.wave).toBe(1);
    expect(waveLive.waveState).toBe('active');
    expect(waveLive.enemies.length + waveLive.queuedSignals).toBeGreaterThan(0);

    await page.locator('#tower-upgrade-btn').click();
    const upgraded = await page.evaluate(() => JSON.parse(window.render_game_to_text()));
    expect(upgraded.towers[0].level).toBe(2);
    expect(upgraded.towers[0].damage).toBeGreaterThan(placed.towers[0].damage);

    await page.locator('#tower-pause-btn').click();
    const paused = await page.evaluate(() => JSON.parse(window.render_game_to_text()));
    expect(paused.paused).toBe(true);
    await page.evaluate(() => window.advanceTime(1800));
    const stillPaused = await page.evaluate(() => JSON.parse(window.render_game_to_text()));
    expect(stillPaused.enemies).toEqual(paused.enemies);

    await page.locator('#tower-reset-btn').click();
    const reset = await page.evaluate(() => JSON.parse(window.render_game_to_text()));
    expect(reset.mode).toBe('playing');
    expect(reset.wave).toBe(0);
    expect(reset.towers).toHaveLength(0);
    expect(reset.credits).toBe(220);
});

test('Signal Grove rewards an untouched core with a rising clean-wave chain', async ({ page }) => {
    const browserErrors = [];
    page.on('console', message => {
        if (message.type() === 'error') browserErrors.push(message.text());
    });
    page.on('pageerror', error => browserErrors.push(error.message));
    await page.goto('/tower-defense/');
    const canvas = page.locator('#tower-defense-canvas');
    const bounds = await canvas.boundingBox();
    const clickGridCell = async (col, row) => {
        const x = 48 + col * 54 + 27;
        const y = 57 + row * 54 + 27;
        await page.mouse.click(bounds.x + bounds.width * x / 960, bounds.y + bounds.height * y / 600);
    };

    await expect(page.locator('#tower-clean-streak-value')).toHaveText('×0');
    await clickGridCell(1, 3);
    await clickGridCell(1, 2);
    await clickGridCell(2, 3);
    await page.locator('#tower-wave-btn').click();
    await page.evaluate(() => window.advanceTime(90000));

    const cleared = await page.evaluate(() => JSON.parse(window.render_game_to_text()));
    expect(cleared.waveState).toBe('ready');
    expect(cleared.cleanStreak).toBe(1);
    expect(cleared.credits).toBe(189);
    expect(cleared.score).toBe(1020);
    await expect(page.locator('#tower-clean-streak')).toHaveAttribute('data-streak', '1');
    await expect(page.locator('#tower-status')).toContainText('Clean chain ×1 adds 18 credits and 180 score');
    expect(browserErrors).toEqual([]);
});

test('Signal Grove keyboard placement previews the cell and reports blocked lanes', async ({ page }) => {
    const browserErrors = [];
    page.on('console', message => {
        if (message.type() === 'error') browserErrors.push(message.text());
    });
    page.on('pageerror', error => browserErrors.push(error.message));
    await page.goto('/tower-defense/');

    const canvas = page.locator('#tower-defense-canvas');
    await canvas.focus();
    await expect(page.locator('#tower-coordinate-readout')).toContainText('enter / place');
    await page.keyboard.press('Shift+ArrowLeft');
    const jumped = await page.evaluate(() => JSON.parse(window.render_game_to_text()));
    expect(jumped.placementPreview).toMatchObject({ col: 4, row: 4, action: 'place', valid: true, keyboard: true });
    await expect(page.locator('#tower-coordinate-readout')).toContainText('3-step / enter / place');
    await expect(page.locator('#tower-coordinate-readout')).toHaveAttribute('data-jump', 'true');

    const focused = await page.evaluate(() => JSON.parse(window.render_game_to_text()));
    expect(focused.placementPreview).toMatchObject({ col: 4, row: 4, action: 'place', valid: true, keyboard: true });

    await page.keyboard.press('ArrowRight');
    const aimed = await page.evaluate(() => JSON.parse(window.render_game_to_text()));
    expect(aimed.placementPreview).toMatchObject({ col: 5, row: 4, action: 'place', valid: true, keyboard: true });
    await expect(page.locator('#tower-coordinate-readout')).toContainText('06 : 05');
    await page.screenshot({ path: 'test-results/signal-grove-keyboard-placement.png', fullPage: true });

    await page.keyboard.press('Enter');
    const placed = await page.evaluate(() => JSON.parse(window.render_game_to_text()));
    expect(placed.towers).toHaveLength(1);
    expect(placed.towers[0]).toMatchObject({ col: 5, row: 4, type: 'pulse' });
    await expect(page.locator('#tower-coordinate-readout')).toContainText('enter / select');

    await page.keyboard.press('Shift+ArrowRight');
    const jumpedAcross = await page.evaluate(() => JSON.parse(window.render_game_to_text()));
    expect(jumpedAcross.placementPreview).toMatchObject({ col: 8, row: 4, action: 'place', valid: true, keyboard: true });
    await expect(page.locator('#tower-coordinate-readout')).toContainText('3-step / enter / place');

    await page.keyboard.press('ArrowLeft');
    await page.keyboard.press('ArrowLeft');
    await page.keyboard.press('ArrowLeft');
    await page.keyboard.press('ArrowLeft');
    await page.keyboard.press('ArrowLeft');
    const blocked = await page.evaluate(() => JSON.parse(window.render_game_to_text()));
    expect(blocked.placementPreview).toMatchObject({ col: 3, row: 4, action: 'blocked', reason: 'lane', valid: false });
    await expect(page.locator('#tower-coordinate-readout')).toContainText('lane / blocked');
    await page.keyboard.press('Enter');
    await expect(page.locator('#tower-status')).toContainText('lane is reserved');
    expect(browserErrors).toEqual([]);
});

test('Signal Grove campaign saves route unlocks and previews authored waves', async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem('signal-grove-campaign-v1', JSON.stringify({
        unlocked: 2,
        lastMission: 0,
        records: { creekbend: { clears: 1, bestScore: 900, bestLives: 10 } }
    })));
    await page.goto('/tower-defense/');
    await expect(page.locator('#tower-overlay')).toHaveAttribute('data-visible', 'false');

    const missionSelect = page.locator('#tower-mission-select');
    await expect(missionSelect).toHaveValue('0');
    await expect(missionSelect.locator('option').nth(2)).not.toBeDisabled();
    await expect(page.locator('#tower-campaign-progress')).toContainText('1 of 3 routes secured');
    await missionSelect.selectOption('2');
    await expect(page.locator('#tower-mission-briefing')).toContainText('Night Crossing');
    await expect(page.locator('#tower-wave-preview')).toContainText('Wave 1 preview');

    const selected = await page.evaluate(() => JSON.parse(window.render_game_to_text()));
    expect(selected.mission.name).toBe('Night Crossing');
    expect(selected.totalWaves).toBe(8);
    expect(selected.unlockedMission).toBe(2);
    await page.screenshot({ path: 'test-results/signal-grove-campaign.png', fullPage: true });

    const canvas = page.locator('#tower-defense-canvas');
    await canvas.scrollIntoViewIfNeeded();
    const bounds = await canvas.boundingBox();
    const clickGridCell = async (col, row) => {
        const x = 48 + col * 54 + 27;
        const y = 57 + row * 54 + 27;
        await page.mouse.click(bounds.x + bounds.width * x / 960, bounds.y + bounds.height * y / 600);
    };
    await clickGridCell(2, 2);
    const blockedLane = await page.evaluate(() => JSON.parse(window.render_game_to_text()));
    expect(blockedLane.towers).toHaveLength(0);
    expect(blockedLane.message).toContain('lane');
    await clickGridCell(1, 5);
    const placed = await page.evaluate(() => JSON.parse(window.render_game_to_text()));
    expect(placed.towers).toHaveLength(1);
    await page.locator('#tower-wave-btn').click();
    await page.evaluate(() => window.advanceTime(2400));
    const active = await page.evaluate(() => JSON.parse(window.render_game_to_text()));
    expect(active.wave).toBe(1);
    expect(active.totalWaves).toBe(8);
    expect(active.enemies.length + active.queuedSignals).toBeGreaterThan(0);
});

test('Switchback previews its split runner opening before the first wave', async ({ page }) => {
    const browserErrors = [];
    page.on('console', message => {
        if (message.type() === 'error') browserErrors.push(message.text());
    });
    page.on('pageerror', error => browserErrors.push(error.message));
    await page.addInitScript(() => localStorage.setItem('signal-grove-campaign-v1', JSON.stringify({
        unlocked: 1,
        lastMission: 0,
        records: { creekbend: { clears: 1, bestScore: 900, bestLives: 10 } }
    })));
    await page.goto('/tower-defense/');
    await page.locator('#tower-mission-select').selectOption('1');

    await expect(page.locator('#tower-wave-preview')).toContainText('3 Runners');
    await expect(page.locator('#tower-wave-sequence')).toBeVisible();
    await expect(page.locator('#tower-wave-sequence-steps')).toHaveText([
        'Fast front · 2 Runners',
        'Steady group · 4 Motes',
        'Fast tail · 1 Runner'
    ].join(''));
    await expect(page.locator('#tower-wave-sequence li[data-type="runner"]')).toHaveCount(2);
    await page.screenshot({ path: 'test-results/switchback-wave-preview.png', fullPage: true });

    await page.locator('#tower-wave-btn').click();
    await page.evaluate(() => window.advanceTime(2400));
    const active = await page.evaluate(() => JSON.parse(window.render_game_to_text()));
    expect(active.wave).toBe(1);
    expect(active.enemies.length + active.queuedSignals).toBeGreaterThan(0);
    expect(browserErrors).toEqual([]);
});

test('Word Sort authored deals all open with a legal move and campaign progress unlocks the next', async ({ page }) => {
    await page.goto('/word-sort/');
    await page.waitForFunction(() => typeof window.__wordsort_debug_set_level === 'function');
    await expect(page.locator('#wordsort-campaign')).toBeVisible();

    for (let level = 0; level < 8; level += 1) {
        const deal = await page.evaluate((index) => {
            window.__wordsort_debug_set_level(index);
            return JSON.parse(window.render_game_to_text());
        }, level);
        expect(deal.dealType).toBe('curated');
        expect(deal.mode).toBe('playing');
        expect(deal.totalCategories).toBeGreaterThan(0);
        expect(deal.actions.any).toBe(true);
    }

    await page.evaluate(() => window.__wordsort_debug_set_level(0));
    await page.evaluate(() => window.__wordsort_debug_complete_round());
    await expect(page.locator('#wordsort-campaign-status')).toContainText('Deal 01 cleared');
    await expect(page.locator('[data-word-level="1"]')).toBeEnabled();
    await expect(page.locator('[data-word-level="0"] [data-word-best]')).toContainText('1,000 pts');
    await page.screenshot({ path: 'test-results/word-sort-campaign.png', fullPage: true });
    const savedProgress = await page.evaluate(() => JSON.parse(localStorage.getItem('word-sort-story-progress-v1')));
    expect(savedProgress.unlocked).toBe(1);
    expect(savedProgress.cleared).toContain(0);

    await page.locator('[data-word-level="1"]').click();
    await expect.poll(async () => page.evaluate(() => JSON.parse(window.render_game_to_text()).levelNumber)).toBe(2);
});

test('Flight Sim flight model responds to power, flaps, and a stall', async ({ page }) => {
    await page.goto('/flight-sim/');
    await page.locator('#flight-overlay-start').click();

    const guidanceBaseline = await page.evaluate(() => JSON.parse(window.render_game_to_text()));
    expect(guidanceBaseline.coach.primary).toBeTruthy();

    await page.keyboard.down('ArrowDown');
    await page.evaluate(() => window.advanceTime(800));
    await page.keyboard.up('ArrowDown');
    const descending = await page.evaluate(() => JSON.parse(window.render_game_to_text()));
    expect(descending.plane.verticalVelocityFpm).toBeLessThan(guidanceBaseline.plane.verticalVelocityFpm - 100);

    await page.reload();
    await page.locator('#flight-overlay-start').click();
    const baseline = await page.evaluate(() => JSON.parse(window.render_game_to_text()));

    await page.keyboard.down('PageUp');
    await page.evaluate(() => window.advanceTime(1800));
    await page.keyboard.up('PageUp');
    const powered = await page.evaluate(() => JSON.parse(window.render_game_to_text()));

    expect(powered.plane.throttle).toBeGreaterThan(baseline.plane.throttle);
    expect(powered.plane.thrustNewtons).toBeGreaterThan(0);

    await page.keyboard.press('z');
    await page.evaluate(() => window.advanceTime(200));
    const flapped = await page.evaluate(() => JSON.parse(window.render_game_to_text()));
    expect(flapped.plane.flaps).toBe('10 deg');
    expect(flapped.plane.liftCoefficient).toBeGreaterThan(powered.plane.liftCoefficient);

    await page.keyboard.down('PageDown');
    await page.evaluate(() => window.advanceTime(3000));
    await page.keyboard.up('PageDown');
    await page.keyboard.down('ArrowUp');
    await page.evaluate(() => window.advanceTime(12000));
    await page.keyboard.up('ArrowUp');
    const stalled = await page.evaluate(() => JSON.parse(window.render_game_to_text()));
    expect(stalled.plane.stall).toBe(true);
    expect(stalled.plane.buffet).toBeGreaterThan(0);
    expect(stalled.plane.stallMarginDeg).toBeLessThan(0);
});

test('Flight Sim couples engine spool and maneuvering stall speed to the aircraft state', async ({ page }) => {
    await page.goto('/flight-sim/');
    await page.locator('#flight-overlay-start').click();

    const baseline = await page.evaluate(() => JSON.parse(window.render_game_to_text()));

    await page.keyboard.down('PageUp');
    await page.evaluate(() => window.advanceTime(1400));
    await page.keyboard.up('PageUp');
    const powered = await page.evaluate(() => JSON.parse(window.render_game_to_text()));

    expect(powered.plane.engineRpm).toBeGreaterThan(baseline.plane.engineRpm);
    expect(powered.plane.enginePowerFraction).toBeGreaterThan(baseline.plane.enginePowerFraction);
    expect(powered.plane.thrustNewtons).toBeGreaterThan(baseline.plane.thrustNewtons);
    expect(powered.plane.airDensityKgM3).toBeLessThan(1.225);
    expect(powered.plane.iasSpeedKts).toBeLessThan(powered.plane.trueAirspeedKts);

    await page.keyboard.down('PageDown');
    await page.evaluate(() => window.advanceTime(3200));
    await page.keyboard.up('PageDown');
    const powerOff = await page.evaluate(() => JSON.parse(window.render_game_to_text()));
    expect(powerOff.plane.engineRpm).toBeLessThan(powered.plane.engineRpm);
    expect(powerOff.plane.thrustNewtons).toBeLessThan(powered.plane.thrustNewtons);

    await page.reload();
    await page.locator('#flight-overlay-start').click();
    const straight = await page.evaluate(() => JSON.parse(window.render_game_to_text()));
    await page.keyboard.down('ArrowRight');
    await page.evaluate(() => window.advanceTime(1000));
    await page.keyboard.up('ArrowRight');
    const banked = await page.evaluate(() => JSON.parse(window.render_game_to_text()));
    expect(Math.abs(banked.plane.roll)).toBeGreaterThan(20);
    expect(banked.plane.stallSpeedKts).toBeGreaterThan(straight.plane.stallSpeedKts + 4);
});

test('Travel Map combines photo and place layers with a clear marker key', async ({ page }) => {
    await page.goto('/travel/');
    await expect(page.locator('#travel-status')).toHaveText(/\d+ photos \| \d+ with EXIF GPS/);

    await page.getByRole('button', { name: 'Both' }).click();
    await expect(page.getByRole('button', { name: 'Both' })).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('#list-title')).toHaveText('Photos + Places');
    await expect(page.locator('#travel-status')).toHaveText(/\d+ photos \+ \d+ places/);
    await expect(page.locator('.travel-list-group-label.is-photo')).toHaveText('Photos / orange markers');
    await expect(page.locator('.travel-list-group-label.is-place')).toHaveText('Places / blue markers');
    await expect(page.locator('.travel-map-legend')).toContainText('Photos');
    await expect(page.locator('.travel-map-legend')).toContainText('Places');
});

test('Groggy Climbs steers, spends chalk on a dyno, pauses, falls, and restarts', async ({ page }) => {
    await page.goto('/groggy-climbs/');
    await expect(page.locator('#climb-canvas')).toBeVisible();
    await expect(page.locator('#overlay-button')).toBeHidden();
    const started = await page.evaluate(() => JSON.parse(window.render_game_to_text()));
    expect(started.mode).toBe('playing');
    expect(started.holds.length).toBeGreaterThan(3);

    await page.keyboard.down('d');
    await page.evaluate(() => window.advanceTime(350));
    await page.keyboard.up('d');
    const steered = await page.evaluate(() => JSON.parse(window.render_game_to_text()));
    expect(steered.player.x).toBeGreaterThan(started.player.x);

    await page.keyboard.press('w');
    const dyno = await page.evaluate(() => JSON.parse(window.render_game_to_text()));
    expect(dyno.chalk).toBe(60);
    expect(dyno.player.vy).toBeGreaterThan(steered.player.vy + 250);

    await page.evaluate(() => window.advanceTime(520));
    const beforeDrop = await page.evaluate(() => JSON.parse(window.render_game_to_text()));
    await page.keyboard.down('s');
    await page.evaluate(() => window.advanceTime(120));
    await page.keyboard.up('s');
    const dropped = await page.evaluate(() => JSON.parse(window.render_game_to_text()));
    expect(dropped.player.vy).toBeLessThan(beforeDrop.player.vy - 150);

    await page.keyboard.press('p');
    expect(JSON.parse(await page.evaluate(() => window.render_game_to_text())).mode).toBe('paused');
    await page.keyboard.press('p');
    expect(JSON.parse(await page.evaluate(() => window.render_game_to_text())).mode).toBe('playing');

    await page.evaluate(() => window.advanceTime(30000));
    const landed = await page.evaluate(() => JSON.parse(window.render_game_to_text()));
    expect(landed.mode).toBe('gameover');
    expect(landed.best).toBeGreaterThan(0);
    expect(await page.locator('body').getAttribute('data-demo-state')).toBe('gameover');

    await page.keyboard.press('r');
    const replay = await page.evaluate(() => JSON.parse(window.render_game_to_text()));
    expect(replay.mode).toBe('playing');
    expect(replay.height).toBeLessThanOrEqual(2);
    expect(replay.best).toBe(landed.best);
});

test('Groggy Climbs countersteers into the first hold with a short correction', async ({ page }) => {
    await page.goto('/groggy-climbs/');
    await page.evaluate(() => window.advanceTime(0));

    await page.keyboard.down('d');
    await page.evaluate(() => window.advanceTime(80));
    await page.keyboard.up('d');
    const movingRight = await page.evaluate(() => JSON.parse(window.render_game_to_text()));
    expect(movingRight.player.vx).toBeGreaterThan(0);

    await page.keyboard.down('a');
    await page.evaluate(() => window.advanceTime(70));
    await page.keyboard.up('a');
    const countersteered = await page.evaluate(() => JSON.parse(window.render_game_to_text()));
    expect(countersteered.player.vx).toBeLessThan(0);

    await page.evaluate(() => window.advanceTime(500));
    const landed = await page.evaluate(() => JSON.parse(window.render_game_to_text()));
    expect(landed.landings).toBe(1);
    expect(landed.lastHold).toBe('Spring hold');
});

test('Groggy Climbs keeps touch controls within reach and restarts from pause', async ({ browser, baseURL }) => {
    const context = await browser.newContext({
        baseURL, viewport: { width: 320, height: 667 }, isMobile: true, hasTouch: true
    });
    try {
        const page = await context.newPage();
        await page.goto('/groggy-climbs/');
        const initial = await page.evaluate(() => JSON.parse(window.advanceTime(0)));
        const wall = await page.locator('#climb-canvas').boundingBox();
        const controls = await page.getByRole('group', { name: 'Touch climbing controls' }).boundingBox();
        expect(wall.y).toBeGreaterThanOrEqual(0);
        expect(controls.y + controls.height).toBeLessThanOrEqual(667);

        const steer = await page.getByRole('button', { name: 'Move right' }).boundingBox();
        const touch = await context.newCDPSession(page);
        const right = { x: steer.x + steer.width / 2, y: steer.y + steer.height / 2, id: 0 };
        await touch.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [right] });
        const steered = await page.evaluate(() => JSON.parse(window.advanceTime(230)));
        expect(steered.inputs.right).toBe(true);
        expect(steered.player.x).toBeGreaterThan(initial.player.x + 15);

        const button = await page.getByRole('button', { name: 'Dyno', exact: true }).boundingBox();
        const dyno = { x: button.x + button.width / 2, y: button.y + button.height / 2, id: 1 };
        await touch.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [right, dyno] });
        const boosted = await page.evaluate(() => JSON.parse(window.render_game_to_text()));
        expect(boosted.inputs.right).toBe(true);
        expect(boosted.chalk).toBe(60);
        await touch.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
        await expect.poll(() => page.evaluate(() => JSON.parse(window.render_game_to_text()).inputs.right)).toBe(false);

        await page.getByRole('button', { name: 'Pause climbing' }).tap();
        await expect(page.locator('#game-overlay')).toBeVisible();
        await page.getByRole('button', { name: 'Restart', exact: true }).tap();
        const restarted = await page.evaluate(() => JSON.parse(window.render_game_to_text()));
        expect(restarted.mode).toBe('playing');
        expect(restarted.player.x).toBe(initial.player.x);
        expect(restarted.chalk).toBe(100);
    } finally {
        await context.close();
    }
});

test('Block Blast starts with a playable board instead of a start screen', async ({ page }) => {
    await page.goto('/block-blast/');
    await expect(page.locator('#blockblast-start')).toHaveText('New Game');
    await page.waitForFunction(() => typeof window.render_game_to_text === 'function');
    expect(await page.evaluate(() => window.render_game_to_text())).toContain('mode=playing');
});

test('Conway begins evolving its seeded pattern immediately', async ({ page }) => {
    await page.goto('/conway/');
    await page.waitForFunction(() => typeof window.render_game_to_text === 'function');
    await expect(page.locator('#run-button')).toHaveText('Pause simulation');
    const running = await page.evaluate(() => JSON.parse(window.render_game_to_text()));
    expect(running.mode).toBe('running');
    expect(running.population).toBeGreaterThan(0);

    await page.locator('#run-button').click();
    expect(JSON.parse(await page.evaluate(() => window.render_game_to_text())).mode).toBe('paused');
});
