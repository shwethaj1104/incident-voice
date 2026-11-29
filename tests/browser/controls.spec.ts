import { test, expect } from "@playwright/test";

test("custom dropdowns support keyboard, focus and inline form state", async ({
  page,
}) => {
  await page.goto("/");
  await expect(page.locator(".topbar")).not.toContainText("LOCAL LAB");
  await expect(page.locator(".sidebar")).not.toContainText("Connections");
  const heading = page.locator(".metals-title-row");
  await expect(
    heading.getByRole("heading", { name: "Metals collection." }),
  ).toBeVisible();
  await expect(
    heading.getByText("PRECIOUS METALS / API PLAYGROUND", { exact: true }),
  ).toBeVisible();
  await expect(
    page.getByText("PRECIOUS METALS / API PLAYGROUND", { exact: true }),
  ).toHaveCount(1);
  const traffic = page.getByRole("combobox", { name: "Traffic", exact: true });
  await traffic.focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("listbox")).toBeVisible();
  await expect(page.getByRole("option", { name: /Low/ })).toBeFocused();
  await page.keyboard.press("End");
  await expect(page.getByRole("option", { name: /High/ })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(traffic).toHaveText("High");
  await expect(traffic).toBeFocused();
  await traffic.click();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("listbox")).not.toBeVisible();
  await expect(traffic).toBeFocused();
  await page.getByRole("button", { name: "Add item", exact: true }).click();
  const metal = page.getByRole("combobox", { name: "Metal", exact: true });
  await metal.click();
  await page.getByRole("option", { name: "Silver", exact: true }).click();
  await expect(
    page.getByRole("combobox", { name: "Purity", exact: true }),
  ).toHaveText("999");
  await metal.click();
  await page.keyboard.press("Escape");
  await expect(
    page.getByRole("button", { name: "Save draft", exact: true }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(
    page.locator('select:not([aria-hidden="true"]):visible'),
  ).toHaveCount(0);
});

test("GitHub confirmation stays in-app, restores focus and dispatches once", async ({
  page,
}) => {
  let nativeDialogs = 0;
  let dispatches = 0;
  page.on("dialog", async (dialog) => {
    nativeDialogs++;
    await dialog.dismiss();
  });
  await page.route("**/api/health", async (route) => {
    const response = await route.fetch();
    await route.fulfill({
      json: {
        ...(await response.json()),
        github: true,
        repository: "shwethaj1104/incident-voice",
      },
    });
  });
  await page.route("**/api/github/dispatch", async (route) => {
    dispatches++;
    await route.fulfill({ json: { dispatched: true } });
  });
  await page.goto("/");
  const launch = page.getByRole("button", {
    name: "Run failing CI",
    exact: true,
  });
  await launch.click();
  await expect(
    page.getByRole("dialog", { name: "Run failing CI?", exact: true }),
  ).toBeVisible();
  expect(dispatches).toBe(0);
  await page.getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(page.getByRole("dialog")).not.toBeVisible();
  await expect(launch).toBeFocused();
  expect(dispatches).toBe(0);
  await launch.click();
  await page.getByRole("button", { name: "Run workflow", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "Workflow requested", exact: true }),
  ).toBeVisible();
  expect(dispatches).toBe(1);
  expect(nativeDialogs).toBe(0);
  await page.getByRole("button", { name: "Done", exact: true }).click();
  await expect(launch).toBeFocused();
});

test("dropdown menu and dialog render in dark theme without overflow", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.route("**/api/health", async (route) => {
    const response = await route.fetch();
    await route.fulfill({ json: { ...(await response.json()), github: true } });
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Use dark theme" }).click();
  await page
    .getByRole("combobox", { name: "Local release", exact: true })
    .click();
  const box = await page.getByRole("listbox").boundingBox();
  expect(box).not.toBeNull();
  expect(box!.x).toBeGreaterThanOrEqual(0);
  expect(box!.x + box!.width).toBeLessThanOrEqual(page.viewportSize()!.width);
  await page.screenshot({
    path: `runtime/select-${test.info().project.name}.png`,
    animations: "disabled",
  });
  await page.keyboard.press("Escape");
  await page
    .getByRole("button", { name: "Run failing CI", exact: true })
    .click();
  await expect(
    page.getByRole("dialog", { name: "Run failing CI?", exact: true }),
  ).toBeVisible();
  await page.screenshot({
    path: `runtime/popup-${test.info().project.name}.png`,
    animations: "disabled",
  });
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).not.toBeVisible();
  expect(
    await page.evaluate(
      () =>
        document.documentElement.scrollWidth <=
        document.documentElement.clientWidth,
    ),
  ).toBe(true);
});
