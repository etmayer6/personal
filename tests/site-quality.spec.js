const { test, expect } = require("@playwright/test");
const { interactiveRoutes, primaryNavigation, projectRegistry, publicRoutes } = require("./site-manifest.cjs");

const OFFLINE_PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=", "base64");

const VIEWPORTS = [
    { name: "320px", width: 320, height: 760 },
    { name: "390px", width: 390, height: 844 },
    { name: "768px", width: 768, height: 1024 },
    { name: "1440px", width: 1440, height: 900 }
];

function installOfflineRoutes(context) {
    return context.route("**/*", async (route) => {
        const url = route.request().url();
        if (url.includes('/rest/v1/rpc/sketchbook_read')) {
            await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ page: 0, pages: 1, total: 0, open: true, stickers: [] }) });
            return;
        }
        if (route.request().resourceType() === "document" && url.startsWith("http://127.0.0.1:4175")) {
            const response = await route.fetch();
            const body = await response.text();
            if (body.includes("unpkg.com") && body.includes("integrity=")) {
                await route.fulfill({
                    response,
                    body: body.replaceAll(/\s+integrity="[^"]*"/g, "")
                });
                return;
            }
            await route.fulfill({ response, body });
            return;
        }
        if (url.includes("unpkg.com")) {
            const isStylesheet = /\.css(?:\?|$)/i.test(url);
            await route.fulfill({
                status: 200,
                contentType: isStylesheet ? "text/css" : "application/javascript",
                body: isStylesheet ? "/* deterministic offline stylesheet fixture */" : "/* deterministic offline script fixture */"
            });
            return;
        }
        if (url.includes("graph.mapillary.com") || url.includes("assets.calendly.com")) {
            await route.fulfill({ status: 204 });
            return;
        }
        if (url.includes("tiles.openfreemap.org") || url.includes("tile.openstreetmap.org")) {
            await route.fulfill({ status: 200, contentType: "image/png", body: OFFLINE_PNG });
            return;
        }
        await route.continue();
    });
}

function isLocalUrl(value) {
    try {
        const url = new URL(value);
        return url.origin === "http://127.0.0.1:4175";
    } catch (error) {
        return false;
    }
}

function isIgnoredRequest(value) {
    try {
        return new URL(value).pathname === "/favicon.ico";
    } catch (error) {
        return false;
    }
}

function basicAccessibilityAudit() {
    const violations = [];
    const isHidden = (element) => element.hidden ||
        element.getAttribute("aria-hidden") === "true" ||
        Boolean(element.closest("[hidden], [aria-hidden='true']"));
    const accessibleName = (element) => (
        element.getAttribute("aria-label") ||
        element.getAttribute("aria-labelledby") && document.getElementById(element.getAttribute("aria-labelledby"))?.textContent ||
        element.getAttribute("title") ||
        element.innerText ||
        element.textContent ||
        ""
    ).trim();

    const ids = new Map();
    document.querySelectorAll("[id]").forEach((element) => {
        const id = element.id;
        ids.set(id, (ids.get(id) || 0) + 1);
    });
    ids.forEach((count, id) => {
        if (count > 1) violations.push(`duplicate id #${id}`);
    });

    document.querySelectorAll("img").forEach((image) => {
        if (!image.hasAttribute("alt")) violations.push("image missing alt text");
    });

    document.querySelectorAll("a, button").forEach((element) => {
        if (!isHidden(element) && !accessibleName(element)) {
            violations.push(`${element.tagName.toLowerCase()} without an accessible name`);
        }
    });

    document.querySelectorAll("input, select, textarea").forEach((element) => {
        if (isHidden(element) || element.type === "hidden") return;
        const labelled = element.getAttribute("aria-label") ||
            element.getAttribute("aria-labelledby") ||
            element.getAttribute("placeholder") ||
            element.id && document.querySelector(`label[for="${CSS.escape(element.id)}"]`) ||
            element.closest("label");
        if (!labelled) violations.push(`${element.tagName.toLowerCase()} without a label`);
    });

    document.querySelectorAll("dialog").forEach((dialog) => {
        if (!dialog.getAttribute("aria-label") && !dialog.getAttribute("aria-labelledby") && !dialog.querySelector("h1, h2, h3")) {
            violations.push("dialog without an accessible name");
        }
    });

    ["aria-controls", "aria-describedby", "aria-labelledby"].forEach((attribute) => {
        document.querySelectorAll(`[${attribute}]`).forEach((element) => {
            const targetIds = element.getAttribute(attribute).split(/\s+/).filter(Boolean);
            if (targetIds.some((id) => !document.getElementById(id))) {
                violations.push(`${attribute} points to a missing target`);
            }
        });
    });

    return violations;
}

async function pageDiagnostics(page) {
    return page.evaluate((auditSource) => {
        const documentElement = document.documentElement;
        const audit = Function(`return (${auditSource})`)();
        return {
            state: document.body.dataset.demoState || null,
            textLength: document.body.innerText.length,
            duplicateIds: [...document.querySelectorAll("[id]")]
                .map((element) => element.id)
                .filter((id, index, ids) => ids.indexOf(id) !== index),
            scrollWidth: documentElement.scrollWidth,
            viewportWidth: window.innerWidth,
            accessibilityViolations: audit()
        };
    }, basicAccessibilityAudit.toString());
}

for (const route of publicRoutes) {
    test(`${route.name} returns cleanly with usable markup`, async ({ browser, request }) => {
        const context = await browser.newContext({ reducedMotion: "reduce", serviceWorkers: "block" });
        await installOfflineRoutes(context);
        const pageErrors = [];
        const consoleErrors = [];
        const missingResponses = [];
        const page = await context.newPage();
        page.on("pageerror", (error) => pageErrors.push(String(error)));
        page.on("console", (message) => {
            if (message.type() === "error") consoleErrors.push(message.text());
        });
        page.on("response", (response) => {
            if (isLocalUrl(response.url()) && response.status() >= 400 && !isIgnoredRequest(response.url())) {
                missingResponses.push(`${response.status()} ${response.url()}`);
            }
        });

        const response = await page.goto(route.path, { waitUntil: "domcontentloaded" });
        expect(response, `${route.path} returned no response`).not.toBeNull();
        expect(response.status(), `${route.path} returned an error`).toBeLessThan(400);
        await page.waitForTimeout(route.interactive ? 1100 : 250);

        const diagnostics = await pageDiagnostics(page);
        expect(pageErrors, pageErrors.join("\n")).toEqual([]);
        expect(consoleErrors, consoleErrors.join("\n")).toEqual([]);
        expect(missingResponses, missingResponses.join("\n")).toEqual([]);
        expect(diagnostics.duplicateIds).toEqual([]);
        expect(diagnostics.accessibilityViolations).toEqual([]);
        expect(diagnostics.textLength).toBeGreaterThan(80);
        expect(diagnostics.state).not.toBe("loading");

        if (route.interactive) {
            await expect(page.locator(route.ready)).not.toHaveCount(0);
        }

        const internalLinks = await page.locator("a[href]").evaluateAll((links) => links
            .map((link) => link.href)
            .filter((href) => href.startsWith("http://127.0.0.1:4175/")));
        for (const link of [...new Set(internalLinks)]) {
            const linkResponse = await request.get(link);
            expect(linkResponse.status(), `broken rendered link ${link}`).toBeLessThan(400);
        }
        await context.close();
    });
}

for (const viewport of VIEWPORTS) {
    test(`public routes do not overflow horizontally at ${viewport.name}`, async ({ browser }) => {
        test.setTimeout(60000);
        const context = await browser.newContext({
            viewport: { width: viewport.width, height: viewport.height },
            reducedMotion: "reduce",
            serviceWorkers: "block"
        });
        await installOfflineRoutes(context);
        const page = await context.newPage();
        for (const route of publicRoutes) {
            await page.goto(route.path, { waitUntil: "domcontentloaded" });
            await page.waitForTimeout(route.interactive ? 350 : 100);
            const dimensions = await page.evaluate(() => ({
                scrollWidth: document.documentElement.scrollWidth,
                viewportWidth: window.innerWidth
            }));
            expect(dimensions.scrollWidth, `${route.path} overflows at ${viewport.name}`).toBeLessThanOrEqual(dimensions.viewportWidth + 1);
        }
        await context.close();
    });
}

test("primary navigation reaches every public top-level section", async ({ browser }) => {
    const context = await browser.newContext({ reducedMotion: "reduce", serviceWorkers: "block" });
    await installOfflineRoutes(context);
    const page = await context.newPage();

    for (const navigation of primaryNavigation) {
        await page.goto("/", { waitUntil: "domcontentloaded" });
        const link = page.locator("header nav ul a").filter({ hasText: navigation.label }).first();
        await expect(link, `missing ${navigation.label} navigation link`).toBeVisible();
        await link.click();
        const destination = new URL(page.url());
        const normalizedPath = destination.pathname.replace(/index\.html$/, "");
        expect(normalizedPath.endsWith("/") ? normalizedPath : `${normalizedPath}/`).toBe(navigation.path);
    }
    await context.close();
});

test("directory routes normalize to trailing-slash entry points", async ({ browser }) => {
    const context = await browser.newContext({ reducedMotion: "reduce", serviceWorkers: "block" });
    const page = await context.newPage();

    for (const route of ["/about", "/projects", "/games", "/photos", "/blog"]) {
        const response = await page.goto(route, { waitUntil: "domcontentloaded" });
        expect(response, `${route} returned no response`).not.toBeNull();
        expect(response.status(), `${route} returned an error`).toBeLessThan(400);
        expect(new URL(page.url()).pathname).toBe(`${route}/`);
    }

    await context.close();
});

test("primary navigation keeps a visible header surface", async ({ browser }) => {
    const context = await browser.newContext({ reducedMotion: "reduce", serviceWorkers: "block" });
    await installOfflineRoutes(context);
    const page = await context.newPage();

    for (const route of publicRoutes) {
        await page.goto(route.path, { waitUntil: "domcontentloaded" });
        const navigation = page.locator('header nav[aria-label="Primary navigation"]').first();
        if (await navigation.count() === 0) continue;

        const headerState = await navigation.evaluate((nav) => {
            const header = nav.closest("header");
            const style = header ? getComputedStyle(header) : null;
            return {
                background: style?.backgroundColor || "transparent",
                visible: Boolean(header && header.getBoundingClientRect().height > 0)
            };
        });

        expect(headerState.visible, `${route.path} has a collapsed primary header`).toBe(true);
        expect(headerState.background, `${route.path} has no visible primary header surface`).not.toBe("rgba(0, 0, 0, 0)");
    }

    await context.close();
});

test("homepage portrait opens the About page", async ({ browser }) => {
    const context = await browser.newContext({ reducedMotion: "reduce", serviceWorkers: "block" });
    await installOfflineRoutes(context);
    const page = await context.newPage();
    await page.goto("/", { waitUntil: "domcontentloaded" });

    const portrait = page.locator("a.hero-portrait-link");
    await expect(portrait).toHaveAttribute("href", "about/");
    await portrait.click();
    expect(new URL(page.url()).pathname).toBe("/about/");
    await context.close();
});

for (const viewport of [{ name: "desktop", width: 1440, height: 900 }, { name: "mobile", width: 390, height: 844 }]) {
    test(`About snapshot reads as a profile at ${viewport.name}`, async ({ browser }) => {
        const context = await browser.newContext({
            viewport: { width: viewport.width, height: viewport.height },
            reducedMotion: "reduce",
            serviceWorkers: "block"
        });
        await installOfflineRoutes(context);
        const page = await context.newPage();
        await page.goto("/about/", { waitUntil: "domcontentloaded" });

        await expect(page.locator(".signal-topline")).toHaveText("At a glance");
        await expect(page.locator(".signal-status")).toHaveCount(0);
        const dimensions = await page.evaluate(() => ({
            scrollWidth: document.documentElement.scrollWidth,
            viewportWidth: window.innerWidth
        }));
        expect(dimensions.scrollWidth).toBeLessThanOrEqual(dimensions.viewportWidth + 1);
        await context.close();
    });
}

test("resume exposes a downloadable PDF", async ({ browser, request }) => {
    const context = await browser.newContext({ reducedMotion: "reduce", serviceWorkers: "block" });
    await installOfflineRoutes(context);
    const page = await context.newPage();
    await page.goto("/resume/", { waitUntil: "domcontentloaded" });

    const download = page.getByRole("link", { name: "Download PDF" });
    await expect(download).toHaveAttribute("download", "Ethan-Mayer-Resume.pdf");
    await expect(page.getByRole("link", { name: "GitHub" })).toHaveAttribute("href", "https://github.com/etmayer6");
    const href = await download.getAttribute("href");
    const pdfResponse = await request.get(new URL(href, page.url()).toString());
    expect(pdfResponse.status()).toBe(200);
    expect(pdfResponse.headers()["content-type"]).toContain("application/pdf");
    expect((await pdfResponse.body()).byteLength).toBeGreaterThan(1000);

    await context.close();
});

test("photo dispatch opens the curated journal at desktop and mobile widths", async ({ browser }) => {
    const viewports = [
        { name: "desktop", width: 1440, height: 900 },
        { name: "mobile", width: 390, height: 844 }
    ];

    for (const viewport of viewports) {
        const context = await browser.newContext({
            viewport: { width: viewport.width, height: viewport.height },
            reducedMotion: "reduce",
            serviceWorkers: "block"
        });
        await installOfflineRoutes(context);
        const page = await context.newPage();
        await page.goto("/blog/posts/the-title-can-stop-talking/", { waitUntil: "domcontentloaded" });

        const journalLink = page.getByRole("link", { name: "curated photo journal" });
        await expect(journalLink).toHaveAttribute("href", "../../../photos/");
        const dimensions = await page.evaluate(() => ({
            scrollWidth: document.documentElement.scrollWidth,
            viewportWidth: window.innerWidth
        }));
        expect(dimensions.scrollWidth, `photo dispatch overflows at ${viewport.name}`).toBeLessThanOrEqual(dimensions.viewportWidth + 1);

        await journalLink.click();
        expect(new URL(page.url()).pathname).toBe("/photos/");
        await context.close();
    }
});

test("Iowa Skywatch stays scoped to Iowa", async ({ browser }) => {
    const context = await browser.newContext({ reducedMotion: "reduce", serviceWorkers: "block" });
    await installOfflineRoutes(context);
    const page = await context.newPage();
    await page.goto("/flight-radar/", { waitUntil: "domcontentloaded" });
    await page.waitForTimeout(350);

    await expect(page.locator("#sector-heading")).toHaveCSS("color", "rgb(244, 240, 232)");
        await expect(page.locator(".regional-states")).toHaveCount(0);
        await expect(page.locator(".radar-hero, .radar-sidebar, .radar-note, .flight-radar-footer")).toHaveCount(0);
        await expect(page.locator(".radar-board")).toHaveCount(1);
        await expect(page.locator(".aircraft-marker:not(.is-over-iowa)")).toHaveCount(0);
    await expect(page.locator("#map-description")).not.toContainText("surrounding states");
    await context.close();
});

test("Travel keeps a centered, useful fallback when the map library is unavailable", async ({ page }) => {
    await page.route("https://unpkg.com/**", route => route.abort());
    await page.goto("/travel/", { waitUntil: "domcontentloaded" });
    const fallback = page.locator("#travel-map-fallback");
    await expect(fallback).toBeVisible();
    await expect(fallback).not.toHaveClass(/is-degraded/);
    await expect(fallback.locator("strong")).toHaveText("Interactive map unavailable");
    await expect(fallback.locator("span")).toContainText("lists beside this panel");
});

test("Travel photo list uses editorial captions instead of camera filenames", async ({ page }) => {
    await page.goto("/travel/", { waitUntil: "domcontentloaded" });
    await expect(page.getByRole("button", { name: /Island window/ })).toBeVisible();
    await expect(page.locator(".photo-card").filter({ hasText: "592404102" })).toHaveCount(0);
    await expect(page.locator(".photo-card").filter({ hasText: "GOPR9752" })).toHaveCount(0);
    await expect(page.locator(".photo-card").filter({ hasText: "G0019814" })).toHaveCount(0);
});

test("project counts match the centralized registry", async ({ browser }) => {
    const context = await browser.newContext({ reducedMotion: "reduce", serviceWorkers: "block" });
    await installOfflineRoutes(context);
    const page = await context.newPage();
    await page.goto("/projects/", { waitUntil: "domcontentloaded" });
    const counts = await page.evaluate(() => ({
        cards: document.querySelectorAll(".feature-card, .archive-card").length,
        tally: Number(document.querySelector(".project-tally strong")?.textContent.trim())
    }));
    expect(counts.cards).toBe(projectRegistry.length);
    expect(counts.tally).toBe(projectRegistry.length);
    await context.close();
});

test("project and game card images have descriptive alternative text", async ({ browser }) => {
    const context = await browser.newContext({ reducedMotion: "reduce", serviceWorkers: "block" });
    await installOfflineRoutes(context);
    const page = await context.newPage();

    for (const route of ["/projects/", "/games/"]) {
        await page.goto(route, { waitUntil: "domcontentloaded" });
        const images = page.locator(".project-visual-image, .game-poster-image");
        const alts = await images.evaluateAll((nodes) => nodes.map((node) => node.getAttribute("alt")?.trim() || ""));
        expect(alts.length, `${route} has no card images`).toBeGreaterThan(0);
        expect(alts.every((alt) => alt.length > 12), `${route} has an empty or vague card alt`).toBe(true);
        const hiddenImages = await images.evaluateAll((nodes) => nodes.filter((node) => node.closest("[aria-hidden=\"true\"]")).length);
        expect(hiddenImages, `${route} hides descriptive card images from assistive technology`).toBe(0);
    }

    await context.close();
});

test("project tiles navigate from their open area", async ({ browser }) => {
    const context = await browser.newContext({ reducedMotion: "reduce", serviceWorkers: "block" });
    await installOfflineRoutes(context);
    const page = await context.newPage();
    await page.goto("/projects/", { waitUntil: "domcontentloaded" });

    await page.locator(".feature-primary .courseflow-visual").click();
    expect(new URL(page.url()).pathname).toBe("/courseflow/");

    await page.goto("/projects/", { waitUntil: "domcontentloaded" });
    await page.locator(".feature-flight .flight-visual").click();
    expect(new URL(page.url()).pathname).toBe("/flight-sim/");

    await page.goto("/projects/", { waitUntil: "domcontentloaded" });
    const apartmentCard = page.locator(".archive-card").filter({ has: page.getByRole("heading", { name: "Apartment Hunt", exact: true }) });
    await apartmentCard.locator(".archive-top").click();
    expect(new URL(page.url()).pathname).toBe("/apartments/");
    await context.close();
});

test("projects group the playable, making, and exploring collection", async ({ browser }) => {
    const context = await browser.newContext({ reducedMotion: "reduce", serviceWorkers: "block" });
    await installOfflineRoutes(context);
    const page = await context.newPage();
    await page.goto("/projects/", { waitUntil: "domcontentloaded" });

    const groups = page.locator(".catalog-group");
    await expect(groups).toHaveCount(3);
    await expect(groups.nth(0)).toContainText("Play & simulation");
    await expect(groups.nth(1)).toContainText("Tools & making");
    await expect(groups.nth(2)).toContainText("Explore & compare");
    expect(await groups.evaluateAll(nodes => nodes.map(group => group.querySelectorAll(".archive-card").length))).toEqual([11, 8, 5]);
    await expect(groups.nth(0).locator(".archive-card h4").last()).toHaveText("Word Sort Solitaire");
    await expect(groups.nth(2).locator(".archive-card h4").last()).toHaveText("Childhood Timeline");
    await context.close();
});

test("project filter updates are announced at desktop and mobile widths", async ({ browser }) => {
    for (const viewport of [{ width: 1440, height: 900 }, { width: 390, height: 844 }]) {
        const context = await browser.newContext({ viewport, reducedMotion: "reduce", serviceWorkers: "block" });
        await installOfflineRoutes(context);
        const page = await context.newPage();
        await page.goto("/projects/", { waitUntil: "domcontentloaded" });

        const status = page.locator(".project-filter-status");
        await expect(status).toHaveAttribute("role", "status");
        await expect(status).toHaveText("All 24 interactive doors are open.");
        await page.getByRole("button", { name: /Play/ }).click();
        await expect(status).toHaveText("11 play projects ready.");
        await context.close();
    }
});

test("featured demos support their primary interaction", async ({ browser }) => {
    const context = await browser.newContext({ reducedMotion: "reduce", serviceWorkers: "block" });
    await installOfflineRoutes(context);
    const page = await context.newPage();

    await page.goto("/courseflow/", { waitUntil: "domcontentloaded" });
    const flowchartLink = page.locator('.quick-item[data-route="flowchart"]');
    await expect(flowchartLink).toHaveCount(1);
    await flowchartLink.click();
    await page.locator('[data-action="toggle-insights"]').click();
    await expect(page.locator('[data-action="toggle-insights"]')).toContainText("Hide");

    await page.goto("/scenario-lab/", { waitUntil: "domcontentloaded" });
    await page.waitForURL("**/flight-sim/");
    expect(new URL(page.url()).pathname).toBe("/flight-sim/");

    await page.goto("/word-sort/", { waitUntil: "domcontentloaded" });
    await expect(page.locator("#wordsort-start")).toBeVisible();
    await page.locator("#wordsort-start").click();
    await expect(page.locator("#wordsort-draw")).toBeVisible();
    await context.close();
});

test("Tier Lab creates, ranks, and shares a public list", async ({ browser }) => {
    const context = await browser.newContext({ reducedMotion: "reduce", serviceWorkers: "block" });
    await context.grantPermissions(["clipboard-read", "clipboard-write"], { origin: "http://127.0.0.1:4175" });
    await installOfflineRoutes(context);
    const page = await context.newPage();

    await page.goto("/tier-lab/", { waitUntil: "domcontentloaded" });
    await page.getByLabel("Title").fill("Best UFOs");
    await expect(page.locator("#board-title")).toHaveText("Best UFOs");

    await page.getByLabel("Name or emoji").fill("🛸 Saucer");
    await page.getByRole("button", { name: "Add to the pile" }).click();
    await expect(page.locator("#pool-count")).toHaveText("3");

    await page.getByRole("button", { name: "🛸 Saucer", exact: true }).click();
    await page.getByRole("button", { name: "S", exact: true }).click();
    await expect(page.locator('[data-tier-id="tier-s"] .tier-items')).toContainText("🛸 Saucer");
    await expect(page.locator("#pool-count")).toHaveText("2");

    await page.getByRole("button", { name: "Copy public link" }).click();
    await expect(page.locator("#tier-status")).toContainText("Public link copied");
    const publicLink = await page.evaluate(() => navigator.clipboard.readText());
    expect(publicLink).toContain("/tier-lab/?view=1#list=");

    await page.goto(publicLink, { waitUntil: "domcontentloaded" });
    await expect(page.locator("body")).toHaveAttribute("data-mode", "view");
    await expect(page.locator(".tier-sidebar")).toBeHidden();
    await expect(page.locator("#board-title")).toHaveText("Best UFOs");
    await expect(page.locator(".tier-board")).toContainText("🛸 Saucer");
    await context.close();
});

test("Tier Lab publishes a persistent list and opens its public link", async ({ browser }) => {
    const context = await browser.newContext({ reducedMotion: "reduce", serviceWorkers: "block" });
    await context.grantPermissions(["clipboard-read", "clipboard-write"], { origin: "http://127.0.0.1:4175" });
    await installOfflineRoutes(context);
    const page = await context.newPage();
    const onlineId = "d34db33f-51c0-4f8a-93e4-4e44da6e6c12";
    const ownerId = "tier-lab-test-owner";
    let savedRecord = null;

    await context.route("https://jqnfxgkmlrswxgtxqovm.supabase.co/**", async (route) => {
        const request = route.request();
        const url = new URL(request.url());
        if (url.pathname === "/auth/v1/token") {
            await route.fulfill({
                status: 200,
                contentType: "application/json",
                body: JSON.stringify({
                    access_token: "test-access-token",
                    refresh_token: "test-refresh-token",
                    expires_in: 3600,
                    user: { id: ownerId, email: "tier-tester@example.com" }
                })
            });
            return;
        }
        if (url.pathname === "/rest/v1/tier_lists" && request.method() === "POST") {
            const submitted = request.postDataJSON();
            savedRecord = { id: onlineId, ...submitted };
            await route.fulfill({ status: 201, contentType: "application/json", body: JSON.stringify([{ id: onlineId }]) });
            return;
        }
        if (url.pathname === "/rest/v1/tier_lists" && request.method() === "GET") {
            await route.fulfill({
                status: 200,
                contentType: "application/json",
                body: JSON.stringify(savedRecord ? [{ ...savedRecord, owner_id: ownerId }] : [])
            });
            return;
        }
        await route.fulfill({ status: 404, contentType: "application/json", body: JSON.stringify({ message: "Unexpected request" }) });
    });

    await page.goto("/tier-lab/", { waitUntil: "domcontentloaded" });
    await page.getByLabel("Email").fill("tier-tester@example.com");
    await page.getByLabel("Password").fill("test-password-123");
    await page.getByRole("button", { name: "Sign in" }).click();
    await expect(page.locator("#account-status")).toContainText("publish lists online");
    await page.getByLabel("Title").fill("The online ranking");
    await page.getByRole("button", { name: "Publish online" }).click();
    await expect(page.locator("#tier-status")).toContainText("Published online");
    expect(savedRecord.title).toBe("The online ranking");

    await page.getByRole("button", { name: "Copy public link" }).click();
    const publicLink = await page.evaluate(() => navigator.clipboard.readText());
    expect(publicLink).toContain(`?id=${onlineId}`);
    await page.goto(publicLink, { waitUntil: "domcontentloaded" });
    await expect(page.locator("body")).toHaveAttribute("data-mode", "view");
    await expect(page.locator("#board-title")).toHaveText("The online ranking");
    await context.close();
});

test("keyboard focus is visible on every public route", async ({ browser }) => {
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: "reduce", serviceWorkers: "block" });
    await installOfflineRoutes(context);
    const page = await context.newPage();

    for (const route of publicRoutes) {
        await page.goto(route.path, { waitUntil: "domcontentloaded" });
        let focusInfo = null;
        for (let attempt = 0; attempt < 12; attempt += 1) {
            await page.keyboard.press("Tab");
            focusInfo = await page.evaluate(() => {
                const element = document.activeElement;
                if (!element || element === document.body) return null;
                const style = getComputedStyle(element);
                const bounds = element.getBoundingClientRect();
                return {
                    tag: element.tagName,
                    visible: bounds.width > 0 && bounds.height > 0,
                    indicator: (style.outlineStyle !== "none" && style.outlineWidth !== "0px") || style.boxShadow !== "none"
                };
            });
            if (focusInfo?.visible) break;
        }
        expect(focusInfo, `${route.path} never moved focus`).not.toBeNull();
        expect(focusInfo.visible, `${route.path} focused element is not visible`).toBe(true);
        expect(focusInfo.indicator, `${route.path} has no visible focus indicator`).toBe(true);
    }
    await context.close();
});

test("native dialogs trap focus and restore it to the trigger", async ({ browser }) => {
    const context = await browser.newContext({ reducedMotion: "reduce", serviceWorkers: "block" });
    await installOfflineRoutes(context);
    const page = await context.newPage();

    await page.goto("/photos/", { waitUntil: "domcontentloaded" });
    await page.waitForTimeout(350);
    const photoTrigger = page.locator(".photo-open-button").first();
    await photoTrigger.click();
    const photoDialog = page.locator("#photo-viewer");
    await expect(photoDialog).toBeVisible();
    for (let attempt = 0; attempt < 8; attempt += 1) {
        await page.keyboard.press("Tab");
        expect(await page.evaluate(() => Boolean(document.activeElement?.closest("#photo-viewer")))).toBe(true);
    }
    await page.keyboard.press("Escape");
    await expect(photoDialog).not.toBeVisible();
    await expect.poll(() => page.evaluate(() => document.activeElement?.className || "")).toContain("photo-open-button");

    await page.goto("/", { waitUntil: "domcontentloaded" });
    await page.waitForTimeout(350);
    const huntToken = page.locator(".scavenger-token");
    await expect(huntToken).toBeVisible();
    await huntToken.click();
    const siteDialog = page.locator("dialog.site-play-dialog");
    await expect(siteDialog).toBeVisible();
    await expect.poll(() => page.evaluate(() => Boolean(document.activeElement?.closest("dialog.site-play-dialog")))).toBe(true);
    for (let attempt = 0; attempt < 6; attempt += 1) {
        await page.keyboard.press("Tab");
        expect(await page.evaluate(() => Boolean(document.activeElement?.closest("dialog.site-play-dialog")))).toBe(true);
    }
    await page.keyboard.press("Escape");
    await expect(siteDialog).not.toBeVisible();
    await expect.poll(() => page.evaluate(() => Boolean(document.activeElement?.closest("header nav")))).toBe(true);
    await context.close();
});
