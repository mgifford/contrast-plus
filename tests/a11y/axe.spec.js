import { AxeBuilder } from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

const WCAG_TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];

// These boxes show text in the colors the visitor chose, so low contrast there
// is what the tool is meant to demonstrate. Only color contrast is excused.
const COLOR_SAMPLES = "#previewBase, #previewThird";

test.beforeEach(async ({ page, baseURL }) => {
  // Keep results independent of third-party services such as Bluesky.
  await page.route(
    (url) => url.origin !== new URL(baseURL).origin,
    (route) => route.abort(),
  );
});

async function openChecker(page, query = "") {
  await page.goto(`/${query}`);
  await expect(page.locator(".status-badge").first()).toBeVisible();
}

function summarize(results) {
  return results.flatMap((rule) =>
    rule.nodes.map((node) => `${rule.id}: ${node.target.join(" ")} (${rule.helpUrl})`),
  );
}

async function dropColorSamples(page, violations) {
  const kept = [];
  for (const rule of violations) {
    const nodes = [];
    for (const node of rule.nodes) {
      const excused =
        rule.id === "color-contrast" &&
        (await page
          .locator(node.target.join(" "))
          .first()
          .evaluate((element, samples) => Boolean(element.closest(samples)), COLOR_SAMPLES));
      if (!excused) nodes.push(node);
    }
    if (nodes.length) kept.push({ ...rule, nodes });
  }
  return kept;
}

async function expectNoViolations(page, testInfo, { colorSamples = false } = {}) {
  const results = await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze();
  expect(results.passes.length, "axe-core should have tested something").toBeGreaterThan(0);

  await testInfo.attach("axe-results.json", {
    body: JSON.stringify(results, null, 2),
    contentType: "application/json",
  });
  // axe-core could not decide these. A person needs to check them.
  for (const description of summarize(results.incomplete)) {
    testInfo.annotations.push({ type: "needs review", description });
  }

  const violations = colorSamples
    ? await dropColorSamples(page, results.violations)
    : results.violations;
  expect(summarize(violations)).toEqual([]);
}

test("checker with its default, failing colors", async ({ page }, testInfo) => {
  await openChecker(page);
  await expect(page.locator(".status-fail").first()).toBeVisible();
  await expectNoViolations(page, testInfo, { colorSamples: true });
});

test("checker with passing colors", async ({ page }, testInfo) => {
  await openChecker(page, "?fg=%23000000&bg=%23ffffff");
  await expect(page.locator(".status-pass").first()).toBeVisible();
  await expectNoViolations(page, testInfo);
});

test("checker with the focus color turned on", async ({ page }, testInfo) => {
  await openChecker(page);
  await page.getByLabel("Enable focus/hover color").check();
  await expect(page.locator("#previewThird")).toBeVisible();
  await expectNoViolations(page, testInfo, { colorSamples: true });
});

test("checker after switching theme with the keyboard", async ({ page }, testInfo) => {
  await openChecker(page);
  const root = page.locator("html");
  const before = await root.getAttribute("data-theme");
  await page.locator("#theme-toggle").focus();
  await page.keyboard.press("Enter");
  await expect(root).not.toHaveAttribute("data-theme", before ?? "");
  await expectNoViolations(page, testInfo, { colorSamples: true });
});

test("APCA test page", async ({ page }, testInfo) => {
  await page.goto("/test-apca.html");
  await expectNoViolations(page, testInfo);
});

test("no sideways scrolling at 320 pixels wide", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await openChecker(page);
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
});
