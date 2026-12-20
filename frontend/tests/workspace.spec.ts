import { test, expect, type Page } from "@playwright/test";

async function login(page: Page) {
  await page.goto("/");
  await page.getByLabel("Email address").fill("admin@nexus.test");
  await page
    .locator("[name=password]")
    .fill(process.env.ADMIN_PASSWORD || "NexusDemo!42");
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByText("Live", { exact: true })).toBeVisible();
  await expect(page.locator(".metric strong").nth(1)).not.toHaveText("0");
}
test("authenticated dashboard, catalog filters, navigation and mobile layout", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await login(page);
  await page.waitForTimeout(1200);
  await page.screenshot({ path: "test-results/dashboard.png" });
  for (const name of [
    "Warehouses",
    "Inventory",
    "Products",
    "Suppliers",
    "Transfers",
    "Orders",
    "Replenishment",
    "Analytics",
    "Activity logs",
    "Settings",
  ]) {
    await page.locator("nav").getByText(name, { exact: true }).click();
    await expect(page.locator("h1")).toHaveText(name);
    if (name === "Products") {
      await page
        .getByPlaceholder("Attribute (e.g. size)")
        .fill("dimensions.width");
      await page.getByPlaceholder("Value", { exact: true }).fill("120");
      await page.locator("tbody .plain").first().click();
      await expect(page.getByRole("dialog")).toContainText('"width": 120');
      await page.keyboard.press("Escape");
    }
  }
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole("button", { name: "Menu", exact: true }).click();
  await page.locator("nav").getByText("Overview").click();
  await expect(page.locator("h1")).toHaveText("Overview");
  await expect
    .poll(() => page.evaluate(() => document.documentElement.scrollWidth))
    .toBeLessThanOrEqual(390);
  expect(errors).toEqual([]);
});
test("warehouse canvas, camera, rack selection and list mode", async ({
  page,
}) => {
  await login(page);
  await page.locator("nav").getByText("Warehouse 3D").click();
  await expect(page.locator(".scene canvas")).toBeVisible();
  await expect(page.locator(".rackTag")).toHaveCount(26, { timeout: 30000 });
  await page.waitForTimeout(1600);
  await page.screenshot({ path: "test-results/spatial.png" });
  const tag = await page
    .locator(".rackTag")
    .filter({ hasText: "D-04" })
    .boundingBox();
  await page.mouse.click(tag!.x + tag!.width / 2, tag!.y + tag!.height / 2 + 5);
  await expect(page.locator("h2")).toHaveText("Rack D-04");
  await page.getByRole("button", { name: "Top view" }).click();
  await page.locator(".racks button").nth(8).click();
  await expect(page.locator("h2")).toHaveText("Rack B-03");
  await page.getByRole("button", { name: "Rack list" }).click();
  await expect(page.locator(".racks button")).toHaveCount(24);
  await expect(page.locator(".racks button").first()).toContainText("units");
});
test("receipt, transfer, fulfillment and replenishment lifecycle", async ({
  page,
}) => {
  test.skip(
    !process.env.WMS_WRITE_TESTS,
    "Requires a disposable seeded environment",
  );
  await login(page);
  const modal = page.getByRole("dialog");
  const save = async () => {
    await modal.getByText("Save", { exact: true }).click();
    await expect(modal).toHaveCount(0);
  };
  await page.getByRole("button", { name: "Stock movement" }).click();
  const sku = await modal
    .locator("[name=product] option")
    .nth(1)
    .getAttribute("value");
  await modal.locator("[name=product]").selectOption(sku!);
  await modal.locator("[name=quantity]").fill("30");
  await save();
  for (const kind of ["transfer", "order"]) {
    await page
      .locator("nav")
      .getByText(kind === "order" ? "Orders" : "Transfers")
      .click();
    await page.getByText("New " + kind, { exact: true }).click();
    if (kind === "transfer")
      await modal.locator("[name=destination]").selectOption({ index: 1 });
    else await modal.locator("[name=customer]").fill("Test customer");
    await modal.locator(".line select").selectOption(sku!);
    const response = page.waitForResponse(
      (r) =>
        r.request().method() === "POST" && r.url().endsWith("/" + kind + "s"),
    );
    await save();
    const { id } = await (await response).json();
    const row = page.locator("tbody tr").filter({ hasText: id.slice(0, 8) });
    await row.getByText("process", { exact: true }).click();
    await modal.getByText("Confirm", { exact: true }).click();
    await expect(row).toContainText("completed");
  }
  await page.locator("nav").getByText("Replenishment").click();
  await page.getByText("Request", { exact: true }).first().click();
  await modal.getByText("Confirm", { exact: true }).click();
  for (const action of ["approve", "receive"]) {
    await page.getByText(action, { exact: true }).first().click();
    await modal.getByText("Confirm", { exact: true }).click();
  }
  await expect(page.locator("tbody").last()).toContainText("received");
});
