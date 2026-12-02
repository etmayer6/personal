const { test, expect } = require("@playwright/test");

for (const viewport of [
    { name: "desktop", width: 1440, height: 900, stickyTop: 68 },
    { name: "mobile", width: 390, height: 844, stickyTop: 122 }
]) {
    test(`photo controls stay below the shared header on ${viewport.name}`, async ({ page }) => {
        await page.setViewportSize({ width: viewport.width, height: viewport.height });
        await page.goto("/photos/", { waitUntil: "domcontentloaded" });
        await page.evaluate(() => window.scrollTo(0, 700));

        const positions = await page.evaluate(() => {
            const header = document.querySelector(".photos-header").getBoundingClientRect();
            const toolbar = document.querySelector(".photos-toolbar").getBoundingClientRect();
            return { headerBottom: header.bottom, toolbarTop: toolbar.top, stickyOffset: getComputedStyle(document.querySelector(".photos-toolbar")).top };
        });

        expect(positions.stickyOffset).toBe(`${viewport.stickyTop}px`);
        expect(positions.toolbarTop).toBeGreaterThanOrEqual(positions.headerBottom);
    });
}
