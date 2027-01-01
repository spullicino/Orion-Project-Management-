import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

test("signed out, / shows the front page with sign-in", async ({ page }) => {
  await page.goto("/");
  await expect(page).toHaveURL(/\/$/);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Every project, crew and client. One clear day.");
  const card = page.locator("[data-landing-signin]");
  await expect(card.getByRole("heading", { name: "Welcome back" })).toBeVisible();
  await expect(card.getByRole("button", { name: "Continue with Google" })).toBeVisible();
  await expect(page.locator("[data-landing-preview]")).toHaveCount(5);
  await expect(page.locator("[data-landing-feature]")).toHaveCount(8);
  await expect(page.locator("[data-landing-role]")).toHaveCount(4);
  await expect(page.locator('meta[property="og:image"]')).toHaveCount(1);
});

test("front page sign-in checks the form before contacting the server", async ({ page }) => {
  await page.goto("/");
  await page.locator("[data-landing-signin]").getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page.getByText("Enter a valid email address")).toBeVisible();
  await expect(page.getByText("Enter your password")).toBeVisible();
  await expect(page).toHaveURL(/\/$/);
});

test("front page links: Forgot password, Create an account, Sign in and Explore features", async ({ page }) => {
  await page.goto("/");
  await page.locator("[data-header-signin]").click();
  await expect(page).toHaveURL(/#sign-in$/);
  await expect(page.locator("[data-landing-signin]")).toBeInViewport();
  await page.getByRole("link", { name: /Explore features/ }).click();
  await expect(page.locator("#features-title")).toBeInViewport();
  await expect(page.locator("[data-landing-signin]").getByRole("link", { name: "Create an account" })).toHaveAttribute("href", "/signup");
  await page.locator("[data-landing-signin]").getByRole("link", { name: "Forgot password?" }).click();
  await expect(page).toHaveURL(/\/forgot-password$/);
});

test("the front page has no accessibility violations and no security-policy errors", async ({ page }) => {
  const problems: string[] = [];
  page.on("console", (m) => m.type() === "error" && /Content Security Policy|Refused to/i.test(m.text()) && problems.push(m.text()));
  await page.goto("/");
  await page.waitForLoadState("networkidle");
  const results = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa"]).analyze();
  expect(results.violations.map((v) => `${v.id}: ${v.help} (${v.nodes.length})`)).toEqual([]);
  expect(problems).toEqual([]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
});
