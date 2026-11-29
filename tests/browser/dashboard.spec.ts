import { test, expect } from "@playwright/test";
let createdId: string | null = null;
test.beforeEach(async ({ request }) => {
  createdId = null;
  await request.post("http://127.0.0.1:8001/api/lab/reset");
});
test.afterEach(async ({ request }) => {
  await request.post("http://127.0.0.1:8001/api/lab/reset");
  if (createdId) {
    const row = await request.get(
      `http://127.0.0.1:8001/api/drafts/${createdId}`,
    );
    if (row.ok())
      await request.delete(
        `http://127.0.0.1:8001/api/drafts/${createdId}?version=${(await row.json()).version}`,
      );
  }
});
test("inline CRUD retains failed inputs and recovers", async ({
  page,
  request,
}) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Add item", exact: true }).click();
  await page.getByLabel("Weight (g)").fill("17");
  await page.getByLabel("Quantity", { exact: true }).fill("3");
  await request.put("http://127.0.0.1:8001/api/lab/controls", {
    data: { database_failure: true, traffic: "off" },
  });
  await page.getByRole("button", { name: "Save draft", exact: true }).click();
  await expect(
    page
      .getByRole("alert")
      .filter({ hasText: "Database connection unavailable" }),
  ).toBeVisible();
  await expect(page.getByLabel("Weight (g)")).toHaveValue("17");
  await request.post("http://127.0.0.1:8001/api/lab/reset");
  const [saved] = await Promise.all([
    page.waitForResponse(
      (r) =>
        r.url().endsWith("/pulse/api/drafts") &&
        r.request().method() === "POST" &&
        r.status() === 201,
    ),
    page.getByRole("button", { name: "Save draft", exact: true }).click(),
  ]);
  createdId = (await saved.json()).id;
  const row = page
    .getByRole("row")
    .filter({ hasText: createdId!.slice(0, 8).toUpperCase() });
  await expect(row.getByText("51 g", { exact: true })).toBeVisible();
  await row.getByRole("button", { name: "Edit gold purity" }).click();
  await page.getByRole("combobox", { name: "Metal", exact: true }).click();
  await page.getByRole("option", { name: "Silver", exact: true }).click();
  await expect(
    page.getByRole("combobox", { name: "Purity", exact: true }),
  ).toHaveText("999");
  await page.getByRole("button", { name: "Save draft", exact: true }).click();
  const updatedRow = page
    .getByRole("row")
    .filter({ hasText: createdId!.slice(0, 8).toUpperCase() });
  await expect(updatedRow.getByText("Silver bar")).toBeVisible();
  await updatedRow.getByRole("button", { name: "Delete silver bar" }).click();
  await page.getByRole("button", { name: "Delete draft", exact: true }).click();
  await expect(
    page
      .getByRole("row")
      .filter({ hasText: createdId!.slice(0, 8).toUpperCase() }),
  ).not.toBeVisible();
});
test("controls, theme and reduced motion work without overflow", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/");
  await page.getByLabel("API timeout", { exact: false }).check();
  await page.getByRole("button", { name: "Apply changes" }).click();
  await expect(page.getByText("Faults active", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Reset", exact: true }).click();
  await expect(page.getByText("Baseline", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Use dark theme" }).click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  expect(
    await page.evaluate(
      () =>
        document.documentElement.scrollWidth <=
        document.documentElement.clientWidth,
    ),
  ).toBe(true);
  await page.screenshot({
    path: `runtime/metals-${test.info().project.name}.png`,
    fullPage: true,
  });
});
test("incident workspace exposes truthful setup and evidence states", async ({
  page,
}) => {
  await page.goto("http://127.0.0.1:5173");
  await page.getByRole("button", { name: "New investigation" }).click();
  await page.getByRole("button", { name: /Evidence/ }).click();
  await page.getByRole("button", { name: "Collect request logs" }).click();
  await expect(
    page.getByRole("button", { name: /query logs/ }).first(),
  ).toBeVisible();
  await page.getByRole("button", { name: "Connection settings" }).click();
  await expect(
    page.getByRole("heading", { name: "Connections", exact: true }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Close", exact: true }).click();
  await page.screenshot({
    path: `runtime/incident-${test.info().project.name}.png`,
    fullPage: true,
  });
});
