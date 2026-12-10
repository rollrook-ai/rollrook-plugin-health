import fs from "node:fs";
import path from "node:path";
import { chromium } from "playwright-core";
import { createServer } from "vite";

/**
 * Renders the README's screenshots: starts the dev server, where the mock
 * host stands in for RollRook and the background view seeds made-up demo
 * training, sleep and meals, and photographs each page in a headless
 * browser with a throwaway profile, in the light and the dark theme. The
 * overview shows one body region's breakdown, the body held still in its
 * three-quarter view as under reduced motion.
 */
class ScreenshotRun {
    static OUT_DIR = "screenshots";

    static SCALE = 2;

    static SETTLE_MS = 1400;

    /** CSS transitions run on real time, whatever the page's clock says. */
    static TRANSITION_MS = 1200;

    static PAGE_SIZE = { width: 1320, height: 860 };

    /** The overview is taller, holding the body above the rings and charts. */
    static OVERVIEW_SIZE = { width: 1320, height: 1180 };

    /** The goals the demo user set in Settings. */
    static DEMO_SETTINGS = { calorie_goal: 1900, protein_goal: 130, workouts_per_week: 4, sleep_hours: 7.5, body_weight: 74, height_cm: 178, age_years: 31, sex: "male" };

    /** The body region whose breakdown the overview's screenshot shows. */
    static BODY_REGION = "Heart";

    /** The cardio screenshot steps back from the workout's day to the week's run. */
    static CARDIO_DAYS_BACK = 3;

    /** The overview shows the Monday before, whose regions run from a low arms score to full legs. */
    static BODY_DAYS_BACK = 6;

    static SETTINGS_KEY = "rollrook-mock/rollrook.health/settings";

    static TOOLBAR_TAG = "rollrook-mock-host";

    /** The moment the demo is set at, late in a month so its charts have a month behind them. */
    static DEMO_NOW = new Date("2026-12-27T19:40:00+08:00");

    /**
     * @param browser - the headless browser
     * @param base_url - where the dev server listens
     * @param scheme - light or dark
     * @param view - the view's html file
     * @param size - the viewport
     * @returns a page showing the view, its demo data loaded
     */
    static async open(browser, base_url, scheme, view, size) {
        const context = await browser.newContext({
            viewport: size,
            deviceScaleFactor: ScreenshotRun.SCALE,
            colorScheme: scheme,
            reducedMotion: "no-preference",
            locale: "en-GB",
            timezoneId: "Asia/Singapore",
        });
        await context.clock.install({ time: ScreenshotRun.DEMO_NOW });
        await context.addInitScript(([key, value]) => localStorage.setItem(key, value), [ScreenshotRun.SETTINGS_KEY, JSON.stringify(ScreenshotRun.DEMO_SETTINGS)]);
        const page = await context.newPage();
        await page.emulateMedia({ reducedMotion: view === "page.html" ? "reduce" : "no-preference" });
        page.on("pageerror", (err) => console.error(`${view}: ${err.message}`));
        page.on("console", (message) => {
            if (message.type() === "error") {
                console.error(`${view}: ${message.text()}`);
            }
        });
        await page.goto(`${base_url}${view}`);
        await page.waitForFunction(() => document.querySelector(".bars-stack:not(:empty)") !== null);
        if (view === "page.html") {
            await page.waitForFunction(() => document.querySelector(".body-figure.is-ready") !== null);
        }
        await page.addStyleTag({ content: `${ScreenshotRun.TOOLBAR_TAG} { display: none !important; }` });
        await ScreenshotRun.settle(page);
        return page;
    }

    /**
     * Let the animations finish: the demo's clock is faked, so time is run forward by hand.
     *
     * @param page - a page
     */
    static async settle(page) {
        await page.mouse.move(2, 2);
        await page.clock.runFor(ScreenshotRun.SETTLE_MS);
        await page.waitForTimeout(ScreenshotRun.TRANSITION_MS);
    }

    /**
     * @param page - a page
     * @param name - the file's name without extension
     */
    static async save(page, name) {
        const file_path = path.join(ScreenshotRun.OUT_DIR, `${name}.png`);
        await page.screenshot({ path: file_path });
        console.log(file_path);
    }

    /**
     * @param browser - the headless browser
     * @param base_url - where the dev server listens
     * @param scheme - light or dark
     */
    static async shoot(browser, base_url, scheme) {
        const page = await ScreenshotRun.open(browser, base_url, scheme, "page.html", ScreenshotRun.OVERVIEW_SIZE);
        for (let day = 0; day < ScreenshotRun.BODY_DAYS_BACK; day += 1) {
            await page.locator(".body-side button[aria-label='Day before']").click();
        }
        await page.locator("button.body-region", { hasText: ScreenshotRun.BODY_REGION }).click();
        await ScreenshotRun.settle(page);
        await ScreenshotRun.settle(page);
        await ScreenshotRun.save(page, `overview-${scheme}`);
        await page.locator("button.body-region", { hasText: ScreenshotRun.BODY_REGION }).click();
        for (let day = 0; day < ScreenshotRun.BODY_DAYS_BACK; day += 1) {
            await page.locator(".body-side button[aria-label='Day after']").click();
        }
        await page.setViewportSize(ScreenshotRun.PAGE_SIZE);
        await page.emulateMedia({ reducedMotion: "no-preference" });
        await page.locator("button.segment", { hasText: "Workout" }).click();
        await ScreenshotRun.settle(page);
        await page.locator("#workout .log-card button[aria-label='Day before']").click();
        await ScreenshotRun.settle(page);
        await ScreenshotRun.save(page, `workout-${scheme}`);
        for (let day = 0; day < ScreenshotRun.CARDIO_DAYS_BACK; day += 1) {
            await page.locator("#workout .log-card button[aria-label='Day before']").click();
        }
        await ScreenshotRun.settle(page);
        await ScreenshotRun.save(page, `cardio-${scheme}`);
        await page.locator("button.segment", { hasText: "Library" }).click();
        await ScreenshotRun.settle(page);
        await ScreenshotRun.save(page, `library-${scheme}`);
        await page.locator("button.segment", { hasText: "Sleep" }).click();
        await ScreenshotRun.settle(page);
        await ScreenshotRun.save(page, `sleep-${scheme}`);
        await page.locator("button.segment", { hasText: "Food" }).click();
        await ScreenshotRun.settle(page);
        await ScreenshotRun.settle(page);
        await page.locator("#food .bars-column").nth(3).hover();
        await page.clock.runFor(ScreenshotRun.SETTLE_MS);
        await page.waitForTimeout(ScreenshotRun.TRANSITION_MS);
        await ScreenshotRun.save(page, `food-${scheme}`);
        await page.context().close();
    }
}

async function main() {
    fs.mkdirSync(ScreenshotRun.OUT_DIR, { recursive: true });
    const server = await createServer({ server: { port: 0, strictPort: false }, logLevel: "error" });
    await server.listen();
    const base_url = server.resolvedUrls?.local[0] ?? "http://localhost:5173/";
    const browser = await chromium.launch({ headless: true });
    try {
        for (const scheme of ["light", "dark"]) {
            await ScreenshotRun.shoot(browser, base_url, scheme);
        }
    } finally {
        await browser.close();
        await server.close();
    }
}

main().catch((err) => {
    console.error(err);
    process.exit(1);
});
